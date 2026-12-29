import { isDeepStrictEqual } from 'node:util';
import type { SnapshotSerializer } from 'vitest';
import type { Document, OperationObject, SchemaObject } from '../../src/types';

const DEFAULT_DOCUMENT_FIELDS: Partial<Document> = {
  openapi: '3.2.0',
  jsonSchemaDialect: 'https://spec.openapis.org/oas/3.2/dialect/2025-09-17',
  info: { title: 'tRPC API', version: '0.0.0' },
};

const SHARED_ERROR_RESPONSE = { $ref: '#/components/responses/Error' };

const EVENT_STREAM_DESCRIPTION =
  'A stream of server-sent events. Each value the subscription yields is an event without an `event` name, with the value as JSON in `data`. A value sent with `tracked()` also sets the event `id`. tRPC also sends `connected`, `ping`, `restore-id` and `return` events, and a `serialized-error` event whose `data` is the `error` object of the error response.';

const JSONL_STREAM_DESCRIPTION =
  'A stream of JSON lines, as `httpBatchStreamLink` reads it. The first line is an object with the call under `"0"`. Each later line is a chunk `[chunkId, status, value]` that settles a promise or an async iterable an earlier line announced. A value is `[[data], ...references]`, and `[]` in place of `[data]` means `undefined`. A reference `[key, type, chunkId]` says that chunk `chunkId` fills the property `key` of `data`, or `data` itself when `key` is `null`; until then that place holds `0`. Type `0` is a promise: status `0` carries its value and status `1` the error object. Type `1` is an async iterable: status `1` carries a yielded value, status `0` the returned value and ends it, and status `2` carries the error object. The server sends this body with the `content-type` set in `jsonl.contentType`, which is `application/json` unless you change it.';

const JSONL_PLACEHOLDER = { const: 0 };

const JSONL_REFERENCE = {
  type: 'array',
  prefixItems: [
    { type: ['string', 'integer', 'null'] },
    { enum: [0, 1] },
    { type: 'integer' },
  ],
  items: false,
  minItems: 3,
};

const BATCH_PARAMETER = {
  name: 'batch',
  in: 'query',
  required: true,
  schema: { type: 'integer', const: 1 },
};

const TRPC_ACCEPT_PARAMETER = {
  name: 'trpc-accept',
  in: 'header',
  required: true,
  schema: { type: 'string', const: 'application/jsonl' },
};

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

function eventStream(value: SchemaObject | undefined) {
  return {
    description: EVENT_STREAM_DESCRIPTION,
    content: {
      'text/event-stream': {
        itemSchema: {
          oneOf: [
            {
              type: 'object',
              properties: {
                data: {
                  type: 'string',
                  contentMediaType: 'application/json',
                  ...(value ? { contentSchema: value } : {}),
                },
                id: { type: 'string' },
              },
              required: ['data'],
              not: { required: ['event'] },
            },
            {
              type: 'object',
              properties: {
                event: {
                  enum: [
                    'connected',
                    'ping',
                    'restore-id',
                    'return',
                    'serialized-error',
                  ],
                },
                id: { type: 'string' },
              },
              required: ['event'],
            },
          ],
        },
      },
    },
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
  const event =
    success && 'content' in success
      ? (success.content?.['text/event-stream']?.itemSchema as SchemaObject)
      : undefined;
  const events = event?.oneOf?.[0]?.properties?.['data']?.contentSchema;
  if (event && isDeepStrictEqual(success, eventStream(events))) {
    compact['events'] = events ?? {};
    delete rest['200'];
  }
  if (isDeepStrictEqual(rest['default'], SHARED_ERROR_RESPONSE)) {
    delete rest['default'];
  }
  return Object.keys(rest).length > 0 ? rest : undefined;
}

function jsonlValue(data: unknown) {
  return {
    type: 'array',
    prefixItems: [{ type: 'array', items: data, maxItems: 1 }],
    items: JSONL_REFERENCE,
    minItems: 1,
  };
}

function jsonlEnvelope(key: string, value: unknown) {
  return {
    type: 'object',
    properties: { [key]: value },
    required: [key],
    additionalProperties: false,
  };
}

function jsonlStream(payloads: SchemaObject[], errorShape: unknown) {
  return {
    description: JSONL_STREAM_DESCRIPTION,
    content: {
      'application/jsonl': {
        itemSchema: {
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
        },
      },
    },
  };
}

function batchOf(schema: SchemaObject, required: boolean) {
  return {
    type: 'object',
    properties: { '0': schema },
    ...(required ? { required: ['0'] } : {}),
    additionalProperties: false,
  };
}

function errorShapeOf(
  doc: Document,
  responses: OperationObject['responses'],
): SchemaObject | undefined {
  const fallback = responses?.['default'];
  const name =
    fallback && '$ref' in fallback ? fallback.$ref.split('/').pop() : undefined;
  const response = name ? doc.components?.responses?.[name] : undefined;
  const envelope =
    response && 'content' in response
      ? (response.content?.['application/json']?.schema as SchemaObject)
      : undefined;
  return envelope?.properties?.['error'];
}

function unbatchStream(
  method: string,
  operation: OperationObject,
  doc: Document,
): { operation: OperationObject; lines?: SchemaObject[] } {
  const success = operation.responses?.['200'];
  const line =
    success && 'content' in success
      ? (success.content?.['application/jsonl']?.itemSchema as SchemaObject)
      : undefined;
  const data = line?.oneOf?.[1]?.prefixItems?.[2]?.anyOf?.[0]?.prefixItems?.[0];
  const payloads = data?.items ? data.items.anyOf?.slice(3) : undefined;
  if (!payloads) {
    return { operation };
  }

  const input =
    method === 'get'
      ? operation.parameters?.find(
          (parameter) => 'name' in parameter && parameter.name === 'input',
        )
      : operation.requestBody;
  const required = !!input && 'required' in input && !!input.required;
  const batch =
    input && 'content' in input
      ? (input.content?.['application/json']?.schema as SchemaObject)
      : undefined;
  const schema = batch?.properties?.['0'];
  const inputContent = schema
    ? { required, ...jsonContent(batchOf(schema, required)) }
    : undefined;
  const plainContent = schema
    ? { required, ...jsonContent(schema) }
    : undefined;
  const query = { name: 'input', in: 'query', style: 'deepObject' };

  const isStandard =
    isDeepStrictEqual(operation.parameters, [
      BATCH_PARAMETER,
      ...(method === 'get' && inputContent
        ? [{ ...query, ...inputContent }]
        : []),
      TRPC_ACCEPT_PARAMETER,
    ]) &&
    isDeepStrictEqual(
      operation.requestBody,
      method === 'get' ? undefined : inputContent,
    ) &&
    isDeepStrictEqual(
      success,
      jsonlStream(payloads, errorShapeOf(doc, operation.responses)),
    );
  if (!isStandard) {
    return { operation };
  }

  const { '200': _success, ...responses } = operation.responses ?? {};
  const { parameters: _parameters, requestBody: _body, ...rest } = operation;
  return {
    lines: payloads,
    operation: {
      ...rest,
      ...(method === 'get' && plainContent
        ? { parameters: [{ ...query, ...plainContent }] }
        : {}),
      ...(method !== 'get' && plainContent
        ? { requestBody: plainContent }
        : {}),
      responses,
    } as OperationObject,
  };
}

function compactOperation(
  method: string,
  pathKey: string,
  { operation, lines }: ReturnType<typeof unbatchStream>,
): CompactOperation {
  const compact: CompactOperation = {};
  if (operation.description !== undefined) {
    compact['description'] = operation.description;
  }
  const rest = compactInput(method, operation, compact);
  delete rest.description;

  const responses = compactResponses(operation.responses, compact);
  if (lines) {
    compact['lines'] = lines;
  }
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
        unbatchStream(method, operation as OperationObject, doc),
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

export function printOpenApiDocument(
  doc: Document,
  emptyRouterDoc: Document,
): string {
  return formatJson(compactOpenApiDocument(doc, emptyRouterDoc), '');
}

export function createOpenApiSerializer(
  emptyRouterDoc: Document,
): SnapshotSerializer {
  return {
    test: isOpenApiDocument,
    serialize: (value: Document) => printOpenApiDocument(value, emptyRouterDoc),
  };
}
