import { useLanguage } from '@/providers/language';
import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { z } from 'zod';
import { parseCoordinateAddress, type Point } from '@/lib/contracts';
import { client, errorMessage } from '@/lib/api';
import { useOperation } from '@/hooks/use-api';
import { Button, Field, Notice } from './native-ui';
import RouteMap from './route-map';

export function coordinateAddress(point: Point) {
  return `GPS: ${point.latitude.toFixed(7)}, ${point.longitude.toFixed(7)}`;
}
const searchSchema = z.object({ places: z.array(z.object({ name: z.string(), detail: z.string(), latitude: z.number(), longitude: z.number() })) });

export function AddressField({ label, value, onChange, places = [], disabled = false, locationSearch = false, onSelectPoint }: {
  label: string; value: string; onChange: (value: string) => void; places?: string[]; disabled?: boolean;
  locationSearch?: boolean; onSelectPoint?: (point: Point) => void;
}) {
  const { t } = useLanguage();
  const [mapOpen, setMapOpen] = useState(false);
  const [point, setPoint] = useState<Point | undefined>();
  const operation = useOperation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<z.infer<typeof searchSchema>['places']>([]);
  const [searchError, setSearchError] = useState('');
  useEffect(() => {
    if (!locationSearch || disabled || query.trim().length < 2 || parseCoordinateAddress(query)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void client().request(`/api/driver/bookings?placeQuery=${encodeURIComponent(query.trim())}`, searchSchema, { signal: controller.signal })
        .then((response) => { if (!controller.signal.aborted) { setResults(response.places); setSearchError(response.places.length ? '' : t("Aucun lieu trouvé. Vérifiez l’adresse ou utilisez la carte.")); } })
        .catch((failure) => { if (!controller.signal.aborted) setSearchError(errorMessage(failure)); });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [locationSearch, disabled, query, t]);
  function choose(point: Point, address: string) {
    setQuery(''); setResults([]); setSearchError('');
    setPoint(point); onChange(address); onSelectPoint?.(point);
  }
  const matches = value.trim().length > 1 ? places.filter(place => place !== value && place.toLowerCase().includes(value.toLowerCase())).slice(0, 3) : [];
  return <>
    <Field label={label} value={value} onChangeText={text => { setPoint(undefined); setResults([]); setSearchError(''); setQuery(locationSearch ? text : ''); onChange(text); }} editable={!disabled} maxLength={500}
      placeholder={t("Adresse, hôtel ou point GPS")} />
    {!disabled && <>
      {!locationSearch && matches.map(place => <Button key={place} title={place} secondary onPress={() => onChange(place)} />)}
      {locationSearch && results.map((place, index) => <Button key={`${place.latitude}-${place.longitude}-${index}`}
        title={[place.name, place.detail].filter(Boolean).join(', ')} secondary onPress={() => choose(place, [place.name, place.detail].filter(Boolean).join(', '))} />)}
      <Notice error={searchError} />
      <Button title={t("Ma position actuelle")} secondary disabled={operation.pending} onPress={() => void operation.run(async () => {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) throw new Error(t("La localisation est nécessaire pour utiliser votre position."));
        const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        choose(location.coords, coordinateAddress(location.coords));
      })} />
      <Button title={mapOpen ? t("Fermer la carte") : t("Choisir sur la carte")} secondary onPress={() => setMapOpen(!mapOpen)} />
      {mapOpen && <RouteMap from={point} onPick={selected => choose(selected, coordinateAddress(selected))} />}
      <Notice error={operation.error} />
    </>}
  </>;
}
