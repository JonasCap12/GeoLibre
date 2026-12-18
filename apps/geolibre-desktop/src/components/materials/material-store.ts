import { useAppStore } from "@geolibre/core";
import type { Feature, FeatureCollection, LineString } from "geojson";
import {
  HAUL_COLOR,
  ROUTES_KIND,
  routesLayer,
  SOURCES_KIND,
  sourcesGeoJson,
  sourcesLayer,
  type SourcesState,
} from "../../lib/material-layers";

/**
 * Create a layer that colours its features from their simplestyle properties.
 * The store only turns simplestyle on when the first features already carry it,
 * and the sources layer can start empty (no source has a position yet).
 */
function addStyledLayer(name: string, geojson: FeatureCollection, metadata: Record<string, unknown>) {
  const store = useAppStore.getState();
  const id = store.addGeoJsonLayer(name, geojson, undefined, null, { metadata });
  const layer = useAppStore.getState().layers.find((item) => item.id === id);
  if (layer && !layer.style.simpleStyleEnabled) {
    store.updateLayer(id, { style: { ...layer.style, simpleStyleEnabled: true } });
  }
}

/** Write the sources state into its layer, creating the layer on first import. */
export function saveSourcesState(state: SourcesState, layerName: string): void {
  const store = useAppStore.getState();
  const layer = sourcesLayer(store.layers);
  const geojson = sourcesGeoJson(state);
  if (!layer) {
    addStyledLayer(layerName, geojson, { sourceKind: SOURCES_KIND, materialSources: state });
    return;
  }
  store.updateLayer(layer.id, {
    geojson,
    metadata: { ...layer.metadata, materialSources: state },
  });
}

/** Add or replace one haul (keyed by its feature id) in the routes layer. */
export function saveHaul(haul: Feature<LineString>, layerName: string): void {
  const feature: Feature<LineString> = {
    ...haul,
    properties: { ...haul.properties, stroke: HAUL_COLOR, "stroke-width": 4 },
  };
  const store = useAppStore.getState();
  const layer = routesLayer(store.layers);
  if (!layer) {
    addStyledLayer(layerName, { type: "FeatureCollection", features: [feature] }, { sourceKind: ROUTES_KIND });
    return;
  }
  const features = (layer.geojson?.features ?? []).filter((item) => item.id !== feature.id);
  store.updateLayer(layer.id, {
    geojson: { type: "FeatureCollection", features: [...features, feature] },
  });
}

export function deleteHaul(featureId: string): void {
  const store = useAppStore.getState();
  const layer = routesLayer(store.layers);
  if (!layer?.geojson) return;
  store.updateLayer(layer.id, {
    geojson: {
      type: "FeatureCollection",
      features: layer.geojson.features.filter((item) => item.id !== featureId),
    },
  });
}
