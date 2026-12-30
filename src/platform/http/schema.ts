import type { FastifyTypeProvider } from 'fastify';
import { Type, type Static, type TSchema } from '@sinclair/typebox';

// Fastify's documented type-provider interface; no second source of DTO types.
// https://fastify.dev/docs/latest/Reference/Type-Providers/
export interface TypeBoxProvider extends FastifyTypeProvider {
  validator: this['schema'] extends TSchema ? Static<this['schema']> : unknown;
  serializer: this['schema'] extends TSchema ? Static<this['schema']> : unknown;
}
export const object = <T extends Record<string, TSchema>>(properties: T) =>
  Type.Object(properties, { additionalProperties: false });
export const Id = Type.String({ format: 'uuid' });
export const Timestamp = Type.String({ format: 'date-time' });
export const envelope = <T extends TSchema>(schema: T) => object({ data: schema });
