import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatCoordinate, parseCoordinate } from "../apps/geolibre-desktop/src/lib/material-coordinates";
import {
  cellNumber,
  classifyCooperation,
  matchSource,
  parseSupplyPlan,
  sourceKey,
  type SheetRows,
} from "../apps/geolibre-desktop/src/lib/material-sources";

// Hand-made rows shaped like the supply-plan template; names and figures are invented.
const LIST: SheetRows[string] = [
  ["Stt", "Tên mỏ", "Địa điểm", "Đơn vị chủ mỏ", "Trữ lượng", "Công suất năm", "Đăng ký nâng công suất", "Khối lượng cấp cho dự án", "Tình trạng hợp tác", "Tọa độ", "Ghi chú"],
  [null, null, null, null, "(m³)", "(m³ NK/năm)", "(m³ NK/năm)", "(m³ TP/năm)", null, null, null],
  ["I", "KHU VỰC A", null, null, null, null, null, null, null, null, null],
  [1, "Mỏ đá Sông Xanh", "Xã Một", "Công ty Một", 1000000, 100000, 68000, 100300, "Hợp tác tích cực: đã ký.", "11.787409, 108.377860", null],
  [2, "Mỏ đá Núi Đỏ", "Xã Hai", "Công ty Hai", "Chưa cập nhật", 25000, null, 750000, "Đồng thuận hợp tác: chưa ký.", null, "Chưa tìm thấy"],
  ["II", "KHU VỰC B", null, null, null, null, null, null, null, null, null],
  [3, "Mỏ đá Đồi Cát Khu A", "Phường Ba", "Công ty Ba", 2000000, 177000, null, null, "Không cấp cho DA: hết sản lượng.", "108.2, 11.5", null],
  [4, "Mỏ đá Đồi Cát Khu B", "Phường Ba", "Công ty Bốn", 500000, 67000, null, 65000, "Đồng thuận hợp tác.", null, null],
];

const PACKAGE: SheetRows[string] = [
  [null, "Lưu ý: toàn bộ đơn giá là trước vat"],
  ["Stt", "Nội dung", "Đơn giá mỏ", null, null, null, null, "Nguồn cấp"],
  [null, null, "Tại mỏ", "Nguồn giá tại mỏ", "Vận chuyển", "P.bổ chi phí", "Tổng cộng", "Tên mỏ/nguồn", "Vị trí", "Thời hạn khai thác", "Công suất năm", "FS/BS", "Vị trí tiếp cận dự án/trạm", "Loại đường", "Mô tả", "Chiều dài", "Cấp đường", "Tải trọng"],
  ["I", "Nhóm vật liệu về tuyến"],
  [4, "Cấp phối đá dăm loại 1"],
  [null, null, null, null, null, null, null, "Mỏ Sông Xanh", "https://maps.app.goo.gl/abc", new Date(2040, 9, 28), 100000, "FS", "Km126+360", null, null, 22, null, "15 tấn"],
  [null, null, 430000, "Công bố giá tháng 6", null, null, null, "Mỏ Núi Đỏ", "11°41'20.5\"N 108°28'26.5\"E", null, 25000, "BS", "KM173+042", null, null, "49,25", null, null],
  [null, null, null, null, null, null, null, "Mỏ Gió Lộng\n(QL 27)", null, null, 400000, "BS", "Km172+950", null, null, 67.35, null, null],
  [null, null, null, null, null, null, null, "Bãi trữ đá tại Km…", "Thôn 10", null, null, null, "Km126+360"],
];

const DEMAND: SheetRows[string] = [
  [null, null, null, null, "Năm 2026", null, null, null, "Năm 2027"],
  ["Stt", "Gói thầu", "Khu vực", "Tổng nhu cầu", "Nhu cầu", "Phương án cung ứng", null, null, "Nhu cầu", "Phương án cung ứng"],
  [null, null, null, null, null, "Tên mỏ", "Khối lượng (m3)", "Ghi chú", null, "Tên mỏ", "Khối lượng (m3)", "Ghi chú"],
  [1, "Gói thầu EC01", "Vùng A", 700000, 17000, null, null, null, 429000],
  [null, "Cấp phối đá dăm, đá 1x2", null, 544000, 17000],
  [null, null, null, null, null, "Mỏ đá Sông Xanh", 147500, null, null, "Mỏ đá Sông Xanh", 147500],
  [null, null, null, null, null, "Mỏ đá Đồi Cát Khu B", -199844, null, null, "Mỏ đá Núi Đỏ", 0],
  [null, "Tổng cộng", null, 700000],
  [null, null, null, null, null, "Mỏ đá Sông Xanh", 999999],
];

describe("parseCoordinate", () => {
  it("reads 'lat, lon' decimal degrees as [lon, lat]", () => {
    assert.deepEqual(parseCoordinate("11.78740906557207, 108.37786092293155"), [
      108.37786092293155, 11.78740906557207,
    ]);
  });
  it("accepts a pair written lon first", () => {
    assert.deepEqual(parseCoordinate("108.2, 11.5"), [108.2, 11.5]);
  });
  it("reads degrees, minutes and seconds with hemispheres", () => {
    const [lon, lat] = parseCoordinate(`11°41'20.5"N 108°28'26.5"E - Google Maps`)!;
    assert.ok(Math.abs(lat - 11.68903) < 1e-5);
    assert.ok(Math.abs(lon - 108.47403) < 1e-5);
  });
  it("returns null for links, text and positions outside Vietnam", () => {
    assert.equal(parseCoordinate("https://maps.app.goo.gl/abc"), null);
    assert.equal(parseCoordinate("Chưa tìm thấy"), null);
    assert.equal(parseCoordinate("48.85, 2.35"), null);
    assert.equal(parseCoordinate(null), null);
  });
  it("formats back as the plan writes it", () => {
    assert.equal(formatCoordinate([108.3778, 11.7874]), "11.787400, 108.377800");
  });
});

describe("supply plan helpers", () => {
  it("parses numbers as Excel shows them", () => {
    assert.equal(cellNumber(1045000), 1045000);
    assert.equal(cellNumber("1,045,000 ₫"), 1045000);
    assert.equal(cellNumber("1.045.000"), 1045000);
    assert.equal(cellNumber("49,25"), 49.25);
    assert.equal(cellNumber("15.75"), 15.75);
    assert.equal(cellNumber("Chưa cập nhật"), null);
  });
  it("classifies the cooperation status", () => {
    assert.equal(classifyCooperation("Hợp tác tích cực: Đã ký HĐNT"), "active");
    assert.equal(classifyCooperation("Đồng thuận nhưng CHƯA KÝ"), "agreed");
    assert.equal(classifyCooperation("Không hợp tác cấp DA"), "refused");
    assert.equal(classifyCooperation("Không thể cung ứng"), "refused");
    assert.equal(classifyCooperation("Không cấp cho DA"), "refused");
    assert.equal(classifyCooperation(""), "unknown");
  });
  it("keys a source by its distinctive words", () => {
    assert.equal(sourceKey("Mỏ đá Ka Đơn"), "ka don");
    assert.equal(sourceKey("Mỏ Ka Đơn"), "ka don");
    assert.equal(sourceKey("Mỏ Núi Dây (QL 28 B)"), "nui day");
    assert.equal(sourceKey("Cụm mỏ Dambri A-B"), "dambri a b");
  });
});

describe("parseSupplyPlan", () => {
  const plan = parseSupplyPlan({ "List mỏ": LIST, "XL01-MO": PACKAGE, "Nhu cầu": DEMAND });
  const byName = (name: string) => plan.sources.find((source) => source.name === name)!;

  it("reads every listed source with its area, figures and status", () => {
    const first = byName("Mỏ đá Sông Xanh");
    assert.equal(first.area, "KHU VỰC A");
    assert.equal(first.owner, "Công ty Một");
    assert.equal(first.reserve, 1000000);
    assert.equal(first.supplyToProject, 100300);
    assert.equal(first.cooperation, "active");
    assert.deepEqual(first.coordinates, [108.37786, 11.787409]);
    const second = byName("Mỏ đá Núi Đỏ");
    assert.equal(second.reserve, null);
    assert.equal(second.coordinates?.[1].toFixed(3), "11.689", "position taken from the XL sheet");
    assert.equal(byName("Mỏ đá Đồi Cát Khu A").area, "KHU VỰC B");
    assert.equal(byName("Mỏ đá Đồi Cát Khu A").cooperation, "refused");
  });

  it("merges the package sheet by name, adding sources only that sheet lists", () => {
    const first = byName("Mỏ đá Sông Xanh");
    assert.deepEqual(first.sheets, ["List mỏ", "XL01-MO"]);
    assert.equal(first.licenceUntil, "2040-10-28");
    assert.equal(first.coordinatesText, "11.787409, 108.377860", "a link never replaces a position");
    assert.deepEqual(first.access, [
      { sheet: "XL01-MO", material: "Cấp phối đá dăm loại 1", chainage: "Km126+360", station: 126360, lengthKm: 22, load: "15 tấn" },
    ]);
    const second = byName("Mỏ đá Núi Đỏ");
    assert.deepEqual(second.prices, [
      { sheet: "XL01-MO", material: "Cấp phối đá dăm loại 1", price: 430000, note: "Công bố giá tháng 6" },
    ]);
    assert.equal(second.access[0].station, 173042);
    assert.equal(second.access[0].lengthKm, 49.25);
    const extra = byName("Mỏ Gió Lộng (QL 27)");
    assert.deepEqual(extra.sheets, ["XL01-MO"]);
    assert.equal(extra.capacity, 400000);
    assert.equal(plan.sources.some((source) => source.name.includes("…")), false);
  });

  it("reads allocations per package and year, warning about negative volumes", () => {
    assert.deepEqual(byName("Mỏ đá Sông Xanh").allocations, [
      { year: 2026, pkg: "EC01", material: "Cấp phối đá dăm, đá 1x2", volume: 147500 },
      { year: 2027, pkg: "EC01", material: "Cấp phối đá dăm, đá 1x2", volume: 147500 },
    ]);
    assert.deepEqual(byName("Mỏ đá Núi Đỏ").allocations, [], "zero volumes are skipped");
    assert.deepEqual(plan.warnings, [
      { kind: "negativeVolume", source: "Mỏ đá Đồi Cát Khu B", year: 2026, pkg: "EC01", volume: -199844 },
    ]);
  });

  it("does not guess between two sources a short name could mean", () => {
    assert.equal(matchSource(plan.sources, "Mỏ đá Đồi Cát"), undefined);
    assert.equal(matchSource(plan.sources, "Đồi Cát Khu B")?.name, "Mỏ đá Đồi Cát Khu B");
  });

  it("reports missing sheets", () => {
    assert.deepEqual(parseSupplyPlan({}).warnings, [
      { kind: "missingSheet", sheet: "List mỏ" },
      { kind: "missingSheet", sheet: "Nhu cầu" },
    ]);
  });
});
