// FILE: src/controllers/user.controller.js
const { z } = require('zod');
const ApiError = require('../utils/apiError');
const userService = require('../services/user.service');

const uuid = () => z.string().uuid({ message: 'must be a valid UUID' });

const listQuerySchema = z.object({
  branch_id: uuid().optional(),
  role: z.enum(['cashier', 'manager', 'owner', 'stock_clerk']).optional(),
  active: z.enum(['true', 'false']).optional(),
  page: z.string().optional(),
  limit: z.string().optional(),
});

const createUserSchema = z.object({
  branch_id: uuid(),
  name: z.string().min(1).max(120),
  role: z.enum(['cashier', 'manager', 'owner', 'stock_clerk']),
  pin: z.string().min(4).max(6),
});

const updateUserSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    role: z.enum(['cashier', 'manager', 'owner', 'stock_clerk']).optional(),
    active: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, { message: 'At least one field is required' });

const auditLogQuerySchema = z.object({
  from: z.string().datetime({ message: 'must be an ISO 8601 timestamp' }).optional(),
  to: z.string().datetime({ message: 'must be an ISO 8601 timestamp' }).optional(),
  page: z.string().optional(),
});

function parseOrThrow(schema, data) {
  const result = schema.safeParse(data || {});
  if (!result.success) {
    const first = result.error.errors[0];
    throw ApiError.badRequest(
      first ? `${first.path.join('.')}: ${first.message}` : 'Invalid request',
      first ? first.path.join('.') : null,
      'validation_error'
    );
  }
  return result.data;
}

async function list(request, reply) {
  const query = parseOrThrow(listQuerySchema, request.query);
  const data = await userService.listUsers(request.authUser, query);
  return reply.status(200).send(data);
}

async function getById(request, reply) {
  const userId = parseOrThrow(z.object({ id: uuid() }), request.params).id;
  const data = await userService.getUser(request.authUser, userId);
  return reply.status(200).send(data);
}

async function create(request, reply) {
  const body = parseOrThrow(createUserSchema, request.body);
  const data = await userService.createUser(request.authUser, body);
  return reply.status(201).send(data);
}

async function update(request, reply) {
  const userId = parseOrThrow(z.object({ id: uuid() }), request.params).id;
  const body = parseOrThrow(updateUserSchema, request.body);
  const data = await userService.updateUser(request.authUser, userId, body);
  return reply.status(200).send(data);
}

async function remove(request, reply) {
  const userId = parseOrThrow(z.object({ id: uuid() }), request.params).id;
  const data = await userService.deleteUser(request.authUser, userId);
  return reply.status(200).send(data);
}

async function auditLog(request, reply) {
  const userId = parseOrThrow(z.object({ id: uuid() }), request.params).id;
  const query = parseOrThrow(auditLogQuerySchema, request.query);
  const data = await userService.getAuditLog(request.authUser, userId, query);
  return reply.status(200).send(data);
}

module.exports = { list, getById, create, update, remove, auditLog };
