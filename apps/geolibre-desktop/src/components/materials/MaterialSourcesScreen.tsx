import { useAppStore } from "@geolibre/core";
import { Button } from "@geolibre/ui";
import { ArrowLeft, FileSpreadsheet, Maximize2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { dialogOpen } from "../../lib/daily-report-board";
import {
  importedState,
  readSourcesState,
  sourcesGeoJson,
  sourcesLayer,
  type SourcesState,
} from "../../lib/material-layers";
import {
  closeMaterialSources,
  isMaterialSourcesOpen,
  MATERIAL_SOURCES_ATTRIBUTE,
  subscribeMaterialSources,
} from "../../lib/material-sources-screen";
import { readSupplyWorkbook, type SupplyWarning } from "../../lib/material-sources";
import { isNetworkDashboardOpen, subscribeNetworkDashboard } from "../../lib/network-dashboard-screen";
import type { DashboardCamera } from "../../lib/progress-dashboard-map";
import { HaulPanel } from "./HaulPanel";
import { saveSourcesState } from "./material-store";
import { SourceCard } from "./SourceCard";
import { SourceList } from "./SourceList";
import { fitPoints, useMapPick, useSourcePoints } from "./useMaterialMap";

/** Material sources: the plan's quarries on the map, their details, and truck hauls to the site. */
export function MaterialSourcesScreen({ camera }: { camera: DashboardCamera | null }) {
  const open = useSyncExternalStore(subscribeMaterialSources, isMaterialSourcesOpen);
  // One full-screen view at a time: the road network dashboard pins the same map.
  useEffect(
    () =>
      subscribeNetworkDashboard(() => {
        if (isNetworkDashboardOpen()) closeMaterialSources();
      }),
    [],
  );
  useEffect(() => {
    if (!open) return;
    window.dispatchEvent(new Event("resize"));
    return () => {
      document.documentElement.removeAttribute(MATERIAL_SOURCES_ATTRIBUTE);
      window.dispatchEvent(new Event("resize"));
    };
  }, [open]);
  return open ? <Screen camera={camera} /> : null;
}

interface LoadMessage {
  error?: string;
  count?: number;
  fileName?: string;
  warnings: SupplyWarning[];
}

function Screen({ camera }: { camera: DashboardCamera | null }) {
  const { t } = useTranslation();
  const layers = useAppStore((store) => store.layers);
  const layer = sourcesLayer(layers);
  const state = useMemo(() => readSourcesState(layer), [layer]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = state?.sources.find((source) => source.id === selectedId) ?? null;
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<LoadMessage | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const { picking, pick } = useMapPick(camera);

  useEffect(() => {
    document.documentElement.setAttribute(MATERIAL_SOURCES_ATTRIBUTE, selected ? "detail" : "list");
    window.dispatchEvent(new Event("resize"));
  }, [selected]);
  useEffect(() => setEditing(false), [selectedId]);

  const hover = useSourcePoints(camera, layer?.id, !picking && !editing, setSelectedId);
  const fitAll = useCallback(() => {
    if (state) fitPoints(camera, sourcesGeoJson(state).features.map((f) => f.geometry.coordinates));
  }, [camera, state]);
  const framed = useRef(false);
  useEffect(() => {
    if (framed.current || !state) return;
    framed.current = true;
    // After the map has been resized into its slot.
    const timer = window.setTimeout(fitAll, 50);
    return () => window.clearTimeout(timer);
  }, [state, fitAll]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Picking a point handles its own Escape before this listener runs.
      if (event.key !== "Escape" || dialogOpen(document)) return;
      event.preventDefault();
      if (editing) setEditing(false);
      else if (selectedId) setSelectedId(null);
      else closeMaterialSources();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, selectedId]);

  async function load(file: File) {
    try {
      const plan = await readSupplyWorkbook(await file.arrayBuffer());
      if (plan.sources.length === 0) {
        setMessage({ error: t("materialSources.noSources"), warnings: plan.warnings });
        return;
      }
      const next = importedState(state, plan, file.name);
      saveSourcesState(next, t("materialSources.sourcesLayer"));
      framed.current = false;
      setMessage({ count: next.sources.length, fileName: file.name, warnings: plan.warnings });
    } catch (reason) {
      setMessage({
        error: t("materialSources.loadError", { message: (reason as Error).message }),
        warnings: [],
      });
    }
  }

  const place = (target: SourcesState, id: string) =>
    pick((position) =>
      saveSourcesState(
        { ...target, placed: { ...target.placed, [id]: position } },
        t("materialSources.sourcesLayer"),
      ),
    );

  return (
    <>
      <header className="material-sources-header flex items-center gap-2 border-b border-header bg-header px-3 text-header-foreground">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold uppercase leading-tight tracking-wide">
            {t("materialSources.title")}
          </h1>
          <p className="truncate text-xs opacity-80">
            {state ? state.fileName : t("materialSources.subtitle")}
          </p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".xlsx,.xlsm,.xls"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void load(file);
          }}
        />
        <Button size="sm" variant="secondary" onClick={() => fileInput.current?.click()}>
          <FileSpreadsheet className="h-3.5 w-3.5 lg:me-1.5" />
          <span className="sr-only lg:not-sr-only">{t("materialSources.load")}</span>
        </Button>
        <Button size="sm" variant="secondary" disabled={!state} onClick={fitAll}>
          <Maximize2 className="h-3.5 w-3.5 lg:me-1.5" />
          <span className="sr-only lg:not-sr-only">{t("materialSources.fitAll")}</span>
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="text-header-foreground hover:bg-header-foreground/10"
          aria-label={t("materialSources.close")}
          onClick={closeMaterialSources}
        >
          <X className="h-5 w-5" />
        </Button>
      </header>

      <aside className="material-sources-list flex flex-col border-e bg-background">
        {message && <LoadNotice message={message} onDismiss={() => setMessage(null)} />}
        {state ? (
          <SourceList state={state} selectedId={selectedId} onSelect={setSelectedId} />
        ) : (
          <div className="p-4 text-sm text-muted-foreground">
            <p>{t("materialSources.empty")}</p>
            <Button size="sm" className="mt-3" onClick={() => fileInput.current?.click()}>
              {t("materialSources.load")}
            </Button>
          </div>
        )}
      </aside>

      <aside className="material-sources-panel overflow-y-auto border-s bg-background p-3">
        {state && selected ? (
          <div className="space-y-3">
            <Button size="sm" variant="ghost" className="-ms-2" onClick={() => setSelectedId(null)}>
              <ArrowLeft className="me-1 h-3.5 w-3.5 rtl:rotate-180" />
              {t("materialSources.back")}
            </Button>
            <SourceCard
              source={selected}
              state={state}
              picking={picking}
              onPlace={() => place(state, selected.id)}
            />
            <HaulPanel
              key={selected.id}
              source={selected}
              state={state}
              layers={layers}
              camera={camera}
              picking={picking}
              pick={pick}
              editing={editing}
              onEditingChange={setEditing}
            />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {state ? t("materialSources.selectHint") : t("materialSources.empty")}
          </p>
        )}
      </aside>

      {picking && (
        <div className="material-sources-picking pointer-events-none rounded-md bg-foreground/85 px-3 py-1.5 text-sm text-background shadow">
          {t("materialSources.placing")}
        </div>
      )}
      {hover && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-w-xs rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-lg"
          style={{ left: hover.x + 12, top: hover.y + 12 }}
        >
          {hover.name}
        </div>
      )}
    </>
  );
}

function LoadNotice({ message, onDismiss }: { message: LoadMessage; onDismiss: () => void }) {
  const { t } = useTranslation();
  const warning = (item: SupplyWarning) =>
    item.kind === "negativeVolume"
      ? t("materialSources.warning.negativeVolume", item)
      : item.kind === "missingColumn"
        ? t("materialSources.warning.missingColumn", item)
        : t("materialSources.warning.missingSheet", item);
  return (
    <div
      role="status"
      className={`m-2 rounded-md border p-2 text-xs ${message.error ? "border-destructive/50 text-destructive" : ""}`}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1">
          {message.error ??
            t("materialSources.loaded", { count: message.count, file: message.fileName })}
        </p>
        <button
          type="button"
          aria-label={t("materialSources.dismiss")}
          className="opacity-60 hover:opacity-100"
          onClick={onDismiss}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {message.warnings.length > 0 && (
        <details className="mt-1 text-amber-700 dark:text-amber-400">
          <summary>{t("materialSources.warnings", { count: message.warnings.length })}</summary>
          <ul className="mt-1 list-disc ps-4">
            {message.warnings.map((item, index) => (
              <li key={index}>{warning(item)}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

