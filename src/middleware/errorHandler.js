// FILE: src/middleware/errorHandler.js
const ApiError = require('../utils/apiError');
const { ZodError } = require('zod');

function errorHandler(err, request, reply) {
  if (err instanceof ApiError) {
    return reply.status(err.statusCode).send(err.toJSON());
  }

  if (err instanceof ZodError) {
    const first = err.errors[0];
    return reply.status(400).send({
      error: {
        code: 'validation_error',
        message: first ? first.message : 'Invalid request payload',
        field: first ? first.path.join('.') : null,
      },
    });
  }

  // Fastify's own schema validation errors
  if (err.validation) {
    return reply.status(400).send({
      error: {
        code: 'validation_error',
        message: err.message,
        field: err.validation[0] ? err.validation[0].instancePath : null,
      },
    });
  }

  // Postgres unique violation
  if (err.code === '23505') {
    if (err.constraint === 'users_branch_name_unique') {
      return reply.status(400).send({
        error: {
          code: 'duplicate_name',
          message: 'A user with this name already exists in this branch',
          field: 'name',
        },
      });
    }
    return reply.status(409).send({
      error: {
        code: 'conflict',
        message: 'Resource already exists',
        field: null,
      },
    });
  }

  // Postgres foreign key violation
  if (err.code === '23503') {
    return reply.status(400).send({
      error: {
        code: 'invalid_reference',
        message: 'Referenced resource does not exist',
        field: null,
      },
    });
  }

  // Any other framework-level error that already carries a legitimate client-error
  // status code (e.g. malformed JSON body, payload too large, unsupported media
  // type) — surface it directly instead of masking it as a 500.
  if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
    return reply.status(err.statusCode).send({
      error: {
        code: err.code || 'bad_request',
        message: err.message,
        field: null,
      },
    });
  }

  request.log.error(err);
  return reply.status(500).send({
    error: {
      code: 'internal_error',
      message: 'An unexpected error occurred',
      field: null,
    },
  });
}

module.exports = errorHandler;