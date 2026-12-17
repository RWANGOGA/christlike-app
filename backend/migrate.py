"""Bring the database schema up to date. Runs at app startup and from the shell:

    python migrate.py          # what the app does on startup

Normal case: the database has Alembic history, so this is just
`alembic upgrade head` (only missing revisions are applied).

Adoption case: the database was created outside Alembic (e.g. by an older
version of the app), so it has tables but no usable `alembic_version`.
Running every migration from the start would fail on the first "table
already exists" and Postgres would roll the whole batch back, leaving new
tables like bible_lessons missing. Instead we:
  1. create any missing tables,
  2. add any missing columns (with defaults, so existing rows stay valid),
  3. record the current head revision,
after which normal upgrades work again. Nothing is ever dropped.
"""
import logging
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text

logger = logging.getLogger("christlike.migrate")
BACKEND_DIR = Path(__file__).resolve().parent

# Last result, shown on /health so problems are visible without server logs.
status = {"state": "not run", "revision": None, "detail": None}


def _config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["skip_logging_config"] = True
    return cfg


def _current_revision(conn):
    if not inspect(conn).has_table("alembic_version"):
        return None
    row = conn.execute(text("SELECT version_num FROM alembic_version")).first()
    return row[0] if row else None


def _column_default_sql(column, dialect):
    """A literal DEFAULT for simple scalar defaults (0, False, 'BSB'...)."""
    default = column.default
    if default is None or not getattr(default, "is_scalar", False):
        return None
    from sqlalchemy import literal
    return str(literal(default.arg, type_=column.type).compile(dialect=dialect, compile_kwargs={"literal_binds": True}))


def adopt_existing_schema(engine) -> list:
    """Create missing tables/columns to match the models. Returns a change log."""
    from database import Base
    import models  # noqa: F401  (registers every table on Base.metadata)

    changes = []
    with engine.begin() as conn:
        existing = set(inspect(conn).get_table_names())
        missing_tables = [t for t in Base.metadata.sorted_tables if t.name not in existing]
        if missing_tables:
            Base.metadata.create_all(conn, tables=missing_tables)
            changes += [f"created table {t.name}" for t in missing_tables]

        insp = inspect(conn)
        dialect = conn.dialect
        for table in Base.metadata.sorted_tables:
            if table.name not in existing:
                continue
            have = {c["name"] for c in insp.get_columns(table.name)}
            for column in table.columns:
                if column.name in have:
                    continue
                ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {column.type.compile(dialect=dialect)}'
                default_sql = _column_default_sql(column, dialect)
                if default_sql is not None:
                    ddl += f" DEFAULT {default_sql}"
                elif column.server_default is not None and "now" in str(getattr(column.server_default, "arg", "")):
                    ddl += " DEFAULT CURRENT_TIMESTAMP"
                conn.execute(text(ddl))
                changes.append(f"added column {table.name}.{column.name}")
            # Columns an older app version left behind: if they are NOT NULL
            # without a default, every insert from this app would fail.
            # Relax the constraint (keeps the data, drops nothing).
            model_cols = {c.name for c in table.columns}
            for col in inspect(conn).get_columns(table.name):
                if col["name"] in model_cols or col.get("nullable", True) or col.get("default") is not None:
                    continue
                if dialect.name == "postgresql":
                    conn.execute(text(f'ALTER TABLE "{table.name}" ALTER COLUMN "{col["name"]}" DROP NOT NULL'))
                    changes.append(f"made legacy column {table.name}.{col['name']} optional")
                else:
                    changes.append(f"legacy column {table.name}.{col['name']} is NOT NULL (left as is on {dialect.name})")
    return changes


def _clear_plain_reset_tokens(engine) -> None:
    # Reset tokens are now stored hashed; old plain ones can't match anyway.
    with engine.begin() as conn:
        if inspect(conn).has_table("users"):
            conn.execute(text("UPDATE users SET reset_token = NULL, reset_token_expires = NULL WHERE reset_token IS NOT NULL AND length(reset_token) <> 64"))


def run_migrations() -> bool:
    from database import engine

    cfg = _config()
    script = ScriptDirectory.from_config(cfg)
    head = script.get_current_head()
    known = {rev.revision for rev in script.walk_revisions()}
    try:
        with engine.connect() as conn:
            current = _current_revision(conn)
            has_app_tables = inspect(conn).has_table("users")

        if has_app_tables and (current is None or current not in known):
            changes = adopt_existing_schema(engine)
            _clear_plain_reset_tokens(engine)
            command.stamp(cfg, "head", purge=True)
            logger.warning("migrations_adopted_existing_schema", extra={"error": "; ".join(changes) or "no changes needed"})
            status.update(state="adopted", revision=head, detail=changes)
            return True

        try:
            command.upgrade(cfg, "head")
        except Exception as upgrade_exc:
            if not has_app_tables:
                raise
            # History exists but a step failed (Postgres rolls the batch back):
            # fall back to the safe adoption so the app isn't left half-built.
            logger.warning("migrations_upgrade_failed_adopting", extra={"error": str(upgrade_exc)[:300]})
            changes = adopt_existing_schema(engine)
            command.stamp(cfg, "head", purge=True)
            status.update(state="adopted", revision=head, detail=[f"upgrade failed: {str(upgrade_exc)[:200]}"] + changes)
            return True
        # Always reconcile afterwards: Alembic trusts its history, but tables
        # created by older app versions can still lack columns (production had
        # a bible_lessons table without verse_start). Cheap and idempotent.
        drift = adopt_existing_schema(engine)
        if drift:
            logger.warning("schema_drift_repaired", extra={"error": "; ".join(drift)})
        status.update(state="ok", revision=head, detail=drift or None)
        logger.info("migrations_up_to_date")
        return True
    except Exception as exc:  # keep serving; the reason is in the logs and on /health
        status.update(state="failed", revision=None, detail=str(exc)[:500])
        logger.error("migrations_failed", extra={"error": str(exc)})
        return False


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    ok = run_migrations()
    print(status)
    raise SystemExit(0 if ok else 1)
