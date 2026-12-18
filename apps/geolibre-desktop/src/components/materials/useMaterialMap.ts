import { registerMapClickClaim } from "@geolibre/core";
import * as maplibregl from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import type { LonLat } from "../../lib/material-coordinates";
import type { DashboardCamera } from "../../lib/progress-dashboard-map";

type Pick = (position: LonLat) => void;

/** One map click captured for placing a source or a destination; Escape cancels. */
export function useMapPick(camera: DashboardCamera | null) {
  const [pending, setPending] = useState<{ done: Pick } | null>(null);
  useEffect(() => {
    const map = camera?.getMap?.();
    if (!pending || !map) return;
    // Claim clicks so the identify popup and feature selection stay out of the way.
    const release = registerMapClickClaim(() => true);
    const canvas = map.getCanvas();
    const cursor = canvas.style.cursor;
    canvas.style.cursor = "crosshair";
    const click = (event: maplibregl.MapMouseEvent) => {
      setPending(null);
      pending.done([event.lngLat.lng, event.lngLat.lat]);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setPending(null);
    };
    map.on("click", click);
    window.addEventListener("keydown", key, true);
    return () => {
      release();
      canvas.style.cursor = cursor;
      map.off("click", click);
      window.removeEventListener("keydown", key, true);
    };
  }, [pending, camera]);
  return {
    picking: pending !== null,
    pick: useCallback((done: Pick) => setPending({ done }), []),
    cancel: useCallback(() => setPending(null), []),
  };
}

export interface PointHover {
  name: string;
  x: number;
  y: number;
}

/**
 * Hover names and click-to-select on the sources layer's points. The layer is
 * rendered by the map sync like any other, as source `source-<layer id>`.
 */
export function useSourcePoints(
  camera: DashboardCamera | null,
  layerId: string | undefined,
  enabled: boolean,
  onSelect: (sourceId: string) => void,
) {
  const [hover, setHover] = useState<PointHover | null>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  useEffect(() => {
    const map = camera?.getMap?.();
    if (!map || !layerId || !enabled) return;
    const source = `source-${layerId}`;
    const hit = (point: maplibregl.Point) =>
      map
        .queryRenderedFeatures(point)
        .find((feature) => feature.source === source && feature.geometry.type === "Point");
    const move = (event: maplibregl.MapMouseEvent) => {
      const feature = hit(event.point);
      map.getCanvas().style.cursor = feature?.properties?.kind === "source" ? "pointer" : "";
      setHover(
        feature
          ? { name: String(feature.properties?.name ?? ""), x: event.originalEvent.clientX, y: event.originalEvent.clientY }
          : null,
      );
    };
    const click = (event: maplibregl.MapMouseEvent) => {
      const feature = hit(event.point);
      if (feature?.properties?.kind === "source") select.current(String(feature.properties.source_id));
    };
    // The screen's map is for sources only: keep the identify popup off it.
    const release = registerMapClickClaim(() => true);
    map.on("mousemove", move);
    map.on("click", click);
    return () => {
      release();
      map.off("mousemove", move);
      map.off("click", click);
      map.getCanvas().style.cursor = "";
      setHover(null);
    };
  }, [camera, layerId, enabled]);
  return hover;
}

/**
 * Draggable markers for the points that shape a haul. Dragging one moves it;
 * right-clicking removes it; clicking the map while editing adds one.
 */
export function useViaMarkers(
  camera: DashboardCamera | null,
  via: readonly LonLat[] | null,
  onChange: (via: LonLat[]) => void,
  onAdd: (position: LonLat) => void,
) {
  const change = useRef(onChange);
  change.current = onChange;
  const add = useRef(onAdd);
  add.current = onAdd;
  useEffect(() => {
    const map = camera?.getMap?.();
    if (!map || !via) return;
    const markers = via.map((position, index) => {
      const element = document.createElement("div");
      element.className = "material-via-marker";
      const marker = new maplibregl.Marker({ element, draggable: true })
        .setLngLat(position)
        .addTo(map);
      marker.on("dragend", () => {
        const { lng, lat } = marker.getLngLat();
        change.current(via.map((item, i) => (i === index ? [lng, lat] : item)));
      });
      element.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        change.current(via.filter((_, i) => i !== index));
      });
      return marker;
    });
    const release = registerMapClickClaim(() => true);
    const click = (event: maplibregl.MapMouseEvent) =>
      add.current([event.lngLat.lng, event.lngLat.lat]);
    map.on("click", click);
    map.getCanvas().style.cursor = "crosshair";
    return () => {
      release();
      map.off("click", click);
      map.getCanvas().style.cursor = "";
      for (const marker of markers) marker.remove();
    };
  }, [camera, via]);
}

/** Frame a set of positions (sources, a route) in the screen's map slot. */
export function fitPoints(camera: DashboardCamera | null, points: readonly number[][]) {
  if (!camera || points.length === 0) return;
  const lons = points.map((point) => point[0]);
  const lats = points.map((point) => point[1]);
  const bounds: [number, number, number, number] = [
    Math.min(...lons),
    Math.min(...lats),
    Math.max(...lons),
    Math.max(...lats),
  ];
  const map = camera.getMap?.();
  if (!map) {
    camera.fitBounds(bounds);
    return;
  }
  map.resize();
  map.fitBounds(
    [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ],
    { padding: 60, maxZoom: 14, duration: 500 },
  );
}
