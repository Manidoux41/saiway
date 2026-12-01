import { test } from 'node:test';
import { assert, request, setup, createAccount } from './helpers.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('driver shares live GPS only while the trip is under way and only authorised parties can read it', async () => {
  const ctx = await setup();
  try {
    const customer = await createAccount(ctx, 'CUSTOMER');
    const otherCustomer = await createAccount(ctx, 'CUSTOMER', 'other-customer');
    const driver = await createAccount(ctx, 'DRIVER');
    const otherDriver = await createAccount(ctx, 'DRIVER', 'other-driver');
    const driverId = (await ctx.prisma.driverProfile.findUniqueOrThrow({ where: { userId: driver.id } })).id;
    const created = await request('/api/bookings', 'POST', { fromAddress: 'SAI Airport', toAddress: 'Validation live hotel', direction: 'AIRPORT_TO_CITY', tripType: 'PRIVATE_TRANSFER', pickupAt: new Date(Date.now() + 3600000).toISOString(), passengers: 1, paymentMethod: 'DRIVER' }, customer.cookie);
    assert.equal(created.status, 201);
    const id = created.data.booking.id;
    await ctx.prisma.booking.update({ where: { id }, data: { driverId, status: 'DRIVER_ACCEPTED' } });
    const share = (body, cookie) => request(`/api/driver/bookings/${id}/location`, 'PUT', body, cookie);
    const read = (cookie) => request(`/api/bookings/${id}/location`, 'GET', undefined, cookie);
    const point = { latitude: 13.3612, longitude: 103.8601, accuracy: 12, heading: 90 };

    assert.equal((await share(point, driver.cookie)).status, 409, 'no sharing before the driver departs');
    const before = await read(customer.cookie);
    assert.equal(before.status, 200);
    assert.equal(before.data.tracking, false);
    assert.equal(before.data.location, null);

    assert.equal((await request('/api/driver/bookings', 'PATCH', { id, status: 'DRIVER_EN_ROUTE' }, driver.cookie)).status, 200);
    assert.equal((await share({ latitude: 200, longitude: 103.86 }, driver.cookie)).status, 400);
    assert.equal((await share({ ...point, injected: true }, driver.cookie)).status, 400);
    assert.equal((await share(point, customer.cookie)).status, 403);
    assert.equal((await share(point)).status, 403);
    assert.equal((await share(point, otherDriver.cookie)).status, 404);

    const first = await share(point, driver.cookie);
    assert.equal(first.status, 200);
    assert.equal(first.data.accepted, true);
    assert.equal((await share({ ...point, latitude: 13.37 }, driver.cookie)).status, 202, 'bursts are throttled');

    const live = await read(customer.cookie);
    assert.equal(live.status, 200);
    assert.equal(live.data.tracking, true);
    assert.equal(live.data.booking.status, 'DRIVER_EN_ROUTE');
    assert.ok(live.data.booking.driverName.includes(ctx.prefix));
    assert.deepEqual([live.data.location.latitude, live.data.location.longitude, live.data.location.accuracy, live.data.location.heading], [point.latitude, point.longitude, point.accuracy, point.heading]);
    assert.equal((await read()).status, 401);
    assert.equal((await read(otherCustomer.cookie)).status, 404);
    assert.equal((await read(otherDriver.cookie)).status, 404);
    assert.equal((await read(ctx.cookie)).status, 200);
    assert.equal((await read(driver.cookie)).status, 200);

    await sleep(2100);
    const moved = { latitude: 13.3655, longitude: 103.8577, accuracy: null };
    assert.equal((await share(moved, driver.cookie)).status, 200);
    assert.equal(await ctx.prisma.driverLocation.count({ where: { bookingId: id } }), 2, 'movement points are retained for the route history');
    const updated = await read(customer.cookie);
    assert.deepEqual([updated.data.location.latitude, updated.data.location.longitude, updated.data.location.accuracy], [moved.latitude, moved.longitude, null]);

    for (const status of ['DRIVER_ARRIVED', 'TRIP_STARTED']) {
      assert.equal((await request('/api/driver/bookings', 'PATCH', { id, status }, driver.cookie)).status, 200);
      const during = await read(customer.cookie);
      assert.equal(during.data.tracking, true);
      assert.ok(during.data.location);
    }
    assert.equal((await request('/api/driver/bookings', 'PATCH', { id, status: 'TRIP_COMPLETED' }, driver.cookie)).status, 200);
    const after = await read(customer.cookie);
    assert.equal(after.data.tracking, false);
    assert.equal(after.data.location, null);
    assert.equal(await ctx.prisma.driverLocation.count({ where: { bookingId: id } }), 2, 'GPS history is retained after the live customer session ends');
    assert.equal((await share(point, driver.cookie)).status, 409);
  } finally { await ctx.cleanup(); }
});

test('only the assigned driver can read the recorded trip trace during and after a walk-up ride', async () => {
  const ctx = await setup();
  let bookingId;
  try {
    const driver = await createAccount(ctx, 'DRIVER');
    const other = await createAccount(ctx, 'DRIVER', 'other');
    const customer = await createAccount(ctx, 'CUSTOMER');
    const profile = await ctx.prisma.driverProfile.findUniqueOrThrow({ where: { userId: driver.id } });
    const start = new Date(Date.now() - 300000);
    const end = new Date(start.getTime() + 180000);
    const booking = await ctx.prisma.booking.create({ data: {
      reference: `${ctx.prefix}-trace`, originType: 'DRIVER', driverId: profile.id,
      fromAddress: 'Start', toAddress: 'End', direction: 'AIRPORT_TO_CITY', tripType: 'CITY_TRANSFER',
      pickupAt: start, startedAt: start, status: 'TRIP_STARTED', priceCents: 500, passengers: 1,
    } });
    bookingId = booking.id;
    for (const [seconds, latitude, accuracy] of [[-1, 13, 5], [0, 13.1, 5], [10, 13.2, 5], [20, 13.3, 80], [30, 13.4, 5], [100, 13.5, 5], [190, 13.6, 5]]) {
      await ctx.prisma.driverLocation.create({ data: { bookingId, driverId: profile.id, latitude, longitude: 103, accuracy, recordedAt: new Date(start.getTime() + seconds * 1000) } });
    }
    const path = `/api/bookings/${bookingId}/location?trace=trip`;
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, 'GET', undefined, other.cookie)).status, 404);
    assert.equal((await request(path, 'GET', undefined, customer.cookie)).status, 404);
    assert.equal((await request(path, 'GET', undefined, ctx.cookie)).status, 403);
    const during = await request(path, 'GET', undefined, driver.cookie);
    assert.equal(during.status, 200);
    assert.deepEqual(during.data.segments.map((segment) => segment.map((point) => point.latitude)), [[13.1, 13.2], [13.4], [13.5], [13.6]]);
    await ctx.prisma.booking.update({ where: { id: bookingId }, data: { customerId: customer.id } });
    assert.equal((await request(path, 'GET', undefined, customer.cookie)).status, 403, 'the full recorded trace is private to the assigned driver');
    await ctx.prisma.booking.update({ where: { id: bookingId }, data: { status: 'TRIP_COMPLETED', completedAt: end } });
    const result = await request(path, 'GET', undefined, driver.cookie);
    assert.equal(result.status, 200);
    assert.equal(result.data.truncated, false);
    assert.deepEqual(result.data.segments.map((segment) => segment.map((point) => point.latitude)), [[13.1, 13.2], [13.4], [13.5]]);
    const live = await request(`/api/bookings/${bookingId}/location`, 'GET', undefined, driver.cookie);
    assert.equal(live.data.tracking, false);
    assert.deepEqual(live.data.history, []);
  } finally {
    if (bookingId) await ctx.prisma.driverLocation.deleteMany({ where: { bookingId } });
    await ctx.cleanup();
  }
});
