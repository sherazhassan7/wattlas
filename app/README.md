# GridTwin — Map / Dashboard (front-end)

An interactive map of Pakistan's electricity grid, built with
[Streamlit](https://streamlit.io) + [pydeck](https://deckgl.readthedocs.io).

It shows:
- **Power plants** as dots — coloured by fuel, sized by capacity (MW).
- **Transmission lines** — coloured by voltage (66 / 132 / 220 / 500 kV + unknown).
- Checkboxes (left sidebar) to show/hide the plants and each voltage level.

It only **reads** from `../data/clean/`. It does not touch `src/` or `models/`.

## How to run it

From the **project root** (`gridtwin/`):

```bash
# 1. Turn on the isolated Python environment (do this each new terminal)
source .venv/bin/activate

# 2. Start the app
streamlit run app/streamlit_app.py
```

Your browser opens automatically at <http://localhost:8501>.
Press **Ctrl + C** in the terminal to stop it.

## First-time setup (already done once)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r app/requirements.txt
```
