import "server-only";
import type { BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { activeAccount, authorize } from "@/lib/access";
import { enqueueMovementPush } from "@/lib/push-events";
import { schedulePushDelivery } from "@/lib/push-delivery";
import { detectDriverArrival } from "@/lib/driver-arrival";
import { driverPositionSchema } from "@/lib/driver-location-input";

export const trackingStatuses: BookingStatus[] = ["DRIVER_EN_ROUTE", "DRIVER_ARRIVED", "TRIP_STARTED"];
export const customerLocationStatuses: BookingStatus[] = ["DRIVER_ASSIGNED", "DRIVER_ACCEPTED", ...trackingStatuses];
const minIntervalMs = 2_000;
const noStore = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore });
}

export async function shareTripLocation(request: Request, bookingId: string) {
  try {
    const account = await authorize(request, "DRIVER");
    if (!account) return json({ error: "Driver access required" }, 403);
    const booking = await prisma.booking.findFirst({ where: { id: bookingId, driver: { userId: account.id } }, select: { id: true, status: true, driverId: true } });
    if (!booking?.driverId) return json({ error: "Booking not found" }, 404);
    const driverId = booking.driverId;
    if (!trackingStatuses.includes(booking.status)) return json({ error: "Location sharing starts when the driver departs" }, 409);
    const parsed = driverPositionSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: "Invalid coordinates" }, 400);
    const latest = await prisma.driverLocation.findFirst({ where: { bookingId }, orderBy: { recordedAt: "desc" }, select: { recordedAt: true } });
    if (latest && (Date.now() - latest.recordedAt.getTime() < minIntervalMs || parsed.data.capturedAt && parsed.data.capturedAt <= latest.recordedAt)) return json({ accepted: false }, 202);
    const { latitude, longitude, accuracy, heading } = parsed.data;
    const saved = await prisma.$transaction(async (tx) => {
      const location = await tx.driverLocation.create({
        data: { bookingId, driverId, latitude, longitude, accuracy: accuracy ?? null, heading: heading ?? null, recordedAt: parsed.data.capturedAt },
        select: { recordedAt: true },
      });
      await detectDriverArrival(tx, bookingId, driverId, account.id, location.recordedAt);
      await enqueueMovementPush(tx, driverId, location.recordedAt, parsed.data);
      return location;
    });
    schedulePushDelivery();
    return json({ accepted: true, recordedAt: saved.recordedAt });
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "Invalid JSON" }, 400);
    console.error("Trip location update failed", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "Location service unavailable" }, 503);
  }
}

export async function readTripLocation(request: Request, bookingId: string) {
  try {
    const account = await activeAccount(request);
    if (!account) return json({ error: "Sign in required" }, 401);
    const scope = account.role === "ADMIN" ? {} : account.role === "CUSTOMER" ? { customerId: account.id } : { driver: { userId: account.id } };
    const booking = await prisma.booking.findFirst({
      where: { ...scope, id: bookingId },
      select: { id: true, reference: true, status: true, driverId: true, startedAt: true, completedAt: true, fromAddress: true, toAddress: true, pickupAt: true, driver: { select: { user: { select: { name: true } } } }, vehicle: { select: { id: true, name: true, plate: true, iconCategory: true } } },
    });
    if (!booking) return json({ error: "Booking not found" }, 404);
    if (new URL(request.url).searchParams.get("trace") === "trip") {
      if (account.role !== "DRIVER") return json({ error: "Driver access required" }, 403);
      const points = booking.driverId && booking.startedAt
        ? await prisma.driverLocation.findMany({
            where: { bookingId, driverId: booking.driverId, recordedAt: { gte: booking.startedAt, ...(booking.completedAt ? { lte: booking.completedAt } : {}) } },
            orderBy: [{ recordedAt: "asc" }, { id: "asc" }], take: 20001,
            select: { latitude: true, longitude: true, accuracy: true, recordedAt: true },
          })
        : [];
      const segments: { latitude: number; longitude: number }[][] = [];
      let previous: Date | null = null;
      for (const point of points.slice(0, 20000)) {
        if (point.accuracy === null || Number(point.accuracy) > 50) { previous = null; continue; }
        if (!previous || point.recordedAt.getTime() - previous.getTime() > 60000) segments.push([]);
        segments[segments.length - 1].push({ latitude: Number(point.latitude), longitude: Number(point.longitude) });
        previous = point.recordedAt;
      }
      return json({ segments, truncated: points.length > 20000 });
    }
    const points = booking.driverId && customerLocationStatuses.includes(booking.status)
      ? await prisma.driverLocation.findMany({ where: { bookingId, driverId: booking.driverId }, orderBy: { recordedAt: "desc" }, take: 120 })
      : [];
    const point = points[0] ?? (booking.driverId && ["DRIVER_ASSIGNED", "DRIVER_ACCEPTED"].includes(booking.status)
      ? await prisma.driverLocation.findFirst({ where: { driverId: booking.driverId, bookingId: null }, orderBy: { recordedAt: "desc" } })
      : null);
    const tracking = customerLocationStatuses.includes(booking.status) && point !== null;
    return json({
      booking: { id: booking.id, reference: booking.reference, status: booking.status, fromAddress: booking.fromAddress, toAddress: booking.toAddress, pickupAt: booking.pickupAt, driverName: booking.driver?.user.name ?? null, vehicle: booking.vehicle },
      tracking,
      location: point ? { latitude: Number(point.latitude), longitude: Number(point.longitude), accuracy: point.accuracy === null ? null : Number(point.accuracy), heading: point.heading === null ? null : Number(point.heading), recordedAt: point.recordedAt } : null,
      history: points.slice().reverse().map((entry) => ({ latitude: Number(entry.latitude), longitude: Number(entry.longitude), recordedAt: entry.recordedAt })),
    });
  } catch (error) {
    console.error("Trip location read failed", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "Location service unavailable" }, 503);
  }
}
