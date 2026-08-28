import type maplibregl from "maplibre-gl";

/**
 * The Ladakh depiction, drawn the same way on every map.
 *
 * WHY THIS EXISTS AT ALL
 *
 * Ladakh is disputed territory. Its status is unresolved and different states
 * require different depictions of it; a map published from Pakistan that omits
 * the region, or draws it as somebody else's settled territory, is a compliance
 * problem rather than a design choice. So it is drawn, as part of the map, on
 * every view that shows the country.
 *
 * WHY LADAKH AND NOTHING ELSE
 *
 * Azad Kashmir, Gilgit-Baltistan, the Kashmir Valley and Jammu are already
 * inside the AJK/GB zone in provinces.geojson - a point-in-polygon check puts
 * Muzaffarabad, Gilgit, Skardu, Srinagar and Jammu all within it - so they are
 * already drawn as Pakistan and already carry the province colour. This file
 * used to depict them a second time, which laid a flat grey over ground the map
 * was highlighting, and that is exactly what it looked like. The polygon here is
 * built vertex for vertex onto AJK/GB's own eastern edge, so the two cannot
 * overlap and nothing already highlighted can be greyed out again.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 * It carries no data. Not a demand figure, not a plant, not a district, not a
 * shade on a choropleth ramp that would imply one. We have no measurements for
 * this ground and inventing some to make the map look complete would be the one
 * thing worse than leaving it blank. The fill is the same flat "no data" tone
 * the rest of the page uses for a district it knows nothing about.
 *
 * WHY THE OUTLINE IS DASHED
 *
 * A dashed boundary is the standard signal for a line that is not settled, and
 * it is doing two jobs here: it marks the region out clearly, which is the
 * point, and it stops the drawing from asserting a surveyed border that neither
 * we nor anybody else can currently draw as fact. The eastern arc is an
 * approximation and says so in its own feature properties; the western edge is
 * not, being taken straight from the province boundary it abuts.
 */

/** Muted slate. Reads on the light basemap without competing with the network. */
const OUTLINE = "#6B7680";

/* The ids keep their original names so the demand view's ramp swap, which
   targets the fill by id, keeps working. */
export const DISPUTED_SOURCE = "kashmir-ext";
export const DISPUTED_FILL = "kashmir-ext";
export const DISPUTED_OUTLINE = "kashmir-ext-outline";

export function addDisputedDepiction(
  map: maplibregl.Map,
  data: unknown,
  opts: {
    /** The view's own "no data" tone, so the region matches its neighbours. */
    fillColor: string;
    fillOpacity: number;
  },
): void {
  if (!data) return;
  if (!map.getSource(DISPUTED_SOURCE)) {
    map.addSource(DISPUTED_SOURCE, { type: "geojson", data: data as never });
  }

  if (!map.getLayer(DISPUTED_FILL)) {
    map.addLayer({
      id: DISPUTED_FILL,
      type: "fill",
      source: DISPUTED_SOURCE,
      paint: { "fill-color": opts.fillColor, "fill-opacity": opts.fillOpacity },
    });
  }

  if (!map.getLayer(DISPUTED_OUTLINE)) {
    map.addLayer({
      id: DISPUTED_OUTLINE,
      type: "line",
      source: DISPUTED_SOURCE,
      paint: {
        "line-color": OUTLINE,
        "line-width": 1.2,
        "line-opacity": 0.9,
        "line-dasharray": [3, 2],
      },
    });
  }
}
