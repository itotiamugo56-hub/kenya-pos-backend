// FILE: src/routes/user.routes.js
const controller = require('../controllers/user.controller');
const { requireAuth, requireRole } = require('../middleware/auth.middleware');

async function userRoutes(fastify) {
  fastify.get('/api/v1/users', { preHandler: requireAuth }, controller.list);
  fastify.get('/api/v1/users/:id', { preHandler: requireAuth }, controller.getById);

  fastify.post(
    '/api/v1/users',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    controller.create
  );
  fastify.patch(
    '/api/v1/users/:id',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    controller.update
  );
  fastify.delete(
    '/api/v1/users/:id',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    controller.remove
  );

  fastify.get(
    '/api/v1/users/:id/audit-log',
    { preHandler: [requireAuth, requireRole('owner', 'manager')] },
    controller.auditLog
  );
}

module.exports = userRoutes;
