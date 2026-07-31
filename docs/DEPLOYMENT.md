# Deploying Wattlas

Two pieces: the Next.js frontend and the FastAPI engine backend. The
frontend serves the maps and every static payload in `web/public/data`;
the backend powers the five scenario tools (add solar/wind/battery,
close plant, add demand) at request time. Both must be deployed for the
scenario tools to work publicly.

Recommended: **Render for the backend, Vercel for the frontend.**

## 1. Backend on Render (free tier)

1. Push the repo to GitHub (already done).
2. Create an account at render.com and choose "New > Web Service".
3. Connect the GitHub repo. Render detects the Dockerfile at the repo
   root and uses it automatically. Pick the free instance type.
4. Add one environment variable before the first deploy:
   - `ALLOWED_ORIGINS` = the frontend URL you will have after step 2
     (e.g. `https://wattlas.vercel.app`). You can set a placeholder now
     and update it after the frontend exists; Render redeploys on save.
5. Deploy. When it finishes, note the service URL, e.g.
   `https://wattlas-api.onrender.com`.
6. Check it: open `https://<your-service>/health` in a browser. It
   should return `{"status": "ok", ...}`.

Free-tier caveat: the service sleeps after ~15 minutes idle and takes
30-60 s to wake on the next request. The frontend's error copy already
says "the engine is starting up, try again in a minute". A paid
instance (or Railway/Fly) removes the cold start.

## 2. Frontend on Vercel

1. Create an account at vercel.com and choose "Add New > Project".
2. Import the same GitHub repo. Set **Root Directory = `web`** (the
   Next.js app lives there). Framework preset: Next.js. Leave build
   settings default (`npm run build`).
3. Add one environment variable:
   - `NEXT_PUBLIC_API_BASE` = the Render URL from step 1.5, no
     trailing slash (e.g. `https://wattlas-api.onrender.com`).
4. Deploy. Vercel gives you `https://<project>.vercel.app`.
5. Go back to Render and set `ALLOWED_ORIGINS` to exactly that URL
   (comma-separate if you add a custom domain later).

## 3. Verify the connection

On the deployed site: open Explore, run "Add battery storage"
(1,000 MW / 4 h, Punjab). You should see the shortfall headline move
from 1,673 to about 673 MW. If you get the "engine is starting up"
message, wait ~30 s (free-tier wake) and run it again. If it never
connects, re-check that `NEXT_PUBLIC_API_BASE` has no trailing slash
and that `ALLOWED_ORIGINS` matches the site origin exactly (scheme
included).

## Notes

- No secrets exist in this setup; both env vars are plain URLs.
- The permissioned source data is gitignored and excluded from the
  Docker image; the backend runs entirely on tracked aggregates.
- `web/public/data/mv.geojson` (7 MB) is lazy-loaded only when the
  "Estimated local wiring" layer is toggled, and Vercel serves it
  compressed (~1.5 MB); everything else the site fetches is under
  1 MB.
- Local dev is unchanged: `./run-backend.sh` plus `npm run dev`, no
  env vars needed.
