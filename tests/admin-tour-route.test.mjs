import { test } from 'node:test';
import { assert, createAccount, request, setup } from './helpers.mjs';
import { jsonRequest, routeFixture } from './route-unit-fixture.mjs';
import * as fare from '../lib/fare-policy.ts';
import * as routeDetails from '../lib/route-details.ts';
import * as locations from '../lib/booking-location.ts';

test('admin tourist routes persist ordered stops, are visible only to the assigned driver and recalculate safely', async () => {
  const ctx = await setup();
  try {
    const customer = await createAccount(ctx, 'CUSTOMER');
    const driver = await createAccount(ctx, 'DRIVER');
    const other = await createAccount(ctx, 'DRIVER', 'other');
    const driverId = (await ctx.prisma.driverProfile.findUniqueOrThrow({ where: { userId: driver.id } })).id;
    const vehicle = await ctx.prisma.vehicle.create({ data: { name: ctx.prefix, plate: ctx.prefix, seats: 4 } });
    const start = { latitude: 13.36, longitude: 103.85 };
    const end = { latitude: 13.37, longitude: 103.86 };
    const stops = [
      { address: 'First stop', point: { latitude: 13.365, longitude: 103.855 } },
      { address: 'Second stop', point: { latitude: 13.368, longitude: 103.858 } },
    ];
    let routingFails = false;
    const routingCalls = [];
    class DispatchError extends Error {}
    class TripInputError extends Error {}
    const handler = routeFixture('lib/bookings.ts', {
      '@/lib/prisma': { prisma: ctx.prisma },
      '@/lib/access': { authorize: async () => ({ id: ctx.id }) },
      '@/lib/booking-location': locations,
      '@/lib/fare-policy': fare,
      '@/lib/route-details': routeDetails,
      '@/lib/fare-routing': { roadRoute: async (fromAddress, toAddress, from, to, cambodia, waypoints) => {
        routingCalls.push({ fromAddress, toAddress, from, to, cambodia, waypoints });
        if (routingFails) throw new Error('Routing unavailable');
        return { from, to, waypoints, distanceMeters: 5000, durationSeconds: 600, coordinates: [from, ...waypoints.map(item => item.point), to].map(p => [p.longitude, p.latitude]) };
      } },
      '@/lib/fare-store': {},
      '@/lib/autonomous-trips': { TripInputError, airportEndpoint: () => false },
      '@/lib/push-events': { enqueueBookingPush: async () => {} },
      '@/lib/push-delivery': { schedulePushDelivery: () => {} },
      '@/lib/driver-dispatch': { DispatchError, dispatchTransaction: fn => ctx.prisma.$transaction(fn), assertDispatchSlot: async () => {} },
      '@/lib/dispatch-policy': { inServiceStatuses: [], plannedDispatchEnd: booking => new Date(booking.pickupAt.getTime() + 3600000) },
      '@/lib/guest-meter': {},
      '@/lib/place-search': {},
    });
    const call = async (method, body) => {
      const response = await handler.bookingRequest(jsonRequest('/api/admin/bookings', body, method), 'ADMIN');
      return { status: response.status, data: await response.json() };
    };
    const body = {
      customerId: customer.id, driverId, vehicleId: vehicle.id, passengers: 1,
      fromAddress: 'Exact start', toAddress: 'Exact finish', direction: 'AIRPORT_TO_CITY',
      tripType: 'TOURIST_TOUR', pickupAt: new Date(Date.now() + 86400000).toISOString(),
      priceCents: 5000, routePlan: { fromPoint: start, toPoint: end, waypoints: stops },
    };
    const created = await call('POST', body);
    assert.equal(created.status, 201);
    assert.deepEqual(created.data.booking.routeDetails.waypoints, stops);
    assert.deepEqual(created.data.booking.routeDetails.coordinates, [[103.85, 13.36], [103.855, 13.365], [103.858, 13.368], [103.86, 13.37]]);
    assert.equal(routingCalls[0].cambodia, true);
    const assigned = await request('/api/driver/bookings', 'GET', undefined, driver.cookie);
    assert.deepEqual(assigned.data.bookings.find(item => item.id === created.data.booking.id).routeDetails.waypoints, stops);
    const notAssigned = await request('/api/driver/bookings', 'GET', undefined, other.cookie);
    assert.ok(!notAssigned.data.bookings.some(item => item.id === created.data.booking.id));
    const changed = await call('PATCH', { id: created.data.booking.id, routePlan: { fromPoint: start, toPoint: end, waypoints: stops.slice().reverse() } });
    assert.equal(changed.status, 200);
    assert.deepEqual(changed.data.booking.routeDetails.waypoints, stops.slice().reverse());
    assert.equal((await call('PATCH', { id: created.data.booking.id, toAddress: 'Unconfirmed address' })).status, 409);
    routingFails = true;
    assert.equal((await call('PATCH', { id: created.data.booking.id, routePlan: body.routePlan })).status, 503);
    assert.deepEqual((await ctx.prisma.booking.findUniqueOrThrow({ where: { id: created.data.booking.id } })).routeDetails.waypoints, stops.slice().reverse());
    await ctx.prisma.booking.update({ where: { id: created.data.booking.id }, data: { status: 'TRIP_STARTED' } });
    assert.equal((await call('PATCH', { id: created.data.booking.id, routePlan: body.routePlan })).status, 409);
    assert.equal((await call('POST', { ...body, tripType: 'CITY_TRANSFER' })).status, 400);
  } finally { await ctx.cleanup(); }
});
