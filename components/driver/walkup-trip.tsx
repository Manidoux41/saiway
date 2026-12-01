"use client";

import { bookingErrorKey } from "@/components/i18n/booking-error";

import { useEffect, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { z } from "zod";
import { HotelSearch } from "@/components/booking/hotel-search";
import { useLanguage } from "@/components/i18n/language-provider";
import { useAuth } from "@/components/auth/auth-provider";
import { coordinateAddress, parseCoordinateAddress, type LocationPoint } from "@/lib/booking-location";
import { reversePlace } from "@/lib/place-search";
import { fareDetailsSchema } from "@/lib/fare-policy";
import { routeDetailsSchema } from "@/lib/route-details";
import { FareSummary } from "@/components/booking/fare-summary";

const RouteMap = dynamic(() => import("@/components/maps/saved-route-map").then((module) => module.SavedRouteMap), { ssr: false });
const previewSchema = z.object({ token: z.string(), priceCents: z.number().nullable(), route: routeDetailsSchema, fareDetails: fareDetailsSchema });
type Preview = z.infer<typeof previewSchema>;

export function WalkupTrip({ onStarted, disabled, location, gpsPhase, retryGps, guest }: {
  onStarted: () => void; disabled: boolean; location: LocationPoint | null; gpsPhase: string; retryGps: () => void;
  guest?: { id: string; fromAddress: string; vehicleId: string | null };
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [open, setOpen] = useState(Boolean(guest));
  const [vehicles, setVehicles] = useState<{ id: string; name: string; plate: string }[]>([]);
  const [vehicleId, setVehicleId] = useState(guest?.vehicleId ?? "");
  const [tripType, setTripType] = useState("");
  const [tourCircuit, setTourCircuit] = useState("SMALL");
  const [tourHours, setTourHours] = useState("8");
  const [waypoints, setWaypoints] = useState<{ id: number; address: string; point?: LocationPoint }[]>([]);
  const nextWaypointId = useRef(0);
  const [from, setFrom] = useState(guest?.fromAddress ?? "");
  const [to, setTo] = useState("");
  const [fromPoint, setFromPoint] = useState<LocationPoint | undefined>(guest ? parseCoordinateAddress(guest.fromAddress) ?? undefined : undefined);
  const [toPoint, setToPoint] = useState<LocationPoint | undefined>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [gpsMessage, setGpsMessage] = useState("");
  const [departureEdited, setDepartureEdited] = useState(false);
  const [preview, setPreview] = useState<{ selection: string; value: Preview } | null>(null);
  const [revision, setRevision] = useState(0);
  const manualDeparture = useRef(false);
  const initialized = useRef(false);
  const selectedWaypoints = waypoints.map(({ address, point }) => ({ address, point }));
  const selection = JSON.stringify({ fromAddress: from, toAddress: to, fromPoint: fromPoint ?? parseCoordinateAddress(from) ?? undefined, toPoint: toPoint ?? parseCoordinateAddress(to) ?? undefined, vehicleId, tripType,
    ...(tripType === "TOURIST_TOUR" ? { tourCircuit, tourHours: Number(tourHours), waypoints: selectedWaypoints } : {}) });
  const ready = Boolean(tripType && from.trim() && to.trim() && vehicleId
    && (fromPoint || parseCoordinateAddress(from)) && (toPoint || parseCoordinateAddress(to))
    && (tripType !== "TOURIST_TOUR" || Number(tourHours) >= 1 && Number(tourHours) <= 48 && waypoints.every((item) => item.address.trim() && item.point)));
  const quote = preview?.selection === selection ? preview.value : null;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch("/api/driver/bookings?walkupOptions=true", { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(t("auto.error"));
      setVehicles(z.object({ vehicles: z.array(z.object({ id: z.string(), name: z.string(), plate: z.string() })) }).parse(await response.json()).vehicles);
    }).catch(() => { if (!controller.signal.aborted) setError(t("auto.error")); });
    return () => controller.abort();
  }, [open, t]);
  useEffect(() => {
    if (guest || !open || !location || initialized.current || manualDeparture.current) return;
    const controller = new AbortController();
    const point = { latitude: location.latitude, longitude: location.longitude };
    async function locate() {
      await Promise.resolve();
      if (controller.signal.aborted || manualDeparture.current) return;
      initialized.current = true;
      setFromPoint(point); setFrom(coordinateAddress(point));
      try {
        const label = await reversePlace(point, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
        if (!controller.signal.aborted && !manualDeparture.current && label) setFrom(label);
      } catch {
        if (!controller.signal.aborted && !manualDeparture.current) setGpsMessage(t("auto.reverseError"));
      }
    }
    void locate();
    return () => controller.abort();
  }, [open, location, t, guest]);
  useEffect(() => {
    if (!open || !ready) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        if (!navigator.onLine) throw new Error(t("auto.offline"));
        const response = await fetch("/api/driver/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]), body: JSON.stringify({ action: "preview", selection: JSON.parse(selection) }) });
        if (!response.ok) {
          const failure = z.object({ error: z.string() }).safeParse(await response.json());
          throw new Error(t(bookingErrorKey(failure.success ? failure.data.error : undefined, "auto.error")));
        }
        const value = previewSchema.parse(await response.json());
        if (!controller.signal.aborted) { setPreview({ selection, value }); setError(""); }
      } catch (failure) { if (!controller.signal.aborted) setError(navigator.onLine && failure instanceof Error ? failure.message : t("auto.offline")); }
    }, 500);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, ready, selection, revision, t]);
  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || disabled || !quote) return;
    const form = new FormData(event.currentTarget);
    setPending(true); setError("");
    try {
      if (!navigator.onLine) throw new Error(t("auto.offline"));
      const email = String(form.get("email") ?? "").trim();
      const response = await fetch("/api/driver/bookings", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quoteToken: quote.token, ...(guest ? { guestBookingId: guest.id } : { ...(email ? { customerEmail: email } : {}), passengerName: String(form.get("passenger") ?? ""), contactPhone: String(form.get("phone") ?? "") }), passengers: Number(form.get("passengers")),
          ...(quote.fareDetails.mode === "OUTSIDE" ? { agreedPriceCents: Math.round(Number(form.get("agreedPrice")) * 100), priceReason: String(form.get("reason") ?? "") } : {}) }),
      });
      if (!response.ok) {
        const failure = z.object({ error: z.string() }).safeParse(await response.json());
        throw new Error(t(bookingErrorKey(failure.success ? failure.data.error : undefined, "auto.error")));
      }
      setOpen(false); setFrom(""); setTo(""); setFromPoint(undefined); setToPoint(undefined); setTripType(""); setWaypoints([]); setGpsMessage(""); setPreview(null); setDepartureEdited(false); initialized.current = false; manualDeparture.current = false; onStarted();
    } catch (failure) { setError(failure instanceof Error ? failure.message : t("auto.error")); } finally { setPending(false); }
  }
  const input = "mt-1 w-full rounded-xl border p-3";
  return <section className="my-4 rounded-2xl border bg-white p-4 sm:p-6">
    <button type="button" disabled={disabled || pending} onClick={() => setOpen(!open)} className="min-h-12 w-full rounded-xl bg-[var(--color-primary)] p-3 text-lg font-bold text-white disabled:opacity-50">{t(guest ? "guest.prepare" : "auto.new")}</button>
    {open && <form onSubmit={start} className="mt-4 space-y-4"><fieldset disabled={pending || disabled} className="space-y-4">
      <p className="text-sm">{t(guest ? "guest.driverHelp" : "auto.review")}</p>
      {!guest && <p className="text-sm">{t("driver.walkupGuest")}</p>}
      <p className="text-sm">{t("driver.traceWarning")}</p>
      <strong>{user?.name}</strong>
      <label className="block text-sm">{t("booking.tripType")}<select value={tripType} onChange={(event) => setTripType(event.target.value)} required className={input}>
        <option value="">—</option>
        <option value="AIRPORT_TRANSFER">{t("fare.airport")}</option><option value="CITY_TRANSFER">{t("fare.city")}</option>
        <option value="TOURIST_TOUR">{t("fare.tour")}</option><option value="PRIVATE_TRANSFER">{t("booking.privateTransfer")}</option><option value="HOTEL_TRANSFER">{t("booking.hotelTransfer")}</option>
      </select></label>
      {tripType === "TOURIST_TOUR" && <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">{t("fare.circuit")}<select value={tourCircuit} onChange={(event) => setTourCircuit(event.target.value)} className={input}><option value="SMALL">{t("fare.small")}</option><option value="GRAND">{t("fare.grand")}</option><option value="REMOTE">{t("fare.remote")}</option></select></label>
        <label className="text-sm">{t("fare.bookedHours")}<input type="number" min="1" max="48" step="0.5" required value={tourHours} onChange={(event) => setTourHours(event.target.value)} className={input} /></label>
      </div>}
      <p className="text-sm">{t("driver.confirmLocations")}</p>
      {!fromPoint && !departureEdited && <p role="status">{t(gpsPhase === "starting" ? "auto.gps" : "auto.gpsHelp")} <button type="button" onClick={retryGps} className="underline">{t("live.retry")}</button></p>}
      {gpsMessage && <p role="status" className="text-sm text-amber-800">{gpsMessage}</p>}
      <label className="block text-sm">{t("booking.vehicle")}<select value={vehicleId} disabled={Boolean(guest)} onChange={(event) => setVehicleId(event.target.value)} required className={input}><option value="">—</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.name} · {vehicle.plate}</option>)}</select></label>
      {guest ? <p className="break-words text-sm">{t("booking.from")}: {from}</p> : <HotelSearch cambodiaOnly requirePoint value={from} onChange={(value) => { manualDeparture.current = true; setDepartureEdited(true); setFrom(value); setFromPoint(parseCoordinateAddress(value) ?? undefined); }} onSelectPoint={setFromPoint} label={t("booking.from")} />}
      {fromPoint && <p className="text-xs text-slate-500">{coordinateAddress(fromPoint)}</p>}
      {tripType === "TOURIST_TOUR" && <div className="space-y-3">
        {waypoints.map((waypoint, index) => <div key={waypoint.id} className="space-y-2">
          <HotelSearch cambodiaOnly requirePoint value={waypoint.address} label={`${t("driver.waypoint")} ${index + 1}`}
            onChange={(value) => setWaypoints((current) => current.map((item) => item.id === waypoint.id ? { ...item, address: value, point: parseCoordinateAddress(value) ?? undefined } : item))}
            onSelectPoint={(point) => setWaypoints((current) => current.map((item) => item.id === waypoint.id ? { ...item, point } : item))} />
          {waypoint.point && <p className="text-xs text-slate-500">{coordinateAddress(waypoint.point)}</p>}
          <button type="button" className="underline" onClick={() => setWaypoints((current) => current.filter((item) => item.id !== waypoint.id))}>{t("driver.removeWaypoint")}</button>
        </div>)}
        <button type="button" disabled={waypoints.length >= 10} className="rounded-xl border p-3 disabled:opacity-40" onClick={() => setWaypoints((current) => [...current, { id: nextWaypointId.current++, address: "" }])}>{t("driver.addWaypoint")}</button>
      </div>}
      <HotelSearch cambodiaOnly requirePoint value={to} onChange={(value) => { setTo(value); setToPoint(parseCoordinateAddress(value) ?? undefined); }} onSelectPoint={setToPoint} label={t("booking.to")} />
      {toPoint && <p className="text-xs text-slate-500">{coordinateAddress(toPoint)}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {!guest && <><label className="text-sm">{t("auto.passenger")}<input name="passenger" maxLength={200} className={input} /></label>
        <label className="text-sm">{t("auto.phone")}<input name="phone" type="tel" maxLength={50} className={input} /></label>
        <label className="text-sm">{t("auto.email")}<input name="email" type="email" className={input} /></label></>}
        <label className="text-sm">{t("booking.passengers")}<input name="passengers" type="number" required min="1" max="50" defaultValue="1" className={input} /></label>
      </div>
      {!quote && ready && !error && <p role="status">{t("driver.routeLoading")}</p>}
      <button type="button" disabled={!ready} className="w-full rounded-xl border p-3 font-semibold" onClick={() => { setPreview(null); setRevision((value) => value + 1); }}>{t("auto.preview")}</button>
      {quote && <div className="space-y-3">
        <RouteMap route={quote.route} />
        <p className="font-semibold">{(quote.route.distanceMeters / 1000).toFixed(2)} km · {Math.ceil(quote.route.durationSeconds / 60)} min</p>
        <p className="text-xl font-bold">{quote.priceCents === null ? t("auto.outside") : `${(quote.priceCents / 100).toFixed(2)} USD`}</p>
        {quote.fareDetails.mode === "OUTSIDE" ? <div className="space-y-3 rounded-xl bg-amber-50 p-4">
          <label className="block">{t("auto.agreed")}<input name="agreedPrice" type="number" required min="0" max="100000" step="0.01" className={input} /></label>
          <label className="block">{t("auto.reason")}<textarea name="reason" required minLength={3} maxLength={2000} className={input} /></label>
        </div> : <FareSummary details={quote.fareDetails} />}
      </div>}
      {guest && <label className="flex items-start gap-3 text-sm"><input type="checkbox" required className="mt-1" />{t("guest.agreement")}</label>}
      <button type="submit" disabled={!quote} className="min-h-14 w-full rounded-xl bg-[var(--color-primary)] p-4 font-bold text-white disabled:opacity-40">{t(pending ? "admin.saving" : "auto.confirm")}</button>
    </fieldset></form>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
  </section>;
}
