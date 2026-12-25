import { isDeepStrictEqual } from 'node:util';
import type { SnapshotSerializer } from 'vitest';
import type { Document, OperationObject, SchemaObject } from '../../src/types';

const DEFAULT_DOCUMENT_FIELDS: Partial<Document> = {
  openapi: '3.1.1',
  jsonSchemaDialect: 'https://spec.openapis.org/oas/3.1/dialect/base',
  info: { title: 'tRPC API', version: '0.0.0' },
};

const SHARED_ERROR_RESPONSE = { $ref: '#/components/responses/Error' };

const EVENT_STREAM_DESCRIPTION =
  'A stream of server-sent events. Each value the subscription yields is an event without an `event` name, with the value as JSON in `data`. A value sent with `tracked()` also sets the event `id`. tRPC also sends `connected`, `ping`, `restore-id` and `return` events, and a `serialized-error` event whose `data` is the `error` object of the error response.';

function jsonContent(schema: unknown) {
  return { content: { 'application/json': { schema } } };
}

type CompactOperation = Record<string, unknown>;

function compactInput(
  method: string,
  operation: OperationObject,
  compact: CompactOperation,
): Partial<OperationObject> {
  const rest: Partial<OperationObject> = { ...operation };
  if (method === 'get' && operation.parameters?.length === 1) {
    const [parameter] = operation.parameters;
    const schema =
      parameter && 'content' in parameter
        ? parameter.content?.['application/json']?.schema
        : undefined;
    const required = parameter && 'required' in parameter && parameter.required;
    const canonical = {
      name: 'input',
      in: 'query',
      required,
      style: 'deepObject',
      ...jsonContent(schema),
    };
    if (schema && isDeepStrictEqual(parameter, canonical)) {
      compact[required ? 'input' : 'input?'] = schema;
      delete rest.parameters;
    }
  }
  if (method === 'post' && operation.requestBody) {
    const body = operation.requestBody;
    const schema =
      'content' in body ? body.content['application/json']?.schema : undefined;
    const required = 'required' in body && body.required;
    if (
      schema &&
      isDeepStrictEqual(body, { required, ...jsonContent(schema) })
    ) {
      compact[required ? 'input' : 'input?'] = schema;
      delete rest.requestBody;
    }
  }
  return rest;
}

function successEnvelope(data: SchemaObject | undefined, required: boolean) {
  return {
    description: 'Successful response',
    ...jsonContent({
      type: 'object',
      properties: {
        result: {
          type: 'object',
          properties: data ? { data } : {},
          ...(data && required ? { required: ['data'] } : {}),
        },
      },
      required: ['result'],
    }),
  };
}

function eventStream(schema: SchemaObject | undefined) {
  const hasSchema = schema !== undefined && Object.keys(schema).length > 0;
  return {
    description: EVENT_STREAM_DESCRIPTION,
    content: { 'text/event-stream': hasSchema ? { schema } : {} },
  };
}

function compactResponses(
  responses: OperationObject['responses'],
  compact: CompactOperation,
): OperationObject['responses'] | undefined {
  const rest = { ...responses };
  const success = rest['200'];
  const result =
    success && 'content' in success
      ? (success.content?.['application/json']?.schema as SchemaObject)
          ?.properties?.['result']
      : undefined;
  const data = result?.properties?.['data'];
  const required = result?.required?.includes('data') ?? false;
  if (isDeepStrictEqual(success, successEnvelope(data, required))) {
    if (data) {
      compact[required ? 'output' : 'output?'] = data;
    }
    delete rest['200'];
  }
  const events =
    success && 'content' in success
      ? (success.content?.['text/event-stream']?.schema as SchemaObject)
      : undefined;
  if (isDeepStrictEqual(success, eventStream(events))) {
    compact['events'] = events ?? {};
    delete rest['200'];
  }
  if (isDeepStrictEqual(rest['default'], SHARED_ERROR_RESPONSE)) {
    delete rest['default'];
  }
  return Object.keys(rest).length > 0 ? rest : undefined;
}

function compactOperation(
  method: string,
  pathKey: string,
  operation: OperationObject,
): CompactOperation {
  const compact: CompactOperation = {};
  if (operation.description !== undefined) {
    compact['description'] = operation.description;
  }
  const rest = compactInput(method, operation, compact);
  delete rest.description;

  const responses = compactResponses(operation.responses, compact);
  delete rest.responses;
  if (responses) {
    compact['responses'] = responses;
  }

  const operationId = operation.operationId ?? '';
  if (pathKey.slice(1).replace(/[^\w$]/g, '.') === operationId) {
    delete rest.operationId;
  }
  if (isDeepStrictEqual(rest.tags, [operationId.split('.')[0]])) {
    delete rest.tags;
  }
  return { ...compact, ...rest };
}

function withoutDefaults<T extends Record<string, unknown>>(
  values: T | undefined,
  defaults: T | undefined,
): T | undefined {
  if (!values) {
    return undefined;
  }
  const kept = Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) => !isDeepStrictEqual(value, defaults?.[key]),
    ),
  );
  return Object.keys(kept).length > 0 ? (kept as T) : undefined;
}

function compactOpenApiDocument(
  doc: Document,
  reference: Document,
): Record<string, unknown> {
  const compact: Record<string, unknown> = {};
  const { paths, components, ...documentFields } = doc;

  for (const [key, value] of Object.entries(documentFields)) {
    if (
      !isDeepStrictEqual(
        value,
        DEFAULT_DOCUMENT_FIELDS[key as keyof typeof DEFAULT_DOCUMENT_FIELDS],
      )
    ) {
      compact[key] = value;
    }
  }

  for (const [pathKey, pathItem] of Object.entries(paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem ?? {})) {
      compact[`${method.toUpperCase()} ${pathKey}`] = compactOperation(
        method,
        pathKey,
        operation as OperationObject,
      );
    }
  }

  const { schemas, responses, ...otherComponents } = components ?? {};
  const keptSchemas = withoutDefaults(schemas, reference.components?.schemas);
  if (keptSchemas) {
    compact['#/components/schemas'] = keptSchemas;
  }
  const keptResponses = withoutDefaults(
    responses,
    reference.components?.responses,
  );
  if (keptResponses) {
    compact['#/components/responses'] = keptResponses;
  }
  if (Object.keys(otherComponents).length > 0) {
    compact['components'] = otherComponents;
  }
  return compact;
}

function isOpenApiDocument(value: unknown): value is Document {
  return (
    typeof value === 'object' &&
    value !== null &&
    'openapi' in value &&
    'paths' in value
  );
}

const LINE_WIDTH = 72;

function formatJson(value: unknown, indentation: string): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  const inner = indentation + '  ';
  const parts = Array.isArray(value)
    ? value.map((item) => formatJson(item, inner))
    : Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(
          ([key, item]) => `${JSON.stringify(key)}: ${formatJson(item, inner)}`,
        );
  const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
  if (parts.length === 0) {
    return open + close;
  }
  const padding = Array.isArray(value) ? '' : ' ';
  const oneLine = `${open}${padding}${parts.join(', ')}${padding}${close}`;
  if (
    !oneLine.includes('\n') &&
    indentation.length + oneLine.length <= LINE_WIDTH
  ) {
    return oneLine;
  }
  return `${open}\n${parts.map((part) => `${inner}${part},`).join('\n')}\n${indentation}${close}`;
}

export function createOpenApiSerializer(
  emptyRouterDoc: Document,
): SnapshotSerializer {
  return {
    test: isOpenApiDocument,
    serialize: (value: Document) =>
      formatJson(compactOpenApiDocument(value, emptyRouterDoc), ''),
  };
}
