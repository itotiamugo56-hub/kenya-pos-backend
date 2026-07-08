// FILE: src/controllers/auth.controller.js
const { z } = require('zod');
const ApiError = require('../utils/apiError');
const authService = require('../services/auth.service');

const uuid = () => z.string().uuid({ message: 'must be a valid UUID' });

const loginSchema = z.object({
  branch_id: uuid(),
  user_id: uuid(),
  pin: z.string().min(4).max(6),
  device_id: uuid(),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(1),
});

const logoutSchema = refreshSchema;

const changePinSchema = z.object({
  current_pin: z.string().min(4).max(6),
  new_pin: z.string().min(4).max(6),
});

const resetPinSchema = z.object({
  user_id: uuid(),
});

const registerDeviceSchema = z.object({
  branch_id: uuid(),
  device_name: z.string().min(1).max(120),
  platform: z.enum(['windows', 'mac', 'linux']),
});

function parseOrThrow(schema, body) {
  const result = schema.safeParse(body || {});
  if (!result.success) {
    const first = result.error.errors[0];
    throw ApiError.badRequest(
      first ? `${first.path.join('.')}: ${first.message}` : 'Invalid request body',
      first ? first.path.join('.') : null,
      'validation_error'
    );
  }
  return result.data;
}

async function login(request, reply) {
  const body = parseOrThrow(loginSchema, request.body);
  const data = await authService.login(body);
  return reply.status(200).send(data);
}

async function refresh(request, reply) {
  const body = parseOrThrow(refreshSchema, request.body);
  const data = await authService.refresh(body);
  return reply.status(200).send(data);
}

async function logout(request, reply) {
  const body = parseOrThrow(logoutSchema, request.body);
  const data = await authService.logout(body);
  return reply.status(200).send(data);
}

async function me(request, reply) {
  const data = await authService.me(request.authUser);
  return reply.status(200).send(data);
}

async function changePin(request, reply) {
  const body = parseOrThrow(changePinSchema, request.body);
  const data = await authService.changePin(request.authUser, body);
  return reply.status(200).send(data);
}

async function resetPin(request, reply) {
  const body = parseOrThrow(resetPinSchema, request.body);
  const data = await authService.resetPin(request.authUser, body);
  return reply.status(200).send(data);
}

async function registerDevice(request, reply) {
  const body = parseOrThrow(registerDeviceSchema, request.body);
  const data = await authService.registerDevice(body);
  return reply.status(201).send(data);
}

module.exports = {
  login,
  refresh,
  logout,
  me,
  changePin,
  resetPin,
  registerDevice,
};
