import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes, scryptSync } from 'node:crypto';
import nextEnv from '@next/env';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

nextEnv.loadEnvConfig(fileURLToPath(new URL('../', import.meta.url)));
const base = process.env.VALIDATION_URL;
if (!base || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(base).hostname)) {
  throw new Error('Sécurité : VALIDATION_URL locale obligatoire, tests bloqués.');
}

async function request(path, method = 'GET', body, cookie) {
  const response = await fetch(`${base}${path}`, {
    method,
    signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0], setCookie: response.headers.get('set-cookie') };
}

async function setup() {
  const databaseUrl = process.env.PRISMA_DATABASE_URL || process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Base de validation absente.');
  const database = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(database.hostname) || database.pathname !== '/saiway_test') {
    throw new Error('Sécurité : tests bloqués, base locale saiway_test obligatoire.');
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.PRISMA_DATABASE_URL || process.env.DATABASE_URL, connectionTimeoutMillis: 5000, query_timeout: 15000 }) });
  const prefix = `validation-${randomUUID()}`;
  const email = `${prefix}@example.invalid`;
  const password = randomBytes(24).toString('base64url');
  const salt = randomBytes(16).toString('hex');
  const hash = `scrypt$16384$8$1$${salt}$${scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
  let user;
  try {
    user = await prisma.user.create({ data: { name: prefix, email, passwordHash: hash, role: 'ADMIN', administrator: { create: {} } } });
    const login = await request('/api/auth/login', 'POST', { email, password });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.role, 'admin');
    assert.ok(login.cookie);
    return { prisma, prefix, email, password, id: user.id, cookie: login.cookie, cleanup: async () => {
      try {
        const vehicles = await prisma.vehicle.findMany({ where: { plate: { startsWith: prefix } }, select: { id: true } });
        const payments = await prisma.payment.findMany({ where: { booking: { OR: [{ customer: { email: { startsWith: prefix } } }, { driver: { user: { email: { startsWith: prefix } } } }] } }, select: { id: true } });
        const payrolls = await prisma.payroll.findMany({ where: { driver: { user: { email: { startsWith: prefix } } } }, select: { id: true } });
        const expenses = await prisma.vehicleExpense.findMany({ where: { OR: [{ driver: { user: { email: { startsWith: prefix } } } }, { vehicleId: { in: vehicles.map(item => item.id) } }] }, select: { id: true } });
        await prisma.accountingEntry.deleteMany({ where: { OR: [
          { vehicleId: { in: vehicles.map(item => item.id) } },
          { sourceKey: { in: [...payments.map(item => `payment:${item.id}`), ...payrolls.map(item => `payroll:${item.id}`), ...expenses.map(item => `vehicle-expense:${item.id}`)] } },
        ] } });
        await prisma.payroll.deleteMany({ where: { id: { in: payrolls.map(item => item.id) } } });
        await prisma.vehicleExpense.deleteMany({ where: { id: { in: expenses.map(item => item.id) } } });
        await prisma.booking.deleteMany({ where: { OR: [{ customer: { email: { startsWith: prefix } } }, { driver: { user: { email: { startsWith: prefix } } } }] } });
        await prisma.hub.deleteMany({ where: { name: { startsWith: prefix } } });
        await prisma.vehicle.deleteMany({ where: { plate: { startsWith: prefix } } });
        await prisma.pricingRule.deleteMany({ where: { name: { startsWith: prefix } } });
        const tariffs = await prisma.auditLog.findMany({ where: { actorId: user.id, entity: 'TransportTariff' }, select: { entityId: true } });
        await prisma.pricingRule.deleteMany({ where: { id: { in: tariffs.map((item) => item.entityId) } } });
        await prisma.employmentContract.deleteMany({ where: { driver: { user: { email: { startsWith: prefix } } } } });
        await prisma.auditLog.deleteMany({ where: { actor: { email: { startsWith: prefix } } } });
        await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
      }
      finally { await prisma.$disconnect(); }
    } };
  } catch (error) {
    try { if (user) await prisma.user.delete({ where: { id: user.id } }); }
    finally { await prisma.$disconnect(); }
    throw error;
  }
}

async function createAccount(ctx, role, suffix = role.toLowerCase()) {
  const email = `${ctx.prefix}-${suffix}@example.invalid`;
  const created = await request('/api/admin/users', 'POST', { name: `${ctx.prefix}-${suffix}`, email, password: ctx.password, role }, ctx.cookie);
  assert.equal(created.status, 201);
  const login = await request('/api/auth/login', 'POST', { email, password: ctx.password, role });
  assert.equal(login.status, 200);
  return { id: created.data.user.id, email, cookie: login.cookie };
}

export { assert, request, setup, createAccount, base };
