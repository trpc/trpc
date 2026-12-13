import type { TRPCDataTransformer } from '@trpc/server';
import { EJSON } from 'bson';

export const mongoEjsonTransformer: TRPCDataTransformer = {
  serialize: (value: unknown) => EJSON.serialize(value),
  deserialize: (value: unknown) => EJSON.deserialize(value as Document),
};
