import { AppError } from '../../shared/errors.js';

export function translateDatabaseError(error: unknown): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (code === 'P2002') throw new AppError('CONFLICT', 'A unique value already exists.');
  if (code === 'P2025') throw new AppError('NOT_FOUND', 'Resource not found.');
  if (code === 'P2034')
    throw new AppError('CONFLICT', 'Concurrent operation conflicted. Retry with fresh data.');
  if (['P1001', 'P1002', 'P2024'].includes(String(code)))
    throw new AppError('UNAVAILABLE', 'Database temporarily unavailable.');
  throw error;
}
