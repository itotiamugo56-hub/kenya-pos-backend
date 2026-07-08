// FILE: src/routes/health.routes.js
const db = require('../config/db');

const APP_VERSION = '0.1.0-milestone1';

async function healthRoutes(fastify) {
  fastify.get('/api/v1/health', async (request, reply) => {
    try {
      await db.query('SELECT 1');
    } catch (err) {
      return reply.status(503).send({
        status: 'degraded',
        version: APP_VERSION,
        server_time: new Date().toISOString(),
      });
    }
    return reply.status(200).send({
      status: 'ok',
      version: APP_VERSION,
      server_time: new Date().toISOString(),
    });
  });
}

module.exports = healthRoutes;
