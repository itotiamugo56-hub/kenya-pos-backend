// FILE: src/app.js
const Fastify = require('fastify');
const errorHandler = require('./middleware/errorHandler');
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const healthRoutes = require('./routes/health.routes');
const ApiError = require('./utils/apiError');

function buildApp() {
  const app = Fastify({
    logger: {
      level: process.env.NODE_ENV === 'test' ? 'silent' : 'info',
    },
  });

  // Many real-world HTTP clients (PowerShell's Invoke-WebRequest, curl, Postman)
  // send `Content-Type: application/json` by default even on bodyless requests
  // like DELETE. Fastify's built-in JSON parser throws FST_ERR_CTP_EMPTY_JSON_BODY
  // in that case, which previously fell through to a 500 in errorHandler.js.
  // Treat an empty body under a JSON content-type as `{}` instead of erroring.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    function (request, body, done) {
      if (body === '' || body === undefined || body === null) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(body));
      } catch (err) {
        err.statusCode = 400;
        done(err, undefined);
      }
    }
  );

  app.setErrorHandler(errorHandler);

  app.setNotFoundHandler((request, reply) => {
    const err = ApiError.notFound('Route not found', 'route_not_found');
    reply.status(err.statusCode).send(err.toJSON());
  });

  app.register(healthRoutes);
  app.register(authRoutes);
  app.register(userRoutes);

  return app;
}

module.exports = buildApp;