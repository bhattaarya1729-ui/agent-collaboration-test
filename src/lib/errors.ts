import type { NextFunction, Request, Response } from 'express';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message = 'Invalid request.', details?: unknown) =>
  new ApiError(400, 'VALIDATION_ERROR', message, details);
export const forbidden = (message = 'You do not have permission to do this.') =>
  new ApiError(403, 'FORBIDDEN', message);
export const unauthorized = (message = 'Authentication required.') =>
  new ApiError(401, 'UNAUTHORIZED', message);
export const notFound = (message = 'Resource not found.') =>
  new ApiError(404, 'NOT_FOUND', message);
export const conflict = (message = 'Resource already exists.') =>
  new ApiError(409, 'CONFLICT', message);

/** Central error handler: single envelope, no internal details leaked. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details ?? null },
      requestId: req.requestId,
    });
    return;
  }
  // Body-parser / payload errors
  const anyErr = err as { type?: string; status?: number };
  if (anyErr?.type === 'entity.parse.failed' || anyErr?.type === 'entity.too.large') {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Malformed request body.', details: null },
      requestId: req.requestId,
    });
    return;
  }
  console.error(`[${req.requestId}] unhandled error:`, err);
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.', details: null },
    requestId: req.requestId,
  });
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'Resource not found.', details: null },
    requestId: req.requestId,
  });
}
