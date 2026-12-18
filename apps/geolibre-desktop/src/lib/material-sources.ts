import { parseCoordinate, type LonLat } from "./material-coordinates";
import { chainages } from "./daily-report-data";

/**
 * The supply plan ("Phương án cung ứng vật tư") read into material sources.
 * The workbook keeps one row per source in "List mỏ", repeats sources per
 * material in the per-package "XL0x-MO" sheets (unit price, access chainage,
 * haul length), and allocates volumes per package and year in "Nhu cầu".
 * Everything here works on plain rows so it is tested without a workbook.
 */

export type Cooperation = "active" | "agreed" | "refused" | "unknown";

export interface SourcePrice {
  sheet: string;
  material: string;
  price: number;
  note: string;
}

export interface SourceAccess {
  sheet: string;
  material: string;
  /** "Km126+360" as written. */
  chainage: string;
  /** Metres along the motorway, or null when the cell holds no chainage. */
  station: number | null;
  /** Haul length written in the plan, km. */
  lengthKm: number | null;
  load: string;
}

export interface SourceAllocation {
  year: number;
  pkg: string;
  material: string;
  volume: number;
}

export interface MaterialSource {
  id: string;
  name: string;
  /** The "List mỏ" section the source sits under, e.g. "KHU VỰC GÓI THẦU EC04 & EC05 …". */
  area: string;
  location: string;
  owner: string;
  reserve: number | null;
  capacity: number | null;
  capacityRequested: number | null;
  supplyToProject: number | null;
  cooperationText: string;
  cooperation: Cooperation;
  note: string;
  /** Position from the workbook; null when it holds a link or nothing. */
  coordinates: LonLat | null;
  /** The cell as written, so a link can still be opened. */
  coordinatesText: string;
  /** Licence expiry from an "XL0x-MO" sheet. */
  licenceUntil: string;
  prices: SourcePrice[];
  access: SourceAccess[];
  allocations: SourceAllocation[];
  /** Sheets the source was read from. */
  sheets: string[];
}

export interface SupplyPlan {
  sources: MaterialSource[];
  /** Problems worth telling the user, in Vietnamese-neutral keys plus details. */
  warnings: SupplyWarning[];
}

export type SupplyWarning =
  | { kind: "missingSheet"; sheet: string }
  | { kind: "missingColumn"; sheet: string; column: string }
  | { kind: "negativeVolume"; source: string; year: number; pkg: string; volume: number };

type Row = readonly unknown[];
export type SheetRows = Record<string, readonly Row[]>;

export const SOURCE_LIST_SHEET = "List mỏ";
export const DEMAND_SHEET = "Nhu cầu";

/** Lowercase, no Vietnamese diacritics, single spaces. */
export function fold(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const pad = (value: number) => String(value).padStart(2, "0");

/** A cell as text. Dates use local calendar fields: SheetJS builds them at local midnight. */
const text = (value: unknown) =>
  value instanceof Date
    ? `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`
    : String(value ?? "")
        .replace(/\s+/g, " ")
        .trim();

/** A cell as a number: numbers pass, "1,000,000" and "1.045.000 ₫" parse, anything else is null. */
export function cellNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[₫đ\s]/gi, "");
  if (!/^-?[\d.,]+$/.test(cleaned)) return null;
  // Both separators: the last one is the decimal mark. One kind repeated: thousands.
  const lastDot = cleaned.lastIndexOf(".");
  const lastComma = cleaned.lastIndexOf(",");
  let normalized = cleaned;
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    normalized = cleaned.split(thousands).join("").replace(decimal, ".");
  } else if ((cleaned.match(/[.,]/g) ?? []).length > 1 || /[.,]\d{3}$/.test(cleaned)) {
    normalized = cleaned.replace(/[.,]/g, "");
  } else normalized = cleaned.replace(",", ".");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

const STOP_WORDS = new Set(["mo", "da", "cum", "nguon"]);

/** The words that identify a source: "Mỏ đá Ka Đơn" and "Mỏ Ka Đơn" both give "ka don". */
export function sourceKey(name: string): string {
  return fold(name.replace(/\(.*?\)/g, " "))
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(" ")
    .filter((word) => word && !STOP_WORDS.has(word))
    .join(" ");
}

export function classifyCooperation(value: string): Cooperation {
  const folded = fold(value);
  if (!folded) return "unknown";
  if (folded.startsWith("hop tac tich cuc")) return "active";
  if (folded.startsWith("dong thuan")) return "agreed";
  if (/^khong (hop tac|the|cap)/.test(folded)) return "refused";
  return "unknown";
}

const isRoman = (value: unknown) => /^[ivx]{1,4}$/i.test(text(value));

/** Index of the first row containing every wanted header, plus each header's column. */
function findHeader(
  rows: readonly Row[],
  wanted: Record<string, string>,
  limit = 12,
): { row: number; columns: Record<string, number>; missing: string[] } | null {
  for (let r = 0; r < Math.min(rows.length, limit); r++) {
    const cells = rows[r].map(fold);
    const columns: Record<string, number> = {};
    for (const [key, header] of Object.entries(wanted)) {
      const index = cells.findIndex((cell) => cell.startsWith(fold(header)));
      if (index >= 0) columns[key] = index;
    }
    const found = Object.keys(columns).length;
    if (found >= Math.ceil(Object.keys(wanted).length / 2)) {
      return {
        row: r,
        columns,
        missing: Object.entries(wanted)
          .filter(([key]) => columns[key] === undefined)
          .map(([, header]) => header),
      };
    }
  }
  return null;
}

const LIST_COLUMNS = {
  name: "Tên mỏ",
  location: "Địa điểm",
  owner: "Đơn vị chủ mỏ",
  reserve: "Trữ lượng",
  capacity: "Công suất năm",
  capacityRequested: "Đăng ký nâng công suất",
  supplyToProject: "Khối lượng cấp cho dự án",
  cooperation: "Tình trạng hợp tác",
  coordinates: "Tọa độ",
  note: "Ghi chú",
};

function emptySource(name: string, sheet: string): MaterialSource {
  return {
    id: sourceKey(name) || fold(name),
    name,
    area: "",
    location: "",
    owner: "",
    reserve: null,
    capacity: null,
    capacityRequested: null,
    supplyToProject: null,
    cooperationText: "",
    cooperation: "unknown",
    note: "",
    coordinates: null,
    coordinatesText: "",
    licenceUntil: "",
    prices: [],
    access: [],
    allocations: [],
    sheets: [sheet],
  };
}

function readSourceList(rows: readonly Row[], warnings: SupplyWarning[]): MaterialSource[] {
  const header = findHeader(rows, LIST_COLUMNS);
  if (!header || header.columns.name === undefined) {
    warnings.push({ kind: "missingColumn", sheet: SOURCE_LIST_SHEET, column: LIST_COLUMNS.name });
    return [];
  }
  for (const column of header.missing)
    warnings.push({ kind: "missingColumn", sheet: SOURCE_LIST_SHEET, column });
  const col = header.columns;
  const at = (row: Row, key: keyof typeof LIST_COLUMNS) =>
    col[key] === undefined ? undefined : row[col[key]];
  const sources: MaterialSource[] = [];
  let area = "";
  for (const row of rows.slice(header.row + 1)) {
    const name = text(at(row, "name"));
    if (isRoman(row[0]) && name) {
      area = name;
      continue;
    }
    // Unit rows under the header ("(m³)", "(m³ NK/năm)") and blank rows carry no source.
    if (!name || name.startsWith("(") || !/^\d+$/.test(text(row[0]))) continue;
    const coordinatesText = text(at(row, "coordinates"));
    const cooperationText = text(at(row, "cooperation"));
    sources.push({
      ...emptySource(name, SOURCE_LIST_SHEET),
      area,
      location: text(at(row, "location")),
      owner: text(at(row, "owner")),
      reserve: cellNumber(at(row, "reserve")),
      capacity: cellNumber(at(row, "capacity")),
      capacityRequested: cellNumber(at(row, "capacityRequested")),
      supplyToProject: cellNumber(at(row, "supplyToProject")),
      cooperationText,
      cooperation: classifyCooperation(cooperationText),
      note: text(at(row, "note")),
      coordinates: parseCoordinate(coordinatesText),
      coordinatesText,
    });
  }
  return sources;
}

/** Find the source a name refers to: same key first, then a unique key containing the other. */
export function matchSource(
  sources: readonly MaterialSource[],
  name: string,
): MaterialSource | undefined {
  const key = sourceKey(name);
  if (!key) return undefined;
  const exact = sources.find((source) => source.id === key);
  if (exact) return exact;
  const words = (value: string) => value.split(" ");
  const containing = sources.filter((source) => {
    const a = words(source.id);
    const b = words(key);
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    return short.every((word) => long.includes(word));
  });
  return containing.length === 1 ? containing[0] : undefined;
}

const PACKAGE_SHEET = /^XL\d+-MO$/i;

const PACKAGE_COLUMNS = {
  price: "Tại mỏ",
  priceNote: "Nguồn giá tại mỏ",
  name: "Tên mỏ",
  location: "Vị trí",
  licence: "Thời hạn khai thác",
  capacity: "Công suất năm",
  access: "Vị trí tiếp cận",
  length: "Chiều dài",
  load: "Tải trọng",
};

function readPackageSheet(
  sheet: string,
  rows: readonly Row[],
  sources: MaterialSource[],
  warnings: SupplyWarning[],
): void {
  const header = findHeader(rows, PACKAGE_COLUMNS);
  if (!header || header.columns.name === undefined) {
    warnings.push({ kind: "missingColumn", sheet, column: PACKAGE_COLUMNS.name });
    return;
  }
  const col = header.columns;
  const at = (row: Row, key: keyof typeof PACKAGE_COLUMNS) =>
    col[key] === undefined ? undefined : row[col[key]];
  let material = "";
  for (const row of rows.slice(header.row + 1)) {
    // A material row: a number or roman numeral in the first column and its name in the second.
    if (text(row[1]) && text(row[0])) {
      if (!isRoman(row[0])) material = text(row[1]);
      continue;
    }
    const name = text(at(row, "name"));
    if (!name || name.includes("…")) continue;
    let source = matchSource(sources, name);
    if (!source) {
      source = emptySource(name, sheet);
      sources.push(source);
    }
    if (!source.sheets.includes(sheet)) source.sheets.push(sheet);
    const location = text(at(row, "location"));
    if (!source.location && location && !/https?:\/\//i.test(location))
      source.location = location;
    if (!source.coordinates) {
      const position = parseCoordinate(location);
      if (position) {
        source.coordinates = position;
        source.coordinatesText = location;
      } else if (!source.coordinatesText && /https?:\/\//i.test(location))
        source.coordinatesText = location;
    }
    if (!source.licenceUntil) source.licenceUntil = text(at(row, "licence"));
    if (source.capacity === null) source.capacity = cellNumber(at(row, "capacity"));
    const price = cellNumber(at(row, "price"));
    if (price !== null && material)
      source.prices.push({ sheet, material, price, note: text(at(row, "priceNote")) });
    const chainage = text(at(row, "access"));
    if (chainage && material) {
      const [station] = chainages(chainage);
      source.access.push({
        sheet,
        material,
        chainage,
        station: station ?? null,
        lengthKm: cellNumber(at(row, "length")),
        load: text(at(row, "load")),
      });
    }
  }
}

function readDemand(rows: readonly Row[], sources: MaterialSource[], warnings: SupplyWarning[]) {
  // Row 1 names the years over their blocks; row 3 has "Tên mỏ"/"Khối lượng" per block.
  const yearOf = (cell: unknown) => /^nam\s*(\d{4})/.exec(fold(cell));
  const yearRow = rows.findIndex((row) => row.some((cell) => yearOf(cell)));
  if (yearRow < 0) return;
  const blocks: { year: number; name: number; volume: number }[] = [];
  const nameRow = rows.findIndex((row, i) => i > yearRow && row.some((c) => fold(c) === "ten mo"));
  if (nameRow < 0) return;
  rows[nameRow].forEach((cell, index) => {
    if (fold(cell) !== "ten mo") return;
    let year = 0;
    for (let c = index; c >= 0 && !year; c--) {
      const match = yearOf(rows[yearRow][c]);
      if (match) year = Number(match[1]);
    }
    if (year) blocks.push({ year, name: index, volume: index + 1 });
  });
  let pkg = "";
  let material = "";
  for (const row of rows.slice(nameRow + 1)) {
    const label = text(row[1]);
    if (fold(label).startsWith("goi thau")) {
      pkg = label.split(/\s+/).slice(2).join(" ");
      continue;
    }
    // "Tổng cộng" closes the allocation table; the summary by source below repeats it.
    if (fold(label).startsWith("tong")) break;
    if (label) {
      material = label;
      continue;
    }
    for (const block of blocks) {
      const name = text(row[block.name]);
      const volume = cellNumber(row[block.volume]);
      if (!name || volume === null || volume === 0) continue;
      const source = matchSource(sources, name);
      if (!source) continue;
      source.allocations.push({ year: block.year, pkg, material, volume });
      if (volume < 0)
        warnings.push({ kind: "negativeVolume", source: source.name, year: block.year, pkg, volume });
    }
  }
}

/** Read every source the supply plan mentions, merged by name across its sheets. */
export function parseSupplyPlan(sheets: SheetRows): SupplyPlan {
  const warnings: SupplyWarning[] = [];
  const list = sheets[SOURCE_LIST_SHEET];
  if (!list) warnings.push({ kind: "missingSheet", sheet: SOURCE_LIST_SHEET });
  const sources = list ? readSourceList(list, warnings) : [];
  for (const [name, rows] of Object.entries(sheets))
    if (PACKAGE_SHEET.test(name)) readPackageSheet(name, rows, sources, warnings);
  const demand = sheets[DEMAND_SHEET];
  if (demand) readDemand(demand, sources, warnings);
  else warnings.push({ kind: "missingSheet", sheet: DEMAND_SHEET });
  return { sources, warnings };
}

/** Read the workbook's sheets as raw rows; the parse above stays independent of the library. */
export async function readSupplyWorkbook(data: ArrayBuffer): Promise<SupplyPlan> {
  const XLSX = await import("@e965/xlsx");
  const workbook = XLSX.read(data, { type: "array", cellDates: true });
  const sheets: SheetRows = {};
  for (const name of workbook.SheetNames) {
    sheets[name.trim()] = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
      header: 1,
      raw: true,
      defval: null,
      blankrows: true,
    });
  }
  return parseSupplyPlan(sheets);
}
