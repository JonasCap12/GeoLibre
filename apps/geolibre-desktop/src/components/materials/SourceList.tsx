import { MapPin, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  COOPERATION_COLORS,
  sourcePosition,
  sourcesByArea,
  type SourcesState,
} from "../../lib/material-layers";
import { fold, type Cooperation } from "../../lib/material-sources";

const FILTERS: (Cooperation | "all")[] = ["all", "active", "agreed", "refused"];

interface SourceListProps {
  state: SourcesState;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Sources grouped by the plan's areas, filtered by status and a name search. */
export function SourceList({ state, selectedId, onSelect }: SourceListProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Cooperation | "all">("all");
  const groups = useMemo(() => {
    const needle = fold(query);
    const shown = state.sources.filter(
      (source) =>
        (filter === "all" || source.cooperation === filter) &&
        (!needle || fold(`${source.name} ${source.owner} ${source.location}`).includes(needle)),
    );
    return sourcesByArea(shown);
  }, [state.sources, query, filter]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b p-3">
        <label className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-sm">
          <Search className="h-3.5 w-3.5 shrink-0 opacity-60" />
          <input
            className="min-w-0 flex-1 bg-transparent outline-none"
            placeholder={t("materialSources.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div role="radiogroup" aria-label={t("materialSources.filter")} className="flex flex-wrap gap-1">
          {FILTERS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={filter === value}
              onClick={() => setFilter(value)}
              className={`rounded-full border px-2 py-0.5 text-xs ${filter === value ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
            >
              {t(`materialSources.status.${value}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.map(({ area, sources }) => (
          <section key={area || "none"}>
            <h2 className="sticky top-0 bg-muted px-3 py-1.5 text-xs font-semibold uppercase text-muted-foreground">
              {area || t("materialSources.otherSheets")}
            </h2>
            <ul>
              {sources.map((source) => {
                const placed = sourcePosition(state, source) !== null;
                return (
                  <li key={source.id}>
                    <button
                      type="button"
                      onClick={() => onSelect(source.id)}
                      aria-current={selectedId === source.id}
                      className={`flex w-full items-start gap-2 border-b px-3 py-2 text-start text-sm hover:bg-muted ${selectedId === source.id ? "bg-muted" : ""}`}
                    >
                      <span
                        aria-hidden
                        className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: COOPERATION_COLORS[source.cooperation] }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{source.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {source.owner || source.location || t(`materialSources.status.${source.cooperation}`)}
                        </span>
                      </span>
                      {!placed && (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-amber-600">
                          <MapPin className="h-3 w-3" />
                          {t("materialSources.noPosition")}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {groups.length === 0 && (
          <p className="p-3 text-sm text-muted-foreground">{t("materialSources.noMatch")}</p>
        )}
      </div>
    </div>
  );
}
