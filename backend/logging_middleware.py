import logging
import time
import uuid
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

logger = logging.getLogger("christlike")
logger.setLevel(logging.INFO)

class SafeJSONFormatter(logging.Formatter):
    """JSON-ish line formatter that tolerates records without request fields.

    Child loggers (christlike.chat, christlike.bible, ...) propagate here from
    background tasks where there is no request, so request_id etc. may be
    missing. Fill them in instead of raising "Formatting field not found".
    """

    FIELDS = ("request_id", "method", "path", "status", "duration_ms")

    def format(self, record: logging.LogRecord) -> str:
        for field in self.FIELDS:
            if not hasattr(record, field):
                setattr(record, field, "-")
        if not hasattr(record, "log_message"):
            message = record.getMessage()
            extra_error = getattr(record, "error", None)
            if extra_error:
                message = f"{message}: {extra_error}"
            record.log_message = message.replace('"', "'")
        return super().format(record)


if not logger.handlers:
    handler = logging.StreamHandler()
    formatter = SafeJSONFormatter(
        '{"time":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","request_id":"%(request_id)s","method":"%(method)s","path":"%(path)s","status":"%(status)s","duration_ms":"%(duration_ms)s","log_message":"%(log_message)s"}'
    )
    handler.setFormatter(formatter)
    logger.addHandler(handler)

class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        request_id = str(uuid.uuid4())
        start = time.time()
        request.state.request_id = request_id

        try:
            response = await call_next(request)
            duration = int((time.time() - start) * 1000)
            logger.info(
                "request_handled",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": response.status_code,
                    "duration_ms": duration,
                    "log_message": "ok",
                },
            )
            response.headers["X-Request-ID"] = request_id
            return response
        except Exception as exc:
            duration = int((time.time() - start) * 1000)
            logger.error(
                "request_failed",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": "500",
                    "duration_ms": duration,
                    "log_message": str(exc),
                },
            )
            raise
