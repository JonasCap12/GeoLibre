import type { GeoLibreLayer } from "@geolibre/core";
import type { Feature, FeatureCollection, Point } from "geojson";
import type { LonLat } from "./material-coordinates";
import { stationPosition } from "./material-haul";
import type { Cooperation, MaterialSource, SupplyPlan } from "./material-sources";

/**
 * The material-sources tool keeps its data in two ordinary project layers, so
 * it saves with the .geolibre.json, autosaves in the browser and undoes like
 * any edit: a point layer of sources and destinations whose metadata holds the
 * imported plan, and a line layer of hauls (see `material-haul.ts`).
 */

export const SOURCES_KIND = "material-sources";
export const ROUTES_KIND = "material-routes";

export type DestinationKind = "access" | "plant" | "point";

export interface Destination {
  id: string;
  kind: DestinationKind;
  name: string;
  coordinates: LonLat;
  /** Motorway chainage in metres, for access points. */
  station: number | null;
}

export interface SourcesState {
  version: 1;
  fileName: string;
  sources: MaterialSource[];
  /** Positions the user placed on the map, by source id; they survive a re-import. */
  placed: Record<string, LonLat>;
  /** Plants, stockpiles and picked points the user added. */
  destinations: Destination[];
}

export const COOPERATION_COLORS: Record<Cooperation, string> = {
  active: "#16a34a",
  agreed: "#2563eb",
  refused: "#dc2626",
  unknown: "#94a3b8",
};
const DESTINATION_COLOR = "#f59e0b";
export const HAUL_COLOR = "#f97316";

export const sourcesLayer = (layers: readonly GeoLibreLayer[]) =>
  layers.find((layer) => layer.metadata?.sourceKind === SOURCES_KIND);
export const routesLayer = (layers: readonly GeoLibreLayer[]) =>
  layers.find((layer) => layer.metadata?.sourceKind === ROUTES_KIND);

function isState(value: unknown): value is SourcesState {
  const state = value as SourcesState | null;
  return (
    state?.version === 1 && Array.isArray(state.sources) && Array.isArray(state.destinations)
  );
}

export function readSourcesState(layer: GeoLibreLayer | undefined): SourcesState | null {
  const state = layer?.metadata?.materialSources;
  return isState(state) ? { ...state, placed: state.placed ?? {} } : null;
}

/** Where a source sits: the user's placement wins over the workbook. */
export function sourcePosition(state: SourcesState, source: MaterialSource): LonLat | null {
  return state.placed[source.id] ?? source.coordinates;
}

/** A newly imported plan keeps the user's placements and destinations. */
export function importedState(
  previous: SourcesState | null,
  plan: SupplyPlan,
  fileName: string,
): SourcesState {
  const ids = new Set(plan.sources.map((source) => source.id));
  return {
    version: 1,
    fileName,
    sources: plan.sources,
    placed: Object.fromEntries(
      Object.entries(previous?.placed ?? {}).filter(([id]) => ids.has(id)),
    ),
    destinations: previous?.destinations ?? [],
  };
}

/** Access points from the plan ("Km126+360"), placed on the motorway the project carries. */
export function accessDestinations(
  state: SourcesState,
  layers: readonly GeoLibreLayer[],
): Destination[] {
  const seen = new Map<number, string>();
  for (const source of state.sources)
    for (const access of source.access)
      if (access.station !== null && !seen.has(access.station))
        seen.set(access.station, access.chainage.replace(/^km/i, "Km"));
  return [...seen]
    .sort(([a], [b]) => a - b)
    .flatMap(([station, chainage]) => {
      const coordinates = stationPosition(layers, station);
      return coordinates
        ? [{ id: `access:${station}`, kind: "access" as const, name: chainage, coordinates, station }]
        : [];
    });
}

/** The point features drawn for the sources layer, coloured by cooperation. */
export function sourcesGeoJson(state: SourcesState): FeatureCollection<Point> {
  const features: Feature<Point>[] = [];
  for (const source of state.sources) {
    const position = sourcePosition(state, source);
    if (!position) continue;
    features.push({
      type: "Feature",
      id: `source:${source.id}`,
      geometry: { type: "Point", coordinates: position },
      properties: {
        kind: "source",
        source_id: source.id,
        name: source.name,
        owner: source.owner,
        cooperation: source.cooperationText,
        "marker-color": COOPERATION_COLORS[source.cooperation],
      },
    });
  }
  for (const destination of state.destinations)
    features.push({
      type: "Feature",
      id: `destination:${destination.id}`,
      geometry: { type: "Point", coordinates: destination.coordinates },
      properties: {
        kind: "destination",
        destination_id: destination.id,
        name: destination.name,
        "marker-color": DESTINATION_COLOR,
      },
    });
  return { type: "FeatureCollection", features };
}

/** Group the sources by the plan's area headings, keeping the workbook order. */
export function sourcesByArea(sources: readonly MaterialSource[]) {
  const groups = new Map<string, MaterialSource[]>();
  for (const source of sources) {
    const list = groups.get(source.area) ?? [];
    list.push(source);
    groups.set(source.area, list);
  }
  return [...groups].map(([area, items]) => ({ area, sources: items }));
}
