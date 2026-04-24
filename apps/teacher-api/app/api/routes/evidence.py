from fastapi import APIRouter, Query

from app.api.response import success_response
from app.schemas.evidence import EvidenceSearchResponse
from app.services.evidence_service import get_evidence, search_evidence

router = APIRouter()


@router.get("/evidence/{evidence_id}")
def evidence_detail(evidence_id: str) -> dict:
    return success_response(get_evidence(evidence_id).model_dump(mode="json", by_alias=True))


@router.get("/courses/{course_id}/evidence/search")
def evidence_search(
    course_id: str,
    q: str | None = Query(default=None),
    node_id: str | None = Query(default=None, alias="nodeId"),
) -> dict:
    payload = EvidenceSearchResponse(items=search_evidence(course_id, node_id=node_id, query=q))
    return success_response(payload.model_dump(mode="json", by_alias=True))
