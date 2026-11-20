# Wattlas engine API (FastAPI). The frontend deploys separately (Vercel).
# Build:  docker build -t wattlas-api .
# Run:    docker run -p 8000:8000 -e ALLOWED_ORIGINS=https://your-site wattlas-api
FROM python:3.11-slim

WORKDIR /app

COPY api/requirements.txt api/requirements.txt
RUN pip install --no-cache-dir -r api/requirements.txt

# The API needs: api/ (includes api/data siting files), the engine in src/,
# the tracked CSV/JSON inputs below, and the published day_sim payload the
# battery module reads. Nothing permissioned is copied (.dockerignore +
# gitignore keep those out). The full manifest lives in api/main.py
# (REQUIRED_RUNTIME_FILES); the server refuses to boot if a file is missing,
# so a forgotten COPY fails the deploy instead of a user's click.
COPY api/ api/
COPY src/ src/
COPY data/clean/plants_master.csv data/clean/pk_spatial_weights.csv \
     data/clean/solar_resource.csv data/clean/wind_resource.csv \
     data/clean/plant_efficiencies_sir2025.csv \
     data/clean/climate_tasmax_projections.json \
     data/clean/flood_2022_summary.json \
     data/clean/flood_supply_impact.json \
     data/clean/drought_reference.json \
     data/clean/disco_losses_fy25.json \
     data/clean/
COPY analysis/psse_corridor_capacity.csv analysis/
COPY web/public/data/day_sim.json web/public/data/

EXPOSE 8000
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
