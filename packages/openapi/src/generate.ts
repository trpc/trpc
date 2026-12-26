import * as fs from 'node:fs';
import * as path from 'node:path';
import type { TRPCPathSeparator } from '@trpc/server';
import {
  getNameOfDeclaration,
  isCallExpression,
  isComputedPropertyName,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isVariableDeclaration,
  type Declaration,
  type Expression,
} from 'typescript/ast';
import {
  API,
  ElementFlags,
  SymbolFlags,
  TypeFlags,
  TypeFormatFlags,
  type Checker,
  type IntersectionType,
  type NumberLiteralType,
  type RawCompilerOptions,
  type StringLiteralType,
  type Symbol as TsSymbol,
  type TupleTypeReference,
  type Type,
  type TypeReference,
} from 'typescript/sync';
import {
  applyDescriptions,
  collectRuntimeDescriptions,
  tryImportRouter,
  type RuntimeDescriptions,
} from './schemaExtraction';
import type {
  Document,
  OperationObject,
  PathItemObject,
  PathsObject,
  ResponseObject,
  SchemaObject,
  ServerObject,
} from './types';

interface ProcedureInfo {
  path: string;
  type: 'query' | 'mutation' | 'subscription';
  inputSchema: SchemaObject | null;
  inputContentType: string | null;
  /** `undefined` is a valid input, so a call may leave the input out. */
  inputOptional: boolean;
  outputSchema: SchemaObject | null;
  /** `undefined` is a valid output, so the response may leave `data` out. */
  outputOptional: boolean;
  jsonlPayloadSchemas: SchemaObject[] | null;
  errorSchema: SchemaObject | null;
  description?: string;
}

/** State extracted from the router's root config. */
interface RouterMeta {
  errorSchema: SchemaObject | null;
  schemas?: Record<string, SchemaObject>;
}

/**
 * Options for {@link generateOpenAPIDocument}.
 * @see https://trpc.io/docs/openapi#programmatic
 */
export interface GenerateOptions {
  /**
   * The name of the exported router symbol.
   * @default 'AppRouter'
   */
  exportName?: string;
  /** Title for the generated OpenAPI `info` object. */
  title?: string;
  /** Version string for the generated OpenAPI `info` object. */
  version?: string;
  /**
   * OpenAPI `servers` array, passed through to the generated document. Each
   * `url` should include any tRPC mount prefix, since the generated paths
   * (`/user.create`, …) are relative to it — e.g.
   * `https://api.example.com/trpc`. When omitted, no `servers` entry is added.
   */
  servers?: ServerObject[];
  /**
   * The router's `pathSeparator`, for the generated paths: with `'~'`,
   * `user.create` becomes `/user~create`. Read from the router when it can
   * be imported at runtime.
   * @default '.'
   */
  pathSeparator?: TRPCPathSeparator;
}

// ---------------------------------------------------------------------------
// Flag helpers
// ---------------------------------------------------------------------------

const PRIMITIVE_FLAGS =
  TypeFlags.String |
  TypeFlags.Number |
  TypeFlags.Boolean |
  TypeFlags.TemplateLiteral |
  TypeFlags.StringLiteral |
  TypeFlags.NumberLiteral |
  TypeFlags.BooleanLiteral;

function hasFlag(type: Type, flag: TypeFlags): boolean {
  return (type.flags & flag) !== 0;
}

function isPrimitive(type: Type): boolean {
  return hasFlag(type, PRIMITIVE_FLAGS);
}

function isObjectType(type: Type): boolean {
  return hasFlag(type, TypeFlags.Object);
}

const STANDARD_FUNCTION_INTERFACES = new Set([
  'Function',
  'CallableFunction',
  'NewableFunction',
]);

const ASYNC_ITERABLE_INTERFACES = new Set(['AsyncIterable']);

function isLibInterface(type: Type, names: Set<string>): boolean {
  const symbol = type.getSymbol();
  const name = symbol?.name;
  if (!symbol || !name || !names.has(name)) {
    return false;
  }
  return getDeclarations(symbol).some((d) =>
    /(^|[\\/])lib\.[^\\/]*\.d\.ts$/.test(d.getSourceFile().fileName),
  );
}

/** A symbol's declarations, fetched from the compiler process. */
function getDeclarations(symbol: TsSymbol): Declaration[] {
  return symbol.declarations
    .map((handle) => handle.resolve())
    .filter((declaration) => declaration !== undefined);
}

function isFunctionType(type: Type): boolean {
  return (
    type.getCallSignatures().length > 0 ||
    type.getConstructSignatures().length > 0 ||
    isLibInterface(type, STANDARD_FUNCTION_INTERFACES)
  );
}

/**
 * A callable that still carries serialisable object members, such as
 * `(() => void) & { value: unknown }`, is not a function for schema purposes:
 * conversion keeps its object member, so reachability must walk it too.
 */
function isPureFunctionType(type: Type): boolean {
  if (!isFunctionType(type)) {
    return false;
  }
  return (
    !type.isIntersectionType() ||
    type.getTypes().every((member) => isFunctionType(member))
  );
}

function hasFunctionMember(type: Type): boolean {
  if (isFunctionType(type)) {
    return true;
  }
  return type.isUnionType() && type.getTypes().some(isFunctionType);
}

function isUnserialisableType(type: Type): boolean {
  if (isFunctionType(type)) {
    return true;
  }
  if (!type.isUnionType() || !type.getTypes().some(isFunctionType)) {
    return false;
  }
  // Once callables are dropped, a union of nothing but `null` / `undefined`
  // describes no value worth emitting.
  return !type
    .getTypes()
    .some(
      (m) =>
        !isFunctionType(m) &&
        !hasFlag(m, TypeFlags.Undefined | TypeFlags.Void | TypeFlags.Null),
    );
}

function isOptionalSymbol(sym: TsSymbol): boolean {
  return (sym.flags & SymbolFlags.Optional) !== 0;
}

function hasUndefinedFlag(type: Type): boolean {
  const members = type.isUnionType() ? type.getTypes() : [type];
  return members.some((m) => hasFlag(m, TypeFlags.Undefined | TypeFlags.Void));
}

/**
 * Whether `type` is or includes `undefined` or `void`, either directly or via
 * `toJSON()`. JSON drops a property set to `undefined`, so such a property may
 * be missing from the payload, and turns an `undefined` array element into
 * `null`.
 */
function includesUndefined(type: Type, checker: Checker): boolean {
  const members = type.isUnionType() ? type.getTypes() : [type];
  return members.some((m) => {
    if (hasFlag(m, TypeFlags.Undefined | TypeFlags.Void)) {
      return true;
    }
    const jsonType = getToJSONReturnType(m, checker);
    return jsonType !== null && jsonType !== m && hasUndefinedFlag(jsonType);
  });
}

// ---------------------------------------------------------------------------
// JSON Schema conversion — shared state
// ---------------------------------------------------------------------------

/** Shared state threaded through the type-to-schema recursion. */
interface SchemaCtx {
  checker: Checker;
  visited: Set<Type>;
  /** Collected named schemas for components/schemas. */
  schemas: Record<string, SchemaObject>;
  /** Map from TS type identity to its registered schema name. */
  typeToRef: TypeToRef;
  direction: 'input' | 'output';
  /** Unions whose oneOf/anyOf choice waits for referenced components to finish. */
  pendingUnions: PendingUnion[];
}

interface PendingUnion {
  schema: SchemaObject;
  members: SchemaObject[];
}

type TypeToRef = Pick<Map<Type, string>, 'get' | 'has' | 'set'>;

function createInputTypeToRef(shared: TypeToRef, checker: Checker): TypeToRef {
  const own = new Map<Type, string>();
  const directional = new Map<Type, boolean>();
  const refsFor = (type: Type): TypeToRef => {
    let isDirectional = directional.get(type);
    if (isDirectional === undefined) {
      isDirectional =
        reachesUndefinedElement(type, checker, new Set()) ||
        reachesUnknownLikeProperty(type, checker);
      directional.set(type, isDirectional);
    }
    return isDirectional ? own : shared;
  };
  return {
    get: (type) => refsFor(type).get(type),
    has: (type) => refsFor(type).has(type),
    set: (type, name) => refsFor(type).set(type, name),
  };
}

function reachesUndefinedElement(
  type: Type,
  checker: Checker,
  seen: Set<Type>,
): boolean {
  if (seen.has(type)) {
    return false;
  }
  seen.add(type);
  const unbranded = unwrapBrand(type);
  if (unbranded !== type) {
    return reachesUndefinedElement(unbranded, checker, seen);
  }
  const reaches = (member: Type) =>
    reachesUndefinedElement(member, checker, seen);
  // Walk members before treating a callable as skippable: a callable
  // intersection can still carry serialisable object members.
  if (type.isUnionType()) {
    return type.getTypes().some(reaches);
  }
  if (type.isIntersectionType()) {
    const jsonType = getToJSONReturnType(type, checker);
    if (jsonType && jsonType !== type) {
      return getToJSONReturnType(jsonType, checker) ? false : reaches(jsonType);
    }
    return type.getTypes().some(reaches);
  }
  if (isPureFunctionType(type) || !isObjectType(type)) {
    return false;
  }
  if (checker.isArrayType(type) || checker.isTupleType(type)) {
    return checker
      .getTypeArguments(type as TypeReference)
      .some((elem) => includesUndefined(elem, checker) || reaches(elem));
  }
  if (type.getSymbol()?.name === 'Promise') {
    return checker.getTypeArguments(type as TypeReference).some(reaches);
  }
  // the schema describes what `toJSON()` returns, as `convertToJSONType` does
  const jsonType = getToJSONReturnType(type, checker);
  if (jsonType && jsonType !== type) {
    return getToJSONReturnType(jsonType, checker) ? false : reaches(jsonType);
  }
  const stringIndexType = type.getStringIndexType();
  return (
    (stringIndexType !== undefined && reaches(stringIndexType)) ||
    type.getProperties().some((prop) => reaches(checker.getTypeOfSymbol(prop)))
  );
}

/**
 * Whether `type` reaches a property that an output schema leaves out of
 * `required` because its type is `any`/`unknown`. Inputs must keep such a
 * property required, so the type needs a component per direction.
 *
 * The visit set lives for the whole root scan. Deleting on return turns a
 * shared-branch graph (`{left: T; right: T}`) exponential; keeping it is safe
 * because reaching any relaxed property is existential.
 */
function reachesUnknownLikeProperty(type: Type, checker: Checker): boolean {
  const seen = new Set<Type>();
  const stack: Type[] = [type];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined || seen.has(current)) {
      continue;
    }
    seen.add(current);
    const unbranded = unwrapBrand(current);
    if (unbranded !== current) {
      stack.push(unbranded);
      continue;
    }
    if (current.isUnionType()) {
      stack.push(...current.getTypes());
      continue;
    }
    if (current.isIntersectionType()) {
      const jsonType = getToJSONReturnType(current, checker);
      if (jsonType && jsonType !== current) {
        if (!getToJSONReturnType(jsonType, checker)) {
          stack.push(jsonType);
        }
        continue;
      }
      stack.push(...current.getTypes());
      continue;
    }
    if (isPureFunctionType(current) || !isObjectType(current)) {
      continue;
    }
    if (checker.isArrayType(current) || checker.isTupleType(current)) {
      stack.push(...checker.getTypeArguments(current as TypeReference));
      continue;
    }
    if (current.getSymbol()?.name === 'Promise') {
      stack.push(...checker.getTypeArguments(current as TypeReference));
      continue;
    }
    const jsonType = getToJSONReturnType(current, checker);
    if (jsonType && jsonType !== current) {
      if (!getToJSONReturnType(jsonType, checker)) {
        stack.push(jsonType);
      }
      continue;
    }
    const stringIndexType = current.getStringIndexType();
    if (stringIndexType) {
      stack.push(stringIndexType);
    }
    for (const prop of current.getProperties()) {
      const propType = checker.getTypeOfSymbol(prop);
      const mustRemainRequired =
        !isOptionalSymbol(prop) &&
        !includesUndefined(propType, checker) &&
        !hasFunctionMember(propType);
      if (mustRemainRequired && isUnknownLikeType(propType)) {
        return true;
      }
      stack.push(propType);
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Brand unwrapping
// ---------------------------------------------------------------------------

/**
 * If `type` is a branded intersection (primitive & object), return just the
 * primitive part.  Otherwise return the type as-is.
 */
function unwrapBrand(type: Type): Type {
  if (!type.isIntersectionType()) {
    return type;
  }
  const primitives = type.getTypes().filter(isPrimitive);
  const hasObject = type.getTypes().some(isObjectType);
  const [first] = primitives;
  if (first && hasObject) {
    return first;
  }
  return type;
}

// ---------------------------------------------------------------------------
// Schema naming helpers
// ---------------------------------------------------------------------------

const ANONYMOUS_NAMES = new Set(['__type', '__object', 'Object', '']);
const INTERNAL_COMPUTED_PROPERTY_SYMBOL = /^__@.*@\d+$/;

/** Try to determine a meaningful name for a TS type (type alias or interface). */
function getTypeName(type: Type): string | null {
  const aliasName = type.getAliasSymbol()?.name;
  if (aliasName && !ANONYMOUS_NAMES.has(aliasName)) {
    return aliasName;
  }
  const symName = type.getSymbol()?.name;
  if (symName && !ANONYMOUS_NAMES.has(symName) && !symName.startsWith('__')) {
    return symName;
  }
  return null;
}

// Skips asyncGenerator and branded symbols etc when creating types
// Symbols can't be serialised
function shouldSkipPropertySymbol(prop: TsSymbol): boolean {
  if (!INTERNAL_COMPUTED_PROPERTY_SYMBOL.test(prop.name)) {
    return false;
  }
  return getDeclarations(prop).some((declaration) => {
    const declarationName = getNameOfDeclaration(declaration);
    return !!declarationName && isComputedPropertyName(declarationName);
  });
}

function getReferencedSchema(
  schema: SchemaObject | null,
  schemas: Record<string, SchemaObject>,
): SchemaObject | null {
  const ref = schema?.$ref;
  if (!ref?.startsWith('#/components/schemas/')) {
    return schema;
  }

  const refName = ref.slice('#/components/schemas/'.length);
  return refName ? (schemas[refName] ?? null) : schema;
}

function ensureUniqueName(
  name: string,
  existing: Record<string, unknown>,
): string {
  if (!(name in existing)) {
    return name;
  }
  let i = 2;
  while (`${name}${i}` in existing) {
    i++;
  }
  return `${name}${i}`;
}

/**
 * Register `type` under `baseName`. An input that needs its own component for
 * an `any`/`unknown` property gets an `Input` suffix, so the name does not
 * depend on whether an output registered the type first.
 */
function registerSchemaName(
  type: Type,
  baseName: string,
  ctx: SchemaCtx,
): string {
  const needsInputSuffix =
    ctx.direction === 'input' && reachesUnknownLikeProperty(type, ctx.checker);
  const name = ensureUniqueName(
    needsInputSuffix ? `${baseName}Input` : baseName,
    ctx.schemas,
  );
  ctx.typeToRef.set(type, name);
  ctx.schemas[name] = {};
  return name;
}

function schemaRef(name: string): SchemaObject {
  return { $ref: `#/components/schemas/${name}` };
}

function isSelfSchemaRef(schema: SchemaObject, name: string): boolean {
  return schema.$ref === schemaRef(name).$ref;
}

function isNonEmptySchema(s: SchemaObject): boolean {
  for (const _ in s) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Type → JSON Schema (with component extraction)
// ---------------------------------------------------------------------------

/**
 * Convert a TS type to a JSON Schema.  If the type has been pre-registered
 * (or has a meaningful TS name), it is stored in `ctx.schemas` and a `$ref`
 * is returned instead of an inline schema.
 *
 * Named types (type aliases, interfaces) are auto-registered before conversion
 * so that recursive references (including through unions and intersections)
 * resolve to a `$ref` instead of causing infinite recursion.
 */
function typeToJsonSchema(type: Type, ctx: SchemaCtx, depth = 0): SchemaObject {
  // If this type is already registered as a named schema, return a $ref.
  const existingRef = ctx.typeToRef.get(type);
  if (existingRef) {
    const storedSchema = ctx.schemas[existingRef];
    if (
      storedSchema &&
      (isNonEmptySchema(storedSchema) || ctx.visited.has(type))
    ) {
      return schemaRef(existingRef);
    }

    // First encounter for a pre-registered placeholder: convert once, but keep
    // returning $ref for recursive edges while the type is actively visiting.
    ctx.schemas[existingRef] = storedSchema ?? {};
    const schema = convertTypeToSchema(type, ctx, depth);
    if (!isSelfSchemaRef(schema, existingRef)) {
      ctx.schemas[existingRef] = schema;
    }
    return schemaRef(existingRef);
  }

  const schema = convertTypeToSchema(type, ctx, depth);

  // If a recursive reference was detected during conversion (via handleCyclicRef
  // or convertPlainObject's auto-registration), the type is now registered in
  // typeToRef.  If the stored schema is still the empty placeholder, fill it in
  // with the actual converted schema.  Either way, return a $ref.
  const postConvertRef = ctx.typeToRef.get(type);
  if (postConvertRef) {
    const stored = ctx.schemas[postConvertRef];
    if (
      stored &&
      !isNonEmptySchema(stored) &&
      !isSelfSchemaRef(schema, postConvertRef)
    ) {
      ctx.schemas[postConvertRef] = schema;
    }
    return schemaRef(postConvertRef);
  }

  // Extract JSDoc from type alias symbol (e.g. `/** desc */ type Foo = string`)
  const aliasSymbol =
    schema.description || schema.$ref ? undefined : type.getAliasSymbol();
  if (aliasSymbol) {
    const aliasJsDoc = getJsDocComment(aliasSymbol, ctx.checker);
    if (aliasJsDoc) {
      schema.description = aliasJsDoc;
    }
  }

  return schema;
}

// ---------------------------------------------------------------------------
// Cyclic reference handling
// ---------------------------------------------------------------------------

/**
 * When we encounter a type we're already visiting, it's recursive.
 * Register it as a named schema and return a $ref.
 */
function handleCyclicRef(type: Type, ctx: SchemaCtx): SchemaObject {
  // Placeholder — filled by the outer call.
  const refName =
    ctx.typeToRef.get(type) ??
    registerSchemaName(type, getTypeName(type) ?? 'RecursiveType', ctx);
  return schemaRef(refName);
}

// ---------------------------------------------------------------------------
// Primitive & literal type conversion
// ---------------------------------------------------------------------------

function convertPrimitiveOrLiteral(
  type: Type,
  flags: TypeFlags,
  checker: Checker,
): SchemaObject | null {
  if (flags & TypeFlags.String) {
    return { type: 'string' };
  }
  if (flags & TypeFlags.TemplateLiteral) {
    // `user_${string}` and friends serialise as plain strings
    return { type: 'string' };
  }
  if (flags & TypeFlags.Number) {
    return { type: 'number' };
  }
  if (flags & TypeFlags.Boolean) {
    return { type: 'boolean' };
  }
  if (flags & TypeFlags.Null) {
    return { type: 'null' };
  }
  if (flags & TypeFlags.Undefined) {
    return {};
  }
  if (flags & TypeFlags.Void) {
    return {};
  }
  if (flags & TypeFlags.Any || flags & TypeFlags.Unknown) {
    return {};
  }
  if (flags & TypeFlags.Never) {
    return { not: {} };
  }
  if (flags & TypeFlags.BigInt || flags & TypeFlags.BigIntLiteral) {
    return { type: 'integer', format: 'bigint' };
  }

  if (flags & TypeFlags.StringLiteral) {
    return { type: 'string', const: (type as StringLiteralType).value };
  }
  if (flags & TypeFlags.NumberLiteral) {
    return { type: 'number', const: (type as NumberLiteralType).value };
  }
  if (flags & TypeFlags.BooleanLiteral) {
    const isTrue = checker.typeToString(type) === 'true';
    return { type: 'boolean', const: isTrue };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Union type conversion
// ---------------------------------------------------------------------------

function convertUnionType(
  members: readonly Type[],
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  // Strip undefined / void members (they make the field optional, not typed)
  const defined = members.filter(
    (m) =>
      !hasFlag(m, TypeFlags.Undefined | TypeFlags.Void) &&
      !isPureFunctionType(m),
  );
  if (defined.length === 0) {
    return {};
  }

  const hasNull = defined.some((m) => hasFlag(m, TypeFlags.Null));
  const nonNull = defined.filter((m) => !hasFlag(m, TypeFlags.Null));

  // TypeScript represents `boolean` as `true | false`.  Collapse boolean
  // literal pairs back into a single boolean, even when mixed with other types.
  // e.g. `string | true | false` → treat as `string | boolean`
  const boolLiterals = nonNull.filter((m) =>
    hasFlag(unwrapBrand(m), TypeFlags.BooleanLiteral),
  );
  const hasBoolPair =
    boolLiterals.length === 2 &&
    boolLiterals.some(
      (m) => ctx.checker.typeToString(unwrapBrand(m)) === 'true',
    ) &&
    boolLiterals.some(
      (m) => ctx.checker.typeToString(unwrapBrand(m)) === 'false',
    );

  // Build the effective non-null members, collapsing boolean literal pairs
  const effective = hasBoolPair
    ? nonNull.filter((m) => !hasFlag(unwrapBrand(m), TypeFlags.BooleanLiteral))
    : nonNull;

  // Pure boolean (or boolean | null) — no other types
  if (hasBoolPair && effective.length === 0) {
    return hasNull ? { type: ['boolean', 'null'] } : { type: 'boolean' };
  }

  // Collapse unions of same-type literals into a single `enum` array.
  // e.g. "FOO" | "BAR" → { type: "string", enum: ["FOO", "BAR"] }
  const collapsedEnum = tryCollapseLiteralUnion(effective, hasNull);
  if (collapsedEnum) {
    return collapsedEnum;
  }

  const schemas = effective
    .map((m) => typeToJsonSchema(m, ctx, depth + 1))
    .filter(isNonEmptySchema);

  // Re-inject the collapsed boolean
  if (hasBoolPair) {
    schemas.push({ type: 'boolean' });
  }

  if (hasNull) {
    schemas.push({ type: 'null' });
  }

  const distinctSchemas = dropSubsumedSchemas(
    dedupeSchemas(schemas, ctx.schemas),
  );
  if (distinctSchemas.length === 0) {
    return {};
  }

  const [firstSchema] = distinctSchemas;
  if (distinctSchemas.length === 1 && firstSchema !== undefined) {
    return firstSchema;
  }

  // When all schemas are simple type-only schemas (no other properties),
  // collapse into a single `type` array. e.g. string | null → type: ["string", "null"]
  if (distinctSchemas.every(isSimpleTypeSchema)) {
    return { type: distinctSchemas.map((s) => s.type as string) };
  }

  // Detect discriminated unions: all oneOf members are objects sharing a common
  // required property whose value is a `const`.  If found, add a `discriminator`.
  const discriminatorProp = detectDiscriminatorProperty(distinctSchemas);
  if (
    discriminatorProp &&
    hasDistinctDiscriminatorValues(distinctSchemas, discriminatorProp)
  ) {
    return {
      oneOf: distinctSchemas,
      discriminator: { propertyName: discriminatorProp },
    };
  }

  // `oneOf` rejects a value that matches two branches. Relaxation and a
  // callable intersection's object projection can both create such an
  // overlap, so switch only when two branches can actually match one value.
  // Decide later: a referenced component may still be an empty placeholder.
  const union: SchemaObject = { oneOf: distinctSchemas };
  ctx.pendingUnions.push({
    schema: union,
    members: distinctSchemas,
  });
  return union;
}

/** A discriminator only rules out overlap when every branch has a unique value. */
function hasDistinctDiscriminatorValues(
  schemas: SchemaObject[],
  propName: string,
): boolean {
  const seen = new Set<string>();
  for (const schema of schemas) {
    const prop = schema.properties?.[propName];
    const values =
      prop?.const !== undefined ? [prop.const] : (prop?.enum ?? []);
    if (values.length === 0) {
      return false;
    }
    for (const value of values) {
      const key = JSON.stringify(value);
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
    }
  }
  return true;
}

interface OverlapCtx {
  schemas: Record<string, SchemaObject>;
  depth: number;
  /** Resolved schema pairs already judged, so shared-branch graphs stay linear. */
  cache: WeakMap<SchemaObject, WeakMap<SchemaObject, boolean>>;
  /** Pairs currently being judged; a back-edge is a cycle, not a conflict. */
  visiting: WeakMap<SchemaObject, WeakSet<SchemaObject>>;
  /** Stable merged views of allOf schemas, so pair caching still works. */
  normalized: WeakMap<SchemaObject, SchemaObject | null>;
  /** allOf schemas whose members are being normalized, to stop cycles. */
  normalizing: WeakSet<SchemaObject>;
}

/**
 * Flatten an `allOf` intersection into one object view. Closed members
 * restrict allowed keys to their intersection; required keys are unioned.
 * Returns null when the schema cannot be shown to be object-like.
 */
function normalizeObjectSchema(
  schema: SchemaObject,
  ctx: OverlapCtx,
): SchemaObject | null {
  if (schema.type === 'object') {
    return schema;
  }
  if (!schema.allOf) {
    return null;
  }
  const cached = ctx.normalized.get(schema);
  if (cached !== undefined) {
    return cached;
  }
  if (ctx.normalizing.has(schema)) {
    // A recursive allOf is still object-like. Stay permissive on re-entry so a
    // cycle can only widen (anyOf) the union, never make it look disjoint.
    return { type: 'object' };
  }
  ctx.normalizing.add(schema);
  try {
    const members: SchemaObject[] = [];
    for (const member of schema.allOf) {
      const normalized = normalizeObjectSchema(
        resolveBareRef(member, ctx.schemas),
        ctx,
      );
      if (!normalized) {
        ctx.normalized.set(schema, null);
        return null;
      }
      members.push(normalized);
    }
    const closed = members.filter((m) => m.additionalProperties === false);
    const required = [...new Set(members.flatMap((m) => m.required ?? []))];
    let properties: Record<string, SchemaObject>;
    if (closed.length > 0) {
      const first = closed[0];
      if (!first) {
        ctx.normalized.set(schema, null);
        return null;
      }
      const rest = closed.slice(1);
      properties = Object.fromEntries(
        Object.entries(first.properties ?? {}).filter(([key]) =>
          rest.every((member) => key in (member.properties ?? {})),
        ),
      );
    } else {
      properties = Object.assign({}, ...members.map((m) => m.properties ?? {}));
    }
    const merged: SchemaObject = {
      type: 'object',
      ...(Object.keys(properties).length > 0 ? { properties } : {}),
      ...(required.length > 0 ? { required } : {}),
      ...(closed.length > 0 ? { additionalProperties: false } : {}),
    };
    ctx.normalized.set(schema, merged);
    return merged;
  } finally {
    ctx.normalizing.delete(schema);
  }
}

/**
 * Whether one value can satisfy both object schemas. Conservative: a
 * required key the other closed branch cannot carry, or a conflicting shared
 * schema, makes them disjoint. Non-object pairs are left to the earlier
 * simple-type collapse.
 */
function schemasMayOverlap(
  a: SchemaObject,
  b: SchemaObject,
  ctx: OverlapCtx,
): boolean {
  const resolvedLeft = resolveBareRef(a, ctx.schemas);
  const resolvedRight = resolveBareRef(b, ctx.schemas);
  if (resolvedLeft.type === 'array' && resolvedRight.type === 'array') {
    // Array pairs stay permissive: an empty array usually satisfies both, and
    // anyOf is the safe direction.
    return true;
  }
  const left = normalizeObjectSchema(resolvedLeft, ctx);
  const right = normalizeObjectSchema(resolvedRight, ctx);
  if (!left || !right) {
    return (
      resolvedLeft.type !== undefined &&
      resolvedRight.type !== undefined &&
      !schemasConflict(resolvedLeft, resolvedRight, ctx)
    );
  }
  const cached = ctx.cache.get(left)?.get(right);
  if (cached !== undefined) {
    return cached;
  }
  if (ctx.visiting.get(left)?.has(right)) {
    // A cycle can still satisfy both shapes; do not cache this provisional
    // answer for one of the pair's nested types.
    return true;
  }
  let visiting = ctx.visiting.get(left);
  if (!visiting) {
    visiting = new WeakSet();
    ctx.visiting.set(left, visiting);
  }
  visiting.add(right);
  const result = overlapObjectSchemas(left, right, ctx);
  visiting.delete(right);
  let cachedForLeft = ctx.cache.get(left);
  if (!cachedForLeft) {
    cachedForLeft = new WeakMap();
    ctx.cache.set(left, cachedForLeft);
  }
  cachedForLeft.set(right, result);
  return result;
}

function overlapObjectSchemas(
  left: SchemaObject,
  right: SchemaObject,
  ctx: OverlapCtx,
): boolean {
  if (ctx.depth > 20) {
    // Very deep pair: assume a value can satisfy both.
    return true;
  }
  const leftProps = left.properties ?? {};
  const rightProps = right.properties ?? {};
  const leftRequired = left.required ?? [];
  const rightRequired = right.required ?? [];
  if (
    (left.additionalProperties === false &&
      leftRequired.some((key) => !(key in leftProps))) ||
    (right.additionalProperties === false &&
      rightRequired.some((key) => !(key in rightProps)))
  ) {
    return false;
  }
  if (
    left.additionalProperties === false &&
    rightRequired.some((key) => !(key in leftProps))
  ) {
    return false;
  }
  if (
    right.additionalProperties === false &&
    leftRequired.some((key) => !(key in rightProps))
  ) {
    return false;
  }
  for (const key of new Set([...leftRequired, ...rightRequired])) {
    const leftSchema = leftProps[key];
    const rightSchema = rightProps[key];
    if (
      leftSchema &&
      rightSchema &&
      schemasConflict(leftSchema, rightSchema, ctx)
    ) {
      return false;
    }
  }
  return true;
}

const NUMBER_SCHEMA_TYPES = new Set(['integer', 'number']);

/** Whether the two property schemas accept no common value. */
function schemasConflict(
  a: SchemaObject,
  b: SchemaObject,
  ctx: OverlapCtx,
): boolean {
  const left = resolveBareRef(a, ctx.schemas);
  const right = resolveBareRef(b, ctx.schemas);
  const leftTypes = left.type === undefined ? null : [left.type].flat();
  const rightTypes = right.type === undefined ? null : [right.type].flat();
  if (
    leftTypes &&
    rightTypes &&
    !leftTypes.some(
      (type) =>
        rightTypes.includes(type) ||
        (NUMBER_SCHEMA_TYPES.has(type) &&
          rightTypes.some((other) => NUMBER_SCHEMA_TYPES.has(other))),
    )
  ) {
    return true;
  }
  if (
    left.const !== undefined &&
    right.const !== undefined &&
    left.const !== right.const
  ) {
    return true;
  }
  if (
    left.const !== undefined &&
    right.enum !== undefined &&
    !right.enum.includes(left.const)
  ) {
    return true;
  }
  if (
    right.const !== undefined &&
    left.enum !== undefined &&
    !left.enum.includes(right.const)
  ) {
    return true;
  }
  if (
    left.enum !== undefined &&
    right.enum !== undefined &&
    !left.enum.some((value) => right.enum?.includes(value))
  ) {
    return true;
  }
  if (left.type === 'object' && right.type === 'object') {
    return !schemasMayOverlap(left, right, {
      ...ctx,
      depth: ctx.depth + 1,
    });
  }
  return false;
}

/**
 * Decide deferred unions after every component is complete. A referenced
 * component may have been an empty placeholder when the union was built, so
 * overlap is only trustworthy here.
 */
function resolvePendingUnions(
  pending: PendingUnion[],
  schemas: Record<string, SchemaObject>,
): void {
  const cache = new WeakMap<SchemaObject, WeakMap<SchemaObject, boolean>>();
  const visiting = new WeakMap<SchemaObject, WeakSet<SchemaObject>>();
  const normalized = new WeakMap<SchemaObject, SchemaObject | null>();
  const normalizing = new WeakSet<SchemaObject>();
  for (const union of pending) {
    if (!union.schema.oneOf) {
      continue;
    }
    const mayOverlap = union.members.some((schema, index) =>
      union.members.slice(index + 1).some((other) =>
        schemasMayOverlap(schema, other, {
          schemas,
          depth: 0,
          cache,
          visiting,
          normalized,
          normalizing,
        }),
      ),
    );
    if (mayOverlap) {
      union.schema.anyOf = union.schema.oneOf;
      delete union.schema.oneOf;
    }
  }
}

/**
 * A bare `{ type }` member already accepts every value of a sibling with the
 * same `type` and extra keywords (`Date | string`, `'a' | (string & {})`).
 * `oneOf` fails when more than one member matches, so drop those siblings.
 */
function dropSubsumedSchemas(schemas: SchemaObject[]): SchemaObject[] {
  const bareTypes = new Set(
    schemas.filter(isSimpleTypeSchema).map((s) => s.type),
  );
  return schemas.filter((s) => isSimpleTypeSchema(s) || !bareTypes.has(s.type));
}

function dedupeSchemas(
  schemas: SchemaObject[],
  components: Record<string, SchemaObject>,
): SchemaObject[] {
  const seen = new Set<string>();

  return schemas.filter((schema) => {
    const key = canonicalize(resolveBareRef(schema, components));
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/**
 * A `$ref` on its own describes exactly the component it points at, so compare
 * through the component - otherwise the same shape reached both by reference
 * and inline looks like two distinct schemas.
 */
function resolveBareRef(
  schema: SchemaObject,
  components: Record<string, SchemaObject>,
): SchemaObject {
  if (!isBareRef(schema)) {
    return schema;
  }
  const target = getReferencedSchema(schema, components);
  // A component mid-conversion is still an empty placeholder (cyclic types);
  // compare those by their `$ref` so distinct ones stay distinct.
  return target && isNonEmptySchema(target) ? target : schema;
}

/** A `$ref` with no sibling keys, i.e. one that stands for its component. */
function isBareRef(schema: SchemaObject): boolean {
  return schema.$ref !== undefined && Object.keys(schema).length === 1;
}

function canonicalize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/**
 * If every schema in a oneOf is an object with a common required property
 * whose value is a `const`, return that property name.  Otherwise return null.
 */
function detectDiscriminatorProperty(schemas: SchemaObject[]): string | null {
  if (schemas.length < 2) {
    return null;
  }

  // All schemas must be object types with properties
  if (!schemas.every((s) => s.type === 'object' && s.properties)) {
    return null;
  }

  // Find properties that exist in every schema, are required, and have a `const` value
  const first = schemas[0];
  if (!first?.properties) {
    return null;
  }
  const firstProps = Object.keys(first.properties);
  for (const prop of firstProps) {
    const allHaveConst = schemas.every((s) => {
      const propSchema = s.properties?.[prop];
      return propSchema?.const !== undefined && s.required?.includes(prop);
    });
    if (allHaveConst) {
      return prop;
    }
  }

  return null;
}

/** A schema that is just `{ type: "somePrimitive" }` with no other keys. */
function isSimpleTypeSchema(s: SchemaObject): boolean {
  const keys = Object.keys(s);
  return keys.length === 1 && keys[0] === 'type' && typeof s.type === 'string';
}

/**
 * If every non-null member is a string or number literal of the same kind,
 * collapse them into a single `{ type, enum }` schema.
 */
function tryCollapseLiteralUnion(
  nonNull: Type[],
  hasNull: boolean,
): SchemaObject | null {
  if (nonNull.length <= 1) {
    return null;
  }

  const allLiterals = nonNull.every((m) =>
    hasFlag(m, TypeFlags.StringLiteral | TypeFlags.NumberLiteral),
  );
  if (!allLiterals) {
    return null;
  }

  const [first] = nonNull;
  if (!first) {
    return null;
  }

  const isString = hasFlag(first, TypeFlags.StringLiteral);
  const targetFlag = isString
    ? TypeFlags.StringLiteral
    : TypeFlags.NumberLiteral;
  const allSameKind = nonNull.every((m) => hasFlag(m, targetFlag));
  if (!allSameKind) {
    return null;
  }

  const values = nonNull.map((m) =>
    isString ? (m as StringLiteralType).value : (m as NumberLiteralType).value,
  );
  const baseType = isString ? 'string' : 'number';
  // `enum` restricts the value on its own, so `null` must be listed there too
  return hasNull
    ? { type: [baseType, 'null'], enum: [...values, null] }
    : { type: baseType, enum: values };
}

// ---------------------------------------------------------------------------
// Intersection type conversion
// ---------------------------------------------------------------------------

function convertIntersectionType(
  type: IntersectionType,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  // Branded types (e.g. z.string().brand<'X'>()) appear as an intersection of
  // a primitive with a phantom object.  Strip the object members — they are
  // always brand metadata.
  const hasPrimitiveMember = type.getTypes().some(isPrimitive);
  if (!hasPrimitiveMember) {
    // An intersection with a `toJSON()` class (e.g. `ObjectId & { __brand }`)
    // serializes through `toJSON()`, not as `allOf` of the serialized result
    // and the brand object.
    const toJsonSchema = convertToJSONType(type, ctx, depth);
    if (toJsonSchema) {
      return toJsonSchema;
    }
  }
  const nonBrand = hasPrimitiveMember
    ? type.getTypes().filter((m) => !isObjectType(m))
    : type.getTypes();

  const schemas = nonBrand
    .map((m) => typeToJsonSchema(m, ctx, depth + 1))
    .filter(isNonEmptySchema);

  if (schemas.length === 0) {
    return {};
  }
  const [onlySchema] = schemas;
  if (schemas.length === 1 && onlySchema !== undefined) {
    return onlySchema;
  }

  // When all members are plain inline object schemas (no $ref), merge them
  // into a single object instead of wrapping in allOf.
  if (schemas.every(isInlineObjectSchema)) {
    return mergeObjectSchemas(schemas);
  }

  return { allOf: schemas };
}

/** True when the schema is an inline `{ type: "object", ... }` (not a $ref). */
function isInlineObjectSchema(s: SchemaObject): boolean {
  return s.type === 'object' && !s.$ref;
}

/**
 * Merge multiple `{ type: "object" }` schemas into one.
 * Falls back to `allOf` if any property names conflict across schemas.
 */
function mergeObjectSchemas(schemas: SchemaObject[]): SchemaObject {
  // Check for property name conflicts before merging.
  const seen = new Set<string>();
  for (const s of schemas) {
    if (s.properties) {
      for (const prop of Object.keys(s.properties)) {
        if (seen.has(prop)) {
          // Conflicting property — fall back to allOf to preserve both definitions.
          return { allOf: schemas };
        }
        seen.add(prop);
      }
    }
  }

  const properties: Record<string, SchemaObject> = {};
  const required: string[] = [];
  let additionalProperties: SchemaObject | boolean | undefined;

  for (const s of schemas) {
    if (s.properties) {
      Object.assign(properties, s.properties);
    }
    if (s.required) {
      required.push(...s.required);
    }
    if (s.additionalProperties !== undefined) {
      additionalProperties = s.additionalProperties;
    }
  }

  const result: SchemaObject = { type: 'object' };
  if (Object.keys(properties).length > 0) {
    result.properties = properties;
  }
  if (required.length > 0) {
    result.required = required;
  }
  if (additionalProperties !== undefined) {
    result.additionalProperties = additionalProperties;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Object type conversion
// ---------------------------------------------------------------------------

function convertWellKnownType(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject | null {
  const symName = type.getSymbol()?.name;
  if (symName === 'Date') {
    return { type: 'string', format: 'date-time' };
  }
  if (symName === 'Uint8Array' || symName === 'Buffer') {
    return { type: 'string', format: 'binary' };
  }

  // Unwrap Promise<T>
  if (symName === 'Promise') {
    const [inner] = ctx.checker.getTypeArguments(type as TypeReference);
    return inner ? typeToJsonSchema(inner, ctx, depth + 1) : {};
  }

  return convertToJSONType(type, ctx, depth);
}

function convertToJSONType(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject | null {
  // `JSON.stringify` sends what `toJSON()` returns, not the object's fields:
  // a `URL` or Prisma's `Decimal` arrives as a string. A `toJSON()` that
  // returns `this` sends the fields.
  const jsonType = getToJSONReturnType(type, ctx.checker);
  if (!jsonType || jsonType === type) {
    return null;
  }
  // `JSON.stringify` calls `toJSON()` once, so a result with its own
  // `toJSON()` sends its fields. Describing them would give that type's
  // component two shapes, so accept any object.
  if (getToJSONReturnType(jsonType, ctx.checker)) {
    return { type: 'object' };
  }
  // visiting `type` turns a `toJSON()` that leads back to it into a $ref
  const wasVisited = ctx.visited.has(type);
  ctx.visited.add(type);
  const schema = typeToJsonSchema(jsonType, ctx, depth + 1);
  if (!wasVisited) {
    ctx.visited.delete(type);
  }
  return schema;
}

function getToJSONReturnType(type: Type, checker: Checker): Type | null {
  if (
    isPrimitive(type) ||
    (type.isIntersectionType() && type.getTypes().some(isPrimitive))
  ) {
    return null;
  }
  const toJSON = type.getProperty('toJSON');
  if (!toJSON) {
    return null;
  }
  const [signature] = checker.getTypeOfSymbol(toJSON).getCallSignatures();
  return signature ? checker.getReturnTypeOfSignature(signature) : null;
}

function convertArrayType(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const [elem] = ctx.checker.getTypeArguments(type as TypeReference);
  const schema: SchemaObject = { type: 'array' };
  if (elem) {
    schema.items = convertElementType(elem, ctx, depth);
  }
  return schema;
}

function convertElementType(
  elem: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const schema = typeToJsonSchema(elem, ctx, depth + 1);
  return ctx.direction === 'output' && includesUndefined(elem, ctx.checker)
    ? withNull(schema)
    : schema;
}

function withNull(schema: SchemaObject): SchemaObject {
  if (!isNonEmptySchema(schema) || acceptsNull(schema)) {
    return schema;
  }
  const keys = Object.keys(schema).filter((k) => k !== 'enum');
  if (keys.length === 1 && keys[0] === 'type' && schema.type !== undefined) {
    return {
      type: [schema.type, 'null'].flat(),
      ...(schema.enum ? { enum: [...schema.enum, null] } : {}),
    };
  }
  return { anyOf: [schema, { type: 'null' }] };
}

function acceptsNull(schema: SchemaObject): boolean {
  const types = [schema.type].flat();
  const members = schema.oneOf ?? schema.anyOf ?? [];
  return (
    types.includes('null') ||
    members.some((member) => [member.type].flat().includes('null'))
  );
}

function convertTupleType(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const args = ctx.checker.getTypeArguments(type as TypeReference);
  const schemas = args.map((a) => convertElementType(a, ctx, depth));
  // Optional elements (`[string, number?]`) are marked in the tuple target's
  // element flags, not by their type (a required `T | undefined` member must
  // not lower the bound), and only an element flagged Required must be
  // present, so the required count bounds the array from below.
  const elementFlags = (type as TupleTypeReference).getTarget().elementFlags;
  const minItems = elementFlags.filter(
    (flag) => flag === ElementFlags.Required,
  ).length;
  const restIndex = elementFlags.findIndex(
    (flag) => flag === ElementFlags.Rest || flag === ElementFlags.Variadic,
  );
  if (restIndex === -1) {
    return {
      type: 'array',
      prefixItems: schemas,
      items: false,
      minItems,
      maxItems: args.length,
    };
  }

  // A rest element repeats, so there is no maxItems and the elements before
  // it stay fixed positions.
  const prefixItems = schemas.slice(0, restIndex);
  const restAndTail = schemas.slice(restIndex);
  if (restIndex === args.length - 1) {
    return {
      type: 'array',
      ...(prefixItems.length > 0 ? { prefixItems } : {}),
      items: restAndTail[0] ?? {},
      minItems,
    };
  }

  // JSON Schema 2020-12 cannot express a rest element followed by required
  // positions; accept any of the repeated and trailing element types instead
  // of claiming an exact length.
  return {
    type: 'array',
    ...(prefixItems.length > 0 ? { prefixItems } : {}),
    items: { anyOf: restAndTail },
    minItems,
  };
}

function convertProperties(
  type: Type,
  ctx: SchemaCtx,
  toSchema: (propType: Type) => SchemaObject,
): SchemaObject {
  const { checker } = ctx;
  const properties: Record<string, SchemaObject> = {};
  const required: string[] = [];

  for (const prop of type.getProperties()) {
    if (shouldSkipPropertySymbol(prop)) {
      continue;
    }

    const propType = checker.getTypeOfSymbol(prop);
    if (isUnserialisableType(propType)) {
      continue;
    }
    const propSchema = toSchema(propType);

    // Extract JSDoc comment from the property symbol as a description
    const jsDoc = getJsDocComment(prop, checker);
    if (jsDoc && !propSchema.description && !propSchema.$ref) {
      propSchema.description = jsDoc;
    }

    properties[prop.name] = propSchema;
    if (
      !isOptionalSymbol(prop) &&
      !includesUndefined(propType, checker) &&
      !hasFunctionMember(propType)
    ) {
      // JSON drops a key whose value is `undefined`, which `any`/`unknown`
      // accept. Inputs still validate the key, so only outputs omit it.
      if (!(ctx.direction === 'output' && isUnknownLikeType(propType))) {
        required.push(prop.name);
      }
    }
  }

  const result: SchemaObject = { type: 'object' };
  if (Object.keys(properties).length > 0) {
    result.properties = properties;
  }
  if (required.length > 0) {
    result.required = required;
  }
  return result;
}

function convertPlainObject(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const stringIndexType = type.getStringIndexType();
  const typeProps = type.getProperties();

  // Pure index-signature Record type (no named props)
  if (typeProps.length === 0 && stringIndexType) {
    return {
      type: 'object',
      additionalProperties: typeToJsonSchema(stringIndexType, ctx, depth + 1),
    };
  }

  // Auto-register types with a meaningful TS name BEFORE converting
  // properties, so that circular or shared refs discovered during recursion
  // resolve to a $ref via the `typeToJsonSchema` wrapper.
  let autoRegName: string | null = null;
  const tsName = getTypeName(type);
  const isNamedUnregisteredType =
    tsName !== null && typeProps.length > 0 && !ctx.typeToRef.has(type);
  if (isNamedUnregisteredType) {
    autoRegName = registerSchemaName(type, tsName, ctx);
  }

  ctx.visited.add(type);
  const result = convertProperties(type, ctx, (propType) =>
    typeToJsonSchema(propType, ctx, depth + 1),
  );
  ctx.visited.delete(type);

  if (stringIndexType) {
    result.additionalProperties = typeToJsonSchema(
      stringIndexType,
      ctx,
      depth + 1,
    );
  } else if (typeProps.length > 0) {
    // Closed shape.  Stays closed even when every property was filtered out,
    // so the result reads as "no keys" rather than "any keys".
    result.additionalProperties = false;
  }

  // autoRegName covers named types (early-registered).  For anonymous
  // recursive types, a recursive call may have registered this type during
  // property conversion — check typeToRef as a fallback.
  const registeredName = autoRegName ?? ctx.typeToRef.get(type);
  if (registeredName) {
    ctx.schemas[registeredName] = result;
    return schemaRef(registeredName);
  }

  return result;
}

function convertObjectType(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const wellKnown = convertWellKnownType(type, ctx, depth);
  if (wellKnown) {
    return wellKnown;
  }

  if (ctx.checker.isArrayType(type)) {
    return convertArrayType(type, ctx, depth);
  }
  if (ctx.checker.isTupleType(type)) {
    return convertTupleType(type, ctx, depth);
  }

  return convertPlainObject(type, ctx, depth);
}

// ---------------------------------------------------------------------------
// Core dispatcher
// ---------------------------------------------------------------------------

/** Core type-to-schema conversion (no ref handling). */
function convertTypeToSchema(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  if (ctx.visited.has(type)) {
    return handleCyclicRef(type, ctx);
  }

  const flags = type.flags;

  const primitive = convertPrimitiveOrLiteral(type, flags, ctx.checker);
  if (primitive) {
    return primitive;
  }

  if (type.isUnionType()) {
    ctx.visited.add(type);
    const result = convertUnionType(type.getTypes(), ctx, depth);
    ctx.visited.delete(type);
    return result;
  }
  if (type.isIntersectionType()) {
    ctx.visited.add(type);
    const result = convertIntersectionType(type, ctx, depth);
    ctx.visited.delete(type);
    return result;
  }
  if (isFunctionType(type)) {
    return {};
  }
  if (isObjectType(type)) {
    return convertObjectType(type, ctx, depth);
  }

  return {};
}

// ---------------------------------------------------------------------------
// Router / procedure type walker
// ---------------------------------------------------------------------------

/** State shared across the router-walk recursion. */
interface WalkCtx {
  procedures: ProcedureInfo[];
  seen: Set<Type>;
  schemaCtx: SchemaCtx;
  inputSchemaCtx: SchemaCtx;
  /** Runtime descriptions keyed by procedure path (when a router instance is available). */
  runtimeDescriptions: Map<string, RuntimeDescriptions>;
  /** The router-wide error shape, used to spot procedures that differ from it. */
  routerErrorType: Type | null;
}

/**
 * Inspect `_def.type` and return the procedure type string, or null if this is
 * not a procedure (e.g. a nested router).
 */
function getProcedureTypeName(
  defType: Type,
  checker: Checker,
): ProcedureInfo['type'] | null {
  const typeSym = defType.getProperty('type');
  if (!typeSym) {
    return null;
  }
  const typeType = checker.getTypeOfSymbol(typeSym);
  const raw = checker.typeToString(typeType).replace(/['"]/g, '');
  if (raw === 'query' || raw === 'mutation' || raw === 'subscription') {
    return raw;
  }
  return null;
}

function isVoidLikeInput(inputType: Type | null): boolean {
  if (!inputType) {
    return true;
  }

  const isVoidOrUndefinedOrNever = hasFlag(
    inputType,
    TypeFlags.Void | TypeFlags.Undefined | TypeFlags.Never,
  );
  if (isVoidOrUndefinedOrNever) {
    return true;
  }

  const isUnionOfVoids =
    inputType.isUnionType() &&
    inputType
      .getTypes()
      .every((t) => hasFlag(t, TypeFlags.Void | TypeFlags.Undefined));
  return isUnionOfVoids;
}

/**
 * Whether `undefined` is among the values a type accepts.
 *
 * `any` and `unknown` accept `undefined` too, but without an `Undefined` flag
 * or union member of their own, so they are checked explicitly.
 */
function acceptsUndefined(type: Type | null, checker: Checker): boolean {
  if (!type) {
    return false;
  }
  return includesUndefined(type, checker) || isUnknownLikeType(type);
}

interface ProcedureDef {
  defType: Type;
  typeName: ProcedureInfo['type'];
  path: string;
  description?: string;
  symbol: TsSymbol;
}

function getProcedureInputTypeName(type: Type, path: string): string {
  const directName = getTypeName(type);
  if (directName) {
    return directName;
  }

  for (const sym of [type.getAliasSymbol(), type.getSymbol()].filter(
    (candidate): candidate is TsSymbol => !!candidate,
  )) {
    for (const declaration of getDeclarations(sym)) {
      const declarationName = getNameOfDeclaration(declaration)?.getText();
      if (
        declarationName &&
        !ANONYMOUS_NAMES.has(declarationName) &&
        !declarationName.startsWith('__')
      ) {
        return declarationName;
      }
    }
  }

  return `${pascalCasePath(path) || 'Procedure'}Input`;
}

/** `user.getById` → `UserGetById`, for naming components after a procedure. */
function pascalCasePath(path: string): string {
  return path
    .split('.')
    .filter(Boolean)
    .map((segment) =>
      segment
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(''),
    )
    .join('');
}

function isUnknownLikeType(type: Type): boolean {
  return hasFlag(type, TypeFlags.Unknown | TypeFlags.Any);
}

function isCollapsedProcedureInputType(type: Type): boolean {
  return (
    isUnknownLikeType(type) ||
    (isObjectType(type) &&
      type.getProperties().length === 0 &&
      !type.getStringIndexType())
  );
}

function recoverProcedureInputType(
  def: ProcedureDef,
  checker: Checker,
): Type | null {
  let initializer: Expression | null = null;
  for (const declaration of getDeclarations(def.symbol)) {
    if (isPropertyAssignment(declaration)) {
      initializer = declaration.initializer;
      break;
    }
    if (isVariableDeclaration(declaration) && declaration.initializer) {
      initializer = declaration.initializer;
      break;
    }
  }
  if (!initializer) {
    return null;
  }

  let recovered: Type | null = null;
  // Walk the builder chain and keep the last `.input(...)` parser output type.
  const visit = (expr: Expression): void => {
    if (!isCallExpression(expr)) {
      return;
    }

    const callee = expr.expression;
    if (!isPropertyAccessExpression(callee)) {
      return;
    }

    visit(callee.expression);
    if (callee.name.text !== 'input') {
      return;
    }

    const [parserExpr] = expr.arguments;
    if (!parserExpr) {
      return;
    }

    const parserType = checker.getTypeAtLocation(parserExpr);
    const standardSym = parserType.getProperty('~standard');
    if (!standardSym) {
      return;
    }

    const standardType = checker.getTypeOfSymbolAtLocation(
      standardSym,
      parserExpr,
    );
    const typesSym = standardType.getProperty('types');
    if (!typesSym) {
      return;
    }

    const typesType = checker.getNonNullableType(
      checker.getTypeOfSymbolAtLocation(typesSym, parserExpr),
    );
    const outputSym = typesType.getProperty('output');
    if (!outputSym) {
      return;
    }

    const outputType = checker.getTypeOfSymbolAtLocation(outputSym, parserExpr);
    if (!isUnknownLikeType(outputType)) {
      recovered = outputType;
    }
  };
  visit(initializer);

  return recovered;
}

const OCTET_INPUT_TYPE_NAMES = new Set([
  'Blob',
  'Buffer',
  'File',
  'FileLike',
  'Uint8Array',
]);

const FORM_DATA_TYPE_NAMES = new Set(['FormData']);

function isBuiltinDeclarationFile(fileName: string, typeName: string): boolean {
  return (
    /(^|[\\/])lib\.[^\\/]*\.d\.ts$/.test(fileName) ||
    /[\\/](@types[\\/]node|undici-types|@trpc[\\/]server)[\\/]/.test(
      fileName,
    ) ||
    (typeName === 'FileLike' &&
      /[\\/]packages[\\/]server[\\/].*contentTypeParsers\.ts$/.test(
        fileName,
      )) ||
    (typeName === 'TrackedData' &&
      /[\\/]packages[\\/]server[\\/](dist[\\/]|.*[\\/]stream[\\/]tracked\.ts$)/.test(
        fileName,
      ))
  );
}

function isBuiltinType(type: Type, names: Set<string>): boolean {
  const symbol = type.getSymbol() ?? type.getAliasSymbol();
  if (!symbol || !names.has(symbol.name)) {
    return false;
  }
  const declarations = getDeclarations(symbol);
  return (
    declarations.length > 0 &&
    declarations.every((declaration) =>
      isBuiltinDeclarationFile(
        declaration.getSourceFile().fileName,
        symbol.name,
      ),
    )
  );
}

function getInputContentType(type: Type | null): string | null {
  if (!type) {
    return null;
  }
  const members = type.isUnionType()
    ? type
        .getTypes()
        .filter(
          (member) => !hasFlag(member, TypeFlags.Undefined | TypeFlags.Void),
        )
    : [type];
  if (members.length === 0) {
    return null;
  }
  if (members.every((member) => isBuiltinType(member, FORM_DATA_TYPE_NAMES))) {
    return 'multipart/form-data';
  }
  if (
    members.every((member) => isBuiltinType(member, OCTET_INPUT_TYPE_NAMES))
  ) {
    return 'application/octet-stream';
  }
  return null;
}

const TRACKED_DATA_INTERFACES = new Set(['TrackedData']);

function unionMembers(type: Type): readonly Type[] {
  return type.isUnionType() ? type.getTypes() : [type];
}

function getYieldTypes(outputType: Type, checker: Checker): readonly Type[] {
  const iterables = unionMembers(outputType);
  return iterables.every((t) => isLibInterface(t, ASYNC_ITERABLE_INTERFACES))
    ? iterables.flatMap((t) =>
        checker.getTypeArguments(t as TypeReference).slice(0, 1),
      )
    : [outputType];
}

function unwrapTrackedData(type: Type, checker: Checker): Type {
  if (!isBuiltinType(type, TRACKED_DATA_INTERFACES)) {
    return type;
  }
  const [data] = checker.getTypeArguments(type as TypeReference);
  return data ?? type;
}

function subscriptionEventSchema(
  outputType: Type,
  ctx: SchemaCtx,
): SchemaObject {
  const { checker } = ctx;
  const yieldTypes = getYieldTypes(outputType, checker);
  const members = yieldTypes.flatMap(unionMembers);
  const [yieldType] = yieldTypes;
  if (
    yieldTypes.length === 1 &&
    yieldType &&
    !members.some((m) => isBuiltinType(m, TRACKED_DATA_INTERFACES))
  ) {
    return typeToJsonSchema(yieldType, ctx);
  }

  const dataTypes = [
    ...new Set(members.map((m) => unwrapTrackedData(m, checker))),
  ];
  const [dataType] = dataTypes;
  if (dataTypes.length === 1 && dataType) {
    return typeToJsonSchema(dataType, ctx);
  }
  if (dataTypes.some(isUnknownLikeType)) {
    return {};
  }
  return convertUnionType(dataTypes.flatMap(unionMembers), ctx, 0);
}

const ASYNC_ITERATOR_INTERFACES = new Set([
  'AsyncIterable',
  'AsyncIterableIterator',
  'AsyncGenerator',
]);

const JSONL_PLACEHOLDER: SchemaObject = { const: 0 };

function isPromiseType(type: Type): boolean {
  return type.getSymbol()?.name === 'Promise';
}

function isAsyncType(type: Type): boolean {
  return (
    isPromiseType(type) ||
    (isObjectType(type) &&
      type
        .getProperties()
        .some((prop) => prop.name.startsWith('__@asyncIterator')))
  );
}

function hasAsyncMember(type: Type): boolean {
  return unionMembers(type).some(isAsyncType);
}

function isJsonlObjectType(type: Type, checker: Checker): boolean {
  if (
    !isObjectType(type) ||
    checker.isArrayType(type) ||
    checker.isTupleType(type) ||
    isFunctionType(type)
  ) {
    return false;
  }
  const indexType = type.getStringIndexType();
  return (
    (!!indexType && hasAsyncMember(indexType)) ||
    type
      .getProperties()
      .some((prop) => hasAsyncMember(checker.getTypeOfSymbol(prop)))
  );
}

function awaitedMembers(type: Type, checker: Checker): readonly Type[] {
  return unionMembers(type).flatMap((member) =>
    isPromiseType(member)
      ? checker
          .getTypeArguments(member as TypeReference)
          .slice(0, 1)
          .flatMap((inner) => awaitedMembers(inner, checker))
      : [member],
  );
}

interface JsonlWalk {
  ctx: SchemaCtx;
  seen: Set<Type>;
  payloads: SchemaObject[];
}

function queueJsonlResults(type: Type, walk: JsonlWalk): void {
  const { checker } = walk.ctx;
  if (
    !isPromiseType(type) &&
    !isLibInterface(type, ASYNC_ITERATOR_INTERFACES)
  ) {
    walk.payloads.push({});
    return;
  }
  const [value, returned] = checker.getTypeArguments(type as TypeReference);
  const results = [
    value,
    isPromiseType(type) || (returned && hasFlag(returned, TypeFlags.Any))
      ? undefined
      : returned,
  ];
  for (const result of results) {
    if (!result || walk.seen.has(result)) {
      continue;
    }
    walk.seen.add(result);
    const schema = jsonlDataSchema(unionMembers(result), walk, 'value');
    if (schema) {
      walk.payloads.push(schema);
    }
  }
}

function jsonlObjectSchema(type: Type, walk: JsonlWalk): SchemaObject {
  const toSchema = (propType: Type) =>
    jsonlDataSchema(unionMembers(propType), walk, 'property') ?? {};
  const schema = convertProperties(type, walk.ctx, toSchema);
  const indexType = type.getStringIndexType();
  schema.additionalProperties = indexType ? toSchema(indexType) : false;
  return schema;
}

function jsonlDataSchema(
  members: readonly Type[],
  walk: JsonlWalk,
  position: 'value' | 'property',
): SchemaObject | null {
  const { ctx } = walk;
  const schemas: SchemaObject[] = [];
  const plain: Type[] = [];
  for (const member of members) {
    if (isAsyncType(member)) {
      schemas.push(JSONL_PLACEHOLDER);
      queueJsonlResults(member, walk);
    } else if (position === 'value' && isJsonlObjectType(member, ctx.checker)) {
      schemas.push(jsonlObjectSchema(member, walk));
    } else if (
      !hasFlag(member, TypeFlags.Undefined | TypeFlags.Void | TypeFlags.Never)
    ) {
      plain.push(member);
    }
  }
  if (plain.length > 0) {
    schemas.push(convertUnionType(plain, ctx, 0));
  }

  const [schema, ...rest] = dedupeSchemas(schemas, ctx.schemas);
  if (!schema) {
    return null;
  }
  return rest.length > 0 ? { anyOf: [schema, ...rest] } : schema;
}

function jsonlPayloadSchemas(
  outputType: Type,
  ctx: SchemaCtx,
): SchemaObject[] | null {
  const { checker } = ctx;
  const members = awaitedMembers(outputType, checker);
  if (
    !members.some(
      (member) => isAsyncType(member) || isJsonlObjectType(member, checker),
    )
  ) {
    return null;
  }
  const walk: JsonlWalk = { ctx, seen: new Set(), payloads: [] };
  const schema = jsonlDataSchema(members, walk, 'value');
  return dedupeSchemas(
    schema ? [schema, ...walk.payloads] : walk.payloads,
    ctx.schemas,
  );
}

function extractProcedure(def: ProcedureDef, ctx: WalkCtx): void {
  const { schemaCtx } = ctx;
  const { checker } = schemaCtx;

  const $typesSym = def.defType.getProperty('$types');
  if (!$typesSym) {
    return;
  }
  const $typesType = checker.getTypeOfSymbol($typesSym);

  const inputSym = $typesType.getProperty('input');
  const outputSym = $typesType.getProperty('output');

  const inputType = inputSym ? checker.getTypeOfSymbol(inputSym) : null;
  const outputType = outputSym ? checker.getTypeOfSymbol(outputSym) : null;
  const resolvedInputType =
    inputType && isCollapsedProcedureInputType(inputType)
      ? (recoverProcedureInputType(def, checker) ?? inputType)
      : inputType;

  const inputCtx = ctx.inputSchemaCtx;
  const inputContentType = getInputContentType(resolvedInputType);
  let inputSchema: SchemaObject | null = null;
  if (!resolvedInputType || isVoidLikeInput(resolvedInputType)) {
    // null is fine
  } else if (inputContentType === 'multipart/form-data') {
    inputSchema = { type: 'object' };
  } else if (inputContentType === 'application/octet-stream') {
    inputSchema = { type: 'string', format: 'binary' };
  } else {
    // Pre-register recovered parser output types so recursive edges resolve to a
    // stable component ref instead of collapsing into `{}`.
    const ensureRecoveredInputRegistration = (type: Type): void => {
      if (inputCtx.typeToRef.has(type)) {
        return;
      }

      registerSchemaName(
        type,
        getProcedureInputTypeName(type, def.path),
        inputCtx,
      );
    };

    if (resolvedInputType !== inputType) {
      ensureRecoveredInputRegistration(resolvedInputType);
    }

    const initialSchema = typeToJsonSchema(resolvedInputType, inputCtx);
    if (
      !isNonEmptySchema(initialSchema) &&
      !inputCtx.typeToRef.has(resolvedInputType)
    ) {
      ensureRecoveredInputRegistration(resolvedInputType);
      inputSchema = typeToJsonSchema(resolvedInputType, inputCtx);
    } else {
      inputSchema = initialSchema;
    }
  }

  const jsonlPayloads =
    outputType && def.typeName !== 'subscription'
      ? jsonlPayloadSchemas(outputType, schemaCtx)
      : null;
  let outputSchema: SchemaObject | null = null;
  if (outputType && !jsonlPayloads) {
    outputSchema =
      def.typeName === 'subscription'
        ? subscriptionEventSchema(outputType, schemaCtx)
        : typeToJsonSchema(outputType, schemaCtx);
  }

  // Overlay extracted schema descriptions onto the type-checker-generated schemas.
  const runtimeDescs = ctx.runtimeDescriptions.get(def.path);
  if (runtimeDescs) {
    const resolvedInputSchema = getReferencedSchema(
      inputSchema,
      schemaCtx.schemas,
    );
    const resolvedOutputSchema = getReferencedSchema(
      outputSchema,
      schemaCtx.schemas,
    );

    if (resolvedInputSchema && runtimeDescs.input) {
      applyDescriptions(
        resolvedInputSchema,
        runtimeDescs.input,
        schemaCtx.schemas,
      );
    }
    if (resolvedOutputSchema && runtimeDescs.output) {
      applyDescriptions(
        resolvedOutputSchema,
        runtimeDescs.output,
        schemaCtx.schemas,
      );
    }
  }

  ctx.procedures.push({
    path: def.path,
    type: def.typeName,
    inputSchema,
    inputContentType,
    inputOptional: acceptsUndefined(resolvedInputType, checker),
    outputSchema,
    outputOptional: acceptsUndefined(outputType, checker),
    jsonlPayloadSchemas: jsonlPayloads,
    errorSchema: extractProcedureErrorSchema($typesType, ctx),
    description: def.description,
  });
}

function extractProcedureErrorSchema(
  $typesType: Type,
  ctx: WalkCtx,
): SchemaObject | null {
  const { schemaCtx } = ctx;
  const errorSym = $typesType.getProperty('errorShape');
  if (!errorSym) {
    return null;
  }

  const { checker } = schemaCtx;
  const errorType = checker.getTypeOfSymbol(errorSym);
  if (
    hasFlag(errorType, TypeFlags.Any) ||
    isUnknownLikeType(errorType) ||
    addsNothingToRouterErrorType(errorType, ctx.routerErrorType, checker)
  ) {
    return null;
  }

  const schema = typeToJsonSchema(errorType, schemaCtx);
  return isNonEmptySchema(schema) ? schema : null;
}

function addsNothingToRouterErrorType(
  errorType: Type,
  routerErrorType: Type | null,
  checker: Checker,
): boolean {
  if (!routerErrorType) {
    return false;
  }
  if (errorType === routerErrorType) {
    return true;
  }

  const describe = (type: Type) =>
    checker.typeToString(
      type,
      undefined,
      TypeFormatFlags.NoTruncation | TypeFormatFlags.UseFullyQualifiedType,
    );
  const unionMembers = (type: Type) =>
    type.isUnionType() ? type.getTypes() : [type];

  const routerMembers = unionMembers(routerErrorType);
  const routerDescriptions = new Set(routerMembers.map(describe));
  // `{ ...shape, message: '…' }` prints as an object literal rather than as
  // the shape's name, so fall back to comparing the schemas they generate.
  // Assignability isn't enough: an added optional field passes both ways.
  const isSameType = (a: Type, b: Type) =>
    getShapeKey(a, checker) === getShapeKey(b, checker);

  return unionMembers(errorType).every(
    (member) =>
      routerDescriptions.has(describe(member)) ||
      routerMembers.some((routerMember) => isSameType(member, routerMember)),
  );
}

/**
 * A key for the schema a type generates, with components inlined and
 * descriptions left out, so two types that describe the same payload match.
 */
function getShapeKey(type: Type, checker: Checker): string {
  const scratch: SchemaCtx = {
    checker,
    visited: new Set(),
    schemas: {},
    typeToRef: new Map(),
    direction: 'output',
    pendingUnions: [],
  };
  const inline = (
    schema: SchemaObject | boolean,
    seen: ReadonlySet<string>,
  ): unknown => {
    if (typeof schema === 'boolean') {
      return schema;
    }
    const { $ref, description: _description, ...rest } = schema;
    const name = $ref?.startsWith('#/components/schemas/')
      ? $ref.slice('#/components/schemas/'.length)
      : null;
    const target = name && !seen.has(name) ? scratch.schemas[name] : undefined;
    if (name && target) {
      return inline({ ...target, ...rest }, new Set(seen).add(name));
    }
    // Only schema-valued keywords hold schemas; `properties` maps field names
    // to schemas, so a field may be called `description` or `$ref`.
    const inlineAll = (schemas: (SchemaObject | boolean)[] | undefined) =>
      schemas?.map((item) => inline(item, seen));
    const inlineOne = (item: SchemaObject | boolean | undefined) =>
      item === undefined ? undefined : inline(item, seen);
    return {
      ...rest,
      $ref,
      properties: rest.properties
        ? Object.fromEntries(
            Object.entries(rest.properties).map(([key, item]) => [
              key,
              inline(item, seen),
            ]),
          )
        : undefined,
      items: inlineOne(rest.items),
      additionalProperties: inlineOne(rest.additionalProperties),
      not: inlineOne(rest.not),
      prefixItems: inlineAll(rest.prefixItems),
      oneOf: inlineAll(rest.oneOf),
      anyOf: inlineAll(rest.anyOf),
      allOf: inlineAll(rest.allOf),
      // `required` is a set, so its order says nothing about the shape
      required: rest.required ? [...rest.required].sort() : undefined,
    };
  };
  const schema = typeToJsonSchema(type, scratch);
  resolvePendingUnions(scratch.pendingUnions, scratch.schemas);
  return canonicalize(inline(schema, new Set()));
}

/** Extract the JSDoc comment text from a symbol, if any. */
function getJsDocComment(sym: TsSymbol, checker: Checker): string | undefined {
  const normalize = (filePath: string): string => filePath.replace(/\\/g, '/');

  const declarations = getDeclarations(sym);
  const isExternalNodeModulesDeclaration =
    declarations.length > 0 &&
    declarations.every((declaration) => {
      const sourceFile = declaration.getSourceFile();
      if (!sourceFile.isDeclarationFile) {
        return false;
      }

      const declarationPath = normalize(sourceFile.fileName);
      if (!declarationPath.includes('/node_modules/')) {
        return false;
      }

      try {
        const realPath = normalize(fs.realpathSync.native(sourceFile.fileName));
        // Keep JSDoc for workspace packages linked into node_modules
        // (e.g. monorepos using pnpm/yarn workspaces). The resolved target
        // may sit outside the current cwd, so avoid cwd-based checks here.
        if (!realPath.includes('/node_modules/')) {
          return false;
        }
      } catch {
        // Fall back to treating the declaration as external.
      }

      return true;
    });
  if (isExternalNodeModulesDeclaration) {
    return undefined;
  }

  return sym.getDocumentationComment(checker) || undefined;
}

interface WalkTypeOpts {
  type: Type;
  ctx: WalkCtx;
  currentPath: string;
  description?: string;
  symbol?: TsSymbol;
}

function walkType(opts: WalkTypeOpts): void {
  const { type, ctx, currentPath, description, symbol } = opts;
  if (ctx.seen.has(type)) {
    return;
  }

  const defSym = type.getProperty('_def');

  if (!defSym) {
    // No `_def` — this is a plain RouterRecord or an unrecognised type.
    // Walk its own properties so nested procedures are found.
    if (isObjectType(type)) {
      ctx.seen.add(type);
      walkRecord(type, ctx, currentPath);
      ctx.seen.delete(type);
    }
    return;
  }

  const { checker } = ctx.schemaCtx;
  const defType = checker.getTypeOfSymbol(defSym);

  const procedureTypeName = getProcedureTypeName(defType, checker);
  if (procedureTypeName) {
    extractProcedure(
      {
        defType,
        typeName: procedureTypeName,
        path: currentPath,
        description,
        symbol: symbol ?? type.getSymbol() ?? defSym,
      },
      ctx,
    );
    return;
  }

  // Router? (_def.router === true)
  const routerSym = defType.getProperty('router');
  if (!routerSym) {
    return;
  }

  const isRouter =
    checker.typeToString(checker.getTypeOfSymbol(routerSym)) === 'true';
  if (!isRouter) {
    return;
  }

  const recordSym = defType.getProperty('record');
  if (!recordSym) {
    return;
  }

  ctx.seen.add(type);
  const recordType = checker.getTypeOfSymbol(recordSym);
  walkRecord(recordType, ctx, currentPath);
  ctx.seen.delete(type);
}

function walkRecord(recordType: Type, ctx: WalkCtx, prefix: string): void {
  for (const prop of recordType.getProperties()) {
    const propType = ctx.schemaCtx.checker.getTypeOfSymbol(prop);
    const fullPath = prefix ? `${prefix}.${prop.name}` : prop.name;
    const description = getJsDocComment(prop, ctx.schemaCtx.checker);
    walkType({
      type: propType,
      ctx,
      currentPath: fullPath,
      description,
      symbol: prop,
    });
  }
}

// ---------------------------------------------------------------------------
// TypeScript program helpers
// ---------------------------------------------------------------------------

function findTsconfig(startDir: string): string | null {
  let dir = startDir;
  for (;;) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

function loadCompilerOptions(api: API, startDir: string): RawCompilerOptions {
  const configPath = findTsconfig(startDir);
  if (!configPath) {
    return { skipLibCheck: true, noEmit: true };
  }

  // TypeScript 7 infers `moduleResolution` from `module` itself, so the parsed
  // options can go to the program as they are.
  return { ...api.parseConfigFile(configPath).options, noEmit: true };
}

// ---------------------------------------------------------------------------
// Error shape extraction
// ---------------------------------------------------------------------------

/**
 * Walk `_def._config.$types.errorShape` on the router type and convert
 * it to a JSON Schema.  Returns `null` when the path cannot be resolved
 * (e.g. older tRPC versions or missing type info).
 */
function getRouterErrorType(routerType: Type, checker: Checker): Type | null {
  const walk = (type: Type, keys: string[]): Type | null => {
    const [head, ...rest] = keys;
    if (!head) {
      return type;
    }
    const sym = type.getProperty(head);
    if (!sym) {
      return null;
    }
    return walk(checker.getTypeOfSymbol(sym), rest);
  };

  const errorShapeType = walk(routerType, [
    '_def',
    '_config',
    '$types',
    'errorShape',
  ]);
  if (!errorShapeType || hasFlag(errorShapeType, TypeFlags.Any)) {
    return null;
  }

  return errorShapeType;
}

function extractErrorSchema(
  routerType: Type,
  checker: Checker,
  schemaCtx: SchemaCtx,
): SchemaObject | null {
  const errorShapeType = getRouterErrorType(routerType, checker);
  if (!errorShapeType) {
    return null;
  }

  return typeToJsonSchema(errorShapeType, schemaCtx);
}

// ---------------------------------------------------------------------------
// OpenAPI document builder
// ---------------------------------------------------------------------------

function wrapInErrorEnvelope(errorSchema: SchemaObject): SchemaObject {
  return {
    type: 'object',
    properties: { error: errorSchema },
    required: ['error'],
  };
}

/** Fallback error schema when the router type doesn't expose an error shape. */
const DEFAULT_ERROR_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    message: { type: 'string' },
    code: { type: 'string' },
    data: { type: 'object' },
  },
  required: ['message', 'code'],
};

/**
 * Wrap a procedure's output schema in the tRPC success envelope.
 *
 * tRPC query and mutation responses are serialised as:
 *   `{ result: { data: T } }`
 *
 * When the procedure has no output the envelope is still present but
 * the `data` property is omitted. It is omitted too when the procedure
 * returns `undefined`, so `data` is only required when its type rules
 * that out.
 */
function wrapInSuccessEnvelope(proc: ProcedureInfo): SchemaObject {
  const { outputSchema } = proc;
  const hasOutput = outputSchema !== null && isNonEmptySchema(outputSchema);
  const resultSchema: SchemaObject = {
    type: 'object',
    properties: {
      ...(hasOutput ? { data: outputSchema } : {}),
    },
    ...(hasOutput && !proc.outputOptional ? { required: ['data'] } : {}),
  };
  return {
    type: 'object',
    properties: {
      result: resultSchema,
    },
    required: ['result'],
  };
}

const HTTP_METHOD_BY_PROCEDURE_TYPE: Record<
  ProcedureInfo['type'],
  'get' | 'post'
> = {
  query: 'get',
  mutation: 'post',
  subscription: 'get',
};

const EVENT_STREAM_DESCRIPTION =
  'A stream of server-sent events. Each value the subscription yields is an event without an `event` name, with the value as JSON in `data`. A value sent with `tracked()` also sets the event `id`. tRPC also sends `connected`, `ping`, `restore-id` and `return` events, and a `serialized-error` event whose `data` is the `error` object of the error response.';

const JSONL_STREAM_DESCRIPTION =
  'A stream of JSON lines, as `httpBatchStreamLink` reads it. The first line is an object with the call under `"0"`. Each later line is a chunk `[chunkId, status, value]` that settles a promise or an async iterable an earlier line announced. A value is `[[data], ...references]`, and `[]` in place of `[data]` means `undefined`. A reference `[key, type, chunkId]` says that chunk `chunkId` fills the property `key` of `data`, or `data` itself when `key` is `null`; until then that place holds `0`. Type `0` is a promise: status `0` carries its value and status `1` the error object. Type `1` is an async iterable: status `1` carries a yielded value, status `0` the returned value and ends it, and status `2` carries the error object. The server sends this body with the `content-type` set in `jsonl.contentType`, which is `application/json` unless you change it.';

const JSONL_REFERENCE: SchemaObject = {
  type: 'array',
  prefixItems: [
    { type: ['string', 'integer', 'null'] },
    { enum: [0, 1] },
    { type: 'integer' },
  ],
  items: false,
  minItems: 3,
};

function jsonlValue(data: SchemaObject): SchemaObject {
  return {
    type: 'array',
    prefixItems: [{ type: 'array', items: data, maxItems: 1 }],
    items: JSONL_REFERENCE,
    minItems: 1,
  };
}

function jsonlEnvelope(key: string, value: SchemaObject): SchemaObject {
  return {
    type: 'object',
    properties: { [key]: value },
    required: [key],
    additionalProperties: false,
  };
}

function buildJsonlLineSchema(
  payloads: SchemaObject[],
  errorShape: SchemaObject,
): SchemaObject {
  return {
    oneOf: [
      jsonlEnvelope('0', jsonlValue(JSONL_PLACEHOLDER)),
      {
        type: 'array',
        prefixItems: [
          { type: 'integer' },
          { enum: [0, 1, 2] },
          {
            anyOf: [
              jsonlValue({
                anyOf: [
                  jsonlEnvelope('result', JSONL_PLACEHOLDER),
                  jsonlEnvelope('data', JSONL_PLACEHOLDER),
                  jsonlEnvelope('error', errorShape),
                  ...payloads,
                ],
              }),
              errorShape,
            ],
          },
        ],
        items: false,
        minItems: 3,
      },
    ],
  };
}

const EVENT_STREAM_CONTROL_EVENT: SchemaObject = {
  type: 'object',
  properties: {
    event: {
      enum: ['connected', 'ping', 'restore-id', 'return', 'serialized-error'],
    },
    id: { type: 'string' },
  },
  required: ['event'],
};

function buildEventSchema(value: SchemaObject | null): SchemaObject {
  return {
    oneOf: [
      {
        type: 'object',
        properties: {
          data: {
            type: 'string',
            contentMediaType: 'application/json',
            ...(value && isNonEmptySchema(value)
              ? { contentSchema: value }
              : {}),
          },
          id: { type: 'string' },
        },
        required: ['data'],
        not: { required: ['event'] },
      },
      EVENT_STREAM_CONTROL_EVENT,
    ],
  };
}

function wrapInBatch(schema: SchemaObject, required: boolean): SchemaObject {
  return {
    type: 'object',
    properties: { '0': schema },
    ...(required ? { required: ['0'] } : {}),
    additionalProperties: false,
  };
}

function buildSuccessResponse(
  proc: ProcedureInfo,
  errorShape: SchemaObject,
): ResponseObject {
  if (proc.jsonlPayloadSchemas) {
    return {
      description: JSONL_STREAM_DESCRIPTION,
      content: {
        'application/jsonl': {
          itemSchema: buildJsonlLineSchema(
            proc.jsonlPayloadSchemas,
            errorShape,
          ),
        },
      },
    };
  }
  if (proc.type !== 'subscription') {
    return {
      description: 'Successful response',
      content: {
        'application/json': { schema: wrapInSuccessEnvelope(proc) },
      },
    };
  }

  return {
    description: EVENT_STREAM_DESCRIPTION,
    content: {
      'text/event-stream': { itemSchema: buildEventSchema(proc.outputSchema) },
    },
  };
}

function buildProcedureOperation(
  proc: ProcedureInfo,
  method: 'get' | 'post',
  error: { ref: string; shape: SchemaObject },
): OperationObject {
  const [tag = proc.path] = proc.path.split('.');
  const operation: OperationObject = {
    operationId: proc.path,
    ...(proc.description ? { description: proc.description } : {}),
    tags: [tag],
    responses: {
      '200': buildSuccessResponse(proc, error.shape),
      default: { $ref: error.ref },
    },
  };

  // tRPC clients send no `?input=` and no body when the input is `undefined`
  const inputRequired = !proc.inputOptional;
  const isJsonl = proc.jsonlPayloadSchemas !== null;
  const inputSchema =
    proc.inputSchema && isJsonl
      ? wrapInBatch(proc.inputSchema, inputRequired)
      : proc.inputSchema;

  const parameters: NonNullable<OperationObject['parameters']> = [];
  if (isJsonl) {
    parameters.push({
      name: 'batch',
      in: 'query',
      required: true,
      schema: { type: 'integer', const: 1 },
    });
  }
  if (inputSchema && method === 'get') {
    parameters.push({
      name: 'input',
      in: 'query',
      required: inputRequired,
      // FIXME: OAS 3.1.1 says a parameter MUST use either schema+style OR content, not both.
      // style should be removed here, but hey-api requires it to generate a correct query serializer.
      style: 'deepObject',
      content: { 'application/json': { schema: inputSchema } },
    });
  }
  if (isJsonl) {
    parameters.push({
      name: 'trpc-accept',
      in: 'header',
      required: true,
      schema: { type: 'string', const: 'application/jsonl' },
    });
  }
  if (parameters.length > 0) {
    operation.parameters = parameters;
  }

  if (inputSchema && method === 'post') {
    operation.requestBody = {
      required: inputRequired,
      content: {
        [proc.inputContentType ?? 'application/json']: { schema: inputSchema },
      },
    };
  }

  return operation;
}

function buildErrorResponse(schema: SchemaObject): ResponseObject {
  return {
    description: 'Error response',
    content: {
      'application/json': { schema: wrapInErrorEnvelope(schema) },
    },
  };
}

function buildErrorResponses(
  procedures: ProcedureInfo[],
  routerErrorSchema: SchemaObject,
  schemas: Record<string, SchemaObject>,
): {
  responses: Record<string, ResponseObject>;
  refByProcedurePath: Map<string, string>;
  shapeByRef: Map<string, SchemaObject>;
} {
  const responses: Record<string, ResponseObject> = {
    Error: buildErrorResponse(routerErrorSchema),
  };
  const shapeKey = (schema: SchemaObject) =>
    canonicalize(resolveBareRef(schema, schemas));
  const refByShape = new Map<string, string>([
    [shapeKey(routerErrorSchema), '#/components/responses/Error'],
  ]);
  const refByProcedurePath = new Map<string, string>();
  const shapeByRef = new Map<string, SchemaObject>([
    ['#/components/responses/Error', routerErrorSchema],
  ]);

  for (const proc of procedures) {
    if (!proc.errorSchema) {
      continue;
    }

    const key = shapeKey(proc.errorSchema);
    let ref = refByShape.get(key);
    if (!ref) {
      // A shape that already is a component needs no second name for it.
      const name = `${pascalCasePath(proc.path) || 'Procedure'}Error`;
      const shape = isBareRef(proc.errorSchema)
        ? proc.errorSchema
        : registerSchema(`${name}Shape`, proc.errorSchema, schemas);
      const responseName = ensureUniqueName(name, responses);
      responses[responseName] = buildErrorResponse(shape);
      ref = `#/components/responses/${responseName}`;
      refByShape.set(key, ref);
      shapeByRef.set(ref, shape);
    }
    refByProcedurePath.set(proc.path, ref);
  }

  return { responses, refByProcedurePath, shapeByRef };
}

function registerSchema(
  name: string,
  schema: SchemaObject,
  schemas: Record<string, SchemaObject>,
): SchemaObject {
  const refName = ensureUniqueName(name, schemas);
  schemas[refName] = schema;
  return { $ref: `#/components/schemas/${refName}` };
}

function buildOpenAPIDocument(
  procedures: ProcedureInfo[],
  options: GenerateOptions & { pathSeparator: TRPCPathSeparator },
  meta: RouterMeta = { errorSchema: null },
): Document {
  const paths: PathsObject = {};
  const schemas = meta.schemas ?? {};
  const routerErrorSchema = meta.errorSchema ?? DEFAULT_ERROR_SCHEMA;
  const callable = procedures.filter(
    (proc) => !(proc.jsonlPayloadSchemas && proc.inputContentType),
  );
  const {
    responses: errorResponses,
    refByProcedurePath,
    shapeByRef,
  } = buildErrorResponses(callable, routerErrorSchema, schemas);

  for (const proc of callable) {
    const opPath = `/${proc.path.split('.').join(options.pathSeparator)}`;
    const method = HTTP_METHOD_BY_PROCEDURE_TYPE[proc.type];
    const errorRef =
      refByProcedurePath.get(proc.path) ?? '#/components/responses/Error';

    const pathItem: PathItemObject = paths[opPath] ?? {};
    paths[opPath] = pathItem;
    pathItem[method] = buildProcedureOperation(proc, method, {
      ref: errorRef,
      shape: shapeByRef.get(errorRef) ?? routerErrorSchema,
    }) as PathItemObject[typeof method];
  }

  const hasNamedSchemas = Object.keys(schemas).length > 0;

  return {
    openapi: '3.2.0',
    jsonSchemaDialect: 'https://spec.openapis.org/oas/3.2/dialect/2025-09-17',
    info: {
      title: options.title ?? 'tRPC API',
      version: options.version ?? '0.0.0',
    },
    ...(options.servers?.length ? { servers: options.servers } : {}),
    paths,
    components: {
      ...(hasNamedSchemas ? { schemas } : {}),
      responses: errorResponses,
    },
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Reads your router file with the TypeScript compiler and returns an OpenAPI
 * 3.2 document for its queries, mutations and subscriptions. A subscription is
 * a `GET` operation that responds with Server-Sent Events.
 *
 * @param routerFilePath - Path to the file that exports your router type.
 * @param options - Export name, title, version and servers.
 *
 * @example
 * ```ts
 * const doc = await generateOpenAPIDocument('./src/server/router.ts', {
 *   title: 'My API',
 * });
 * ```
 *
 * @see https://trpc.io/docs/openapi#programmatic
 */
export async function generateOpenAPIDocument(
  routerFilePath: string,
  options: GenerateOptions = {},
): Promise<Document> {
  const resolvedPath = path.resolve(routerFilePath);
  const exportName = options.exportName ?? 'AppRouter';

  using api = new API({ cwd: path.dirname(resolvedPath) });
  const compilerOptions = loadCompilerOptions(api, path.dirname(resolvedPath));
  const program = api.createProgram([resolvedPath], compilerOptions);
  const { checker } = program.getProject();
  const sourceFile = program.getSourceFile(resolvedPath);

  if (!sourceFile) {
    throw new Error(`Could not load TypeScript file: ${resolvedPath}`);
  }

  const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
  if (!moduleSymbol) {
    throw new Error(`No module exports found in: ${resolvedPath}`);
  }

  const tsExports = checker.getExportsOfModule(moduleSymbol);
  const routerSymbol = tsExports.find((sym) => sym.name === exportName);

  if (!routerSymbol) {
    const available = tsExports.map((e) => e.name).join(', ');
    throw new Error(
      `No export named '${exportName}' found in: ${resolvedPath}\n` +
        `Available exports: ${available || '(none)'}`,
    );
  }

  // Prefer the value declaration for value exports; fall back to the declared
  // type for `export type AppRouter = …` aliases.
  let routerType: Type;
  const valueDeclaration = routerSymbol.valueDeclaration?.resolve();
  if (valueDeclaration) {
    routerType = checker.getTypeOfSymbolAtLocation(
      routerSymbol,
      valueDeclaration,
    );
  } else {
    routerType = checker.getDeclaredTypeOfSymbol(routerSymbol);
  }

  const schemaCtx: SchemaCtx = {
    checker,
    visited: new Set(),
    schemas: {},
    typeToRef: new Map(),
    direction: 'output',
    pendingUnions: [],
  };

  // Try to dynamically import the router to extract schema descriptions
  const runtimeDescriptions = new Map<string, RuntimeDescriptions>();
  const router = await tryImportRouter(resolvedPath, exportName);
  if (router) {
    collectRuntimeDescriptions(router, '', runtimeDescriptions);
  }

  const walkCtx: WalkCtx = {
    procedures: [],
    seen: new Set(),
    schemaCtx,
    inputSchemaCtx: {
      ...schemaCtx,
      direction: 'input',
      typeToRef: createInputTypeToRef(schemaCtx.typeToRef, checker),
    },
    runtimeDescriptions,
    routerErrorType: getRouterErrorType(routerType, checker),
  };
  walkType({ type: routerType, ctx: walkCtx, currentPath: '' });

  const errorSchema = extractErrorSchema(routerType, checker, schemaCtx);
  resolvePendingUnions(schemaCtx.pendingUnions, schemaCtx.schemas);
  const pathSeparator =
    options.pathSeparator ?? router?._def._config.pathSeparator ?? '.';
  return buildOpenAPIDocument(
    walkCtx.procedures,
    {
      ...options,
      pathSeparator,
    },
    {
      errorSchema,
      schemas: schemaCtx.schemas,
    },
  );
}
