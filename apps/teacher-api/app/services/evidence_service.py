import math

from app.core.errors import ResourceNotFoundError
from app.schemas.evidence import EvidenceRecord
from app.services.course_service import get_course
from app.services.mock_fixtures import EVIDENCE_ITEMS
from app.services.runtime_store import find_bundle_by_evidence_id, load_course_bundle
from app.services.siliconflow_client import SiliconFlowClient


def _evidence_from_bundle(bundle: dict) -> list[EvidenceRecord]:
    return [EvidenceRecord.model_validate(item) for item in bundle.get("evidenceItems", [])]


def _cosine_similarity(left: list[float], right: list[float]) -> float:
    if not left or not right or len(left) != len(right):
        return 0.0
    numerator = sum(a * b for a, b in zip(left, right, strict=False))
    left_norm = math.sqrt(sum(value * value for value in left))
    right_norm = math.sqrt(sum(value * value for value in right))
    if left_norm == 0 or right_norm == 0:
        return 0.0
    return numerator / (left_norm * right_norm)


def _search_bundle_evidence(bundle: dict, *, node_id: str | None, query: str | None) -> list[EvidenceRecord]:
    items = _evidence_from_bundle(bundle)
    if node_id:
        items = [item for item in items if node_id in item.related_node_ids]

    if not query:
        return items

    vector_records = bundle.get("vectorRecords", [])
    ranked_scores: dict[str, float] = {}

    try:
        query_embedding = SiliconFlowClient().embed_texts([query])[0]
    except Exception:
        query_embedding = []

    if query_embedding:
        for record in vector_records:
            evidence_id = record.get("evidenceId")
            if not evidence_id:
                continue
            if node_id and node_id not in record.get("metadata", {}).get("relatedNodeIds", []):
                continue
            ranked_scores[evidence_id] = _cosine_similarity(query_embedding, record.get("embedding", []))

    lowered = query.lower()
    for item in items:
        lexical_boost = 0.15 if lowered in item.title.lower() or lowered in item.snippet.lower() else 0.0
        ranked_scores[item.id] = ranked_scores.get(item.id, 0.0) + lexical_boost

    return sorted(items, key=lambda item: ranked_scores.get(item.id, 0.0), reverse=True)


def search_evidence(course_id: str, node_id: str | None = None, query: str | None = None) -> list[EvidenceRecord]:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=True)
    if bundle and bundle.get("evidenceItems"):
        return _search_bundle_evidence(bundle, node_id=node_id, query=query)

    get_course(course_id)

    items = EVIDENCE_ITEMS
    if node_id:
        items = [item for item in items if node_id in item.related_node_ids]
    if query:
        lowered = query.lower()
        items = [item for item in items if lowered in item.title.lower() or lowered in item.snippet.lower()]
    return items


def get_evidence(evidence_id: str) -> EvidenceRecord:
    bundle = find_bundle_by_evidence_id(evidence_id)
    if bundle:
        for item in _evidence_from_bundle(bundle):
            if item.id == evidence_id:
                return item
    for item in EVIDENCE_ITEMS:
        if item.id == evidence_id:
            return item
    raise ResourceNotFoundError(code="EVIDENCE_NOT_FOUND", message="Requested evidence record was not found.")
