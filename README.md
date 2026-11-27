# CHHAYA

CHHAYA is a geospatial simulation and demo interpretation prototype. Its original scenarios are synthetic; the optional public-orbit demo shows calculated geometry only over fixed fictional ocean coordinates. Neither mode reports confirmed real-world observations.

The advisory explains simulation/demo results for research and education. It does not confirm observation or tasking, track real units, or provide operational movement, concealment, emission-control, or route recommendations.

## Prerequisites

- Python 3.11 or newer
- Node.js 20 or newer (includes npm)
- Git Bash or a POSIX shell for `.sh` scripts; Windows users can use the `.bat` commands
- Optional: a Groq API key in the root `.env` file to enable live AI answers. Briefings have a deterministic fallback without it.

All commands below can be launched from any working directory; scripts locate the project root themselves. On Windows, run the named `.bat` file from Command Prompt, PowerShell, or Explorer. On Linux/macOS, run the matching `.sh` command (make it executable with `chmod +x *.sh` if needed).

Copy `.env.example` to `.env` in the project root to configure ports or Groq:

```dotenv
BACKEND_PORT=8000
FRONTEND_PORT=3000
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile
```

Environment values already set in the shell take precedence over `.env` values. Never put the Groq key in a `NEXT_PUBLIC_` variable.

## Install everything

Creates `backend/.venv`, installs `backend/requirements.txt`, and installs frontend packages from the lockfile.

```bat
install.bat
```

```sh
./install.sh
```

## Run the entire application

Starts FastAPI and Next.js together, prints their URLs, reports startup errors, and stops both services when interrupted with Ctrl+C.

```bat
run.bat
```

```sh
./run.sh
```

- Frontend: http://localhost:3000
- Backend API and health: http://localhost:8000 and http://localhost:8000/health

Set `FRONTEND_PORT` or `BACKEND_PORT` in `.env` to use different ports. The frontend API address can be overridden with `NEXT_PUBLIC_API_BASE_URL`.

## Backend only

Install backend dependencies:

```bat
backend-install.bat
```

```sh
./backend-install.sh
```

Start FastAPI independently (after installation):

```bat
backend-start.bat
```

```sh
./backend-start.sh
```

Backend URL: http://localhost:8000. API docs: http://localhost:8000/docs. Tests can be run with `backend/.venv/Scripts/python.exe -m pytest` on Windows or `backend/.venv/bin/python -m pytest` on Linux/macOS, from any directory.

## Frontend only

Install frontend dependencies:

```bat
frontend-install.bat
```

```sh
./frontend-install.sh
```

Start Next.js independently (after installation):

```bat
frontend-start.bat
```

```sh
./frontend-start.sh
```

Frontend URL: http://localhost:3000. The backend must also be running for scenarios and simulations. Set `NEXT_PUBLIC_API_BASE_URL` before starting the frontend when the API uses a non-default address.

## Docker Compose

Docker Compose remains available for container-based development. Copy `.env.example` to `.env`, then run at the project root:

```sh
docker compose up --build
```

## Current project status

Phases 0–6 are implemented: project foundation, deterministic synthetic simulations, Cesium globe and playback, analytics, Groq-backed synthetic-simulation advisory, integration reliability, and local developer commands. The public-orbit demo frontend is integrated with the `/chhaya` backend endpoints. Its current briefing is a grounded rule-based template and its Q&A is limited to selected result fields; this path does not call Groq. Orbit geometry cannot establish actual observation or tasking. Results are kept in process memory and are lost when the backend restarts. See `project_completion.md` for detailed implementation and validation status.
