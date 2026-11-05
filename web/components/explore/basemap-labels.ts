import type maplibregl from "maplibre-gl";

/**
 * Keep the basemap's place labels in English.
 *
 * The CARTO Positron style labels places with `{name_en}` at low zoom and
 * switches to `{name}` from z13-14, so panning reads in English and zooming
 * in silently flips town and city names to Urdu. That is the vector tiles,
 * not our data, and they carry both fields. This picks `name_en` and falls
 * back to the local name only where no English one was surveyed.
 *
 * Layers whose label is not a name (house numbers, road shields) are left
 * exactly as the style had them.
 */
export function applyLabelLanguage(map: maplibregl.Map): void {
  // The tiles behind the style carry "name:en" (colon form, OpenMapTiles/
  // Protomaps schema), while the CARTO style's own token says "name_en".
  // Cover both, then the transliteration, then the local script.
  const field = [
    "coalesce",
    ["get", "name_en"],
    ["get", "name:en"],
    ["get", "name:latin"],
    ["get", "name"],
  ];

  let layers: maplibregl.LayerSpecification[] = [];
  try {
    layers = map.getStyle()?.layers ?? [];
  } catch {
    return; // style not ready; the caller retries on the next load event
  }

  for (const layer of layers) {
    if (layer.type !== "symbol") continue;
    const current = (layer.layout as Record<string, unknown> | undefined)?.[
      "text-field"
    ];
    if (current == null) continue;
    if (!JSON.stringify(current).includes("name")) continue;
    try {
      map.setLayoutProperty(layer.id, "text-field", field as never);
    } catch {
      /* a layer that refuses the property keeps the style's own label */
    }
  }
}
