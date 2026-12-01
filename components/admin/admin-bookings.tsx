"use client";

import { localizedDate, localizedNumber } from "@/lib/locale-format";
import { useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { z } from "zod";
import { Archive, ArchiveRestore, ArrowRight, CalendarDays, Check, ClipboardCheck, Clock3, Database, Mail, MapPin, Navigation, Pencil, Plus, RefreshCw, Save, Search, Trash2, UserRoundCheck, Users, X } from "lucide-react";
import { courseSchema, type Course } from "@/components/booking/course-dashboard";
import { useBookings } from "@/components/booking/use-bookings";
import { useLanguage } from "@/components/i18n/language-provider";
import { bookingHistoryNote } from "@/components/i18n/booking-history-note";
import { bookingErrorKey } from "@/components/i18n/booking-error";
import type { ManagementData } from "@/lib/admin-client";
import { closedDriverStatuses, driverDay, driverTimeZone, navigationUrl } from "@/lib/driver-dashboard";
import { FareSummary } from "@/components/booking/fare-summary";
import styles from "./admin-dashboard.module.css";
import { useListSort } from "@/components/admin/list-sort";
import { sortDate } from "@/lib/list-sort";
import { enumLabel } from "@/components/i18n/enum-label";
import { ProfessionalBookingDetails } from "@/components/professionals/professional-booking-details";
import { guestFarePending } from "@/lib/fare-policy";
import { HotelSearch } from "@/components/booking/hotel-search";
import { coordinateAddress, parseCoordinateAddress, type LocationPoint } from "@/lib/booking-location";

const TripMap = dynamic(() => import("@/components/driver/trip-map"), { ssr: false, loading: () => <div className="h-80 animate-pulse bg-slate-100" /> });
const SavedRouteMap = dynamic(() => import("@/components/maps/saved-route-map").then((module) => module.SavedRouteMap), { ssr: false });
const ongoing = ["DRIVER_EN_ROUTE", "DRIVER_ARRIVED", "TRIP_STARTED"];
const statusKeys = {
  PENDING_PAYMENT: "dispatch.pending", CONFIRMED: "dispatch.confirmed", DRIVER_ASSIGNMENT_PENDING: "dispatch.toAssign", DRIVER_ASSIGNED: "courses.assigned", DRIVER_ACCEPTED: "courses.accepted", DRIVER_EN_ROUTE: "courses.enRoute", DRIVER_ARRIVED: "courses.arrived", TRIP_STARTED: "courses.started", TRIP_COMPLETED: "courses.completed", CANCELLED: "courses.cancelled", NO_SHOW: "driver.noShow", REFUNDED: "driver.refunded",
} as const;
const views = ["all", "toValidate", "toAssign", "ongoing", "history"] as const;
type View = typeof views[number];

function BookingForm({ course, management, courses, pending, onSave, onClose }: { course: Course | null; management: ManagementData; courses: Course[]; pending: boolean; onSave: (body: Record<string, unknown>) => void; onClose: () => void }) {
  const { t } = useLanguage();
  const [passengers, setPassengers] = useState(course?.passengers ?? 1);
  const [tripType, setTripType] = useState(course?.tripType ?? "AIRPORT_TRANSFER");
  const [from, setFrom] = useState(course?.fromAddress ?? "SAI Airport");
  const [to, setTo] = useState(course?.toAddress ?? "");
  const [fromPoint, setFromPoint] = useState<LocationPoint | undefined>(course?.routeDetails?.from ?? parseCoordinateAddress(course?.fromAddress ?? "") ?? undefined);
  const [toPoint, setToPoint] = useState<LocationPoint | undefined>(course?.routeDetails?.to ?? parseCoordinateAddress(course?.toAddress ?? "") ?? undefined);
  const [waypoints, setWaypoints] = useState<{ id: number; address: string; point?: LocationPoint }[]>(() => (course?.routeDetails?.waypoints ?? []).map((item, id) => ({ ...item, id })));
  const nextWaypointId = useRef(waypoints.length);
  const customers = management.users.filter((user) => user.role === "CUSTOMER" && user.status === "ACTIVE");
  const drivers = management.users.filter((user) => user.driver && user.role === "DRIVER" && (user.status === "ACTIVE" && user.driver.isAvailable || user.driver.id === course?.driverId));
  const vehicles = management.vehicles.filter((vehicle) => vehicle.active || vehicle.id === course?.vehicleId);
  const locked = Boolean(course && ongoing.includes(course.status));
  const guestPending = guestFarePending(course?.pricingStatus);
  const unpaid = !course?.payments?.some((payment) => payment.status === "PAID");
  const pickupValue = course ? new Date(Date.parse(course.pickupAt) + 7 * 3_600_000).toISOString().slice(0, 16) : "";
  const touristEditable = tripType === "TOURIST_TOUR" && !guestPending && !locked;
  const plan = { fromPoint, toPoint, waypoints: waypoints.map(({ address, point }) => ({ address, point })) };
  const originalPlan = course?.tripType === "TOURIST_TOUR" && course.routeDetails
    ? { fromPoint: course.routeDetails.from, toPoint: course.routeDetails.to, waypoints: course.routeDetails.waypoints ?? [] } : null;
  const routeChanged = touristEditable && (!originalPlan || from !== course?.fromAddress || to !== course?.toAddress || JSON.stringify(plan) !== JSON.stringify(originalPlan));
  const routeReady = Boolean(from.trim() && to.trim() && fromPoint && toPoint && waypoints.every((item) => item.address.trim() && item.point));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    const pickup = new Date(`${value("pickupAt")}:00+07:00`);
    if (!Number.isFinite(pickup.getTime())) return;
    onSave({
      ...(course ? { id: course.id } : { customerId: value("customerId"), ...(value("passengerName").trim() ? { passengerName: value("passengerName").trim() } : {}) }),
      fromAddress: from, toAddress: to, pickupAt: guestPending && course ? course.pickupAt : pickup.toISOString(),
      passengers, luggageCount: Number(value("luggageCount")), priceCents: Math.round(Number(value("price")) * 100),
      direction: (guestPending || locked) && course ? course.direction : tripType === "AIRPORT_TRANSFER" ? value("direction") : course?.direction ?? "AIRPORT_TO_CITY", tripType, flightNumber: value("flightNumber"), pickupNotes: value("pickupNotes"), specialNeeds: value("specialNeeds"),
      ...(routeChanged && routeReady ? { routePlan: plan } : {}),
      driverId: locked ? course?.driverId : value("driverId") || null,
      vehicleId: locked ? course?.vehicleId : value("vehicleId") || null,
    });
  }

  return <section className={styles.editor} aria-label={t(course ? "dispatch.edit" : "dispatch.new")}>
    <div className={styles.sectionHeading}><h2>{t(course ? "dispatch.edit" : "dispatch.new")}</h2><button type="button" className={styles.iconButton} onClick={onClose} disabled={pending} title={t("dispatch.close")} aria-label={t("dispatch.close")}><X size={18} /></button></div>
    {!course && !customers.length && <p role="alert" className={styles.warning}>{t("dispatch.noCustomers")}</p>}
    <form onSubmit={submit}><fieldset disabled={pending || !course && !customers.length} className={styles.formGrid}>
      {!course && <label className={styles.wide}>{t("courses.customer")}<select name="customerId" required defaultValue=""><option value="">{t("courses.select")}</option>{customers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}</select></label>}
      {!course && <label>{t("pro.guest")}<input name="passengerName" maxLength={200} /><small>{t("pro.approvalHelp")}</small></label>}
      {guestPending && <p className={styles.wide}>{t("guest.driverHelp")}</p>}
      <label>{t("booking.tripType")}<select name="tripType" disabled={guestPending || locked} value={tripType} onChange={(event) => { setTripType(event.target.value); if (!course && event.target.value === "TOURIST_TOUR" && from === "SAI Airport") { setFrom(""); setFromPoint(undefined); } }}><option value="AIRPORT_TRANSFER">{t("booking.airportTransfer")}</option><option value="CITY_TRANSFER">{t("fare.city")}</option><option value="TOURIST_TOUR">{t("fare.tour")}</option><option value="PRIVATE_TRANSFER">{t("booking.privateTransfer")}</option><option value="HOTEL_TRANSFER">{t("booking.hotelTransfer")}</option></select></label>
      {tripType === "AIRPORT_TRANSFER" && <label>{t("booking.route")}<select name="direction" disabled={guestPending || locked} defaultValue={course?.direction ?? "AIRPORT_TO_CITY"}><option value="AIRPORT_TO_CITY">{t("courses.airportToCity")}</option><option value="CITY_TO_AIRPORT">{t("courses.cityToAirport")}</option></select></label>}
      {touristEditable ? <>
        <p className={styles.wide}>{t("driver.confirmLocations")}</p>
        <HotelSearch cambodiaOnly requirePoint value={from} label={t("courses.from")} onChange={(value) => { setFrom(value); setFromPoint(parseCoordinateAddress(value) ?? undefined); }} onSelectPoint={setFromPoint} />
        {fromPoint && <p className={styles.wide}>{coordinateAddress(fromPoint)}</p>}
        {waypoints.map((waypoint, index) => <div key={waypoint.id} className={styles.wide}>
          <HotelSearch cambodiaOnly requirePoint value={waypoint.address} label={`${t("driver.waypoint")} ${index + 1}`} onChange={(value) => setWaypoints((current) => current.map((item) => item.id === waypoint.id ? { ...item, address: value, point: parseCoordinateAddress(value) ?? undefined } : item))} onSelectPoint={(point) => setWaypoints((current) => current.map((item) => item.id === waypoint.id ? { ...item, point } : item))} />
          {waypoint.point && <p>{coordinateAddress(waypoint.point)}</p>}
          <button type="button" className={styles.secondaryButton} onClick={() => setWaypoints((current) => current.filter((item) => item.id !== waypoint.id))}>{t("driver.removeWaypoint")}</button>
        </div>)}
        <button type="button" className={`${styles.secondaryButton} ${styles.wide}`} disabled={waypoints.length >= 10} onClick={() => { const id = nextWaypointId.current++; setWaypoints((current) => [...current, { id, address: "" }]); }}>{t("driver.addWaypoint")}</button>
        <HotelSearch cambodiaOnly requirePoint value={to} label={t("courses.to")} onChange={(value) => { setTo(value); setToPoint(parseCoordinateAddress(value) ?? undefined); }} onSelectPoint={setToPoint} />
        {toPoint && <p className={styles.wide}>{coordinateAddress(toPoint)}</p>}
      </> : <>
        <label>{t("courses.from")}<input required readOnly={guestPending || locked} maxLength={500} value={from} onChange={(event) => { setFrom(event.target.value); setFromPoint(parseCoordinateAddress(event.target.value) ?? undefined); }} /></label>
        <label>{t("courses.to")}{guestPending ? <p>{t("guest.destination")}</p> : <input required readOnly={locked} maxLength={500} value={to} onChange={(event) => { setTo(event.target.value); setToPoint(parseCoordinateAddress(event.target.value) ?? undefined); }} />}</label>
      </>}
      <label>{t("courses.pickup")}<input name="pickupAt" type="datetime-local" required readOnly={guestPending} defaultValue={pickupValue} /><small>{t("dispatch.dateHelp")}</small></label>
      {guestPending ? <><input type="hidden" name="price" value="0" /><p>{t("guest.price")}</p></> : <label>{t("dispatch.price")} ({course?.currency ?? "USD"})<input name="price" type="number" required readOnly={!unpaid} min="0" max="1000000" step="0.01" defaultValue={(course?.priceCents ?? 3000) / 100} /></label>}
      <label>{t("booking.passengers")}<input name="passengers" type="number" required min="1" max="50" value={passengers} onChange={(event) => setPassengers(Number(event.target.value))} /></label>
      <label>{t("booking.luggageCount")}<input name="luggageCount" type="number" required min="0" max="50" defaultValue={course?.luggageCount ?? 0} /></label>
      <h3 className={styles.wide}>{t("dispatch.assignment")}</h3>
      <label>{t("admin.driver")}<select name="driverId" disabled={locked} defaultValue={course?.driverId ?? ""}><option value="">{t("courses.unassigned")}</option>{drivers.map((user) => <option key={user.id} value={user.driver!.id}>{user.name} · {courses.filter((item) => item.driverId === user.driver!.id && !closedDriverStatuses.includes(item.status)).length} {t("dispatch.assignedTrips")}</option>)}</select></label>
      <label>{t("admin.vehicle")}<select name="vehicleId" disabled={locked} defaultValue={course?.vehicleId ?? ""}><option value="">{t("courses.unassigned")}</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id} disabled={!vehicle.active || vehicle.seats < passengers}>{vehicle.name} · {vehicle.plate} · {vehicle.seats} {t("records.seats")}</option>)}</select></label>
      {locked && <p className={`${styles.warning} ${styles.wide}`}>{t("dispatch.assignmentLocked")}</p>}
      {!drivers.length && <p className={`${styles.warning} ${styles.wide}`}>{t("dispatch.noDrivers")}</p>}
      {!vehicles.some((vehicle) => vehicle.active && vehicle.seats >= passengers) && <p className={`${styles.warning} ${styles.wide}`}>{t("dispatch.noVehicle")}</p>}
      <label>{t("booking.flightNumber")}<input name="flightNumber" maxLength={100} defaultValue={course?.flightNumber ?? ""} /></label>
      <label>{t("booking.specialNeeds")}<input name="specialNeeds" maxLength={2000} defaultValue={course?.specialNeeds ?? ""} /></label>
      <label className={styles.wide}>{t("booking.notes")}<textarea name="pickupNotes" rows={2} maxLength={2000} defaultValue={course?.pickupNotes ?? ""} /></label>
      <div className={`${styles.formActions} ${styles.wide}`}><button type="submit" disabled={routeChanged && !routeReady} className={styles.primaryButton}><Save size={17} />{t(pending ? "admin.saving" : "dispatch.save")}</button><button type="button" className={styles.secondaryButton} onClick={onClose}>{t("booking.back")}</button></div>
    </fieldset></form>
  </section>;
}

export function AdminBookings({ management, disabled }: { management: ManagementData | null; disabled: boolean }) {
  const { t, language } = useLanguage();
  const [pending, setPending] = useState(false);
  const mutationLock = useRef(false);
  const [archived, setArchived] = useState(false);
  const { courses, setCourses, loading, loaded, error, refresh, lastUpdated } = useBookings("/api/admin/bookings", pending, archived);
  const [mutationError, setMutationError] = useState("");
  const [message, setMessage] = useState("");
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [driverId, setDriverId] = useState("");
  const [date, setDate] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [status, setStatus] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [origin, setOrigin] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Course | "new" | null>(null);
  const editSection = useRef<HTMLDivElement>(null);
  const closed = (course: Course) => closedDriverStatuses.includes(course.status);
  const matchesView = (course: Course, value: View) => value === "all" || (value === "history" ? closed(course) : value === "toValidate" ? course.status === "PENDING_PAYMENT" : value === "toAssign" ? !closed(course) && !course.driverId : ongoing.includes(course.status));
  const search = query.trim().toLocaleLowerCase();
  const sorted = useListSort(courses, [
    { key: "date", label: t("courses.pickup"), value: (item) => sortDate(item.pickupAt) },
    { key: "customer", label: t("courses.customer"), value: (item) => item.customer.name },
    { key: "driver", label: t("admin.driver"), value: (item) => item.driver?.user.name },
    { key: "status", label: t("records.status"), value: (item) => enumLabel(item.status, t) },
    { key: "category", label: t("booking.tripType"), value: (item) => enumLabel(item.tripType, t) },
    { key: "amount", label: t("finance.amount"), value: (item) => item.priceCents },
    { key: "reference", label: t("customer.abaReference"), value: (item) => item.reference },
  ], { key: "date", direction: "asc" });
  const visible = sorted.items.filter((course) => matchesView(course, view) && (!driverId || course.driverId === driverId) && (!date || driverDay(course.pickupAt) === date)
    && (!vehicleId || course.vehicleId === vehicleId) && (!status || course.status === status) && (!origin || course.originType === origin)
    && (!zoneId || course.fareDetails?.zoneId === zoneId) && (!fromDate || driverDay(course.pickupAt) >= fromDate) && (!toDate || driverDay(course.pickupAt) <= toDate)
    && (!search || [course.reference, course.customer.name, course.passengerName ?? "", course.professionalCompany ?? "", course.customer.email, course.fromAddress, course.toAddress, course.flightNumber ?? "", course.vehicle?.plate ?? ""].join(" ").toLocaleLowerCase().includes(search)));
  const selected = visible.find((course) => course.id === selectedId) ?? visible[0];
  const receipt = selected?.payments?.find((item) => item.status === "PAID");
  const statusLabel = (status: string) => t(statusKeys[status as keyof typeof statusKeys] ?? "courses.pending");
  const time = (value: string | Date, options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) => localizedDate(language, { ...options, timeZone: driverTimeZone }).format(new Date(value));
  const money = (course: Course) => guestFarePending(course.pricingStatus) ? t("guest.price") : localizedNumber(language, { style: "currency", currency: course.currency }).format(course.priceCents / 100);
  const zones = new Map(courses.flatMap((course) => course.fareDetails?.zoneId ? [[course.fareDetails.zoneId, course.fareDetails.zoneName ?? course.fareDetails.zoneId] as const] : []));
  for (const zone of management?.farePolicy.zones ?? []) zones.set(zone.id, zone.name);
  function clearFilters() { setQuery(""); setDriverId(""); setDate(""); setVehicleId(""); setStatus(""); setFromDate(""); setToDate(""); setOrigin(""); setZoneId(""); setView("all"); }

  function openEditor(course: Course | "new") {
    setEditor(course); setMutationError(""); setMessage("");
    requestAnimationFrame(() => editSection.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function mutate(method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) {
    if (mutationLock.current || disabled || loading || error) return;
    mutationLock.current = true; setPending(true); setMutationError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/bookings", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) {
        const failure = z.object({ error: z.string() }).parse(await response.json());
        setMutationError(t(bookingErrorKey(failure.error, "dispatch.failed")));
        return;
      }
      const result = z.object({ booking: courseSchema }).parse(await response.json());
      const archiveAction = body.action === "ARCHIVE" || body.action === "RESTORE";
      setCourses((current) => [...current.filter((course) => course.id !== result.booking.id), ...(!archiveAction ? [result.booking] : [])].sort((first, second) => Date.parse(first.pickupAt) - Date.parse(second.pickupAt)));
      setSelectedId(result.booking.id); setEditor(null); setMessage(t("dispatch.saved"));
      if (archiveAction) {
        setSelectedId(null);
        setMessage(t(body.action === "ARCHIVE" ? "archive.saved" : "archive.restored"));
        return;
      }
      if (method === "POST") setArchived(false);
      clearFilters(); setView(method === "DELETE" ? "history" : "all");
    } catch { setMutationError(t("dispatch.failed")); }
    finally { mutationLock.current = false; setPending(false); }
  }

  const blocked = pending || disabled || loading || Boolean(error);
  return <div>
    <div className={styles.toolbar}><div><p className={styles.database}><Database size={15} />{t("dispatch.database")}</p><p className={styles.muted}>{lastUpdated ? `${t("dispatch.synced")} ${time(lastUpdated, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : t("admin.loading")}</p></div><div className={styles.toolbarActions}><button type="button" className={styles.iconButton} disabled={pending || loading} onClick={refresh} title={t("driver.refresh")} aria-label={t("driver.refresh")}><RefreshCw size={18} className={loading ? "animate-spin" : ""} /></button><button type="button" className={styles.primaryButton} disabled={!management || blocked} onClick={() => openEditor("new")}><Plus size={18} />{t("dispatch.new")}</button></div></div>
    {(error || mutationError) && <p role="alert" className={styles.error}>{error || mutationError}</p>}
    {message && <p role="status" className={styles.success}><Check size={17} />{message}</p>}
    {!archived && <section className={styles.metrics} aria-label={t("dispatch.operations")}>
      {[
        { key: "today", label: t("dispatch.today"), count: courses.filter((course) => driverDay(course.pickupAt) === driverDay(new Date()) && !["CANCELLED", "REFUNDED", "NO_SHOW"].includes(course.status)).length, icon: CalendarDays, onClick: () => { setView("all"); setDate(driverDay(new Date())); } },
        { key: "toValidate", label: t("dispatch.toValidate"), count: courses.filter((course) => matchesView(course, "toValidate")).length, icon: ClipboardCheck, onClick: () => { setView("toValidate"); setDate(""); } },
        { key: "toAssign", label: t("dispatch.toAssign"), count: courses.filter((course) => matchesView(course, "toAssign")).length, icon: UserRoundCheck, onClick: () => { setView("toAssign"); setDate(""); } },
        { key: "ongoing", label: t("dispatch.ongoing"), count: courses.filter((course) => matchesView(course, "ongoing")).length, icon: Navigation, onClick: () => { setView("ongoing"); setDate(""); } },
      ].map(({ key, label, count, icon: Icon, onClick }) => <button type="button" key={key} onClick={() => { onClick(); setQuery(""); setDriverId(""); }}><span><Icon size={17} />{label}</span><strong>{loaded ? count : "…"}</strong><ArrowRight size={16} /></button>)}
    </section>}
    <div ref={editSection} className={styles.editorAnchor}>{editor && management && <BookingForm key={editor === "new" ? "new" : editor.id} course={editor === "new" ? null : editor} management={management} courses={courses} pending={pending || disabled || Boolean(error)} onSave={(body) => void mutate(editor === "new" ? "POST" : "PATCH", body)} onClose={() => setEditor(null)} />}</div>
    <div className={styles.workspace}>
      <section className={styles.schedule} aria-busy={loading}>
        <button type="button" className={styles.secondaryButton} disabled={pending} aria-pressed={archived} onClick={() => { setArchived((value) => !value); clearFilters(); setEditor(null); setSelectedId(null); setMessage(""); setMutationError(""); refresh(); }}><Archive size={17} />{t(archived ? "archive.back" : "archive.show")}</button>
        {archived && <p className={styles.footnote}>{t("archive.notice")}</p>}
        <div className={styles.sectionHeading}><h2>{t("courses.adminTitle")}</h2><span className={styles.muted}>{visible.length} {t("dispatch.results")}</span></div>
        <div className={styles.views} role="group" aria-label={t("courses.adminTitle")}>{views.map((value) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}>{t(`dispatch.${value}`)}</button>)}</div>
        <div className="px-4">{sorted.controls}</div>
        <div className={styles.filters}><label className={styles.search}><Search size={17} /><input type="search" aria-label={t("dispatch.search")} placeholder={t("dispatch.search")} value={query} onChange={(event) => setQuery(event.target.value)} /></label><select aria-label={t("dispatch.allDrivers")} value={driverId} onChange={(event) => setDriverId(event.target.value)}><option value="">{t("dispatch.allDrivers")}</option>{management?.users.filter((user) => user.role === "DRIVER" && user.driver).map((user) => <option key={user.id} value={user.driver!.id}>{user.name}</option>)}</select><input type="date" aria-label={t("dispatch.allDates")} value={date} onChange={(event) => setDate(event.target.value)} /><button type="button" className={styles.iconButton} onClick={clearFilters} title={t("dispatch.clear")} aria-label={t("dispatch.clear")}><X size={16} /></button></div>
        <div className="grid gap-3 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <label>{t("auto.allVehicles")}<select className="mt-1 w-full rounded-xl border p-2" value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}><option value="">{t("auto.allVehicles")}</option>{management?.vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.name} · {vehicle.plate}</option>)}</select></label>
          <label>{t("records.status")}<select className="mt-1 w-full rounded-xl border p-2" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">{t("auto.allStatuses")}</option>{Object.keys(statusKeys).map((key) => <option key={key} value={key}>{statusLabel(key)}</option>)}</select></label>
          <label>{t("auto.origin")}<select className="mt-1 w-full rounded-xl border p-2" value={origin} onChange={(event) => setOrigin(event.target.value)}><option value="">{t("auto.allOrigins")}</option><option value="PROFESSIONAL">{t("pro.nav")}</option><option value="GUEST">{t("guest.anonymous")}</option><option value="DRIVER">{t("auto.driverOrigin")}</option><option value="CUSTOMER">{t("courses.customer")}</option><option value="ADMIN">{t("nav.adminDashboard")}</option></select></label>
          <label>{t("auto.city")}<select className="mt-1 w-full rounded-xl border p-2" value={zoneId} onChange={(event) => setZoneId(event.target.value)}><option value="">{t("auto.allZones")}</option>{[...zones].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>{t("auto.fromDate")}<input type="date" className="mt-1 w-full rounded-xl border p-2" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
          <label>{t("auto.toDate")}<input type="date" className="mt-1 w-full rounded-xl border p-2" min={fromDate || undefined} value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
        </div>
        <div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>{t("booking.route")}</th><th>{t("courses.customer")}</th><th>{t("admin.driver")}</th><th>{t("records.status")}</th><th>{t("auto.estimate")}</th><th>{t("auto.started")} / {t("auto.completed")}</th><th>{t("auto.origin")}</th></tr></thead><tbody>{visible.map((course) => <tr key={course.id} data-selected={selected?.id === course.id}>
          <td><button type="button" className={styles.routeButton} onClick={() => setSelectedId(course.id)} aria-pressed={selected?.id === course.id}><small>{time(course.pickupAt)} · {course.reference}</small><strong>{course.fromAddress}</strong><span><ArrowRight size={13} />{guestFarePending(course.pricingStatus) ? t("guest.destination") : course.toAddress}</span><small className={styles.mobileMeta}>{course.originType === "GUEST" ? t("guest.anonymous") : course.customer.name} · {money(course)}</small></button></td>
          <td className={styles.customerCell}><strong>{course.originType === "GUEST" ? t("guest.anonymous") : course.passengerName || course.customer.name}</strong>{course.professionalCompany && <small>{course.professionalCompany}</small>}<small><Users size={12} />{course.passengers} · {money(course)}</small></td>
          <td className={styles.driverCell}>{course.driver?.user.name ?? t("courses.unassigned")}<small>{course.vehicle ? `${course.vehicle.name} · ${course.vehicle.plate}` : "—"}</small></td>
          <td><span className={styles.badge} data-status={course.status}>{statusLabel(course.status)}</span><small>{t(course.payments?.some((payment) => payment.status === "PAID") ? "auto.received" : "auto.pending")}</small></td>
          <td>{course.routeDetails ? `${(course.routeDetails.distanceMeters / 1000).toFixed(2)} km · ${Math.ceil(course.routeDetails.durationSeconds / 60)} min` : "—"}<small>{course.estimatedPriceCents == null ? "—" : money({ ...course, priceCents: course.estimatedPriceCents })} → {money(course)}</small></td>
          <td>{course.startedAt ? time(course.startedAt) : "—"}<small>{course.completedAt ? time(course.completedAt) : "—"}</small></td>
          <td>{t(course.originType === "PROFESSIONAL" ? "pro.nav" : course.originType === "GUEST" ? "guest.anonymous" : course.originType === "DRIVER" ? "auto.driverOrigin" : course.originType === "ADMIN" ? "nav.adminDashboard" : "courses.customer")}</td>
        </tr>)}</tbody></table></div>
        {!loading && !visible.length && <p className={styles.empty}>{t("courses.empty")}</p>}
        {loading && !loaded && <p role="status" className={styles.empty}>{t("admin.loading")}</p>}
        <p className={styles.footnote}>{t("dispatch.syncNote")}</p><p className={styles.footnote}>{t("dispatch.demoNote")}</p>
      </section>
      <section className={styles.inspector} aria-label={t("driver.selected")}>
        {selected ? <>
          <ProfessionalBookingDetails course={selected} />
          <div className={styles.sectionHeading}><h2>{t("driver.selected")}</h2><a href={navigationUrl(selected)} target="_blank" rel="noopener noreferrer" className={styles.iconButton} title={t("driver.navigate")} aria-label={t("driver.navigate")}><Navigation size={18} /></a></div>
          <FareSummary details={selected.fareDetails} />
          <div className={styles.mapFrame}>{selected.routeDetails ? <SavedRouteMap route={selected.routeDetails} /> : <TripMap key={`${selected.id}-${selected.fromAddress}-${selected.toAddress}-${language}`} course={selected} demo={false} />}</div>
          {selected.routeDetails && <p className="break-words p-3 text-xs">GPS: {selected.routeDetails.from.latitude}, {selected.routeDetails.from.longitude} → {selected.routeDetails.to.latitude}, {selected.routeDetails.to.longitude}</p>}
          <div className={styles.detailHeading}><div><small>{selected.reference}</small><h3>{selected.originType === "GUEST" ? t("guest.anonymous") : selected.customer.name}</h3></div><span className={styles.badge} data-status={selected.status}>{statusLabel(selected.status)}</span></div>
          <div className={styles.routeDetail}><MapPin size={17} /><div><p>{selected.fromAddress}</p><ArrowRight size={14} /><p>{guestFarePending(selected.pricingStatus) ? t("guest.destination") : selected.toAddress}</p></div></div>
          <dl className={styles.facts}><div><dt>{t("courses.pickup")}</dt><dd>{time(selected.pickupAt)}</dd></div><div><dt>{t("booking.flightNumber")}</dt><dd>{selected.flightNumber ?? "—"}</dd></div><div><dt>{t("booking.passengers")}</dt><dd>{selected.passengers} · {selected.luggageCount} {t("booking.luggage")}</dd></div><div><dt>{t("dispatch.price")}</dt><dd>{money(selected)}</dd></div><div><dt>{t("admin.driver")}</dt><dd>{selected.driver?.user.name ?? t("courses.unassigned")}</dd></div><div><dt>{t("booking.vehicle")}</dt><dd>{selected.vehicle ? `${selected.vehicle.name} · ${selected.vehicle.plate}` : t("courses.unassigned")}</dd></div></dl>
          {selected.pickupNotes && <div className={styles.notes}><h4>{t("booking.notes")}</h4><p>{selected.pickupNotes}</p></div>}
          <dl className={styles.facts}><div><dt>{t("payment.method")}</dt><dd>{t(selected.paymentMethod === "DRIVER" ? "payment.atDriver" : selected.paymentMethod === "ONLINE" ? "payment.online" : "payment.unselected")}</dd></div><div><dt>{t("customer.paymentLabel")}</dt><dd>{t(receipt ? "payment.collected" : selected.paymentMethod === "DRIVER" ? "payment.toCollect" : "customer.noPayment")}</dd></div>{receipt && <div><dt>{t("payment.receivedVia")}</dt><dd>{receipt.collectionMethod ? t(`payment.${receipt.collectionMethod}`) : receipt.provider === "ABA_PAYWAY" ? t("payment.ABA") : t("payment.legacyMethod")}</dd></div>}</dl>
          <dl className={styles.facts}><div><dt>{t("auto.estimate")}</dt><dd>{selected.estimatedPriceCents == null ? "—" : money({ ...selected, priceCents: selected.estimatedPriceCents })}</dd></div><div><dt>{t("auto.started")}</dt><dd>{selected.startedAt ? time(selected.startedAt) : "—"}</dd></div><div><dt>{t("auto.completed")}</dt><dd>{selected.completedAt ? time(selected.completedAt) : "—"}</dd></div><div><dt>{t("auto.actual")}</dt><dd>{selected.actualDurationSeconds == null ? "—" : `${Math.ceil(selected.actualDurationSeconds / 60)} min`}</dd></div></dl>
          {selected.driverObservations && <div className={styles.notes}><h4>{t("auto.observations")}</h4><p>{selected.driverObservations}</p></div>}
          {selected.finalLatitude != null && selected.finalLongitude != null && <p className="p-3 text-xs">GPS ({t("auto.completed")}): {selected.finalLatitude}, {selected.finalLongitude}</p>}
          {selected.statusHistory?.length ? <details className="m-3 rounded-xl border p-3"><summary className="cursor-pointer font-semibold">{t("auto.history")}</summary><ol className="space-y-3 pt-3">{selected.statusHistory.map((event, index) => <li key={index} className="break-words text-sm"><strong>{time(event.createdAt)} · {statusLabel(event.status)}</strong><p>{bookingHistoryNote(event.note, t, (cents) => localizedNumber(language, { style: "currency", currency: "USD" }).format(cents / 100))}</p></li>)}</ol></details> : null}
          {!archived && !guestFarePending(selected.pricingStatus) && !selected.payments?.some((payment) => ["PAID", "PROCESSING"].includes(payment.status)) && <form key={`${selected.id}-${selected.priceCents}`} className="m-3 space-y-3 rounded-xl border p-3" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); void mutate("PATCH", { id: selected.id, finalPriceCents: Math.round(Number(form.get("finalPrice")) * 100), priceReason: String(form.get("priceReason")) }); }}>
            <label className="block text-sm">{t("auto.final")} (USD)<input required name="finalPrice" type="number" min="0" max={selected.fareDetails?.mode === "AIRPORT" || selected.tripType === "AIRPORT_TRANSFER" ? 30 : 100000} step="0.01" defaultValue={selected.priceCents / 100} className="mt-1 w-full rounded-xl border p-3" disabled={blocked} /></label>
            <label className="block text-sm">{t("auto.reason")}<textarea required name="priceReason" minLength={3} maxLength={2000} className="mt-1 w-full rounded-xl border p-3" disabled={blocked} /></label>
            <button type="submit" className={styles.secondaryButton} disabled={blocked}>{t("auto.correct")}</button>
          </form>}
          {selected.specialNeeds && <div className={styles.warning}><h4>{t("booking.specialNeeds")}</h4><p>{selected.specialNeeds}</p></div>}
          <div className={styles.detailActions}>
            {selected.status === "PENDING_PAYMENT" && <button type="button" className={styles.primaryButton} disabled={blocked} onClick={() => { if (window.confirm(t("dispatch.confirmNotice"))) void mutate("PATCH", { id: selected.id, status: "CONFIRMED" }); }}><ClipboardCheck size={17} />{t("dispatch.validate")}</button>}
            {!closed(selected) && selected.originType !== "DRIVER" && <button type="button" className={styles.secondaryButton} disabled={!management || blocked} onClick={() => openEditor(selected)}>{selected.driverId ? <Pencil size={16} /> : <UserRoundCheck size={16} />}{t(selected.driverId ? "dispatch.edit" : "dispatch.assign")}</button>}
            {selected.customer.email && <a className={styles.iconButton} href={`mailto:${selected.customer.email}`} aria-label={t("driver.email")} title={t("driver.email")}><Mail size={17} /></a>}
            {!closed(selected) && <button type="button" className={styles.dangerButton} disabled={blocked} aria-label={t("courses.cancel")} title={t("courses.cancel")} onClick={() => { if (window.confirm(t("courses.confirmCancel"))) void mutate("DELETE", { id: selected.id, status: "CANCELLED" }); }}><Trash2 size={17} /></button>}
            <button type="button" className={styles.secondaryButton} disabled={blocked || !archived && ongoing.includes(selected.status)} onClick={() => { if (window.confirm(t(archived ? "archive.confirmRestore" : closed(selected) ? "archive.confirm" : "archive.confirmCancel"))) void mutate("PATCH", { id: selected.id, action: archived ? "RESTORE" : "ARCHIVE" }); }}>{archived ? <ArchiveRestore size={17} /> : <Archive size={17} />}{t(archived ? "archive.restore" : "archive.remove")}</button>
          </div>
          {!archived && ongoing.includes(selected.status) && <p className={styles.footnote}>{t("archive.ongoing")}</p>}
          <p className={styles.footnote}>{t("dispatch.paymentNote")}</p><p className={styles.footnote}>{t("driver.mapPrivacy")}</p>
        </> : <div className={styles.emptyInspector}><Clock3 size={30} /><p>{t("dispatch.select")}</p></div>}
      </section>
    </div>
    {!archived && <section className={styles.driverSchedule}><h2>{t("dispatch.driverLoad")}</h2><div>{management?.users.filter((user) => user.role === "DRIVER" && user.driver && user.status === "ACTIVE").map((user) => { const assigned = courses.filter((course) => course.driverId === user.driver!.id && !closed(course)); return <button key={user.id} type="button" aria-pressed={driverId === user.driver!.id} onClick={() => { setDriverId(user.driver!.id); setView("all"); setDate(""); setQuery(""); }}><span className={styles.availability} data-available={user.driver!.isAvailable} /><strong>{user.name}</strong><span>{assigned.length} {t("dispatch.assignedTrips")}</span></button>; })}</div></section>}
  </div>;
}