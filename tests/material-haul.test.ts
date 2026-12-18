import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GeoLibreLayer } from "@geolibre/core";
import type { FeatureCollection } from "geojson";
import {
  alongKm,
  haulFeature,
  haulRecord,
  insertionIndex,
  parseHaulRoute,
  stationPosition,
  truckRouteBody,
} from "../apps/geolibre-desktop/src/lib/material-haul";

const layer = (id: string, geojson: FeatureCollection) =>
  ({ id, name: id, type: "geojson", geojson, visible: true }) as unknown as GeoLibreLayer;

const motorway = layer("fronts", {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { Ly_trinh: "Km100+000 – Km102+000" },
      geometry: { type: "LineString", coordinates: [[108.0, 11.5], [108.02, 11.5]] },
    },
  ],
});
const posts = layer("posts", {
  type: "FeatureCollection",
  features: [110000, 111000, 112000].map((station, i) => ({
    type: "Feature",
    properties: { ly_trinh: `Km${station / 1000}`, station },
    geometry: { type: "Point", coordinates: [108.1 + i * 0.01, 11.6] },
  })),
});

// Valhalla encodes shapes as polyline6; these two legs are (lat, lon) pairs scaled by 1e6.
function encode(points: [number, number][]): string {
  let out = "";
  let last = [0, 0];
  for (const [lon, lat] of points) {
    for (const [i, value] of [lat, lon].entries()) {
      const scaled = Math.round(value * 1e6);
      let delta = scaled - last[i];
      last[i] = scaled;
      delta = delta < 0 ? ~(delta << 1) : delta << 1;
      while (delta >= 0x20) {
        out += String.fromCharCode((0x20 | (delta & 0x1f)) + 63);
        delta >>= 5;
      }
      out += String.fromCharCode(delta + 63);
    }
  }
  return out;
}

describe("stationPosition", () => {
  it("finds a chainage on the line whose range covers it", () => {
    const [lon, lat] = stationPosition([motorway], 101000)!;
    assert.ok(Math.abs(lon - 108.01) < 1e-6);
    assert.equal(lat, 11.5);
  });
  it("falls back to the kilometre posts around it", () => {
    assert.deepEqual(stationPosition([posts], 111000), [108.11, 11.6]);
    const [lon] = stationPosition([posts], 110500)!;
    assert.ok(Math.abs(lon - 108.105) < 1e-9);
  });
  it("returns null outside every range and post", () => {
    assert.equal(stationPosition([motorway, posts], 90000), null);
    assert.equal(stationPosition([motorway, posts], 130000), null);
  });
});

describe("routing", () => {
  it("asks for a loaded truck and passes through the dragged points", () => {
    const body = truckRouteBody([[108, 11], [108.1, 11.1], [108.2, 11.2]], 15);
    assert.equal(body.costing, "truck");
    assert.deepEqual(body.costing_options, { truck: { weight: 15 } });
    assert.deepEqual(
      body.locations.map((location) => location.type),
      ["break", "through", "break"],
    );
  });
  it("joins the legs into one path and sums their length", () => {
    const route = parseHaulRoute({
      trip: {
        legs: [
          { shape: encode([[108, 11], [108.05, 11.05]]), summary: { length: 7.5 } },
          { shape: encode([[108.05, 11.05], [108.1, 11.1]]), summary: { length: 8.25 } },
        ],
      },
    })!;
    assert.equal(route.km, 15.75);
    assert.deepEqual(route.coordinates, [[108, 11], [108.05, 11.05], [108.1, 11.1]]);
  });
  it("rejects a response without legs or shapes", () => {
    assert.equal(parseHaulRoute({}), null);
    assert.equal(parseHaulRoute({ trip: { legs: [{ summary: { length: 3 } }] } }), null);
  });
});

describe("haul records", () => {
  it("adds the distance along the motorway to a work site", () => {
    assert.equal(alongKm(126360, 140000), 13.64);
    assert.equal(alongKm(140000, 126360), 13.64);
    assert.equal(alongKm(null, 140000), 0);
  });
  it("inserts a dragged point into the nearest segment", () => {
    const points: [number, number][] = [[108, 11], [108.1, 11], [108.2, 11]];
    assert.equal(insertionIndex(points, [108.15, 11.01]), 2);
    assert.equal(insertionIndex(points, [108.04, 10.99]), 1);
  });
  it("round-trips a haul through its feature", () => {
    const record = {
      sourceId: "ka don",
      destinationId: "access:126360",
      via: [[108.05, 11.02]] as [number, number][],
      roadKm: 22.123,
      siteStation: 140000,
      alongKm: 13.64,
    };
    const feature = haulFeature(record, [[108, 11], [108.1, 11.1]]);
    assert.equal(feature.properties?.total_km, 35.76);
    assert.deepEqual(haulRecord(feature), { ...record, roadKm: 22.12 });
    assert.equal(haulRecord({ type: "Feature", properties: {}, geometry: null as never }), null);
  });
});
