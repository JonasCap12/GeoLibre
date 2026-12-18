import { getRoutingConfig, requestNavigationRoute, type GeoLibreLayer } from "@geolibre/core";
import { Button } from "@geolibre/ui";
import { Loader2, Route, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { chainages } from "../../lib/daily-report-data";
import type { LonLat } from "../../lib/material-coordinates";
import {
  alongKm,
  haulFeature,
  haulRecord,
  insertionIndex,
  parseHaulRoute,
  truckRouteBody,
  type HaulRecord,
} from "../../lib/material-haul";
import {
  accessDestinations,
  routesLayer,
  sourcePosition,
  type Destination,
  type SourcesState,
} from "../../lib/material-layers";
import type { MaterialSource } from "../../lib/material-sources";
import type { DashboardCamera } from "../../lib/progress-dashboard-map";
import { hasRoutingConsent, recordRoutingConsent } from "../../lib/routing-consent";
import { RoutingConsentDialog } from "../layout/RoutingConsentDialog";
import { deleteHaul, saveHaul, saveSourcesState } from "./material-store";
import { useNumber } from "./SourceCard";
import { fitPoints, useViaMarkers } from "./useMaterialMap";

/** The plan's trucks: "15 tấn" in every load cell that is filled. Phase 2 makes it a setting. */
const TRUCK_TONS = 15;

interface HaulPanelProps {
  source: MaterialSource;
  state: SourcesState;
  layers: readonly GeoLibreLayer[];
  camera: DashboardCamera | null;
  picking: boolean;
  pick: (done: (position: LonLat) => void) => void;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
}

const haulId = (sourceId: string, destinationId: string) => `${sourceId}→${destinationId}`;

/** Pick a destination, route a truck to it, and shape the route by hand. */
export function HaulPanel(props: HaulPanelProps) {
  const { source, state, layers, camera, picking, pick, editing, onEditingChange } = props;
  const { t } = useTranslation();
  const n = useNumber();
  const access = useMemo(() => accessDestinations(state, layers), [state, layers]);
  const destinations = useMemo(() => [...access, ...state.destinations], [access, state.destinations]);
  const ownAccess = new Set(source.access.map((item) => item.station));
  const [destinationId, setDestinationId] = useState(
    () => access.find((item) => ownAccess.has(item.station))?.id ?? "",
  );
  const destination = destinations.find((item) => item.id === destinationId) ?? null;
  const routes = routesLayer(layers);
  const saved = useMemo(
    () =>
      (routes?.geojson?.features ?? []).flatMap((feature) => {
        const record = haulRecord(feature);
        return record && record.sourceId === source.id ? [record] : [];
      }),
    [routes, source.id],
  );
  const current = saved.find((record) => record.destinationId === destinationId) ?? null;
  const [siteText, setSiteText] = useState("");
  const [plantName, setPlantName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const pendingVia = useRef<LonLat[] | null>(null);
  const abort = useRef<AbortController | null>(null);
  const result = useRef<HTMLDListElement>(null);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (current) setSiteText(current.siteStation !== null ? formatStation(current.siteStation) : "");
    // Only when switching to another saved haul, not on every re-route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.id, destinationId]);

  // Show the destination; access points are not drawn by any layer.
  useEffect(() => {
    if (!destination) return;
    camera?.setTransientHighlight?.({
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: destination.coordinates } },
      ],
    });
    return () => camera?.setTransientHighlight?.(null);
  }, [camera, destination]);

  const from = sourcePosition(state, source);
  const fileKm = source.access.find((item) => item.station === destination?.station)?.lengthKm ?? null;

  async function route(via: LonLat[]) {
    if (!from || !destination) return;
    if (!hasRoutingConsent()) {
      pendingVia.current = via;
      setConsentOpen(true);
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(null);
    try {
      const response = await requestNavigationRoute(
        getRoutingConfig().endpoint,
        truckRouteBody([from, ...via, destination.coordinates], TRUCK_TONS),
        controller.signal,
      );
      const found = parseHaulRoute(response);
      if (!found) throw new Error(t("materialSources.haul.noRoute"));
      const siteStation = destination.station !== null ? (chainages(siteText)[0] ?? null) : null;
      const record: HaulRecord = {
        sourceId: source.id,
        destinationId: destination.id,
        via,
        roadKm: found.km,
        siteStation,
        alongKm: alongKm(destination.station, siteStation),
      };
      saveHaul(haulFeature(record, found.coordinates), t("materialSources.routesLayer"));
      if (!editing) fitPoints(camera, found.coordinates);
      // The figures sit below the source details: bring them into view.
      requestAnimationFrame(() => result.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    } catch (reason) {
      if (controller.signal.aborted) return;
      setError(t("materialSources.haul.error", { message: (reason as Error).message }));
    } finally {
      if (abort.current === controller) setBusy(false);
    }
  }

  const editingVia = editing ? (current?.via ?? []) : null;
  useViaMarkers(
    camera,
    editingVia,
    (via) => void route(via),
    (position) => {
      if (!from || !destination || !editingVia) return;
      const points = [from, ...editingVia, destination.coordinates];
      const index = insertionIndex(points, position) - 1;
      void route([...editingVia.slice(0, index), position, ...editingVia.slice(index)]);
    },
  );

  const addDestination = (next: Omit<Destination, "id">) => {
    const id = `${next.kind}:${Date.now().toString(36)}`;
    saveSourcesState(
      { ...state, destinations: [...state.destinations, { ...next, id }] },
      t("materialSources.sourcesLayer"),
    );
    setDestinationId(id);
  };
  const removeDestination = (id: string) => {
    saveSourcesState(
      { ...state, destinations: state.destinations.filter((item) => item.id !== id) },
      t("materialSources.sourcesLayer"),
    );
    setDestinationId("");
  };

  const km = (value: number) => t("materialSources.unit.km", { value: n(value) });
  const userDestination = destination && destination.kind !== "access" ? destination : null;

  return (
    <section className="space-y-3 border-t pt-3">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <Route className="h-4 w-4" />
        {t("materialSources.haul.title")}
      </h3>

      <label className="block text-sm">
        <span className="text-muted-foreground">{t("materialSources.haul.destination")}</span>
        <select
          className="mt-1 w-full rounded-md border bg-background px-2 py-1.5"
          value={destinationId}
          disabled={editing}
          onChange={(event) => setDestinationId(event.target.value)}
        >
          <option value="">{t("materialSources.haul.chooseDestination")}</option>
          {access.length > 0 && (
            <optgroup label={t("materialSources.haul.accessPoints")}>
              {access.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {ownAccess.has(item.station) ? ` · ${t("materialSources.haul.inPlan")}` : ""}
                </option>
              ))}
            </optgroup>
          )}
          {state.destinations.length > 0 && (
            <optgroup label={t("materialSources.haul.userDestinations")}>
              {state.destinations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {access.length === 0 && source.access.length > 0 && (
        <p className="text-xs text-amber-600">{t("materialSources.haul.noMotorway")}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1 text-sm"
          placeholder={t("materialSources.haul.plantName")}
          value={plantName}
          onChange={(event) => setPlantName(event.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={picking || editing || !plantName.trim()}
          onClick={() =>
            pick((coordinates) => {
              addDestination({ kind: "plant", name: plantName.trim(), coordinates, station: null });
              setPlantName("");
            })
          }
        >
          {t("materialSources.haul.addPlant")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={picking || editing}
          onClick={() =>
            pick((coordinates) =>
              addDestination({
                kind: "point",
                name: t("materialSources.haul.pickedPoint", {
                  number: state.destinations.filter((item) => item.kind === "point").length + 1,
                }),
                coordinates,
                station: null,
              }),
            )
          }
        >
          {t("materialSources.haul.pickPoint")}
        </Button>
        {userDestination && (
          <Button
            size="sm"
            variant="ghost"
            disabled={editing}
            onClick={() => removeDestination(userDestination.id)}
          >
            <Trash2 className="me-1 h-3.5 w-3.5" />
            {t("materialSources.haul.removeDestination")}
          </Button>
        )}
      </div>

      {destination?.station !== null && destination && (
        <label className="block text-sm">
          <span className="text-muted-foreground">{t("materialSources.haul.site")}</span>
          <input
            className="mt-1 w-full rounded-md border bg-background px-2 py-1"
            placeholder="Km140+000"
            value={siteText}
            disabled={editing}
            onChange={(event) => setSiteText(event.target.value)}
          />
        </label>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!from || !destination || busy || editing} onClick={() => void route(current?.via ?? [])}>
          {busy && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" />}
          {current ? t("materialSources.haul.reroute") : t("materialSources.haul.find")}
        </Button>
        {current && (
          <Button size="sm" variant={editing ? "default" : "outline"} onClick={() => onEditingChange(!editing)}>
            {editing ? t("materialSources.haul.done") : t("materialSources.haul.edit")}
          </Button>
        )}
        {current && current.via.length > 0 && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void route([])}>
            {t("materialSources.haul.reset")}
          </Button>
        )}
      </div>
      {!from && <p className="text-xs text-amber-600">{t("materialSources.haul.needPosition")}</p>}
      {editing && <p className="text-xs text-muted-foreground">{t("materialSources.haul.editHint")}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}

      {current && (
        <dl ref={result} className="material-haul-result rounded-md border p-2 text-sm">
          <div className="flex justify-between">
            <dt>{t("materialSources.haul.roadKm")}</dt>
            <dd className="tabular-nums">{km(current.roadKm)}</dd>
          </div>
          {current.alongKm > 0 && (
            <div className="flex justify-between">
              <dt>{t("materialSources.haul.alongKm")}</dt>
              <dd className="tabular-nums">{km(current.alongKm)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t pt-1 font-semibold">
            <dt>{t("materialSources.haul.totalKm")}</dt>
            <dd className="tabular-nums">{km(current.roadKm + current.alongKm)}</dd>
          </div>
          {fileKm !== null && (
            <div className="flex justify-between text-xs text-muted-foreground">
              <dt>{t("materialSources.haul.fileKm")}</dt>
              <dd className="tabular-nums">{km(fileKm)}</dd>
            </div>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {t("materialSources.haul.truck", { tons: TRUCK_TONS })}
          </p>
        </dl>
      )}

      {saved.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase text-muted-foreground">
            {t("materialSources.haul.saved")}
          </h4>
          <ul className="mt-1 text-sm">
            {saved.map((record) => {
              const target = destinations.find((item) => item.id === record.destinationId);
              return (
                <li key={record.destinationId} className="flex items-center gap-2 py-0.5">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-start hover:underline"
                    disabled={editing}
                    onClick={() => setDestinationId(record.destinationId)}
                  >
                    {target?.name ?? record.destinationId}
                  </button>
                  <span className="tabular-nums">{km(record.roadKm + record.alongKm)}</span>
                  <button
                    type="button"
                    aria-label={t("materialSources.haul.delete")}
                    disabled={editing}
                    className="opacity-60 hover:opacity-100"
                    onClick={() => deleteHaul(haulId(source.id, record.destinationId))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <RoutingConsentDialog
        open={consentOpen}
        title={t("materialSources.consent.title")}
        description={t("materialSources.consent.description")}
        onCancel={() => setConsentOpen(false)}
        onConfirm={() => {
          recordRoutingConsent();
          setConsentOpen(false);
          void route(pendingVia.current ?? []);
        }}
      />
    </section>
  );
}

function formatStation(station: number): string {
  const km = Math.floor(station / 1000);
  const m = Math.round(station - km * 1000);
  return `Km${km}+${String(m).padStart(3, "0")}`;
}

