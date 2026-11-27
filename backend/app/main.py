import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_router
from .routers import exposure

app = FastAPI(
    title="CHHAYA API",
    description="Synthetic scenario simulation and analysis API.",
    version="0.2.0",
)

frontend_port = os.getenv("FRONTEND_PORT", "3000")

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(
        dict.fromkeys(
            [
                f"http://localhost:{frontend_port}",
                f"http://127.0.0.1:{frontend_port}",
                os.getenv("CHHAYA_FRONTEND_ORIGIN", f"http://localhost:{frontend_port}"),
            ]
        )
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)
app.include_router(exposure.router)


@app.get("/health", tags=["health"])
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "chhaya-api"}
