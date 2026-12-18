import { decodePolyline, type GeoLibreLayer } from "@geolibre/core";
import type { Feature, LineString, Position } from "geojson";
import type { LonLat } from "./material-coordinates";
import { chainages } from "./daily-report-data";
import { foldText } from "./network-dashboard";
import { positionAtChainage } from "./report-map-interaction";

/**
 * Haul distances from a material source to a destination: a chainage on the
 * motorway, a plant or stockpile, or a picked point. The road part comes from
 * the routing server (truck costing); a work site further along the motorway
 * adds its distance along the chainage.
 */

const RANGE_KEY = /^(ly_?trinh|chainage|station_?range)$/;

/** Every line feature with a chainage range ("Km126+484,93 – Km140+000"), across layers. */
function chainageLines(layers: readonly GeoLibreLayer[]) {
  return layers.flatMap((layer) =>
    layer.type === "geojson" && layer.geojson
      ? layer.geojson.features.flatMap((feature) => {
          if (feature.geometry?.type !== "LineString") return [];
          const range = Object.entries(feature.properties ?? {}).find(([key]) =>
            RANGE_KEY.test(foldText(key).replace(/\s+/g, "_")),
          );
          const stations = range ? chainages(String(range[1])) : [];
          return stations.length >= 2
            ? [{ path: feature.geometry.coordinates, from: stations[0], to: stations.at(-1)! }]
            : [];
        })
      : [],
  );
}

/** Kilometre posts: points with a numeric `station` in metres ("Mốc Km"). */
function kilometrePosts(layers: readonly GeoLibreLayer[]) {
  return layers
    .flatMap((layer) =>
      layer.type === "geojson" && layer.geojson
        ? layer.geojson.features.flatMap((feature) => {
            const station = Number(feature.properties?.station);
            return feature.geometry?.type === "Point" && Number.isFinite(station)
              ? [{ station, position: feature.geometry.coordinates }]
              : [];
          })
        : [],
    )
    .sort((a, b) => a.station - b.station);
}

/**
 * The motorway position at a chainage (metres): on a line whose chainage range
 * covers it, else straight between the two kilometre posts around it. Null
 * when the project carries neither.
 */
export function stationPosition(
  layers: readonly GeoLibreLayer[],
  station: number,
): LonLat | null {
  for (const line of chainageLines(layers)) {
    const position = positionAtChainage(line.path, line.from, line.to, station);
    if (position) return [position[0], position[1]];
  }
  const posts = kilometrePosts(layers);
  const after = posts.findIndex((post) => post.station >= station);
  if (after < 0) return null;
  const end = posts[after];
  if (end.station === station) return [end.position[0], end.position[1]];
  if (after === 0) return null;
  const start = posts[after - 1];
  const ratio = (station - start.station) / (end.station - start.station);
  return [
    start.position[0] + (end.position[0] - start.position[0]) * ratio,
    start.position[1] + (end.position[1] - start.position[1]) * ratio,
  ];
}

/** A Valhalla `/route` body for a loaded truck through the points in order. */
export function truckRouteBody(points: readonly LonLat[], weightTons: number) {
  return {
    locations: points.map(([lon, lat], index) => ({
      lon,
      lat,
      // Intermediate points shape the path without becoming stops.
      type: index === 0 || index === points.length - 1 ? "break" : "through",
    })),
    costing: "truck",
    costing_options: { truck: { weight: weightTons } },
    directions_options: { units: "kilometers" },
  };
}

export interface HaulRoute {
  coordinates: Position[];
  km: number;
}

/** Join the legs of a Valhalla response into one path and its length. */
export function parseHaulRoute(response: unknown): HaulRoute | null {
  const legs = (response as { trip?: { legs?: { shape?: string; summary?: { length?: number } }[] } })
    ?.trip?.legs;
  if (!Array.isArray(legs) || legs.length === 0) return null;
  const coordinates: Position[] = [];
  let km = 0;
  for (const leg of legs) {
    if (typeof leg?.shape !== "string") return null;
    const path = decodePolyline(leg.shape, 6);
    // Each leg starts where the previous ended.
    coordinates.push(...(coordinates.length ? path.slice(1) : path));
    km += typeof leg.summary?.length === "number" ? leg.summary.length : 0;
  }
  return coordinates.length >= 2 ? { coordinates, km } : null;
}

/** Distance along the motorway between two chainages, km. */
export function alongKm(fromStation: number | null, toStation: number | null): number {
  return fromStation === null || toStation === null ? 0 : Math.abs(toStation - fromStation) / 1000;
}

/** The index to insert a dragged-in point at, so the path keeps its order. */
export function insertionIndex(points: readonly LonLat[], point: LonLat): number {
  let best = 1;
  let bestCost = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const cost = distance(a, point) + distance(point, b) - distance(a, b);
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return best;
}

function distance([x1, y1]: LonLat, [x2, y2]: LonLat): number {
  const kx = Math.cos(((y1 + y2) / 2) * (Math.PI / 180));
  return Math.hypot((x2 - x1) * kx, y2 - y1);
}

export interface HaulRecord {
  sourceId: string;
  destinationId: string;
  /** Points the user dragged in to shape the road, between source and destination. */
  via: LonLat[];
  roadKm: number;
  /** Work site chainage beyond the destination's own, metres, when hauling on to it. */
  siteStation: number | null;
  alongKm: number;
}

/** A saved haul as a line feature for the routes layer. */
export function haulFeature(record: HaulRecord, coordinates: Position[]): Feature<LineString> {
  return {
    type: "Feature",
    id: `${record.sourceId}→${record.destinationId}`,
    geometry: { type: "LineString", coordinates },
    properties: {
      source_id: record.sourceId,
      destination_id: record.destinationId,
      road_km: Math.round(record.roadKm * 100) / 100,
      along_km: Math.round(record.alongKm * 100) / 100,
      total_km: Math.round((record.roadKm + record.alongKm) * 100) / 100,
      site_station: record.siteStation,
      via: JSON.stringify(record.via),
    },
  };
}

/** Read a saved haul back from its feature; null for anything else in the layer. */
export function haulRecord(feature: Feature): HaulRecord | null {
  const p = feature.properties ?? {};
  if (typeof p.source_id !== "string" || typeof p.destination_id !== "string") return null;
  let via: LonLat[] = [];
  try {
    const parsed: unknown = JSON.parse(String(p.via ?? "[]"));
    if (Array.isArray(parsed))
      via = parsed.filter(
        (item): item is LonLat =>
          Array.isArray(item) && item.length === 2 && item.every(Number.isFinite),
      );
  } catch {
    via = [];
  }
  return {
    sourceId: p.source_id,
    destinationId: p.destination_id,
    via,
    roadKm: Number(p.road_km) || 0,
    siteStation: Number.isFinite(Number(p.site_station)) && p.site_station !== null ? Number(p.site_station) : null,
    alongKm: Number(p.along_km) || 0,
  };
}
