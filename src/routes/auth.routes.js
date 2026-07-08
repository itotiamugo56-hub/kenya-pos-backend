// FILE: src/routes/auth.routes.js
const controller = require('../controllers/auth.controller');
const { requireAuth } = require('../middleware/auth.middleware');

async function authRoutes(fastify) {
  // Public — no token required yet.
  fastify.post('/api/v1/auth/login', controller.login);
  fastify.post('/api/v1/auth/refresh', controller.refresh);
  fastify.post('/api/v1/auth/logout', controller.logout);

  // Device registration happens at install time, before any user has logged
  // in on that machine, so it intentionally does not require a bearer token.
  fastify.post('/api/v1/auth/device/register', controller.registerDevice);

  // Requires a valid access token.
  fastify.get('/api/v1/auth/me', { preHandler: requireAuth }, controller.me);
  fastify.post(
    '/api/v1/auth/pin/change',
    { preHandler: requireAuth },
    controller.changePin
  );
  fastify.post(
    '/api/v1/auth/pin/reset',
    { preHandler: requireAuth },
    controller.resetPin
  );
}

module.exports = authRoutes;
