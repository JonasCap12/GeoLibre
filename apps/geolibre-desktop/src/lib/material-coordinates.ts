/** A longitude/latitude pair in WGS84 degrees. */
export type LonLat = [number, number];

// Vietnam's mainland extent, with a margin; a pair outside it is swapped or rejected.
const LAT_RANGE = [7, 24] as const;
const LON_RANGE = [101, 118] as const;

const inside = (value: number, [lo, hi]: readonly [number, number]) => value >= lo && value <= hi;

/** Order a pair as [lon, lat]; spreadsheets usually write "lat, lon" as Google Maps copies it. */
function orient(a: number, b: number): LonLat | null {
  if (inside(a, LAT_RANGE) && inside(b, LON_RANGE)) return [b, a];
  if (inside(b, LAT_RANGE) && inside(a, LON_RANGE)) return [a, b];
  return null;
}

function dmsValue(degrees: string, minutes?: string, seconds?: string, hemisphere?: string) {
  const value =
    Number(degrees) + Number(minutes ?? 0) / 60 + Number((seconds ?? "0").replace(",", ".")) / 3600;
  return /[SW]/i.test(hemisphere ?? "") ? -value : value;
}

/**
 * Read a coordinate written in a supply-plan cell: decimal degrees
 * ("11.7874, 108.3778") or degrees-minutes-seconds as Google Maps shows them
 * ("11°41'20.5"N 108°28'26.5"E"). Links and free text yield null, so the user
 * places that source on the map instead.
 */
export function parseCoordinate(value: unknown): LonLat | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || /https?:\/\//i.test(text)) return null;

  const dms = [
    ...text.matchAll(
      /(\d{1,3})\s*°\s*(?:(\d{1,2})\s*['′]\s*)?(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:"|″|'')\s*)?([NSEW])/gi,
    ),
  ];
  if (dms.length >= 2) {
    const values = dms.slice(0, 2).map((m) => ({
      value: dmsValue(m[1], m[2], m[3], m[4]),
      isLat: /[NS]/i.test(m[4]),
    }));
    const lat = values.find((v) => v.isLat)?.value;
    const lon = values.find((v) => !v.isLat)?.value;
    return lat !== undefined && lon !== undefined ? orient(lat, lon) : null;
  }

  const numbers = text.match(/-?\d+(?:\.\d+)?/g);
  if (!numbers || numbers.length !== 2) return null;
  return orient(Number(numbers[0]), Number(numbers[1]));
}

/** Format [lon, lat] the way the plan writes it ("lat, lon"), six decimals. */
export function formatCoordinate([lon, lat]: LonLat): string {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}
