"""Apply pending Alembic migrations. Used at app startup and from the shell:

    python migrate.py          # same as: alembic upgrade head

Safe to run repeatedly: Alembic only applies revisions the database is missing.
"""
import logging
from pathlib import Path

from alembic import command
from alembic.config import Config

logger = logging.getLogger("christlike.migrate")
BACKEND_DIR = Path(__file__).resolve().parent


def run_migrations() -> bool:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["skip_logging_config"] = True
    try:
        command.upgrade(cfg, "head")
        logger.info("migrations_up_to_date")
        return True
    except Exception as exc:  # keep serving; the error is in the logs
        logger.error("migrations_failed", extra={"error": str(exc)})
        return False


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    raise SystemExit(0 if run_migrations() else 1)
