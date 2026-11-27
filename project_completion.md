# CHHAYA Project Completion — Phases 0–6

Phases 0–4 are documented below as previously completed. Phase 5 (Groq AI Advisory & Simulation Intelligence) is now implemented in the existing FastAPI backend and Next.js interface. Simulation behavior and mathematics were not changed.

Phase 1 routes still behave as before: `GET /health` returns `{"status":"ok","service":"chhaya-api"}` and `GET /api/status` returns `{"status":"ready","phase":"1-foundation"}`. The phase string was left unchanged because `backend/tests/test_health.py` asserts it.

## Phase 2 Features implemented (historical record)

- Three predefined fictional scenarios stored as JSON.
- Pydantic validation for scenarios, run requests, snapshots, events, metrics, and results.
- A deterministic simulation engine that loads a scenario, steps a clock, updates entities, emits events, and returns a structured result.
- Metrics computed from snapshot tracks and events.
- In-memory storage of completed runs.
- API endpoints to list scenarios, read one scenario, run a simulation, fetch a result, and fetch status.
- Backend tests for validation, the engine, metrics, determinism, and the API, plus the original Phase 1 health tests.

## Phase 2 Files created (historical record)

- `backend/simulation/errors.py`
- `backend/simulation/geo.py`
- `backend/simulation/models.py`
- `backend/simulation/catalog.py`
- `backend/simulation/engine.py`
- `backend/simulation/metrics.py`
- `backend/simulation/store.py`
- `backend/app/services/simulation_service.py`
- `backend/data/scenarios/vela-chain-survey.json`
- `backend/data/scenarios/amber-ridge-relay.json`
- `backend/data/scenarios/lumen-caldera-watch.json`
- `backend/pytest.ini`
- `backend/tests/test_scenarios.py`
- `backend/tests/test_engine.py`
- `backend/tests/test_simulation_api.py`
- `project_completion.md`

`backend/data/scenarios/.gitkeep` from Phase 1 was left in place.

## Phase 2 Files modified (historical record)

- `backend/simulation/__init__.py` — exports `ENGINE_VERSION` (`1.0.0`).
- `backend/app/api/routes.py` — scenario and simulation routes. Phase 1 `/api/status` is unchanged.
- `backend/app/schemas/__init__.py` — re-exports simulation API models.
- `backend/app/services/__init__.py` — unchanged (still empty).
- `backend/app/main.py` — FastAPI application version set to `0.2.0`. Health route unchanged.
- `README.md` — Phase 2 endpoint list, test command, and status.
- `CHHAYA_CONTEXT.md` — Phase 2 marked complete; result and status endpoints added to the API contract.

Not modified: frontend, Docker files, `requirements.txt`, `.env.example`, `backend/tests/test_health.py`.

## Phase 2 Simulation architecture

```text
JSON scenarios (backend/data/scenarios)
        |
        v
ScenarioCatalog  -- validates with Scenario (Pydantic)
        |
        v
SimulationService (app/services/simulation_service.py)
        |  resolve_config + run_simulation
        v
simulation/engine.py  -- no FastAPI import
        |  snapshots + events
        v
simulation/metrics.py
        |
        v
SimulationResult --> SimulationStore (process memory)
        |
        v
FastAPI routes in backend/app/api/routes.py
```

Route handlers only translate service errors into HTTP responses. Timing rules and entity updates live in the simulation package.

## Phase 2 Scenario system

Each scenario file is validated as `Scenario` and must be `metadata.fictional: true`.

Fields:

- `id`, `name`, `description`, `category`
- `duration_seconds`, `step_seconds`
- `environment` (name, description, lat/lon bounds)
- `entities` (id, type, display name, position, motion, status, metadata)
- `metadata.assumptions` and `metadata.notes`

Validation rejects non-JSON files, duplicate scenario ids, duplicate entity ids, entities that start outside the bounds, orbits that do not fit in the bounds, a step that does not divide the duration, more than 500 steps, and `fictional: false`.

Bundled scenarios (all synthetic; names are fictional):

| ID | Category | Default duration | Step | Entities |
| --- | --- | --- | --- | --- |
| `vela-chain-survey` | survey | 1800 s | 300 s | survey skiff, drift marker, stationary buoy |
| `amber-ridge-relay` | relay | 900 s | 90 s | courier plus two stationary posts |
| `lumen-caldera-watch` | observation | 2400 s | 240 s | circular loop platform, stationary post, drift marker |

Motion kinds: `stationary`, `constant_velocity`, `orbit`.

## Phase 2 Entity modeling

Runtime state is separate from the scenario definition so a run cannot mutate the catalog.

Tracked attributes: id, type, name, lat, lon, altitude_m, heading, speed, status (`active`, `idle`, `standby`, or `constrained` after a boundary hit), and metadata.

Motion is intentionally simple:

- Stationary entities do not move and do not consume the random stream.
- Constant-velocity entities move with a local flat approximation (111320 m per degree of latitude) plus a deterministic heading wobble of ±8 degrees per step from `random.Random(seed)`.
- Orbit entities follow uniform circular motion around a declared center. This is not a satellite propagator.
- If a step would leave the environment, the position is clamped to the bound, heading is reflected, status becomes `constrained`, and a `boundary_contact` event is recorded.
- Two entities at or inside 8000 m emit one `proximity` event when they enter that range. The pair is not reported again until they separate and re-enter.

Entities are updated in id order so the random stream is stable.

## Phase 2 Engine behavior

`resolve_config` fills duration and step from the scenario when the request omits them. It rejects a step larger than the duration, a duration not divisible by the step, and a step count outside 1–500.

`run_simulation` then:

1. Builds runtime entities from the scenario (initial snapshot matches declared positions).
2. Records proximity at t = 0.
3. Advances once per step until `clock_end_s` equals the configured duration.
4. Writes one snapshot per step, including t = 0. Snapshot count is `step_count + 1`.
5. Calculates metrics from those snapshots and events.
6. Returns a completed `SimulationResult`.

The same scenario, duration, step, and seed produce the same snapshots, events, and metrics. `simulation_id` and wall-clock timestamps differ per run. The RNG is `random.Random(seed)` only; the process-wide random module is not used.

## Phase 2 Metrics

`calculate_metrics` uses snapshot positions and the event list. It does not read hardcoded demo scores.

Per entity, over the track:

- `distance_m` — sum of segment lengths (haversine plus altitude difference)
- `displacement_m` — straight-line start to end
- `average_speed_mps` — distance / simulated elapsed time
- `moving` — distance greater than 1 m

Run-level:

- `step_count` — `len(snapshots) - 1` (must match the configuration)
- `snapshot_count`, `entity_count`, `event_count`
- `total_distance_m`, `mean_speed_mps` (mean of per-entity average speeds)
- `activity_ratio` — moving entities / entity count
- `spatial_spread_m` — RMS distance of final positions from their centroid
- `uncertainty_index` — mean of `1 - displacement/distance` for entities that moved; 0 when nothing moved
- `coverage_ratio` — distinct cells occupied in a 4×4 grid over the environment bounds, using every tracked position
- `confidence` — `clamp(0.5 + 0.4 * (1 - uncertainty_index) * (0.5 + 0.5 * min(1, step_count/8)), 0, 0.99)`
- `time_to_first_event_s` — earliest event time, or null when there are no events

Numeric metrics are rounded to 6 decimal places.

## Phase 2 Result structure

`SimulationResult` (`schema_version` `1.0`) contains:

- `simulation_id`, `scenario_id`
- `configuration` (scenario id, duration, step, seed, step count)
- `clock_start_s`, `clock_end_s`
- `execution` (`completed`, start/finish timestamps, elapsed milliseconds, engine version)
- `snapshots[]` (`time_s`, entity states)
- `final_entities`
- `events[]` (`boundary_contact` or `proximity`)
- `metrics`
- `metadata` (fictional flag, scenario name and category, assumptions, seed, notes)

Positions are lat/lon/altitude so a later Cesium phase can read them. Events carry `time_s` and `entity_ids` so a later timeline can filter them. Nothing in this phase renders those views.

## Phase 2 API endpoints

| Method | Path | Success | Errors |
| --- | --- | --- | --- |
| GET | `/health` | 200 | — |
| GET | `/api/status` | 200, phase `1-foundation` | — |
| GET | `/api/scenarios` | 200 list of summaries | — |
| GET | `/api/scenarios/{scenario_id}` | 200 full scenario | 404 `scenario_not_found` |
| POST | `/api/simulation/run` | 200 full result | 404 unknown scenario; 422 invalid body or timing |
| GET | `/api/simulation/{simulation_id}` | 200 stored result | 404 `simulation_not_found` |
| GET | `/api/simulation/{simulation_id}/status` | 200 status | 404 `simulation_not_found` |

Service errors use `{"detail":{"error":"...","message":"..."}}`. Request-model failures use FastAPI's standard 422 validation body.

`POST /api/simulation/run` body:

- `scenario_id` (required)
- `duration_seconds` (optional, 1–86400; default is the scenario duration)
- `step_seconds` (optional, 1–3600; default is the scenario step)
- `seed` (optional, 0–2147483647, default 42)

Runs are synchronous. A stored status is always `completed`. There is no queued or running state.

## Phase 2 Configuration

No new environment variables. Defaults are the scenario duration and step, and seed 42, so a body of `{"scenario_id":"vela-chain-survey"}` is enough to run.

Limits: duration must be divisible by the step; 1–500 steps; entity speed at most 100 m/s; at most 20 entities per scenario.

## Phase 2 Tests written

- `backend/tests/test_health.py` — existing Phase 1 health and status tests (unchanged).
- `backend/tests/test_scenarios.py` — catalog load, invalid JSON, duplicate ids, missing directory, outside bounds, duplicate entity ids, non-fictional metadata, indivisible step, orbit outside bounds.
- `backend/tests/test_engine.py` — FastAPI import boundary, initial positions, clock steps, completion, movement vs stationary, determinism, seed divergence, proximity, orbit bounds, boundary clamp, invalid timing, haversine-backed distance, all bundled scenarios.
- `backend/tests/test_simulation_api.py` — list/detail, unknown scenario, run/fetch/status, deterministic API runs, unknown simulation, invalid timing, negative seed, missing body, Phase 1 routes.

Tests use the bundled JSON files and in-memory models. They do not call external services.

## Phase 2 Commands executed and results

From `backend/`, using a new local virtualenv (gitignored):

```text
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Pip finished with exit code 0. Installed packages included FastAPI 0.165.0, Pydantic 2.14.4, pytest 8.4.2, and httpx 0.29.0 on Python 3.14.

```text
.\.venv\Scripts\python.exe -m compileall -q app simulation tests
```

Exit code 0. No compiler output. This was run on the final modules.

```text
.\.venv\Scripts\python.exe -m pytest -q
```

Final result after the last engine cleanup:

```text
29 passed, 1 warning in 2.16s
```

The warning is `StarletteDeprecationWarning` from FastAPI's `TestClient` import (`httpx` vs `httpx2`). No test failed. `httpx2` was not added.

Mypy is not configured and was not run. Docker Compose was not run. The frontend was not changed, so it was not opened in a browser.

An earlier `pytest` on the same final behavior, before a dataclass-only cleanup in `engine.py`, also reported `29 passed, 1 warning in 3.43s`.

## Phase 2 Known limitations

- Results live in a process-local dictionary. A restart, a second worker, or another process cannot see them.
- There is no pause, resume, reset, or playback API. Clients receive the full time series in one response.
- The motion model is a local flat approximation with seeded heading noise. It is not physics, orbital mechanics, or a sensor model.
- Some scenarios can finish with zero events when no pair enters 8000 m and nobody hits the bound. That is calculated, not filled in.
- `GET /api/status` still says `1-foundation` so the Phase 1 test keeps passing.
- At the Phase 2 handoff, the Phase 1 dashboard shell still labelled later work as pending; that interface was replaced in subsequent frontend phases.
- Confidence is a defined function of path inefficiency and step count. It is not a statistical confidence interval.

## Phase 2 Incomplete work (status when Phase 2 was completed)

Phase 2 items requested for that pass were implemented. Cesium, globe controls, dashboard charts, timeline UI, and Groq advisory were later completed in subsequent phases. Authentication, database persistence, and real satellite or operational data remain out of scope.

## Phase 2 Decisions that affect Phase 3

- Consume `snapshots[].entities[].position` (`lat`, `lon`, `altitude_m`) and `snapshots[].time_s`. Do not recompute tracks in the client.
- `metadata.fictional` is always true. UI copy should keep calling the data synthetic.
- `schema_version` is `1.0`. Additive fields can move the version; the engine version string is separate (`1.0.0`).
- Playback can be client-side over the returned snapshots. The API does not stream frames.
- Events are a flat list with `time_s`, not nested inside every snapshot.
- The run is synchronous and short (max 500 steps, at most 20 entities), which is small enough for a laptop and for a later globe to load in one response.

## Phase 5 — AI Advisory & Simulation Intelligence

### Completed

- Added server-only Groq client use in `backend/ai/service.py`, configured through `GROQ_API_KEY` and `GROQ_MODEL` (default `llama-3.3-70b-versatile`), with timeout, retry, JSON parsing, schema validation, and graceful failure handling.
- Added compact simulation context preparation in `backend/ai/context.py`: actual scenario identity, fictional flag, assumptions/notes, configuration, calculated run/entity metrics, final entities, up to 100 events, and at most 12 evenly sampled snapshots.
- Added structured Pydantic output and request models in `backend/ai/schemas.py` covering briefing sections and contextual answers.
- Added `AdvisoryService` prompt construction and deterministic, simulation-derived briefing fallback in `backend/ai/service.py`. Confidence is explicitly represented as a heuristic and the prompt restricts unsafe operational advice and unsupported facts.
- Added `POST /api/advisory/{simulation_id}/briefing` and `POST /api/advisory/{simulation_id}/question` in `backend/app/api/routes.py`. Both require an existing completed stored simulation. A briefing is returned from fallback when Groq is unavailable; question failures return a clear 503.
- Added mocked API/service/context/schema tests in `backend/tests/test_advisory.py`.
- Added Groq dependency in `backend/requirements.txt`; added `GROQ_API_KEY` and `GROQ_MODEL` to `.env.example`. No key is sent to or configured in the browser.
- Added typed API functions in `frontend/lib/api.ts`, response types in `frontend/lib/types.ts`, and the panel in `frontend/components/AdvisoryPanel.tsx`. The panel supports generate/regenerate, loading/error states, key observations, limitations, all briefing sections, contextual Q&A, and a synthetic-data notice. It appears alongside analytics when the existing Analytics view is open.
- Integrated the panel into `frontend/components/SimulationConsole.tsx` and added restrained styling in `frontend/app/globals.css`.
- Updated `frontend/eslint.config.mjs` to exclude generated `.next`, Cesium public assets, `node_modules`, and generated `next-env.d.ts` from lint.
- Phase 5 files created: `backend/ai/context.py`, `backend/ai/schemas.py`, `backend/ai/service.py`, `backend/tests/test_advisory.py`, `frontend/components/AdvisoryPanel.tsx`.
- Phase 5 files modified: `.env.example`, `backend/requirements.txt`, `backend/app/api/routes.py`, `frontend/lib/api.ts`, `frontend/lib/types.ts`, `frontend/components/SimulationConsole.tsx`, `frontend/app/globals.css`, `frontend/eslint.config.mjs`, and this file.

### Not completed / limitations

- No live Groq request was made; tests use mocked clients and the UI fallback works without a key.
- The question endpoint requires Groq; with a missing key or provider outage it returns a 503 and the UI displays the error. Deterministic Q&A fallback is not implemented.
- Briefings are generated on demand and are not persisted; the endpoint regenerates each time. Simulation results remain process-local as described above.
- Context is bounded by 12 sampled snapshots and 100 events; this suits current scenario limits but can omit intermediate detail in longer runs.
- Fallback anomaly reporting is transparent but not a dedicated anomaly detector. Prompt-level grounding reduces unsupported claims but cannot guarantee every generative sentence is fully entailed.
- At the time Phase 5 was completed, Phases 6 and 7 remained. Phase 6 status is recorded below. No database, authentication, or real-world data was added.

### Validation

- `cd backend; .venv\\Scripts\\python.exe -m pytest -q` — **35 passed, 1 warning**. Warning: existing Starlette/httpx deprecation notice.
- `cd frontend; npm run lint` — **exit 0**, one existing warning in `frontend/lib/analytics.ts` (`_last` unused); no errors.
- `cd frontend; npm run build` — Phase 5 initially exposed the missing `webpack` dependency; it was fixed and the Phase 6 final build result is recorded below.
- The build also copies Cesium assets through its existing `prebuild` script; no browser/manual visual validation was performed.
- No real API key was printed, inspected, or sent to the frontend. No live API call was used during validation.

## Phase 6 — Integration, Reliability & Developer Setup

### Completed

- Fixed the production build failure caused by `frontend/next.config.ts` importing `webpack` without declaring it. Added webpack 5 as a frontend development dependency and replaced the missing type/runtime resolution with an explicit import.
- Added a root `scripts/chhaya.mjs` command runner and Windows `.bat` / POSIX `.sh` entry points for installing all dependencies, running both services, installing/starting the backend independently, and installing/starting the frontend independently. Script paths resolve from their own location, not the current directory.
- The runner checks Node/Python/npm versions and dependency presence; reads root and backend `.env` without logging values; honors shell environment overrides; uses the existing requirements and package lock as the dependency definitions; validates ports; prints service URLs; prefixes service output; waits for each child startup signal plus a successful HTTP check; reports occupied ports and child startup failures; and handles Ctrl+C by stopping the launched process trees.
- Fixed a startup-check race discovered during validation: a different server already bound to the frontend port could previously be mistaken for the newly started Next.js service. The runner now checks port availability before launch and requires a readiness message from the matching child process.
- Fixed CORS origins to match configured `FRONTEND_PORT` for both `localhost` and `127.0.0.1`. Docker Compose now passes Groq configuration, frontend port, and configurable frontend API URL to the respective services without baking a secret into frontend variables.
- Fixed stale scenario selection races by ignoring late responses and disabling scenario/run controls during conflicting loads. Selecting an entity clears a stale selected event. Advisory results are discarded after changing simulations; conversation history is bounded to the latest 30 exchanges.
- Reorganized the analytics/advisory opening layout into adjacent, independently scrolling panels on desktop and a non-overlapping stacked arrangement on narrower screens. Entity details are temporarily hidden while analytics is open so the insights view has clear space; closing it restores the standard globe and entity panel.
- Improved scenario selection and status visibility, numeric configuration controls, no-scenario messaging, and keyboard focus styles. Entity choices can be selected directly from the scenario panel.
- Reduced globe playback redraw work by separating entity updates from event marker updates, enabling Cesium request-render mode, capping resolution scale, hiding unselected labels, and showing a trajectory for the selected entity from recorded snapshots.
- Added a compatible PostCSS override within the existing major version to resolve the reported advisories without upgrading Next.js across a major version. `npm audit` now reports zero vulnerabilities.
- Updated setup instructions in `README.md`, including prerequisites, exact Windows and POSIX commands, URLs, environment configuration, and Docker usage.
- Files created for Phase 6: `scripts/chhaya.mjs`, `install.bat`, `run.bat`, `backend-install.bat`, `backend-start.bat`, `frontend-install.bat`, `frontend-start.bat`, `install.sh`, `run.sh`, `backend-install.sh`, `backend-start.sh`, `frontend-install.sh`, `frontend-start.sh`.
- Files modified for Phase 6: `README.md`, `project_completion.md`, `CHHAYA_CONTEXT.md`, `docker-compose.yml`, `backend/app/main.py`, `frontend/next.config.ts`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/components/SimulationConsole.tsx`, `frontend/components/ScenarioPanel.tsx`, `frontend/components/AdvisoryPanel.tsx`, `frontend/components/CesiumGlobe.tsx`, and `frontend/app/globals.css`.

### Not completed / limitations

- No automated browser framework was configured and no browser executable was available to capture/inspect screenshots. The production build and HTTP integration were validated, but the requested 1920×1080, 1600×900, 1366×768, and smaller viewport visual checks, globe interaction, playback controls, and panel interactions were not manually verified in a browser.
- No live Groq request was made. The missing-key briefing fallback and 503 Q&A behavior were verified; live provider latency, rate limits, and current model availability remain unverified.
- The system still stores simulations only in process memory. Restarting the API loses results; multi-worker sharing is not supported.
- The advisory remains interpretive; prompt grounding does not mathematically prove every generated sentence is entailed by the supplied context.
- A later pasted brief requested an operational military satellite-exposure and evasion advisor, including sensor-specific MOVE/HIDE/EMCON instructions, route optimization, and real locations. Those capabilities were not implemented; CHHAYA retains its fictional synthetic scenarios and non-operational project boundary.
- Phase 7 presentation polish and demonstration materials remain deferred.
- The frontend lint command exits successfully with one existing unused-variable warning in `frontend/lib/analytics.ts` (`_last`). Backend pytest emits the existing Starlette/httpx deprecation warning.

### Validation

- `node <project-root>/scripts/chhaya.mjs install-backend` — **exit 0**, invoked from outside the repository. Existing backend dependencies were satisfied and Groq client dependencies installed.
- `node <project-root>/scripts/chhaya.mjs install-frontend` — **exit 0**, invoked from outside the repository. `npm ci` installed the locked frontend dependencies.
- The combined `install` mode was not run as one command because an existing frontend server was using the installed packages; the backend and frontend install modes were each run separately and succeeded.
- `node <project-root>/scripts/chhaya.mjs help` — **exit 0**, invoked from outside the repository; command usage printed.
- `node <project-root>/scripts/chhaya.mjs run` — both services emitted child startup messages and passed HTTP readiness checks. Ctrl+C was sent to stop the runner. A later standalone frontend start was correctly refused because port 3000 was already occupied by a running server.
- HTTP workflow against the combined services: `/health` returned `ok`; three scenarios loaded; a simulation completed and was fetched by ID; its status was `completed`; a no-key briefing returned a synthetic-data fallback; contextual Q&A returned the expected 503; the frontend root returned HTTP 200.
- `backend/.venv/Scripts/python.exe -m pytest -q` — **35 passed, 1 warning** (Starlette/httpx deprecation).
- `npm run lint` from `frontend/` — **exit 0**, one existing `_last` unused warning.
- `npm run build` from `frontend/` — **exit 0**, static page generated. One existing `_last` lint warning was reported during build.
- An earlier build attempt reached trace collection but failed on a missing generated `.next` metadata file; a clean sequential rerun completed successfully.
- `npm audit` from `frontend/` — **0 vulnerabilities** after the PostCSS override.
- `docker compose config --quiet` — **exit 0**; Compose configuration validates.
- The backend-only start was verified and readiness-checked. A standalone frontend launch was not started because the existing frontend port was occupied; the runner reported this conflict clearly. The combined start above served both services.
- No visual/browser test, live Groq call, or interactive-terminal Windows shutdown test was performed.
- `node --check scripts/chhaya.mjs`, `git diff --check`, and `docker compose config --quiet` completed successfully. POSIX `sh -n` validation was unavailable because `sh` is not installed in this Windows environment.

## Frontend Integration — Public Orbit Demo Advisory

### Completed

- Replaced the default page entry with a fixed-region demo workspace: top status bar, fictional site controls, Cesium globe hero, independently scrolling advisory/provenance panel, and bottom orbit/exposure timeline. The existing Phase 1–6 synthetic scenario console remains available through the clearly labeled “Synthetic mode” switch.
- Added three fixed, readonly fictional ocean demo presets. Latitude/longitude are displayed but cannot be changed to arbitrary real locations. The horizon and the model RF-emitting input call the existing `POST /chhaya/exposure` endpoint.
- Added typed client calls and response types for `/chhaya/exposure`, `/chhaya/positions`, and `/chhaya/brief-check`.
- Added a ticking countdown based on backend absolute UTC timestamps, backend score display, current selected-time modeled risk, confidence/source badges, TLE age, cloud-source status, and skipped-source messaging.
- Added a lazy Cesium globe that renders backend satellite tracks colored by sensor type, labels the fixed demo site, allows selecting a track, and updates the globe clock when the timeline time changes. Camera framing is performed when the selected site/track payload changes, not on each clock tick.
- Added a 72-hour horizon timeline with returned windows, a quiet-interval band, uncertainty-width cues, current-time and selected-time markers, and bar selection that sets the globe time and satellite selection.
- Added a compact analytics drawer and a static About and limitations dialog explaining modeled visibility versus confirmed observation/tasking, provenance, uncertainty, and demo-only positioning.
- Added a result-grounded rule-based briefing panel and selected-result Q&A responses that only use available backend fields, explicitly state when requested detail is absent, and avoid echoing the backend's tactical advisory text.
- Added loading, partial-source, backend error, retry, empty-window, and globe error states. Site/horizon/input changes clear prior result state and request sequencing discards stale responses.
- Kept all demo coordinates fictional and fixed. UI copy identifies values as model outputs, not real-world observations, forecasts, or probabilities.
- Files created: `frontend/components/ExposureConsole.tsx`, `frontend/components/ExposureGlobe.tsx`, `frontend/lib/chhaya-demo.ts`.
- Files modified: `frontend/app/page.tsx`, `frontend/app/globals.css`, `frontend/lib/api.ts`, `frontend/lib/types.ts`, and this file.

### Not completed / limitations

- The existing `/chhaya/brief-check` route supplies a deterministic grounding template and does not call Groq. This UI labels the output “Grounded · deterministic rule-based template”; it does not claim the exposure summary is Groq-generated.
- Contextual questions are answered by a small local intent-to-result-field mapping, not an LLM. It supports score/metric, window/event, satellite/sensor comparison, and limitation/source questions; other questions state that the requested information is unavailable in the result.
- The user-requested Operation Sindoor claim was not displayed: it is an unverified, conflict-specific assertion. The page instead presents a generic demo-only note about the limits of public orbit geometry.
- The exposure backend's catalog may include entries marked unverified. Its output is displayed with source/confidence status and only over the fixed dummy ocean sites; provider freshness and runtime availability still depend on external services.
- `LIVE` indicates a successful current backend response, not a guarantee that each underlying public source is live; source-level labels and age remain visible. A distinct cached-data response contract is not exposed by this backend.
- No browser automation is configured, so responsive appearance, Cesium interaction, and the complete user interaction flow were not visually/manual browser-verified.
- No automated frontend tests were added; the existing frontend has no test runner. Backend engine files and tests were already present as uncommitted work when this integration task began and were not authored in this frontend pass.

### Validation

- `node node_modules\\eslint\\bin\\eslint.js app\\page.tsx components\\ExposureConsole.tsx components\\ExposureGlobe.tsx lib\\chhaya-demo.ts lib\\api.ts lib\\types.ts` — **exit 0**, no diagnostics.
- `npx tsc --noEmit` — **exit 0**.
- `npm run build` — **exit 0**, Next.js compiled and generated the static `/` page. Existing warning: `frontend/lib/analytics.ts:53` unused `_last`.
- Backend OpenAPI import check via `backend/.venv/Scripts/python.exe -c "import app.main; ..."` — confirmed `/chhaya/exposure`, `/chhaya/positions`, and `/chhaya/brief-check` are registered.
- A full browser session and live provider request were not performed; actual third-party data availability and responsive/interaction behavior remain unverified.
