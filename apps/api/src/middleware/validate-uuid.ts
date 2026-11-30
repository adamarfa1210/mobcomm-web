import type { MiddlewareHandler } from 'hono';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function requireUuidParam(...paramNames: string[]): MiddlewareHandler {
  return async (c, next) => {
    for (const name of paramNames) {
      const val = c.req.param(name);
      if (!val || !isValidUuid(val)) {
        return c.json(
          { error: 'INVALID_ID', message: 'Format ID tidak valid' },
          400
        );
      }
    }
    await next();
  };
}
