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
  type UnionType,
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
  /** `undefined` is a valid input, so a call may leave the input out. */
  inputOptional: boolean;
  outputSchema: SchemaObject | null;
  /** `undefined` is a valid output, so the response may leave `data` out. */
  outputOptional: boolean;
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

function isStandardFunctionInterface(type: Type): boolean {
  const symbol = type.getSymbol();
  const name = symbol?.name;
  if (!symbol || !name || !STANDARD_FUNCTION_INTERFACES.has(name)) {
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
    isStandardFunctionInterface(type)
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
}

type TypeToRef = Pick<Map<Type, string>, 'get' | 'has' | 'set'>;

function createInputTypeToRef(shared: TypeToRef, checker: Checker): TypeToRef {
  const own = new Map<Type, string>();
  const directional = new Map<Type, boolean>();
  const refsFor = (type: Type): TypeToRef => {
    let isDirectional = directional.get(type);
    if (isDirectional === undefined) {
      isDirectional = reachesUndefinedElement(type, checker, new Set());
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
  if (seen.has(type) || isFunctionType(type)) {
    return false;
  }
  seen.add(type);
  const unbranded = unwrapBrand(type);
  if (unbranded !== type) {
    return reachesUndefinedElement(unbranded, checker, seen);
  }
  const reaches = (member: Type) =>
    reachesUndefinedElement(member, checker, seen);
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
  if (!isObjectType(type)) {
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
  let refName = ctx.typeToRef.get(type);
  if (!refName) {
    const name = getTypeName(type) ?? 'RecursiveType';
    refName = ensureUniqueName(name, ctx.schemas);
    ctx.typeToRef.set(type, refName);
    ctx.schemas[refName] = {}; // placeholder — filled by the outer call
  }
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
  type: UnionType,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const members = type.getTypes();

  // Strip undefined / void members (they make the field optional, not typed)
  const defined = members.filter(
    (m) =>
      !hasFlag(m, TypeFlags.Undefined | TypeFlags.Void) && !isFunctionType(m),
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
  if (discriminatorProp) {
    return {
      oneOf: distinctSchemas,
      discriminator: { propertyName: discriminatorProp },
    };
  }

  return { oneOf: distinctSchemas };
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
  return intersectSchemas(schemas);
}

/**
 * The schema for a value that matches every one of `schemas`. When all members
 * are plain inline object schemas (no $ref), merge them into a single object
 * instead of wrapping in allOf.
 */
function intersectSchemas(schemas: SchemaObject[]): SchemaObject {
  if (schemas.every(isInlineObjectSchema)) {
    return mergeObjectSchemas(schemas);
  }
  return toAllOf(schemas);
}

/**
 * `additionalProperties` schemas that come from index signatures with no key
 * regex, such as `Uppercase<string>`. In JSON Schema they look like a `string`
 * signature's, but in TS they don't apply to every key.
 */
const noPatternValues = new WeakSet<SchemaObject>();

function createNoPatternValue(schemas: SchemaObject[]): SchemaObject {
  const value = schemas.length === 1 ? { ...schemas[0] } : { anyOf: schemas };
  noPatternValues.add(value);
  return value;
}

function isNoPatternValue(
  value: SchemaObject['additionalProperties'],
): value is SchemaObject {
  return typeof value === 'object' && noPatternValues.has(value);
}

/**
 * `allOf` applies `additionalProperties` to each member on its own, so the
 * `false` that closes an index-only member, or the value type of a key type
 * with no regex, would reject the keys the other members declare. Drop it
 * there; the key patterns still apply.
 */
function toAllOf(schemas: SchemaObject[]): SchemaObject {
  return {
    allOf: schemas.map((s) => {
      const { additionalProperties, ...open } = s;
      const isClosedIndex =
        additionalProperties === false && s.patternProperties && !s.properties;
      return isClosedIndex || isNoPatternValue(additionalProperties) ? open : s;
    }),
  };
}

/**
 * The `additionalProperties` of two merged members. A TS object type is never
 * exact, so an intersection allows every extra key some member allows: `false`
 * only closes its own member, and a value type for keys with no regex must not
 * replace a `string` signature's, whatever the member order.
 */
function mergeAdditionalProperties(
  a: SchemaObject['additionalProperties'],
  b: SchemaObject['additionalProperties'],
): SchemaObject['additionalProperties'] {
  if (b === undefined || (b === false && a !== undefined)) {
    return a;
  }
  if (isNoPatternValue(a) && isNoPatternValue(b)) {
    return createNoPatternValue([a, b]);
  }
  return a && isNoPatternValue(b) ? a : b;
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
          return toAllOf(schemas);
        }
        seen.add(prop);
      }
    }
  }

  const properties: Record<string, SchemaObject> = {};
  const required: string[] = [];
  const patternProperties: Record<string, SchemaObject> = {};
  let additionalProperties: SchemaObject | boolean | undefined;

  for (const s of schemas) {
    if (s.properties) {
      Object.assign(properties, s.properties);
    }
    // Two members with the same key pattern (`Record<number, A> &
    // Record<number, B>`) give each such key both value types.
    for (const [pattern, value] of Object.entries(s.patternProperties ?? {})) {
      const existing = patternProperties[pattern];
      patternProperties[pattern] =
        existing === undefined ||
        JSON.stringify(existing) === JSON.stringify(value)
          ? value
          : intersectSchemas([existing, value]);
    }
    if (s.required) {
      required.push(...s.required);
    }
    additionalProperties = mergeAdditionalProperties(
      additionalProperties,
      s.additionalProperties,
    );
  }

  const result: SchemaObject = { type: 'object' };
  if (Object.keys(properties).length > 0) {
    result.properties = properties;
  }
  if (required.length > 0) {
    result.required = required;
  }
  if (Object.keys(patternProperties).length > 0) {
    result.patternProperties = patternProperties;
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

/**
 * Every key `String(n)` gives for a number, such as `1`, `-1.5`, `1e+21`,
 * `Infinity` and `NaN`. TS only applies a `number` index signature to a key
 * that survives `String(+key)`, so `01`, `1.50` and `1e+1` stay free for named
 * properties: an exponent starts at `e+21` or `e-7`. A regex can't round, so
 * keys with more digits than a number holds still match. Unanchored, so a
 * template literal can embed it.
 */
const NUMBER_KEY_PATTERN =
  'NaN|0|-?(?:Infinity|0\\.0{0,5}[1-9](?:\\d*[1-9])?|[1-9]\\d{0,20}(?:\\.\\d*[1-9])?|[1-9](?:\\.\\d*[1-9])?e(?:\\+(?:2[1-9]|[3-9]\\d|[1-3]\\d\\d)|-(?:[7-9]|[1-9]\\d\\d?)))';

/**
 * An unanchored regex for the keys of an index signature, or null when there
 * is none, such as for `Uppercase<string>`.
 *
 * Known limit: inside a template literal TS accepts any string `+s` reads as
 * a finite number, so ``Record<`${number}px`, T>`` also takes `.5px`, `1e5px`,
 * `1E+5px`, `01px`, `0x10px`, `+1px` and ` 1px`, and `${bigint}` takes `0x10`. These patterns
 * only match what `${n}` produces, as zod's do, and reject those keys.
 */
function getKeyPattern(keyType: Type): string | null {
  if (hasFlag(keyType, TypeFlags.String)) {
    return '[\\s\\S]*';
  }
  if (hasFlag(keyType, TypeFlags.Number)) {
    return NUMBER_KEY_PATTERN;
  }
  if (hasFlag(keyType, TypeFlags.BigInt)) {
    return '-?\\d+';
  }
  if (!keyType.isTemplateLiteralType()) {
    return null;
  }
  // `texts` has one more entry than the types between them.
  const spans = keyType.getTypes().map(getKeyPattern);
  if (spans.includes(null)) {
    return null;
  }
  return keyType.texts
    .map((text, i) => {
      const literal = text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
      const span = spans[i];
      return span === undefined ? literal : `${literal}(?:${span})`;
    })
    .join('');
}

/**
 * The keywords for the object's index signatures, or null without one. JSON
 * keys are strings, so a `string` signature covers the others. Each `number`
 * or template literal signature becomes its own `patternProperties` entry, so
 * a key is checked against its own value type, and other keys are rejected.
 * A key type with no regex keeps its value type in `additionalProperties`.
 * Symbol keys are never serialised.
 */
function convertIndexSignatures(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): Pick<SchemaObject, 'patternProperties' | 'additionalProperties'> | null {
  const stringIndexType = type.getStringIndexType();
  const infos = type
    .getIndexInfos()
    .filter((info) => !hasFlag(info.keyType, TypeFlags.ESSymbolLike));
  if (infos.length === 0) {
    return null;
  }

  // Visiting `type` lets a recursive value (`{ [id: number]: Tree }`) become a
  // $ref instead of recursing forever.
  ctx.visited.add(type);
  try {
    if (stringIndexType) {
      return {
        additionalProperties: typeToJsonSchema(stringIndexType, ctx, depth + 1),
      };
    }
    const patternProperties: Record<string, SchemaObject> = {};
    const unmatched: SchemaObject[] = [];
    for (const info of infos) {
      const schema = typeToJsonSchema(info.valueType, ctx, depth + 1);
      const pattern = getKeyPattern(info.keyType);
      if (pattern === null) {
        unmatched.push(schema);
      } else {
        patternProperties[`^(?:${pattern})$`] = schema;
      }
    }
    const additionalProperties =
      unmatched.length > 0 ? createNoPatternValue(unmatched) : false;
    return Object.keys(patternProperties).length > 0
      ? { patternProperties, additionalProperties }
      : { additionalProperties };
  } finally {
    ctx.visited.delete(type);
  }
}

function convertPlainObject(
  type: Type,
  ctx: SchemaCtx,
  depth: number,
): SchemaObject {
  const { checker } = ctx;
  const typeProps = type.getProperties();

  // Pure index-signature Record type (no named props)
  const indexSchemas =
    typeProps.length === 0 ? convertIndexSignatures(type, ctx, depth) : null;
  if (indexSchemas) {
    return { type: 'object', ...indexSchemas };
  }

  // Auto-register types with a meaningful TS name BEFORE converting
  // properties, so that circular or shared refs discovered during recursion
  // resolve to a $ref via the `typeToJsonSchema` wrapper.
  let autoRegName: string | null = null;
  const tsName = getTypeName(type);
  const isNamedUnregisteredType =
    tsName !== null && typeProps.length > 0 && !ctx.typeToRef.has(type);
  if (isNamedUnregisteredType) {
    autoRegName = ensureUniqueName(tsName, ctx.schemas);
    ctx.typeToRef.set(type, autoRegName);
    ctx.schemas[autoRegName] = {}; // placeholder for circular ref guard
  }

  ctx.visited.add(type);
  const properties: Record<string, SchemaObject> = {};
  const required: string[] = [];

  for (const prop of typeProps) {
    if (shouldSkipPropertySymbol(prop)) {
      continue;
    }

    const propType = checker.getTypeOfSymbol(prop);
    if (isUnserialisableType(propType)) {
      continue;
    }
    const propSchema = typeToJsonSchema(propType, ctx, depth + 1);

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
      required.push(prop.name);
    }
  }

  ctx.visited.delete(type);

  const result: SchemaObject = { type: 'object' };
  if (Object.keys(properties).length > 0) {
    result.properties = properties;
  }
  if (required.length > 0) {
    result.required = required;
  }
  const namedIndexSchemas =
    typeProps.length > 0 ? convertIndexSignatures(type, ctx, depth) : null;
  if (namedIndexSchemas) {
    Object.assign(result, namedIndexSchemas);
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
    const result = convertUnionType(type, ctx, depth);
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
  typeName: string;
  path: string;
  description?: string;
  symbol: TsSymbol;
}

function shouldIncludeProcedureInOpenAPI(type: ProcedureInfo['type']): boolean {
  return type !== 'subscription';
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
  let inputSchema: SchemaObject | null = null;
  if (!resolvedInputType || isVoidLikeInput(resolvedInputType)) {
    // null is fine
  } else {
    // Pre-register recovered parser output types so recursive edges resolve to a
    // stable component ref instead of collapsing into `{}`.
    const ensureRecoveredInputRegistration = (type: Type): void => {
      if (inputCtx.typeToRef.has(type)) {
        return;
      }

      const refName = ensureUniqueName(
        getProcedureInputTypeName(type, def.path),
        schemaCtx.schemas,
      );
      inputCtx.typeToRef.set(type, refName);
      inputCtx.schemas[refName] = {};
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

  const outputSchema: SchemaObject | null = outputType
    ? typeToJsonSchema(outputType, schemaCtx)
    : null;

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
    type: def.typeName as 'query' | 'mutation' | 'subscription',
    inputSchema,
    inputOptional: acceptsUndefined(resolvedInputType, checker),
    outputSchema,
    outputOptional: acceptsUndefined(outputType, checker),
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
    const inlineValues = (
      schemas: Record<string, SchemaObject | boolean> | undefined,
    ) =>
      schemas
        ? Object.fromEntries(
            Object.entries(schemas).map(([key, item]) => [
              key,
              inline(item, seen),
            ]),
          )
        : undefined;
    return {
      ...rest,
      $ref,
      properties: inlineValues(rest.properties),
      patternProperties: inlineValues(rest.patternProperties),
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
  return canonicalize(inline(typeToJsonSchema(type, scratch), new Set()));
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
    if (!shouldIncludeProcedureInOpenAPI(procedureTypeName)) {
      return;
    }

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
 * tRPC HTTP responses are always serialised as:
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

function buildProcedureOperation(
  proc: ProcedureInfo,
  method: 'get' | 'post',
  errorResponseRef: string,
): OperationObject {
  const [tag = proc.path] = proc.path.split('.');
  const operation: OperationObject = {
    operationId: proc.path,
    ...(proc.description ? { description: proc.description } : {}),
    tags: [tag],
    responses: {
      '200': {
        description: 'Successful response',
        content: {
          'application/json': {
            schema: wrapInSuccessEnvelope(proc),
          },
        },
      },
      default: { $ref: errorResponseRef },
    },
  };

  if (proc.inputSchema === null) {
    return operation;
  }

  // tRPC clients send no `?input=` and no body when the input is `undefined`
  const inputRequired = !proc.inputOptional;

  if (method === 'get') {
    operation.parameters = [
      {
        name: 'input',
        in: 'query',
        required: inputRequired,
        // FIXME: OAS 3.1.1 says a parameter MUST use either schema+style OR content, not both.
        // style should be removed here, but hey-api requires it to generate a correct query serializer.
        style: 'deepObject',
        content: { 'application/json': { schema: proc.inputSchema } },
      },
    ];
  } else {
    operation.requestBody = {
      required: inputRequired,
      content: { 'application/json': { schema: proc.inputSchema } },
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
    }
    refByProcedurePath.set(proc.path, ref);
  }

  return { responses, refByProcedurePath };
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
  const included = procedures.filter((proc) =>
    shouldIncludeProcedureInOpenAPI(proc.type),
  );

  const schemas = meta.schemas ?? {};
  const { responses: errorResponses, refByProcedurePath } = buildErrorResponses(
    included,
    meta.errorSchema ?? DEFAULT_ERROR_SCHEMA,
    schemas,
  );

  for (const proc of included) {
    const opPath = `/${proc.path.split('.').join(options.pathSeparator)}`;
    const method = proc.type === 'query' ? 'get' : 'post';

    const pathItem: PathItemObject = paths[opPath] ?? {};
    paths[opPath] = pathItem;
    pathItem[method] = buildProcedureOperation(
      proc,
      method,
      refByProcedurePath.get(proc.path) ?? '#/components/responses/Error',
    ) as PathItemObject[typeof method];
  }

  const hasNamedSchemas = Object.keys(schemas).length > 0;

  return {
    openapi: '3.1.1',
    jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/base',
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
 * 3.1 document for its queries and mutations.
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
