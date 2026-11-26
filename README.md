# CHHAYA

Synthetic geospatial scenario simulation and analysis prototype.

Read `CHHAYA_CONTEXT.md` before making project changes.

## Phase 1 local setup

### Backend

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Backend health: http://localhost:8000/health

Phase 2 simulation endpoints:

- `GET /api/scenarios`
- `GET /api/scenarios/{scenario_id}`
- `POST /api/simulation/run`
- `GET /api/simulation/{simulation_id}`
- `GET /api/simulation/{simulation_id}/status`

Run backend tests from `backend/`:

```bash
pytest
```

### Frontend

In another terminal:

```bash
cd frontend
npm install
npm run dev
```

Frontend: http://localhost:3000

## Docker Compose

Copy `.env.example` to `.env`, then run from project root:

```bash
docker compose up --build
```

## Current status

Phase 0 and Phase 1 are complete. Phase 2 adds the synthetic scenario catalog and deterministic simulation engine behind the API above. The globe, dashboard analytics, and Groq advisory are not implemented yet. Results stay in process memory until the API restarts.
