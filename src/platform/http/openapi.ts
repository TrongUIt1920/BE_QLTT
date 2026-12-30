import type { OpenAPIV3 } from 'openapi-types';
import { Problem } from './problem.js';

// TypeBox expresses nullable data as JSON Schema unions. OpenAPI 3.0 uses nullable.
function normalize(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  if (
    'anyOf' in value &&
    Array.isArray(value.anyOf) &&
    value.anyOf.length === 2 &&
    value.anyOf[1]?.type === 'null'
  ) {
    Object.assign(value, value.anyOf[0], { nullable: true });
    Reflect.deleteProperty(value, 'anyOf');
  }
  for (const child of Object.values(value)) normalize(child);
}

export function openApiDocument(source: OpenAPIV3.Document) {
  const spec = structuredClone(source);
  normalize(spec);
  spec.components ??= {};
  spec.components.schemas = {
    ...spec.components.schemas,
    Problem: JSON.parse(JSON.stringify(Problem)),
  };
  for (const path of Object.values(spec.paths)) {
    for (const method of ['get', 'post', 'patch', 'delete'] as const) {
      const op = path?.[method];
      if (!op) continue;
      for (const [code, response] of Object.entries(op.responses)) {
        if (!('content' in response)) continue;
        const problem = response.content?.['application/problem+json'];
        if (problem) problem.schema = { $ref: '#/components/schemas/Problem' };
        if (response.description === 'Default Response')
          response.description =
            code === '204' ? 'Thành công, không có nội dung' : (op.summary ?? 'OK');
      }
    }
  }
  return spec;
}
