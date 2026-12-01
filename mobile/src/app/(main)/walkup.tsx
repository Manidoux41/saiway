import { useLanguage } from '@/providers/language';
import { useRef, useState } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { z } from 'zod';
import { useSession } from '@/providers/session';
import { useApi, useOperation } from '@/hooks/use-api';
import { client } from '@/lib/api';
import { availabilitySchema, bookingsSchema, bookingResultSchema, parseCoordinateAddress, walkupQuoteSchema, type Point } from '@/lib/contracts';
import { cents, integer } from '@/lib/policy';
import { AddressField } from '@/components/address-field';
import RouteMap from '@/components/route-map';
import { Button, Card, Choices, confirm, Field, Notice, Page, styles } from '@/components/native-ui';

export default function Walkup() {
  const { t, money } = useLanguage();
  const { user } = useSession();
  const { guestId } = useLocalSearchParams<{ guestId?: string }>();
  const driver = user?.role === 'driver';
  const vehicles = useApi(driver ? '/api/driver/availability' : null, availabilitySchema);
  const bookings = useApi(driver && guestId ? '/api/driver/bookings' : null, bookingsSchema);
  const guest = bookings.data?.bookings.find(booking => booking.id === guestId);
  const operation = useOperation();
  const [fromAddress, setFromAddress] = useState('');
  const [toAddress, setToAddress] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [tripType, setTripType] = useState('');
  const [tourCircuit, setTourCircuit] = useState('SMALL');
  const [tourHours, setTourHours] = useState('8');
  const [fromPoint, setFromPoint] = useState<Point | undefined>();
  const [toPoint, setToPoint] = useState<Point | undefined>();
  const [waypoints, setWaypoints] = useState<{ id: number; address: string; point?: Point }[]>([]);
  const nextWaypointId = useRef(0);
  const [passengers, setPassengers] = useState('1');
  const [passengerName, setPassengerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [agreedPrice, setAgreedPrice] = useState('');
  const [reason, setReason] = useState('');
  const [quote, setQuote] = useState<{ key: string; value: z.infer<typeof walkupQuoteSchema> } | null>(null);
  const selectedVehicle = guest?.vehicleId ?? (vehicleId || vehicles.data?.driverAvailability.selectedVehicleId || '');
  const pickup = guest?.fromAddress ?? fromAddress;
  const pickupPoint = guest ? parseCoordinateAddress(guest.fromAddress) ?? undefined : fromPoint ?? parseCoordinateAddress(pickup) ?? undefined;
  const destinationPoint = toPoint ?? parseCoordinateAddress(toAddress) ?? undefined;
  const selection = { fromAddress: pickup.trim(), toAddress: toAddress.trim(), fromPoint: pickupPoint, toPoint: destinationPoint, vehicleId: selectedVehicle, tripType,
    ...(tripType === 'TOURIST_TOUR' ? { tourCircuit, tourHours: Number(tourHours), waypoints: waypoints.map(({ address, point }) => ({ address, point })) } : {}) };
  const key = JSON.stringify([selection, guestId]);
  const currentQuote = quote?.key === key ? quote.value : null;
  if (!driver) return <Redirect href="/(main)/trips" />;
  function preview() {
    void operation.run(async () => {
      if (!tripType || !pickup.trim() || !toAddress.trim() || !selectedVehicle || !pickupPoint || !destinationPoint || tripType === 'TOURIST_TOUR' && (Number(tourHours) < 1 || Number(tourHours) > 48 || !Number.isFinite(Number(tourHours)) || waypoints.some(item => !item.address.trim() || !item.point))) throw new Error(t("Choisissez le type et confirmez chaque lieu, le véhicule et la durée."));
      if (guestId && (!guest || guest.status !== 'DRIVER_ARRIVED')) throw new Error(t("Marquez la prise en charge invité comme arrivée avant de choisir sa destination."));
      const result = await client().request('/api/driver/bookings', walkupQuoteSchema, {
        method: 'POST', body: { action: 'preview', selection },
      });
      setQuote({ key, value: result });
    });
  }
  function start() {
    void operation.run(async () => {
      if (!currentQuote || currentQuote.expiresAt <= Date.now()) throw new Error(t("Recalculez le trajet : devis absent ou expiré."));
      const outside = currentQuote.priceCents === null;
      const agreedPriceCents = outside ? cents(agreedPrice) : undefined;
      if (outside && reason.trim().length < 3) throw new Error(t("Indiquez le motif du prix convenu hors zone."));
      const body = {
        quoteToken: currentQuote.token, passengers: guest ? guest.passengers : integer(passengers, 1, 50, t("Passagers")),
        ...(guest ? { guestBookingId: guest.id } : {
          ...(passengerName.trim() ? { passengerName: passengerName.trim() } : {}),
          ...(customerEmail.trim() ? { customerEmail: customerEmail.trim().toLowerCase() } : {}),
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
        }),
        ...(outside ? { agreedPriceCents, priceReason: reason.trim() } : {}),
      };
      if (!await confirm(t("Démarrer la course maintenant"), t("{p0} · le passager doit accepter le trajet et son prix.", { p0: money(currentQuote.priceCents ?? agreedPriceCents ?? 0) }))) return;
      const result = await client().request('/api/driver/bookings', bookingResultSchema, { method: 'POST', body });
      setQuote(null);
      router.push({ pathname: '/trip/[id]', params: { id: result.booking.id } });
    });
  }
  return <Page title={guestId ? t("Destination de l’invité") : t("Course immédiate")} subtitle={t("Trajet et tarif calculés par le serveur.")}>
    <Notice error={vehicles.error || bookings.error} />
    <Card>
      <Text style={styles.label}>{t("Type de trajet")}</Text>
      <Choices value={tripType} onChange={setTripType} disabled={operation.pending} options={[
        { value: 'AIRPORT_TRANSFER', label: t("Aéroport") }, { value: 'CITY_TRANSFER', label: t("Ville") },
        { value: 'TOURIST_TOUR', label: t("Excursion") }, { value: 'PRIVATE_TRANSFER', label: t("Privé") },
        { value: 'HOTEL_TRANSFER', label: t("Hôtel") },
      ]} />
      {tripType === 'TOURIST_TOUR' && <>
        <Text style={styles.label}>{t("Circuit touristique")}</Text>
        <Choices value={tourCircuit} onChange={setTourCircuit} disabled={operation.pending} options={[
          { value: 'SMALL', label: t("Petit circuit") }, { value: 'GRAND', label: t("Grand circuit") }, { value: 'REMOTE', label: t("Éloigné") },
        ]} />
        <Field label={t("Durée (heures, 1 à 48)")} value={tourHours} onChangeText={setTourHours} keyboardType="decimal-pad" />
      </>}
      <Text style={styles.muted}>{t("Activez le GPS et gardez l’application au premier plan. Le réseau, la précision GPS ou les interruptions peuvent rendre le parcours incomplet.")}</Text>
      <Text style={styles.muted}>{t("Sélectionnez chaque lieu près de Siem Reap ou saisissez ses coordonnées GPS exactes.")}</Text>
      <AddressField label={t("Départ")} value={pickup} onChange={value => { setFromAddress(value); setFromPoint(parseCoordinateAddress(value) ?? undefined); }} onSelectPoint={setFromPoint} locationSearch disabled={Boolean(guestId) || operation.pending} />
      {tripType === 'TOURIST_TOUR' && <>
        {waypoints.map((waypoint, index) => <Card key={waypoint.id}>
          <AddressField label={`${t("Étape")} ${index + 1}`} value={waypoint.address} locationSearch disabled={operation.pending}
            onChange={value => setWaypoints(current => current.map(item => item.id === waypoint.id ? { ...item, address: value, point: parseCoordinateAddress(value) ?? undefined } : item))}
            onSelectPoint={point => setWaypoints(current => current.map(item => item.id === waypoint.id ? { ...item, point } : item))} />
          <Button title={t("Supprimer l’étape")} secondary disabled={operation.pending} onPress={() => setWaypoints(current => current.filter(item => item.id !== waypoint.id))} />
        </Card>)}
        <Button title={t("Ajouter une étape (10 maximum)")} secondary disabled={operation.pending || waypoints.length >= 10}
          onPress={() => { const id = nextWaypointId.current++; setWaypoints(current => [...current, { id, address: '' }]); }} />
      </>}
      <AddressField label={t("Destination")} value={toAddress} onChange={value => { setToAddress(value); setToPoint(parseCoordinateAddress(value) ?? undefined); }} onSelectPoint={setToPoint} locationSearch disabled={operation.pending} />
      {!guestId && <Choices value={selectedVehicle} onChange={setVehicleId} disabled={operation.pending}
        options={(vehicles.data?.vehicles ?? []).map(vehicle => ({ value: vehicle.id, label: `${vehicle.name} · ${vehicle.plate}` }))} />}
      <Button title={t("Calculer le trajet")} disabled={operation.pending || Boolean(guestId && !guest)} onPress={preview} />
      {currentQuote && <>
        <RouteMap from={currentQuote.route.from} to={currentQuote.route.to} route={currentQuote.route.coordinates} waypoints={currentQuote.route.waypoints} />
        <Text style={styles.text}>{(currentQuote.route.distanceMeters / 1000).toFixed(1)} {' '}{t("km ·")}{' '}{Math.ceil(currentQuote.route.durationSeconds / 60)} {' '}{t("min")}</Text>
        <Text style={styles.price}>{currentQuote.priceCents === null ? t("Prix à convenir hors zone") : money(currentQuote.priceCents)}</Text>
        {currentQuote.priceCents === null && <>
          <Field label={t("Prix convenu (USD)")} value={agreedPrice} onChangeText={setAgreedPrice} keyboardType="decimal-pad" />
          <Field label={t("Motif du prix")} value={reason} onChangeText={setReason} multiline maxLength={2000} />
        </>}
      </>}
    </Card>
    {!guestId && <Card>
      <Text style={styles.muted}>{t("Pour un passager sans compte, laissez l’email client vide.")}</Text>
      <Field label={t("Nombre de passagers")} value={passengers} onChangeText={setPassengers} keyboardType="number-pad" />
      <Field label={t("Nom du passager (facultatif)")} value={passengerName} onChangeText={setPassengerName} maxLength={200} />
      <Field label={t("Email d’un client existant (facultatif)")} value={customerEmail} onChangeText={setCustomerEmail} keyboardType="email-address" autoCapitalize="none" />
      <Field label={t("Téléphone (facultatif)")} value={contactPhone} onChangeText={setContactPhone} keyboardType="phone-pad" maxLength={50} />
    </Card>}
    <Notice error={operation.error} />
    <Button title={t("Démarrer la course")} disabled={operation.pending || !currentQuote} onPress={start} />
  </Page>;
}
