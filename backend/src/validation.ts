import { z } from 'zod';
import { AppError } from './errors.js';

type ValidationCode = 'VALIDATION_ERROR' | 'INVALID_QUERY' | 'INVALID_ID';

const MESSAGES: Record<ValidationCode, string> = {
  VALIDATION_ERROR: 'Request body is invalid.',
  INVALID_QUERY: 'Query parameters are invalid.',
  INVALID_ID: 'id must be a valid UUID.',
};

/**
 * Parses `input` with `schema`, or throws a 400 AppError whose details.fields
 * maps each field path (e.g. "pickup.latitude") to its first error message.
 */
export function parseOrThrow<S extends z.ZodType>(
  schema: S,
  input: unknown,
  code: ValidationCode,
): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new AppError(400, code, MESSAGES[code], { fields: toFieldErrors(result.error) });
}

export function toFieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    // Unknown keys are reported once per key, under the key's own name.
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        fields[[...issue.path, key].map(String).join('.')] ??= `Unrecognized key: ${key}`;
      }
      continue;
    }
    const path = issue.path.map(String).join('.') || '_body';
    fields[path] ??= issue.message;
  }
  return fields;
}

/** Route param `:id`: a UUID, else 400 INVALID_ID. */
export const IdParam = z.uuid({ error: 'id must be a valid UUID' });
