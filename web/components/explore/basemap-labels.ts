import type maplibregl from "maplibre-gl";
import type { Locale } from "@/lib/i18n/config";

/**
 * Make the basemap's place labels follow the reader's language.
 *
 * The CARTO Positron style labels places with `{name_en}` at low zoom and
 * switches to `{name}` from z13-14 — so panning is in English and zooming in
 * silently flips town and city names to Urdu, in both language modes. That is
 * most of the "names are mixed" problem, and it is not our data: it is the
 * vector tiles, which carry both fields.
 *
 * So we set the field ourselves, with a coalesce either way round: English
 * mode prefers `name_en` and falls back to the local name where no English
 * one was surveyed; Urdu mode prefers the local name and falls back to
 * English. Nothing is translated here — only chosen between what the tiles
 * already hold.
 *
 * Layers whose label is not a name (house numbers, shields) are left alone.
 */
export function applyLabelLanguage(map: maplibregl.Map, locale: Locale): void {
  const field =
    locale === "ur"
      ? ["coalesce", ["get", "name"], ["get", "name_en"]]
      : ["coalesce", ["get", "name_en"], ["get", "name"]];

  let layers: maplibregl.LayerSpecification[] = [];
  try {
    layers = map.getStyle()?.layers ?? [];
  } catch {
    return; // style not ready; caller retries on the next load event
  }

  for (const layer of layers) {
    if (layer.type !== "symbol") continue;
    const current = (layer.layout as Record<string, unknown> | undefined)?.[
      "text-field"
    ];
    if (current == null) continue;
    // only relabel layers that are actually showing a name
    if (!JSON.stringify(current).includes("name")) continue;
    try {
      map.setLayoutProperty(layer.id, "text-field", field as never);
    } catch {
      /* a layer that refuses the property is left as the style had it */
    }
  }
}
