import { Button } from "@geolibre/ui";
import { ExternalLink, MapPin } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatCoordinate } from "../../lib/material-coordinates";
import { COOPERATION_COLORS, sourcePosition, type SourcesState } from "../../lib/material-layers";
import type { MaterialSource } from "../../lib/material-sources";

export function useNumber() {
  const { i18n } = useTranslation();
  return useMemo(
    () => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }).format,
    [i18n.language],
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

interface SourceCardProps {
  source: MaterialSource;
  state: SourcesState;
  picking: boolean;
  onPlace: () => void;
}

/** Everything the supply plan says about one source. */
export function SourceCard({ source, state, picking, onPlace }: SourceCardProps) {
  const { t } = useTranslation();
  const n = useNumber();
  const position = sourcePosition(state, source);
  const link = /^https?:\/\//i.test(source.coordinatesText) ? source.coordinatesText : null;
  const placedByUser = Boolean(state.placed[source.id]);
  const volume = (value: number | null, perYear = false) =>
    value === null
      ? "—"
      : t(perYear ? "materialSources.unit.m3PerYear" : "materialSources.unit.m3", { value: n(value) });

  return (
    <section className="space-y-3">
      <header>
        <h2 className="text-base font-semibold leading-tight">{source.name}</h2>
        <p className="mt-1 flex items-center gap-1.5 text-xs">
          <span
            aria-hidden
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: COOPERATION_COLORS[source.cooperation] }}
          />
          <span className="shrink-0">{t(`materialSources.status.${source.cooperation}`)}</span>
          {source.area && <span className="min-w-0 truncate text-muted-foreground">· {source.area}</span>}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <MapPin className="h-3.5 w-3.5 opacity-60" />
        {position ? (
          <span className="font-mono text-xs">{formatCoordinate(position)}</span>
        ) : (
          <span className="text-amber-600">{t("materialSources.noPosition")}</span>
        )}
        {placedByUser && (
          <span className="text-xs text-muted-foreground">{t("materialSources.placedByUser")}</span>
        )}
        <Button size="sm" variant="outline" disabled={picking} onClick={onPlace}>
          {position ? t("materialSources.move") : t("materialSources.place")}
        </Button>
        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary underline"
          >
            <ExternalLink className="h-3 w-3" />
            {t("materialSources.openLink")}
          </a>
        )}
      </div>

      <dl>
        {source.location && <Field label={t("materialSources.field.location")}>{source.location}</Field>}
        {source.owner && <Field label={t("materialSources.field.owner")}>{source.owner}</Field>}
        <Field label={t("materialSources.field.reserve")}>{volume(source.reserve)}</Field>
        <Field label={t("materialSources.field.capacity")}>{volume(source.capacity, true)}</Field>
        {source.capacityRequested !== null && (
          <Field label={t("materialSources.field.capacityRequested")}>
            {volume(source.capacityRequested, true)}
          </Field>
        )}
        <Field label={t("materialSources.field.supply")}>{volume(source.supplyToProject, true)}</Field>
        {source.licenceUntil && (
          <Field label={t("materialSources.field.licence")}>{source.licenceUntil}</Field>
        )}
        {source.cooperationText && (
          <Field label={t("materialSources.field.cooperation")}>{source.cooperationText}</Field>
        )}
        {source.note && <Field label={t("materialSources.field.note")}>{source.note}</Field>}
        <Field label={t("materialSources.field.sheets")}>{source.sheets.join(", ")}</Field>
      </dl>

      {source.prices.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">{t("materialSources.prices")}</h3>
          <ul className="mt-1 space-y-0.5 text-sm">
            {source.prices.map((price, index) => (
              <li key={index}>
                {price.material}: {t("materialSources.unit.price", { value: n(price.price) })}
                {price.note && <span className="text-muted-foreground"> · {price.note}</span>}
                <span className="text-muted-foreground"> ({price.sheet})</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {source.allocations.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold">{t("materialSources.allocations")}</h3>
          <table className="mt-1 w-full text-sm">
            <tbody>
              {source.allocations.map((allocation, index) => (
                <tr key={index} className={allocation.volume < 0 ? "text-destructive" : ""}>
                  <td className="pe-2">{allocation.year}</td>
                  <td className="pe-2">{allocation.pkg}</td>
                  <td className="pe-2 text-muted-foreground">{allocation.material}</td>
                  <td className="text-end tabular-nums">{volume(allocation.volume)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
