from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.config import get_settings
from app.database.session import engine
from app.routers import analytics, auth, client_defects, defects, lookups, notifications, projects, settings as settings_router, test_cases, users
from app.scheduler.jobs import start_scheduler, stop_scheduler

settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    # Auto-initialise DB schema + seed data on first run (safe to re-run)
    try:
        from app.database.init_db import init_db_core
        init_db_core()
    except Exception as exc:  # pragma: no cover
        import logging
        logging.getLogger(__name__).warning("init_db skipped: %s", exc)
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(title="DefectTrack API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(lookups.router)
app.include_router(notifications.router)
app.include_router(projects.router)
app.include_router(defects.router)
app.include_router(analytics.router)
app.include_router(users.router)
app.include_router(settings_router.router)
app.include_router(test_cases.router)
app.include_router(client_defects.router)


@app.get("/api/health", tags=["health"])
def health():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected", "ai_enabled": settings.ai_enabled}


_DIST_DIR = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if (_DIST_DIR / "index.html").is_file():
    if (_DIST_DIR / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=_DIST_DIR / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(404, "Not found.")
        dist_root = _DIST_DIR.resolve()
        candidate = (dist_root / full_path).resolve()
        if full_path and dist_root in candidate.parents and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(dist_root / "index.html")
