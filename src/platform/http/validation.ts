import { Ajv } from 'ajv';
import addFormats from 'ajv-formats';
import type { FastifyInstance } from 'fastify';

export function registerValidation(app: FastifyInstance) {
  const input = new Ajv({ coerceTypes: false, removeAdditional: false, useDefaults: true });
  const query = new Ajv({ coerceTypes: true, removeAdditional: false, useDefaults: true });
  // ajv-formats exposes a CJS callable with a default export under NodeNext.
  addFormats.default(input);
  addFormats.default(query);
  app.setValidatorCompiler(({ schema, httpPart }) =>
    (httpPart === 'querystring' ? query : input).compile(schema),
  );
  // All write routes in this API accept JSON only.
  app.removeContentTypeParser('text/plain');
}
