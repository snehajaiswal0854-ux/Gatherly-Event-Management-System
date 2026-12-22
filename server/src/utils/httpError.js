export function httpError(status, message, code, expose = false) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  if (expose) error.expose = true;
  return error;
}
