# Wattlas — web front-end

The website + interactive console for **Wattlas**, a digital twin of Pakistan's
electricity grid. Built with **Next.js (App Router) + TypeScript + Tailwind
CSS** and an interactive **MapLibre** map.

The **map** works on its own. The **scenario tools** (add solar, add wind,
retire a plant, raise demand) call a small **Python FastAPI backend** in
[`../api/`](../api), which runs the engine in `../src/`. A full run is therefore
**two servers**: the Next.js site and the FastAPI backend.

---

## How to run it

### 1. Node.js (for the website)

Need **Node.js 18.18+** (LTS 20 or 22 is fine). Check with `node -v`. Install
from <https://nodejs.org>, or `brew install node` (macOS) /
`winget install OpenJS.NodeJS.LTS` (Windows).

### 2. Start the website — terminal 1

```bash
cd web
npm install      # first time only
npm run dev      # → http://localhost:3000
```

Open the URL it prints (usually http://localhost:3000). Edits hot-reload; stop
with **Ctrl + C**.

### 3. Start the backend for the scenario tools — terminal 2

The Explore scenario tools need the FastAPI backend. Without it, running a
scenario shows "Cannot reach the backend". From the **repo root**:

```bash
# one-time: create the venv and install backend deps
python3 -m venv .venv
.venv/bin/pip install -r api/requirements.txt

# each session: run the backend on port 8000
.venv/bin/uvicorn api.main:app --port 8000   # → http://localhost:8000
```

The map, layers and asset inspector all work without the backend — only the
scenario engine needs it.

> ⚠️ **Only run ONE `npm run dev` at a time.** A second copy grabs port 3001 but
> still shares the `.next/` build folder and corrupts it. Symptoms: blank or
> broken pages (Methodology/About/Contact going dead) and
> `ENOENT .../.next/...` errors. Same goes for `npm run build` while `npm run
> dev` is running. If pages start misbehaving, reset with:
>
> ```bash
> pkill -f "next dev"; rm -rf web/.next; cd web && npm run dev
> ```

Other notes: after installing a new npm package, restart `npm run dev`; the map
needs an **internet connection** (basemap tiles load from CARTO).

---

## Pages

| Route          | What it is                                                                 |
| -------------- | ------------------------------------------------------------------------- |
| `/`            | Landing — hero, capabilities, live stats, how it works                    |
| `/explore`     | The console — live grid map, layer toggles, inspector, and scenario tools (scenario tools need the backend) |
| `/methodology` | Data sources, network topology, the demand model, how values are labelled |
| `/about`       | Mission, principles, the team                                             |
| `/contact`     | Contact form (preview — not wired to email yet)                           |

## The map & its data

The Explore map reads `public/data/grid.json` (committed, so it works out of the
box) and renders it with MapLibre: plant nodes glow and are sized by capacity;
transmission lines are coloured by voltage and toggle in the sidebar.

To regenerate `grid.json` from the CSVs in `../data/clean/` (only if that data
changes):

```bash
../.venv/bin/python scripts/build_grid_data.py
```

## Scenario tools

Add solar, add wind, retire a plant and raise demand are **live** and call the
FastAPI backend. Add battery and add transmission line are intentionally
disabled (the engine has no battery fuel type and can't model line additions
yet). The wiring lives in `components/explore/console.tsx` and `lib/api.ts`.

## Optional hero photos

The landing hero and closing CTA use two background photos, falling back to a
dark panel if absent. Drop them in as:

- `public/hero-pylons.jpg` — wide pylons-at-sunset shot
- `public/grid-night.jpg` — wide aerial night-city shot

## Brand

Defined in `tailwind.config.ts` + `app/globals.css`: light "paper" theme, amber
`#C47E25` accents on paper `#F4F0E7`; **Source Serif 4** (headings/wordmark) +
**Source Sans 3** (UI/body, `tabular-nums` for figures), no monospace. Logos in
`public/logo/`, favicon `app/icon.svg`.
