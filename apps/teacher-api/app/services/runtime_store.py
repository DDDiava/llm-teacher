from __future__ import annotations

import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.core.settings import get_settings


def _ensure_runtime_dirs() -> None:
    settings = get_settings()
    settings.runtime_root.mkdir(parents=True, exist_ok=True)
    settings.upload_root.mkdir(parents=True, exist_ok=True)
    settings.markdown_root.mkdir(parents=True, exist_ok=True)
    settings.course_bundle_root.mkdir(parents=True, exist_ok=True)
    settings.chunk_root.mkdir(parents=True, exist_ok=True)
    settings.embedding_root.mkdir(parents=True, exist_ok=True)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def slugify(value: str) -> str:
    normalized = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff]+", "-", value.strip().lower())
    normalized = re.sub(r"-+", "-", normalized).strip("-")
    return normalized or "course"


def derive_course_id(*, course_name: str | None, filename: str | None) -> str:
    if course_name and course_name.strip():
        return slugify(course_name)
    if filename and Path(filename).stem:
        return slugify(Path(filename).stem)
    return f"imported-course-{datetime.now().strftime('%Y%m%d%H%M%S')}"


def bundle_path(course_id: str) -> Path:
    _ensure_runtime_dirs()
    return get_settings().course_bundle_root / f"{course_id}.json"


def chunk_path(course_id: str) -> Path:
    _ensure_runtime_dirs()
    return get_settings().chunk_root / f"{course_id}.json"


def embedding_path(course_id: str) -> Path:
    _ensure_runtime_dirs()
    return get_settings().embedding_root / f"{course_id}.json"


def _write_json(target: Path, payload: Any) -> Path:
    tmp_path = target.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp_path.replace(target)
    return target


def _read_json(target: Path) -> Any:
    if not target.exists():
        return None
    try:
        return json.loads(target.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def _extract_records(payload: Any, *, key: str) -> list[dict[str, Any]]:
    if isinstance(payload, dict):
        records = payload.get(key)
        if isinstance(records, list):
            return [item for item in records if isinstance(item, dict)]
        return []

    if isinstance(payload, list):
        return [item for item in payload if isinstance(item, dict)]

    return []


def _artifact_descriptor(*, target: Path, record_count: int, updated_at: str) -> dict[str, Any]:
    relative_path = target.relative_to(get_settings().runtime_root).as_posix()
    return {
        "path": relative_path,
        "recordCount": record_count,
        "updatedAt": updated_at,
    }


def save_course_chunks(*, course_id: str, chunks: list[dict[str, Any]], updated_at: str | None = None) -> Path:
    target = chunk_path(course_id)
    payload = {
        "courseId": course_id,
        "updatedAt": updated_at or now_iso(),
        "chunks": chunks,
    }
    return _write_json(target, payload)


def save_course_embeddings(*, course_id: str, vector_records: list[dict[str, Any]], updated_at: str | None = None) -> Path:
    target = embedding_path(course_id)
    payload = {
        "courseId": course_id,
        "updatedAt": updated_at or now_iso(),
        "vectorRecords": vector_records,
    }
    return _write_json(target, payload)


def load_course_chunks(course_id: str, *, bundle: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    if bundle is not None and isinstance(bundle.get("chunks"), list):
        return [item for item in bundle["chunks"] if isinstance(item, dict)]

    chunk_payload = _read_json(chunk_path(course_id))
    records = _extract_records(chunk_payload, key="chunks")
    if records:
        return records

    if bundle is None:
        bundle_payload = _read_json(bundle_path(course_id))
        if isinstance(bundle_payload, dict):
            return _extract_records(bundle_payload, key="chunks")

    return []


def load_course_embeddings(course_id: str, *, bundle: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    if bundle is not None and isinstance(bundle.get("vectorRecords"), list):
        return [item for item in bundle["vectorRecords"] if isinstance(item, dict)]

    embedding_payload = _read_json(embedding_path(course_id))
    records = _extract_records(embedding_payload, key="vectorRecords")
    if records:
        return records

    if bundle is None:
        bundle_payload = _read_json(bundle_path(course_id))
        if isinstance(bundle_payload, dict):
            return _extract_records(bundle_payload, key="vectorRecords")

    return []


def save_course_bundle(*, course_id: str, bundle: dict[str, Any]) -> Path:
    target = bundle_path(course_id)
    updated_at = now_iso()
    bundle_payload = dict(bundle)
    chunks = bundle_payload.pop("chunks", None)
    vector_records = bundle_payload.pop("vectorRecords", None)
    artifacts = dict(bundle_payload.get("artifacts") or {})

    if isinstance(chunks, list):
        chunk_target = save_course_chunks(course_id=course_id, chunks=[item for item in chunks if isinstance(item, dict)], updated_at=updated_at)
        artifacts["chunks"] = _artifact_descriptor(target=chunk_target, record_count=len(chunks), updated_at=updated_at)
    elif chunk_path(course_id).exists() and isinstance(artifacts.get("chunks"), dict):
        artifacts["chunks"] = artifacts["chunks"]
    else:
        artifacts.pop("chunks", None)

    if isinstance(vector_records, list):
        embedding_target = save_course_embeddings(
            course_id=course_id,
            vector_records=[item for item in vector_records if isinstance(item, dict)],
            updated_at=updated_at,
        )
        artifacts["embeddings"] = _artifact_descriptor(target=embedding_target, record_count=len(vector_records), updated_at=updated_at)
    elif embedding_path(course_id).exists() and isinstance(artifacts.get("embeddings"), dict):
        artifacts["embeddings"] = artifacts["embeddings"]
    else:
        artifacts.pop("embeddings", None)

    if artifacts:
        bundle_payload["artifacts"] = artifacts
    else:
        bundle_payload.pop("artifacts", None)

    bundle_payload["updatedAt"] = updated_at
    return _write_json(target, bundle_payload)


def load_course_bundle(
    course_id: str,
    *,
    include_chunks: bool = True,
    include_vector_records: bool = True,
) -> dict[str, Any] | None:
    payload = _read_json(bundle_path(course_id))
    if not isinstance(payload, dict):
        return None

    bundle = dict(payload)

    if include_chunks and "chunks" not in bundle:
        chunks = load_course_chunks(course_id, bundle=payload)
        if chunks:
            bundle["chunks"] = chunks

    if include_vector_records and "vectorRecords" not in bundle:
        vector_records = load_course_embeddings(course_id, bundle=payload)
        if vector_records:
            bundle["vectorRecords"] = vector_records

    return bundle


def list_course_bundles(
    *,
    include_chunks: bool = False,
    include_vector_records: bool = False,
) -> list[dict[str, Any]]:
    _ensure_runtime_dirs()
    bundles: list[dict[str, Any]] = []
    for path in sorted(get_settings().course_bundle_root.glob("*.json")):
        bundle = load_course_bundle(
            path.stem,
            include_chunks=include_chunks,
            include_vector_records=include_vector_records,
        )
        if bundle is not None:
            bundles.append(bundle)
    return bundles


def set_active_course(course_id: str) -> None:
    _ensure_runtime_dirs()
    payload = {"courseId": course_id, "updatedAt": now_iso()}
    get_settings().active_course_file.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def get_active_course_id() -> str | None:
    _ensure_runtime_dirs()
    path = get_settings().active_course_file
    if not path.exists():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None
    return payload.get("courseId")


def load_active_course_bundle(
    *,
    include_chunks: bool = False,
    include_vector_records: bool = False,
) -> dict[str, Any] | None:
    course_id = get_active_course_id()
    if course_id:
        bundle = load_course_bundle(
            course_id,
            include_chunks=include_chunks,
            include_vector_records=include_vector_records,
        )
        if bundle is not None:
            return bundle

    bundles = list_course_bundles(include_chunks=include_chunks, include_vector_records=include_vector_records)
    return bundles[0] if bundles else None


def save_uploaded_source(*, course_id: str, filename: str, content: bytes) -> Path:
    _ensure_runtime_dirs()
    course_dir = get_settings().upload_root / course_id
    course_dir.mkdir(parents=True, exist_ok=True)
    target = course_dir / filename
    target.write_bytes(content)
    return target


def save_extracted_markdown(*, course_id: str, filename: str, markdown_text: str) -> Path:
    _ensure_runtime_dirs()
    course_dir = get_settings().markdown_root / course_id
    course_dir.mkdir(parents=True, exist_ok=True)
    target = course_dir / f"{Path(filename).stem}.md"
    target.write_text(markdown_text, encoding="utf-8")
    return target


def update_teaching_state(course_id: str, teaching_state: dict[str, Any]) -> None:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if bundle is None:
        return
    bundle["teachingState"] = teaching_state
    save_course_bundle(course_id=course_id, bundle=bundle)


def find_bundle_by_node_id(node_id: str) -> dict[str, Any] | None:
    for bundle in list_course_bundles(include_chunks=False, include_vector_records=False):
        subgraph = bundle.get("subgraph", {})
        for node in subgraph.get("nodes", []):
            if node.get("id") == node_id:
                return bundle
    return None


def find_bundle_by_evidence_id(evidence_id: str) -> dict[str, Any] | None:
    for bundle in list_course_bundles(include_chunks=False, include_vector_records=False):
        for item in bundle.get("evidenceItems", []):
            if item.get("id") == evidence_id:
                return bundle
    return None


def clear_runtime_courses() -> None:
    _ensure_runtime_dirs()
    settings = get_settings()

    for path in settings.course_bundle_root.glob("*.json"):
        path.unlink(missing_ok=True)

    for path in settings.chunk_root.glob("*.json"):
        path.unlink(missing_ok=True)

    for path in settings.embedding_root.glob("*.json"):
        path.unlink(missing_ok=True)

    if settings.markdown_root.exists():
        for child in settings.markdown_root.iterdir():
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                child.unlink(missing_ok=True)

    if settings.upload_root.exists():
        for child in settings.upload_root.iterdir():
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
            else:
                child.unlink(missing_ok=True)

    settings.active_course_file.unlink(missing_ok=True)
