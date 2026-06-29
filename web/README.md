# Wattlas — web front-end

The website + interactive console for **Wattlas**, the digital twin of
Pakistan's electricity grid. Built with **Next.js (App Router) + TypeScript +
Tailwind CSS**, with an interactive **MapLibre** map.

This folder is self-contained. It does **not** touch the Python pipeline
(`src/`, `models/`, `data/`) or the Streamlit app (`app/`).

---

## How to run it (start here)

### 1. Install Node.js

You need **Node.js 18.18 or newer** (the current LTS is fine — 20 or 22).
Check what you have:

```bash
node -v
```

If it prints a version ≥ 18.18, you're set. If not, install it:

- **Easiest (any OS):** download the **LTS** installer from <https://nodejs.org> and run it.
- **macOS (Homebrew):** `brew install node`
- **Windows (winget):** `winget install OpenJS.NodeJS.LTS`

### 2. Install dependencies & start the dev server

From **this `web/` folder**:

```bash
cd web
npm install      # first time only — downloads dependencies into node_modules/
npm run dev      # starts the development server
```

Then open the URL it prints — usually **http://localhost:3000**
(if 3000 is busy it will pick 3001, 3002, … — read the terminal line that says
`Local: http://localhost:XXXX`).

Edits hot-reload automatically. To stop the server, press **Ctrl + C**.

### Gotchas (these bit us — save yourself the trouble)
- **Only run one server at a time.** Don't run `npm run dev` in two terminals,
  and don't run `npm run build` while `npm run dev` is running — they share the
  `.next/` build folder and will corrupt each other (symptoms: blank map,
  `ENOENT .../.next/cache/...` errors). If things get weird: stop all servers,
  delete `.next/`, and start one fresh `npm run dev`.
- **After installing a new package, restart `npm run dev`** so it picks it up.
- The map needs an **internet connection** (the basemap tiles load from CARTO).

---

## Pages

| Route          | What it is                                                          |
| -------------- | ------------------------------------------------------------------- |
| `/`            | Landing page — hero, capabilities, live stats, how-it-works, CTA    |
| `/explore`     | The **console** — live grid map, layer toggles, asset inspector     |
| `/methodology` | Data sources, network topology, the demand model, limitations       |
| `/about`       | Mission, principles, the team                                       |
| `/contact`     | Contact form (preview — not yet wired to a backend)                 |

## The map & its data

The Explore map is **live**. It reads `public/data/grid.json` (committed to the
repo, so it works out of the box) and renders it with MapLibre:

- **Plant nodes** — glowing, sized by capacity, coloured by fuel.
- **Transmission lines** — coloured by voltage; toggle layers in the sidebar.

To regenerate `grid.json` from the source CSVs in `../data/clean/` (only needed
if that data changes), run with the project's Python venv:

```bash
../.venv/bin/python scripts/build_grid_data.py
```

## Optional hero photos

The landing hero and the closing call-to-action use two background photos. They
fall back to a clean dark panel if absent. To enable them, drop image files here:

- `public/hero-pylons.jpg` — wide landscape shot (e.g. transmission pylons at sunset)
- `public/grid-night.jpg` — wide aerial night-city / city-lights shot

## Still a placeholder (on purpose)

The **scenario toolkit** (add solar farm, retire plant, raise demand, …) is shown
as disabled "Soon" buttons — that's where the back-end simulation engine plugs in.
The plug-in point is `components/explore/console.tsx`.

## Brand

Defined once in `tailwind.config.ts` + `app/globals.css`:

- Light "paper" theme — amber `#C47E25` accents on paper `#F4F0E7`.
- Fonts: **Source Serif 4** (headings/wordmark) + **Source Sans 3** (UI/body, with
  `tabular-nums` for figures). No monospace.
- Logos in `public/logo/`; favicon is `app/icon.svg`.
