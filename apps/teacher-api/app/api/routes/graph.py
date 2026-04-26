from fastapi import APIRouter, Query

from app.api.response import success_response
from app.schemas.graph import KnowledgeGraphNodeCreateRequest
from app.services.graph_service import add_graph_node, get_graph_overview, get_node_detail, get_subgraph

router = APIRouter()


@router.get("/courses/{course_id}/graph/overview")
def graph_overview(course_id: str) -> dict:
    return success_response(get_graph_overview(course_id).model_dump(mode="json", by_alias=True))


@router.get("/courses/{course_id}/graph/subgraph")
def graph_subgraph(
    course_id: str,
    node_id: str | None = Query(default=None, alias="nodeId"),
    depth: int = Query(default=1, ge=1, le=3),
) -> dict:
    return success_response(get_subgraph(course_id, node_id=node_id, depth=depth).model_dump(mode="json", by_alias=True))


@router.get("/graph/nodes/{node_id}")
def graph_node_detail(node_id: str) -> dict:
    return success_response(get_node_detail(node_id).model_dump(mode="json", by_alias=True))


@router.post("/courses/{course_id}/graph/nodes")
def graph_node_create(course_id: str, payload: KnowledgeGraphNodeCreateRequest) -> dict:
    return success_response(add_graph_node(course_id, payload).model_dump(mode="json", by_alias=True))
