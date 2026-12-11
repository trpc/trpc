import superjson from 'superjson';
import { createTRPCHeyApiClientConfig } from '../../src/heyapi';

const mockTransformer = {
  input: {
    serialize: (value: unknown) => ({ json: value, meta: { type: 'mock' } }),
    deserialize: (value: { json: unknown }) => value.json,
  },
  output: {
    serialize: (value: unknown) => ({ json: value, meta: { type: 'mock' } }),
    deserialize: (value: { json: unknown }) => value.json,
  },
};

const simpleTransformer = {
  serialize: (value: unknown) => ({ wrapped: value }),
  deserialize: (value: { wrapped: unknown }) => value.wrapped,
};

const badValues = [
  { label: 'undefined', value: undefined },
  { label: 'null', value: null },
  { label: 'empty string', value: '' },
  { label: 'zero', value: 0 },
];

interface ResultEnvelope {
  result: { data: unknown };
}

describe('createTRPCHeyApiClientConfig', () => {
  describe('without a transformer', () => {
    it('returns only a querySerializer when called without options', () => {
      const config = createTRPCHeyApiClientConfig();

      expect(config.querySerializer).toBeTypeOf('function');
      expect(config.bodySerializer).toBeUndefined();
      expect(config.responseTransformer).toBeUndefined();
    });

    it('returns only a querySerializer when called with empty options', () => {
      const config = createTRPCHeyApiClientConfig({});

      expect(config.querySerializer).toBeTypeOf('function');
      expect(config.bodySerializer).toBeUndefined();
      expect(config.responseTransformer).toBeUndefined();
    });

    it('serializes the input query param as JSON', () => {
      const config = createTRPCHeyApiClientConfig();

      const result = config.querySerializer({ input: { name: 'World' } });

      expect(result).toBe('input=%7B%22name%22%3A%22World%22%7D');
      expect(JSON.parse(new URLSearchParams(result).get('input')!)).toEqual({
        name: 'World',
      });
    });

    it('serializes several query params as JSON', () => {
      const config = createTRPCHeyApiClientConfig();

      const params = new URLSearchParams(
        config.querySerializer({ input: { id: 1 }, other: 'value' }),
      );

      expect(JSON.parse(params.get('input')!)).toEqual({ id: 1 });
      expect(JSON.parse(params.get('other')!)).toBe('value');
    });

    it('serializes undefined, null, empty string and zero query inputs', () => {
      const config = createTRPCHeyApiClientConfig();

      const serialized = Object.fromEntries(
        badValues.map(({ label, value }) => [
          label,
          new URLSearchParams(config.querySerializer({ input: value })).get(
            'input',
          ),
        ]),
      );

      expect(serialized).toEqual({
        undefined: null,
        null: 'null',
        'empty string': '""',
        zero: '0',
      });
    });
  });

  describe('with a combined transformer', () => {
    const config = createTRPCHeyApiClientConfig({
      transformer: mockTransformer,
    });

    it('returns all three hooks for a combined transformer', () => {
      expect(config.querySerializer).toBeTypeOf('function');
      expect(config.bodySerializer).toBeTypeOf('function');
      expect(config.responseTransformer).toBeTypeOf('function');
    });

    it('serializes only the input query param through the transformer', () => {
      const params = new URLSearchParams(
        config.querySerializer({ input: { name: 'World' } }),
      );

      expect(JSON.parse(params.get('input')!)).toEqual({
        json: { name: 'World' },
        meta: { type: 'mock' },
      });
    });

    it('does not transform non-input query params', () => {
      const params = new URLSearchParams(
        config.querySerializer({ other: 'value' }),
      );

      expect(JSON.parse(params.get('other')!)).toBe('value');
    });

    it('serializes the body through the transformer', () => {
      const result = config.bodySerializer!({ name: 'test' });

      expect(JSON.parse(result)).toEqual({
        json: { name: 'test' },
        meta: { type: 'mock' },
      });
    });

    it('deserializes result.data through the transformer', async () => {
      const transformed = (await config.responseTransformer!({
        result: {
          data: { json: { message: 'hello' }, meta: { type: 'mock' } },
        },
      })) as ResultEnvelope;

      expect(transformed.result.data).toEqual({ message: 'hello' });
    });

    it('deserializes result.data when result.type is data', async () => {
      const transformed = (await config.responseTransformer!({
        result: {
          type: 'data',
          data: { json: { message: 'hello' }, meta: { type: 'mock' } },
        },
      })) as ResultEnvelope;

      expect(transformed.result.data).toEqual({ message: 'hello' });
    });

    it('leaves result.data alone when result.type is not data', async () => {
      const transformed = (await config.responseTransformer!({
        result: {
          type: 'stopped',
          data: { json: { message: 'hello' }, meta: { type: 'mock' } },
        },
      })) as ResultEnvelope;

      expect(transformed.result.data).toEqual({
        json: { message: 'hello' },
        meta: { type: 'mock' },
      });
    });

    it('passes through responses without result or error', async () => {
      const transformed = await config.responseTransformer!({
        something: 'else',
      });

      expect(transformed).toEqual({ something: 'else' });
    });

    it('passes null, undefined and strings through the response transformer', async () => {
      expect(await config.responseTransformer!(null)).toBeNull();
      expect(await config.responseTransformer!(undefined)).toBeUndefined();
      expect(await config.responseTransformer!('string')).toBe('string');
    });
  });

  describe('with a simple transformer', () => {
    const config = createTRPCHeyApiClientConfig({
      transformer: simpleTransformer,
    });

    it('wraps a simple transformer into the combined form', () => {
      expect(config.bodySerializer).toBeTypeOf('function');
      expect(config.responseTransformer).toBeTypeOf('function');
    });

    it('serializes the body with a simple transformer', () => {
      expect(JSON.parse(config.bodySerializer!({ test: true }))).toEqual({
        wrapped: { test: true },
      });
    });

    it('deserializes the response with a simple transformer', async () => {
      const transformed = (await config.responseTransformer!({
        result: { data: { wrapped: { message: 'hello' } } },
      })) as ResultEnvelope;

      expect(transformed.result.data).toEqual({ message: 'hello' });
    });
  });

  describe('with superjson and bad values', () => {
    const config = createTRPCHeyApiClientConfig({ transformer: superjson });

    it('serializes undefined, null, empty string and zero query inputs with superjson', () => {
      const serialized = Object.fromEntries(
        badValues.map(({ label, value }) => [
          label,
          new URLSearchParams(config.querySerializer({ input: value })).get(
            'input',
          ),
        ]),
      );

      expect(serialized).toEqual({
        undefined: null,
        null: '{"json":null}',
        'empty string': '{"json":""}',
        zero: '{"json":0}',
      });
    });

    it('serializes undefined, null, empty string and zero bodies with superjson', () => {
      const serialized = Object.fromEntries(
        badValues.map(({ label, value }) => [
          label,
          config.bodySerializer!(value),
        ]),
      );

      expect(serialized).toEqual({
        undefined: '{"json":null,"meta":{"values":["undefined"],"v":1}}',
        null: '{"json":null}',
        'empty string': '{"json":""}',
        zero: '{"json":0}',
      });
    });

    it('passes undefined, null, empty string and zero through the superjson response transformer', async () => {
      for (const { value } of badValues) {
        expect(await config.responseTransformer!(value)).toEqual(value);
      }
    });
  });
});
