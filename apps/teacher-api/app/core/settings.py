from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[4]
APP_ROOT = Path(__file__).resolve().parents[2]
RUNTIME_ROOT = APP_ROOT / "app" / "data" / "runtime"
UPLOAD_ROOT = RUNTIME_ROOT / "uploads"
MARKDOWN_ROOT = RUNTIME_ROOT / "markdown"
COURSE_BUNDLE_ROOT = RUNTIME_ROOT / "courses"
CHUNK_ROOT = RUNTIME_ROOT / "chunks"
EMBEDDING_ROOT = RUNTIME_ROOT / "embeddings"
ACTIVE_COURSE_FILE = RUNTIME_ROOT / "active-course.json"

load_dotenv(PROJECT_ROOT / ".env")


def _env_flag(name: str, default: bool = False) -> bool:
    raw_value = os.getenv(name)
    if raw_value is None:
        return default
    return raw_value.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    raw_value = os.getenv(name)
    if raw_value is None or not raw_value.strip():
        return default
    try:
        return int(raw_value)
    except ValueError:
        return default


@dataclass(frozen=True, slots=True)
class Settings:
    siliconflow_base_url: str
    siliconflow_api_key: str
    siliconflow_chat_model: str
    siliconflow_embedding_model: str
    llm_enrichment_enabled: bool
    llm_enrichment_max_sections: int
    runtime_root: Path
    upload_root: Path
    markdown_root: Path
    course_bundle_root: Path
    chunk_root: Path
    embedding_root: Path
    active_course_file: Path


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings(
        siliconflow_base_url=(os.getenv("SILICONFLOW_BASE_URL") or os.getenv("LLM_API_BASE_URL") or "https://api.siliconflow.cn/v1").rstrip("/"),
        siliconflow_api_key=(os.getenv("SILICONFLOW_API_KEY") or os.getenv("LLM_API_KEY") or "").strip(),
        siliconflow_chat_model=(os.getenv("SILICONFLOW_CHAT_MODEL") or os.getenv("LLM_MODEL") or "Pro/zai-org/GLM-4.7").strip(),
        siliconflow_embedding_model=(os.getenv("SILICONFLOW_EMBEDDING_MODEL") or os.getenv("EMBEDDING_MODEL") or "BAAI/bge-m3").strip(),
        llm_enrichment_enabled=_env_flag("LLM_ENRICHMENT_ENABLED", default=False),
        llm_enrichment_max_sections=max(4, _env_int("LLM_ENRICHMENT_MAX_SECTIONS", default=18)),
        runtime_root=RUNTIME_ROOT,
        upload_root=UPLOAD_ROOT,
        markdown_root=MARKDOWN_ROOT,
        course_bundle_root=COURSE_BUNDLE_ROOT,
        chunk_root=CHUNK_ROOT,
        embedding_root=EMBEDDING_ROOT,
        active_course_file=ACTIVE_COURSE_FILE,
    )
