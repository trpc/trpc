export type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

type Present<T> = [NonNullable<T>] extends [never] ? false : true;

type DataShape = { body?: unknown; query?: unknown };

type QueryInput<TQuery> = TQuery extends { input?: unknown }
  ? TQuery['input']
  : never;

type InputOf<TData extends DataShape> =
  Present<TData['body']> extends true
    ? TData['body']
    : Present<TData['query']> extends true
      ? QueryInput<NonNullable<TData['query']>>
      : void;

type DeclaredKeys<T> = keyof {
  [TKey in keyof T as string extends TKey ? never : TKey]: T[TKey];
};

type OutputOf<TResult> =
  'data' extends DeclaredKeys<TResult> ? TResult['data' & keyof TResult] : void;

export type HeyApiProcedure<
  TData extends DataShape,
  TResponses extends { 200: { result: unknown } },
> = {
  input: InputOf<TData>;
  output: OutputOf<TResponses[200]['result']>;
};

export type HeyApiSubscription<
  TData extends DataShape,
  TResponses extends { 200: unknown },
> = {
  input: InputOf<TData>;
  output: TResponses[200];
};
