export function notFoundHandler(req, res) {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, _next) {
  const status = err.status || (err.name === 'ValidationError' ? 400 : err.code === 11000 ? 409 : 500);
  const message =
    err.code === 11000
      ? 'A duplicate record already exists.'
      : status < 500
      ? err.message
      : 'An unexpected server error occurred. Please try again.';

  if (status >= 500) {
    console.error('[DineFlow Server Error]', err.message);
  }

  res.status(status).json({ error: message });
}
