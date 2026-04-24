from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.response import error_response
from app.api.routes import courses, evidence, graph, ingestion, teaching_state
from app.core.errors import AppError

app = FastAPI(
    title="LLM Teacher API",
    version="0.1.0",
    description="Teaching backend for the frontend-first classroom assistant workbench.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(courses.router, prefix="/api/v1", tags=["courses"])
app.include_router(graph.router, prefix="/api/v1", tags=["graph"])
app.include_router(evidence.router, prefix="/api/v1", tags=["evidence"])
app.include_router(ingestion.router, prefix="/api/v1", tags=["ingestion"])
app.include_router(teaching_state.router, prefix="/api/v1", tags=["teaching-state"])


@app.get("/healthz")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@app.exception_handler(AppError)
async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content=error_response(code=exc.code, message=exc.message, retryable=exc.retryable),
    )


@app.exception_handler(RequestValidationError)
async def handle_request_validation(_: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content=error_response(
            code="REQUEST_VALIDATION_ERROR",
            message="Request payload validation failed.",
            details={"errors": exc.errors()},
            retryable=False,
        ),
    )
