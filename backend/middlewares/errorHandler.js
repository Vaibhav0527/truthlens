import { logger } from "../utils/logger.js";

export class AppError extends Error {
  constructor(message, statusCode = 500, code = "INTERNAL_ERROR") {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    requestId: req.requestId,
  });
};

export const errorHandler = (err, req, res, _next) => {
  const status = err.statusCode || (err.code === "P2002" ? 409 : 500);
  const message =
    status >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message || "Request failed";

  logger.error("request_failed", {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    status,
    error: err.message,
  });

  if (res.headersSent) return;
  res.status(status).json({
    success: false,
    message,
    code: err.code || "ERROR",
    requestId: req.requestId,
  });
};
