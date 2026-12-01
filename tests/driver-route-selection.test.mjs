import { test } from 'node:test';
import { assert, request, setup, createAccount } from './helpers.mjs';
import { routeFixture } from './route-unit-fixture.mjs';
import * as fare from '../lib/fare-policy.ts';
import * as routeDetails from '../lib/route-details.ts';
import * as locations from '../lib/booking-location.ts';

const start = { latitude: 13.36, longitude: 103.85 };
const stop = { latitude: 13.365, longitude: 103.855 };
const end = { latitude: 13.37, longitude: 103.86 };
const waypoint = { address: 'Tour stop', point: stop };

function autonomous(vehicleId) {
  return routeFixture('lib/autonomous-trips.ts', {
    '@/lib/prisma': { prisma: { vehicle: { findUnique: async ({ where }) => where.id === vehicleId ? { active: true, iconCategory: 'SEDAN' } : null } } },
    '@/lib/fare-store': { activeFarePolicy: async () => ({ policy: fare.defaultFarePolicy, tariffId: null }) },
    '@/lib/fare-routing': { roadRoute: async (_from, _to, from, to, _cambodia, waypoints = []) => ({
      from, to, waypoints, distanceMeters: 5000, durationSeconds: 600,
      coordinates: [from, ...waypoints.map(item => item.point), to].map(p => [p.longitude, p.latitude]),
    }) },
    '@/lib/fare-policy': fare,
    '@/lib/route-details': routeDetails,
    '@/lib/booking-location': locations,
  }, { process, Buffer });
}

test('driver selects authoritative trip type and confirmed points, with ordered tourist stops and existing package pricing', async () => {
  const ctx = await setup();
  try {
    const driver = await createAccount(ctx, 'DRIVER');
    const vehicle = await ctx.prisma.vehicle.create({ data: { name: ctx.prefix, plate: ctx.prefix, seats: 4, iconCategory: 'SEDAN' } });
    const trip = autonomous(vehicle.id);
    const base = { vehicleId: vehicle.id, fromAddress: 'Exact departure', toAddress: 'Exact arrival', fromPoint: start, toPoint: end };
    assert.equal(trip.autonomousSelection.safeParse({ ...base, fromPoint: undefined, tripType: 'CITY_TRANSFER' }).success, false);
    assert.equal(trip.autonomousSelection.safeParse({ ...base, tripType: 'CITY_TRANSFER', waypoints: [waypoint] }).success, false);
    assert.equal(trip.autonomousSelection.safeParse({ ...base, tripType: 'TOURIST_TOUR', tourCircuit: 'SMALL' }).success, false);
    const airport = await trip.previewTrip(trip.autonomousSelection.parse({ ...base, tripType: 'AIRPORT_TRANSFER' }), driver.id);
    assert.equal(airport.fareDetails.mode, 'AIRPORT');
    assert.equal(airport.priceCents, 3000, 'driver choice applies airport package even away from SAI');
    for (const tripType of ['CITY_TRANSFER', 'PRIVATE_TRANSFER', 'HOTEL_TRANSFER']) {
      const quote = await trip.previewTrip(trip.autonomousSelection.parse({ ...base, tripType }), driver.id);
      assert.equal(quote.fareDetails.mode, 'CITY');
      assert.equal(quote.priceCents, 375);
      const outside = await trip.previewTrip(trip.autonomousSelection.parse({ ...base, tripType, toPoint: { latitude: 14, longitude: 104 } }), driver.id);
      assert.equal(outside.fareDetails.mode, 'OUTSIDE');
      assert.equal(outside.priceCents, null);
    }
    const airportDestination = { ...base, toPoint: { latitude: 13.3692, longitude: 104.2231 } };
    for (const tripType of ['PRIVATE_TRANSFER', 'HOTEL_TRANSFER']) {
      const quote = await trip.previewTrip(trip.autonomousSelection.parse({ ...airportDestination, tripType }), driver.id);
      assert.equal(quote.fareDetails.mode, 'AIRPORT');
    }
    const explicitCity = await trip.previewTrip(trip.autonomousSelection.parse({ ...airportDestination, tripType: 'CITY_TRANSFER' }), driver.id);
    assert.equal(explicitCity.fareDetails.mode, 'OUTSIDE');
    const legacy = await trip.previewTrip(trip.autonomousSelection.parse(airportDestination), driver.id);
    assert.equal(legacy.fareDetails.mode, 'AIRPORT');
    const tourSelection = trip.autonomousSelection.parse({ ...base, tripType: 'TOURIST_TOUR', tourCircuit: 'SMALL', tourHours: 9.5, waypoints: [waypoint] });
    const tour = await trip.previewTrip(tourSelection, driver.id);
    assert.equal(tour.fareDetails.mode, 'TOUR');
    assert.equal(tour.fareDetails.extraHours, 2);
    assert.equal(tour.priceCents, 4500);
    assert.equal(tour.route.waypoints[0].address, waypoint.address);
    const created = await request('/api/driver/bookings', 'POST', { quoteToken: tour.token, passengers: 1 }, driver.cookie);
    assert.equal(created.status, 201);
    assert.equal(created.data.booking.customer, null);
    assert.equal(created.data.booking.tripType, 'TOURIST_TOUR');
    assert.equal(created.data.booking.metered, false);
    assert.equal(created.data.booking.fareDetails.circuit, 'SMALL');
    assert.deepEqual(created.data.booking.fromPoint, start);
    assert.deepEqual(created.data.booking.toPoint, end);
    assert.deepEqual(created.data.booking.routeDetails.waypoints, [waypoint]);
    const finished = await request('/api/driver/bookings', 'PATCH', { id: created.data.booking.id, status: 'TRIP_COMPLETED' }, driver.cookie);
    assert.equal(finished.status, 200);
    assert.equal(finished.data.booking.priceCents, 4500);
    await assert.rejects(() => trip.previewTrip(trip.autonomousSelection.parse({ ...base, tripType: 'TOURIST_TOUR', tourCircuit: 'REMOTE', tourHours: 8 }), driver.id), /Remote circuit price/);
  } finally { await ctx.cleanup(); }
});

test('routing sends exact confirmed coordinates and all stops in order without geocoding', async () => {
  let calledUrl;
  const router = routeFixture('lib/fare-routing.ts', {
    '@/lib/booking-location': locations,
    '@/lib/place-search': { searchPlaces: async () => { throw new Error('Unexpected geocoding'); } },
    '@/lib/route-details': routeDetails,
  }, {
    AbortSignal, process,
    fetch: async url => {
      calledUrl = url;
      return Response.json({ code: 'Ok', routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [[103.85, 13.36], [103.855, 13.365], [103.86, 13.37]] } }] });
    },
  });
  const result = await router.roadRoute('From', 'To', start, end, true, [waypoint]);
  assert.match(calledUrl, /103\.85,13\.36;103\.855,13\.365;103\.86,13\.37\?/);
  assert.equal(result.waypoints[0].point.latitude, stop.latitude);
});
