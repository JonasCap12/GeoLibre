import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { useAppStore } from "@geolibre/core";
import {
  deleteHaul,
  saveHaul,
  saveSourcesState,
} from "../apps/geolibre-desktop/src/components/materials/material-store";
import { haulFeature, haulRecord } from "../apps/geolibre-desktop/src/lib/material-haul";
import {
  HAUL_COLOR,
  readSourcesState,
  routesLayer,
  sourcesLayer,
  type SourcesState,
} from "../apps/geolibre-desktop/src/lib/material-layers";
import type { MaterialSource } from "../apps/geolibre-desktop/src/lib/material-sources";

// Invented sources: the real supply plan is company data and stays out of the repo.
function source(id: string, coordinates: [number, number] | null): MaterialSource {
  return {
    id,
    name: `Mỏ ${id}`,
    area: "Khu thử",
    location: "",
    owner: "",
    reserve: null,
    capacity: null,
    capacityRequested: null,
    supplyToProject: null,
    cooperationText: "",
    cooperation: "unknown",
    note: "",
    coordinates,
    coordinatesText: "",
    licenceUntil: "",
    prices: [],
    access: [],
    allocations: [],
    sheets: [],
  };
}

function state(sources: MaterialSource[]): SourcesState {
  return { version: 1, fileName: "thu.xlsx", sources, placed: {}, destinations: [] };
}

const haul = (destinationId: string, roadKm: number) =>
  haulFeature(
    { sourceId: "song xanh", destinationId, via: [], roadKm, siteStation: null, alongKm: 0 },
    [
      [108.1, 11.1],
      [108.2, 11.2],
    ],
  );

describe("material store", () => {
  beforeEach(() => useAppStore.setState({ layers: [] }));

  it("creates the sources layer with simplestyle on even when no source has a position", () => {
    saveSourcesState(state([source("nui do", null)]), "Nguồn mỏ");
    const layer = sourcesLayer(useAppStore.getState().layers);
    assert.ok(layer);
    assert.equal(layer.style.simpleStyleEnabled, true);
    assert.equal(layer.geojson?.features.length, 0);
    assert.equal(readSourcesState(layer)?.sources[0].id, "nui do");
  });

  it("updates the same sources layer on a later save", () => {
    saveSourcesState(state([source("nui do", null)]), "Nguồn mỏ");
    const placed = { ...state([source("nui do", null)]), placed: { "nui do": [108, 11] as [number, number] } };
    saveSourcesState(placed, "Nguồn mỏ");
    const layers = useAppStore.getState().layers;
    assert.equal(layers.length, 1);
    assert.equal(sourcesLayer(layers)?.geojson?.features.length, 1);
  });

  it("colours hauls orange and replaces a haul to the same destination", () => {
    saveHaul(haul("access:126484", 12.3), "Tuyến vận chuyển");
    saveHaul(haul("plant:a", 4), "Tuyến vận chuyển");
    saveHaul(haul("access:126484", 15.6), "Tuyến vận chuyển");
    const layer = routesLayer(useAppStore.getState().layers);
    assert.ok(layer);
    assert.equal(layer.style.simpleStyleEnabled, true);
    const features = layer.geojson?.features ?? [];
    assert.equal(features.length, 2);
    assert.ok(features.every((feature) => feature.properties?.stroke === HAUL_COLOR));
    const records = features.map((feature) => haulRecord(feature));
    assert.deepEqual(
      records.map((record) => [record?.destinationId, record?.roadKm]),
      [
        ["plant:a", 4],
        ["access:126484", 15.6],
      ],
    );
  });

  it("deletes one haul by its feature id", () => {
    saveHaul(haul("access:126484", 12.3), "Tuyến vận chuyển");
    saveHaul(haul("plant:a", 4), "Tuyến vận chuyển");
    deleteHaul("song xanh→plant:a");
    const features = routesLayer(useAppStore.getState().layers)?.geojson?.features ?? [];
    assert.deepEqual(
      features.map((feature) => feature.properties?.destination_id),
      ["access:126484"],
    );
  });
});
