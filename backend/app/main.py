from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import app.db.base  # Ensures all models (Site, Asset, User, Ticket) are registered with SQLAlchemy first
from app.core.config import settings
from app.modules.auth.api import router as auth_router
from app.modules.organization.api import router as organization_router
from app.modules.user_management.api import router as user_mgmt_router
from app.modules.assignment_group.api import router as assignment_group_router
from app.modules.queue.api import router as queue_router
from app.modules.incident.api import router as incident_router
from app.modules.audit_log.api import router as audit_log_router
from app.modules.knowledge_base.api import router as knowledge_base_router
from app.modules.sla.api import router as sla_router
from app.modules.reports.api import router as reports_router
from app.modules.system_settings.api import router as settings_router
from app.modules.user_management.managers_api import router as managers_router
from app.modules.notification.api import router as notification_router
from app.modules.category.api import router as category_router
from app.modules.admin_config.api import router as admin_config_router
from app.modules.escalation_rules.api import router as escalation_rules_router
from app.modules.routing_engine.api import router as routing_engine_router
from app.modules.incident_form_config.api import router as incident_form_config_router
from app.modules.support_level.api import router as support_level_router
from app.modules.closed_incidents.api import router as closed_incidents_router
from app.modules.customer.api import router as customer_router
from app.modules.platform.api import router as platform_router
from app.modules.contract.api import router as contract_router
from app.modules.problem.api import router as problem_router
from app.modules.problem_sla.api import router as problem_sla_router
from app.modules.integration.api import router as integration_router
import asyncio
import logging
from app.db.session import SessionLocal
from app.services.escalation_engine import evaluate_escalation_rules, evaluate_sla_warnings_and_breaches
from app.db.init_db import init_db
 
logger = logging.getLogger("escalation_scheduler")
 
def _run_escalation_worker(run_warnings: bool = True):
    db = SessionLocal()
    try:
        evaluate_escalation_rules(db)
        try:
            from app.modules.integration.outbound_dispatcher import outbound_dispatcher
            outbound_dispatcher.process_pending_retries(db)
        except Exception as wh_retry_err:
            logger.warning(f"Webhook retry worker error: {wh_retry_err}")
        if run_warnings:
            evaluate_sla_warnings_and_breaches(db)
            try:
                from app.services.notification_engine import notification_engine
                notification_engine.recover_pending_outbox(db)
            except Exception as outbox_err:
                logger.warning(f"Outbox recovery error: {outbox_err}")
    finally:
        db.close()

_escalation_lock = asyncio.Lock()

async def _bg_escalation_scheduler():
    """Background async loop running auto-transfer escalations every 10s and SLA warning checks every 30s."""
    cycle = 0
    while True:
        try:
            await asyncio.sleep(10)
            cycle += 1
            run_warnings = (cycle % 3 == 0)
            if not _escalation_lock.locked():
                async with _escalation_lock:
                    await asyncio.to_thread(_run_escalation_worker, run_warnings)
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Error in background scheduler: {e}")
 
import time
from starlette.requests import Request
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware
 
app = FastAPI(title=settings.PROJECT_NAME, openapi_url=f"{settings.API_V1_STR}/openapi.json")
app.add_middleware(ProxyHeadersMiddleware, trusted_hosts="*")
 
api_logger = logging.getLogger("api_monitor")
 
@app.middleware("http")
async def add_process_time_and_slow_query_logging(request: Request, call_next):
    start_time = time.perf_counter()
    from app.services.url_service import UrlService
    detected_origin = UrlService.extract_portal_base_url_from_request(request)
    origin_token = UrlService.set_request_portal_base_url(detected_origin)
    try:
        response = await call_next(request)
    finally:
        UrlService.reset_request_portal_base_url(origin_token)
    process_time = time.perf_counter() - start_time
    response.headers["X-Process-Time"] = f"{process_time:.4f}s"
    if process_time > 0.5:
        api_logger.warning(f"[SLOW REQUEST] {request.method} {request.url.path} completed in {process_time:.3f}s (status={response.status_code})")
    return response
 
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    origin = request.headers.get("origin")
    headers = {}
    if origin:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Access-Control-Allow-Methods"] = "*"
        headers["Access-Control-Allow-Headers"] = "*"

    path = request.url.path
    if isinstance(exc.detail, dict):
        if "message" in exc.detail:
            msg = exc.detail["message"]
        elif "detail" in exc.detail:
            msg = exc.detail["detail"]
        elif "details" in exc.detail:
            msg = exc.detail["details"]
        else:
            msg = str(exc.detail)
    elif isinstance(exc.detail, str):
        msg = exc.detail
    else:
        msg = str(exc.detail) if exc.detail else "Bad Request"

    # Specific category endpoint format requested for automated QA tests
    if exc.status_code == 400 and ("/categories" in path or "/category" in path):
        content = {
            "status": 400,
            "error": "Bad Request",
            "message": msg,
            "success": False,
            "detail": msg,
            "details": msg,
            "code": "INVALID_REQUEST",
            "error_details": {
                "code": "INVALID_REQUEST",
                "details": msg
            }
        }
        return JSONResponse(status_code=400, content=content, headers=headers)

    # Standardized 400 Bad Request Response across all endpoints
    if exc.status_code == 400:
        content = {
            "success": False,
            "status": 400,
            "message": "Bad request",
            "error": {
                "code": "INVALID_REQUEST",
                "details": msg
            },
            "detail": msg,
            "details": msg,
            "code": "INVALID_REQUEST"
        }
        return JSONResponse(status_code=400, content=content, headers=headers)

    # Standardized 401 Unauthorized Response
    if exc.status_code == 401:
        details_msg = msg if msg != "Bad Request" else "Authentication token is missing or invalid"
        content = {
            "success": False,
            "status": 401,
            "message": "Unauthorized access",
            "error": {
                "code": "INVALID_TOKEN",
                "details": details_msg
            },
            "detail": details_msg,
            "details": details_msg,
            "code": "INVALID_TOKEN"
        }
        return JSONResponse(status_code=401, content=content, headers=headers)

    # Standardized 404 Not Found Response
    if exc.status_code == 404:
        details_msg = msg if msg != "Bad Request" else "The requested resource was not found"
        content = {
            "success": False,
            "status": 404,
            "message": "Resource not found",
            "error": {
                "code": "NOT_FOUND",
                "details": details_msg
            },
            "detail": details_msg,
            "details": details_msg,
            "code": "NOT_FOUND"
        }
        return JSONResponse(status_code=404, content=content, headers=headers)

    # Standardized 500 Internal Server Error Response
    if exc.status_code == 500:
        details_msg = msg if msg and msg != "Bad Request" else "An unexpected error occurred. Please try again later."
        content = {
            "success": False,
            "status": 500,
            "message": "Internal server error",
            "error": {
                "code": "INTERNAL_ERROR",
                "details": details_msg
            },
            "detail": details_msg,
            "details": details_msg,
            "code": "INTERNAL_ERROR"
        }
        return JSONResponse(status_code=500, content=content, headers=headers)

    # Standardized 503 Service Unavailable Response
    if exc.status_code == 503:
        details_msg = msg if msg != "Bad Request" else "The service is temporarily down. Please try again later."
        content = {
            "success": False,
            "status": 503,
            "message": "Service temporarily unavailable",
            "error": {
                "code": "SERVICE_UNAVAILABLE",
                "details": details_msg
            },
            "detail": details_msg,
            "details": details_msg,
            "code": "SERVICE_UNAVAILABLE"
        }
        headers["Retry-After"] = "60"
        return JSONResponse(status_code=503, content=content, headers=headers)

    return JSONResponse(
        status_code=exc.status_code,
        content={"success": False, "status": exc.status_code, "error": msg, "message": msg, "detail": msg, "details": msg},
        headers=headers
    )

@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    origin = request.headers.get("origin")
    headers = {}
    if origin:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Access-Control-Allow-Methods"] = "*"
        headers["Access-Control-Allow-Headers"] = "*"

    path = request.url.path
    errors = exc.errors()
    message = "The request contains invalid data or missing required fields."

    if errors:
        err = errors[0]
        loc = err.get("loc", [])
        raw_msg = str(err.get("msg", "")).strip()
        msg = raw_msg.lower()
        err_type = str(err.get("type", "")).lower()
        field_name = str(loc[-1]) if loc else "field"

        clean_raw_msg = raw_msg
        if clean_raw_msg.lower().startswith("value error, "):
            clean_raw_msg = clean_raw_msg[13:].strip()

        if field_name == "resolution_summary":
            message = "Resolution Summary is required."
        elif field_name == "reason" and ("escalat" in path.lower() or "reason" in msg):
            message = "Reason is required."
        elif "/categories" in path or "/category" in path:
            is_sub = any("sub" in str(x).lower() for x in loc) or ("sub" in path.lower())
            entity = "subcategory" if is_sub else "category"
            if "100" in msg or "max_length" in err_type or "too_long" in err_type:
                message = f"{entity} length should be only 100 charectors"
            elif "2" in msg or "min_length" in err_type or "too_short" in err_type:
                message = f"{entity} length should be minimum 2 charectors"
            elif "empty" in msg or "missing" in err_type or "required" in msg:
                message = f"{entity} should cannot be empty"
            else:
                message = raw_msg if raw_msg else f"{entity} is invalid"

            return JSONResponse(
                status_code=400,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": message,
                    "success": False,
                    "detail": message,
                    "details": message,
                    "code": "INVALID_REQUEST",
                    "error_details": {
                        "code": "INVALID_REQUEST",
                        "details": message
                    }
                },
                headers=headers
            )
        else:
            field_display = field_name.replace("_", " ")
            if "empty" in msg or "missing" in err_type or "required" in msg:
                message = f"The {field_display} field is required"
            elif "100" in msg or "max_length" in err_type or "too_long" in err_type:
                message = f"{field_display} length should be only 100 charectors"
            elif "2" in msg or "min_length" in err_type or "too_short" in err_type:
                message = f"{field_display} length should be minimum 2 charectors"
            else:
                message = raw_msg if raw_msg else f"The {field_display} is invalid"

    return JSONResponse(
        status_code=400,
        content={
            "success": False,
            "status": 400,
            "message": "Bad request",
            "error": {
                "code": "INVALID_REQUEST",
                "details": message
            },
            "detail": message,
            "details": message,
            "code": "INVALID_REQUEST"
        },
        headers=headers
    )

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception(f"Unhandled server error on {request.method} {request.url.path}: {exc}")
    origin = request.headers.get("origin")
    headers = {}
    if origin:
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Access-Control-Allow-Methods"] = "*"
        headers["Access-Control-Allow-Headers"] = "*"
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "status": 500,
            "message": "Internal server error",
            "error": {
                "code": "INTERNAL_ERROR",
                "details": "An unexpected error occurred. Please try again later."
            },
            "detail": f"Internal server error: {str(exc)}",
            "details": "An unexpected error occurred. Please try again later.",
            "code": "INTERNAL_ERROR"
        },
        headers=headers
    )
 
@app.on_event("startup")
async def on_startup():
    init_db()
    asyncio.create_task(_bg_escalation_scheduler())
 
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS or ["*"],
    allow_origin_regex=r"https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
 
# Mount all API routers under both /api/v1 (standard) and /api (fallback/legacy) to eliminate 404s
API_PREFIXES = [settings.API_V1_STR, "/api"]
 
for pfx in API_PREFIXES:
    app.include_router(auth_router, prefix=f"{pfx}/auth", tags=["Authentication"])
    app.include_router(organization_router, prefix=f"{pfx}/organizations", tags=["Organizations"])
    app.include_router(customer_router, prefix=f"{pfx}/customers", tags=["Customer Management"])
    app.include_router(platform_router, prefix=f"{pfx}/platform", tags=["Platform Governance"])
    app.include_router(contract_router, prefix=f"{pfx}/contracts", tags=["Contracts & SLA Contracts"])
    app.include_router(user_mgmt_router, prefix=f"{pfx}/users", tags=["Users"])
    app.include_router(managers_router, prefix=f"{pfx}/managers", tags=["Managers & Team Hierarchy"])
    app.include_router(assignment_group_router, prefix=f"{pfx}/assignment-groups", tags=["Assignment Groups"])
    app.include_router(queue_router, prefix=f"{pfx}/queues", tags=["Queue Management"])
    app.include_router(incident_router, prefix=f"{pfx}/incidents", tags=["Incidents"])
    app.include_router(incident_router, prefix=f"{pfx}/tickets", tags=["Tickets"])
    app.include_router(integration_router, prefix=f"{pfx}/integrations", tags=["Integration Platform"])
    app.include_router(problem_router, prefix=f"{pfx}/problems", tags=["Problem Management"])
    app.include_router(problem_sla_router, prefix=f"{pfx}/problem-sla", tags=["Problem SLA Management"])
    app.include_router(audit_log_router, prefix=f"{pfx}/audit-logs", tags=["Audit Logs"])
    app.include_router(knowledge_base_router, prefix=f"{pfx}/knowledge", tags=["Knowledge Base"])
    app.include_router(sla_router, prefix=f"{pfx}/sla", tags=["SLA Management"])
    app.include_router(reports_router, prefix=f"{pfx}/reports", tags=["Reports & Analytics"])
    app.include_router(settings_router, prefix=f"{pfx}/settings", tags=["System Settings"])
    app.include_router(notification_router, prefix=f"{pfx}/notifications", tags=["Notifications"])
    app.include_router(category_router, prefix=f"{pfx}", tags=["Categories & Subcategories"])
    app.include_router(admin_config_router, prefix=f"{pfx}", tags=["Admin System Config"])
    app.include_router(escalation_rules_router, prefix=f"{pfx}", tags=["Escalation Rules"])
    app.include_router(routing_engine_router, prefix=f"{pfx}/routing-rules", tags=["Assignment Routing Rules"])
    app.include_router(incident_form_config_router, prefix=f"{pfx}/incident-form-config", tags=["Incident Form Configuration"])
    app.include_router(support_level_router, prefix=f"{pfx}/support-levels", tags=["Support Level Configuration"])
    app.include_router(closed_incidents_router, prefix=f"{pfx}/closed-incidents", tags=["Closed Incidents"])
 
app.include_router(integration_router, prefix="/integrations", tags=["Integration Platform"])
app.include_router(problem_sla_router, prefix="/problem-sla", tags=["Problem SLA Management"])
 
@app.get("/")
def root():
    return {"message": "Welcome to Enterprise ITSM Platform API"}
 
 