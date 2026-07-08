// FILE: src/utils/apiError.js

/**
 * ApiError produces the cross-cutting error body shape required by the spec:
 * { "error": { "code": "string", "message": "string", "field": "string|null" } }
 */
class ApiError extends Error {
  constructor(statusCode, code, message, field = null, extra = {}) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.field = field;
    this.extra = extra; // additional body fields merged into the response (e.g. requires_approval)
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        field: this.field,
      },
      ...this.extra,
    };
  }

  static badRequest(message, field = null, code = 'bad_request') {
    return new ApiError(400, code, message, field);
  }

  static unauthorized(message = 'Unauthorized', code = 'unauthorized') {
    return new ApiError(401, code, message);
  }

  static forbidden(message = 'Forbidden', code = 'forbidden') {
    return new ApiError(403, code, message);
  }

  static notFound(message = 'Not found', code = 'not_found') {
    return new ApiError(404, code, message);
  }

  static conflict(message = 'Conflict', code = 'conflict') {
    return new ApiError(409, code, message);
  }

  static locked(message = 'Account locked', code = 'account_locked') {
    return new ApiError(423, code, message);
  }

  static tooManyRequests(message = 'Too many requests', code = 'rate_limited') {
    return new ApiError(429, code, message);
  }

  static internal(message = 'Internal server error', code = 'internal_error') {
    return new ApiError(500, code, message);
  }
}

module.exports = ApiError;
