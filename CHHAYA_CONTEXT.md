# CHHAYA — Project Context & Development Blueprint

> **Purpose of this file:** This is the canonical project context. Give this file to any AI coding assistant before asking it to modify or implement CHHAYA. Keep it updated as architecture and decisions change.

## 1. Product Definition

**Project name:** CHHAYA  
**Working tagline:** Understand the simulation. Understand its uncertainty.  
**Product type:** Interactive geospatial simulation and scenario-analysis platform.

CHHAYA is a software-only platform that visualizes synthetic space-observation scenarios on a 3D Earth and explains simulation results through an AI-assisted analysis layer. It combines simulation, visualization, analytics, uncertainty communication, and natural-language explanation.

The product is intended as a technically impressive, transparent prototype. It must clearly distinguish synthetic simulation results, assumptions, public educational data, and verified facts.

## 2. Core User Experience

A user opens CHHAYA and can:

1. Select a predefined synthetic scenario.
2. Start, pause, reset, and control simulation playback speed.
3. Explore an interactive 3D globe.
4. View simulated objects and scenario events.
5. Review a timeline and analytics.
6. Inspect assumptions and confidence/uncertainty.
7. Request an AI-generated scenario briefing.
8. Ask the AI to explain selected simulation findings.
9. Compare hypothetical scenarios and their modeled outcomes.

The AI is an **advisory/explanatory layer**. It does not independently calculate authoritative simulation values and must not invent facts, metrics, timestamps, or scenario events.

## 3. Scope and Safety Boundary

CHHAYA's prototype will use **synthetic, fictional scenarios and abstracted simulation parameters**.

It will not implement operational military surveillance analysis, real-unit tracking, real-world target selection, or actionable instructions for avoiding or defeating real surveillance systems. Do not add real military locations, unit movements, sensitive routes, or operationally actionable recommendations.

The prototype may demonstrate generic orbital visualization, educational geometry, synthetic coverage/event visualization, scenario comparison, uncertainty, and high-level decision-support concepts.

All demo scenarios must be fictional or clearly non-operational. UI labels and documentation must clearly identify simulated data.

## 4. MVP Features

### Critical
- Dark, polished dashboard shell
- Scenario selection
- Synthetic scenario data
- Simulation state and clock
- Interactive 3D globe (CesiumJS planned)
- Synthetic object visualization
- Simulation playback controls
- Timeline and event list
- Analytics cards and charts
- Confidence and assumptions panel
- AI Scenario Advisor powered by Groq API
- AI response schema and validation
- Fallback briefing when AI service is unavailable
- Demo mode that does not depend on external APIs
- Basic tests and documentation

### Later / Stretch
- Additional synthetic scenarios
- Scenario comparison
- Historical playback of synthetic scenarios
- Richer globe layers and animations
- Exportable scenario report
- Optional persistence if there is a demonstrated need

### Explicitly Out of Scope for MVP
- Training an ML model
- Local LLM inference
- Operational real-world military recommendations
- Real unit or target tracking
- Real-world route/timing optimization for surveillance avoidance
- Complex terrain masking or tactical sensor models
- Database unless persistence becomes necessary
- Kubernetes or unnecessary infrastructure

## 5. Architecture

```text
Next.js Frontend (TypeScript)
  ├── Dashboard / Scenario Controls
  ├── Cesium Globe Visualization
  ├── Timeline / Events
  ├── Analytics
  └── AI Advisory UI
           |
           | HTTP JSON API
           v
FastAPI Backend (Python)
  ├── API routes and schemas
  ├── Scenario service
  ├── Synthetic simulation engine
  ├── Metrics / uncertainty
  ├── AI advisory service (Groq, later phase)
  └── Demo fallback
```

The simulation engine must remain independent of the frontend and LLM. The frontend visualizes engine outputs. The LLM explains structured results. AI-generated text must not change simulation metrics.

## 6. Technology Stack

### Frontend
- Next.js (App Router)
- TypeScript
- Tailwind CSS
- CesiumJS for 3D globe (integration in a later phase)
- Recharts for analytics
- Framer Motion for restrained transitions

### Backend
- Python 3.11+
- FastAPI
- Pydantic
- NumPy where appropriate
- Pytest

### AI
- Groq API
- API key stored server-side only in `GROQ_API_KEY`
- Never expose the secret through a `NEXT_PUBLIC_` variable
- Structured response schema
- Validate AI statements against input data where feasible
- Provide deterministic fallback briefing

### Development / Infrastructure
- Git
- Docker
- Docker Compose
- `.env` / `.env.example`
- No database for MVP; use JSON scenario files
- PostgreSQL may be considered later only if persistent user data is required

## 7. Repository Structure

```text
chhaya/
├── frontend/
│   ├── app/
│   ├── components/
│   ├── lib/
│   ├── hooks/
│   ├── types/
│   ├── public/
│   ├── package.json
│   ├── tsconfig.json
│   └── ...
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── schemas/
│   │   └── services/
│   ├── simulation/
│   ├── ai/
│   ├── data/
│   │   └── scenarios/
│   ├── tests/
│   ├── requirements.txt
│   └── ...
├── docs/
├── docker-compose.yml
├── .env.example
├── .gitignore
└── CHHAYA_CONTEXT.md
```

## 8. API Contract (MVP Direction)

Initial endpoints:
- `GET /health` — service health
- `GET /api/scenarios` — list available synthetic scenarios
- `GET /api/scenarios/{scenario_id}` — scenario details
- `POST /api/simulation/run` — run a scenario and return structured results
- `GET /api/simulation/{simulation_id}` — fetch a completed in-memory result
- `GET /api/simulation/{simulation_id}/status` — fetch execution status for a stored result

Later endpoints:
- `POST /api/advisory/generate` — generate a Groq-based explanation from simulation results
- `POST /api/advisory/explain` — explain a selected finding using only supplied simulation context

API payloads must be versionable, typed, and validated with Pydantic.

## 9. AI Advisory Design

The AI Scenario Advisor should provide:
- Executive summary
- Key findings
- Explanation of modeled metrics
- Confidence/uncertainty explanation
- Assumptions and limitations
- Scenario comparison, when supported
- Follow-up questions for further analysis

The AI must:
- Use only supplied simulation data and declared context
- Avoid inventing numerical values, events, or sources
- Clearly disclose uncertainty and simulation assumptions
- Never present synthetic results as real-world intelligence
- Never output operational military instructions

If Groq is unavailable, show a deterministic fallback explanation based on the same structured data.

## 10. UI / Visual Direction

- Dark-first interface
- Charcoal/near-black surfaces
- One restrained accent color (amber is the initial recommendation)
- Technical data typography may use monospace selectively
- Readable sans-serif for interface text
- Minimal gradients
- Avoid excessive glassmorphism
- The globe is the visual centerpiece
- Clear hierarchy between visualization, metrics, timeline, and AI briefing
- Responsive enough for laptop presentation

## 11. Development Phases

### Phase 0 — Blueprint
Completed by this file: product definition, scope, architecture, stack, structure, API direction, design, and AI boundaries.

### Phase 1 — Project Foundation
- Scaffold Next.js frontend
- Scaffold FastAPI backend
- Health endpoint
- Frontend-to-backend connectivity
- Environment configuration
- Docker Compose
- Basic dashboard shell
- Verify build/run instructions

**Acceptance criteria:**
- Frontend and backend run locally
- Docker Compose configuration exists
- Frontend can call backend health endpoint
- No secrets committed
- Basic project shell loads

### Phase 2 — Synthetic Simulation Core
- Scenario schema and JSON scenario files
- Deterministic synthetic simulation
- Simulation state and clock
- Synthetic events
- Abstract metrics
- Confidence and assumptions
- Tests

**Acceptance criteria:** same inputs produce reproducible structured results; engine is independent of frontend and AI.

### Phase 3 — 3D Globe
- Cesium integration
- Earth rendering
- Synthetic entities
- Animation and playback
- Camera controls
- Visual layers

### Phase 4 — Dashboard & Analytics
- Metrics cards
- Timeline
- Event list
- Charts
- Scenario controls
- Confidence/assumptions view
- State synchronization

### Phase 5 — Groq AI Advisory
- Server-side Groq integration
- Structured prompt/input
- Typed output
- Validation/grounding checks
- Explain selected finding
- Fallback briefing
- Error/loading states

### Phase 6 — Integration & Reliability
- End-to-end integration
- API error handling
- Offline demo mode
- Tests
- Performance checks
- State synchronization

### Phase 7 — Polish & Presentation
- UI refinement
- Responsive behavior
- Animations
- README and methodology
- Demo scenario
- Presentation script

## 12. Implementation Rules for AI Coding Agents

1. Read this file before coding.
2. Implement only the phase explicitly requested.
3. Do not silently expand scope or skip phases.
4. Do not replace the selected stack without explaining why and asking.
5. Preserve existing working code.
6. Inspect the repository before editing.
7. Prefer small, modular, testable changes.
8. Avoid unnecessary dependencies.
9. Do not hardcode secrets.
10. Include tests for meaningful backend logic.
11. Run relevant tests/build checks and report exact results.
12. If a command cannot be run in the environment, say so instead of claiming it passed.
13. Clearly distinguish implemented features from placeholders.
14. Keep this context file updated when major architecture or scope decisions change.
15. Do not create operational military capabilities or real-world tactical recommendations; keep the prototype synthetic, educational, and non-operational.

## 13. Current Status

- Phase 0: Blueprint documented
- Phase 1: Complete (foundation scaffold, health endpoint, dashboard shell)
- Phase 2: Complete (synthetic scenario files, deterministic simulation engine, metrics, simulation API)
- Phase 3: Complete (Cesium globe, scenario controls, snapshot playback, event markers)
- Phase 4: Complete (analytics dock over backend metrics, snapshot charts, run comparison)
- Phase 5: Complete (server-side Groq advisory, structured briefings, contextual Q&A, deterministic fallback)
- Phase 6: Complete (integration reliability, local setup commands, API/build validation; browser visual verification is documented as unavailable)
- Phase 7: Not started

## 14. How to Resume Work

When using an AI coding agent, provide `CHHAYA_CONTEXT.md` and say:

> Read `CHHAYA_CONTEXT.md` completely. Follow it as the project source of truth. We are currently working on Phase [X]. Inspect the repository, summarize its current state, and implement only the requested phase/task. Do not jump ahead. Run relevant checks and report what passed, what failed, and what remains.
