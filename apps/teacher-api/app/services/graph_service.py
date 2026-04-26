import re
from collections.abc import Iterable

from app.core.errors import ResourceNotFoundError
from app.schemas.graph import (
    KnowledgeGraphEdge,
    KnowledgeGraphEdgeType,
    KnowledgeGraphNode,
    KnowledgeGraphNodeCreateRequest,
    KnowledgeGraphNodeCreateResponse,
    KnowledgeGraphNodeType,
    KnowledgeGraphOverview,
    KnowledgeNodeDetailResponse,
    KnowledgeSubgraphMeta,
    KnowledgeSubgraphResponse,
)
from app.services.course_service import get_course
from app.services.mock_fixtures import GRAPH_OVERVIEW, NODE_DETAIL, SUBGRAPH
from app.services.runtime_store import find_bundle_by_node_id, load_course_bundle, now_iso, save_course_bundle


def _overview_from_bundle(bundle: dict) -> KnowledgeGraphOverview:
    return KnowledgeGraphOverview.model_validate(bundle["graphOverview"])


def _subgraph_from_bundle(bundle: dict) -> KnowledgeSubgraphResponse:
    return KnowledgeSubgraphResponse.model_validate(bundle["subgraph"])


def _subgraph_with_depth(subgraph: KnowledgeSubgraphResponse, *, depth: int) -> KnowledgeSubgraphResponse:
    return subgraph.model_copy(update={"meta": subgraph.meta.model_copy(update={"depth": depth})})


def _crop_subgraph(
    subgraph: KnowledgeSubgraphResponse,
    *,
    node_id: str | None,
    depth: int,
) -> KnowledgeSubgraphResponse:
    if node_id is None:
        return _subgraph_with_depth(subgraph, depth=depth)

    nodes_by_id = {node.id: node for node in subgraph.nodes}
    if node_id not in nodes_by_id:
        raise ResourceNotFoundError(code="GRAPH_NODE_NOT_FOUND", message="Requested knowledge node was not found.")

    max_depth = max(1, depth)
    adjacency: dict[str, set[str]] = {node.id: set() for node in subgraph.nodes}
    for edge in subgraph.edges:
        if edge.source in adjacency and edge.target in adjacency:
            # A teaching subgraph should include both prerequisites and downstream
            # teaching relations around the focus node.
            adjacency[edge.source].add(edge.target)
            adjacency[edge.target].add(edge.source)

    included_node_ids = {node_id}
    frontier = {node_id}
    for _ in range(max_depth):
        next_frontier: set[str] = set()
        for current_node_id in frontier:
            next_frontier.update(adjacency.get(current_node_id, set()))
        next_frontier -= included_node_ids
        if not next_frontier:
            break
        included_node_ids.update(next_frontier)
        frontier = next_frontier

    nodes = [node for node in subgraph.nodes if node.id in included_node_ids]
    edges = [
        edge
        for edge in subgraph.edges
        if edge.source in included_node_ids and edge.target in included_node_ids
    ]
    meta = subgraph.meta.model_copy(
        update={
            "partial": len(nodes) < len(subgraph.nodes) or subgraph.meta.partial,
            "depth": depth,
            "relation_types": sorted({edge.type for edge in edges}),
            "node_types": sorted({node.type for node in nodes}),
        }
    )

    return subgraph.model_copy(
        update={
            "root_node_ids": [node_id],
            "nodes": nodes,
            "edges": edges,
            "meta": meta,
        }
    )


def get_graph_overview(course_id: str) -> KnowledgeGraphOverview:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if bundle and bundle.get("graphOverview"):
        return _overview_from_bundle(bundle)
    get_course(course_id)
    return GRAPH_OVERVIEW


def get_subgraph(course_id: str, node_id: str | None = None, depth: int = 1) -> KnowledgeSubgraphResponse:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if bundle and bundle.get("subgraph"):
        subgraph = _subgraph_from_bundle(bundle)
        return _crop_subgraph(subgraph, node_id=node_id, depth=depth)

    get_course(course_id)
    return _crop_subgraph(SUBGRAPH, node_id=node_id, depth=depth)


def get_node_detail(node_id: str) -> KnowledgeNodeDetailResponse:
    bundle = find_bundle_by_node_id(node_id)
    if bundle:
        payload = bundle.get("nodeDetails", {}).get(node_id)
        if payload:
            return KnowledgeNodeDetailResponse.model_validate(payload)
    if node_id != NODE_DETAIL.node.id:
        raise ResourceNotFoundError(code="GRAPH_NODE_NOT_FOUND", message="Requested knowledge node was not found.")
    return NODE_DETAIL


def _next_manual_node_id(course_id: str, node_type: KnowledgeGraphNodeType, existing_node_ids: Iterable[str]) -> str:
    safe_type = re.sub(r"[^a-z0-9-]+", "-", node_type).strip("-") or "knowledge"
    prefix = f"{course_id}-manual-{safe_type}-"
    max_index = 0

    for node_id in existing_node_ids:
        if not node_id.startswith(prefix):
            continue
        suffix = node_id.removeprefix(prefix)
        if suffix.isdigit():
            max_index = max(max_index, int(suffix))

    return f"{prefix}{max_index + 1:03d}"


def _next_manual_edge_id(course_id: str, existing_edge_ids: Iterable[str]) -> str:
    prefix = f"{course_id}-manual-edge-"
    max_index = 0

    for edge_id in existing_edge_ids:
        if not edge_id.startswith(prefix):
            continue
        suffix = edge_id.removeprefix(prefix)
        if suffix.isdigit():
            max_index = max(max_index, int(suffix))

    return f"{prefix}{max_index + 1:03d}"


def _default_relation_type(parent_node: KnowledgeGraphNode | None, node_type: KnowledgeGraphNodeType) -> KnowledgeGraphEdgeType | None:
    if parent_node is None:
        return None
    if parent_node.type in {"course", "chapter"}:
        return "contains"
    if node_type == "example":
        return "related_example"
    if node_type == "exercise":
        return "related_exercise"
    if node_type == "misconception":
        return "common_misconception"
    if node_type == "objective":
        return "supports_objective"
    return "related_knowledge"


def _relation_label(edge_type: KnowledgeGraphEdgeType) -> str:
    return {
        "contains": "包含",
        "prerequisite": "前置",
        "related_knowledge": "关联知识",
        "related_example": "关联案例",
        "related_exercise": "关联练习",
        "common_misconception": "常见误区",
        "supports_objective": "支持目标",
    }[edge_type]


def add_graph_node(course_id: str, request: KnowledgeGraphNodeCreateRequest) -> KnowledgeGraphNodeCreateResponse:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if not bundle or not bundle.get("subgraph"):
        raise ResourceNotFoundError(code="COURSE_NOT_FOUND", message="Requested course graph was not found.")

    subgraph = KnowledgeSubgraphResponse.model_validate(bundle["subgraph"])
    nodes_by_id = {node.id: node for node in subgraph.nodes}
    parent_node = nodes_by_id.get(request.parent_node_id) if request.parent_node_id else None

    if request.parent_node_id and parent_node is None:
        raise ResourceNotFoundError(code="GRAPH_NODE_NOT_FOUND", message="Parent graph node was not found.")

    node = KnowledgeGraphNode(
        id=_next_manual_node_id(course_id, request.type, nodes_by_id),
        type=request.type,
        label=request.label.strip(),
        summary=request.summary.strip() or request.label.strip(),
        course_id=course_id,
        chapter_id=parent_node.chapter_id if parent_node else bundle.get("context", {}).get("currentChapterId"),
        evidence_ids=request.evidence_ids,
    )

    edge_type = request.relation_type or _default_relation_type(parent_node, request.type)
    edge = None
    if parent_node and edge_type:
        edge = KnowledgeGraphEdge(
            id=_next_manual_edge_id(course_id, [item.id for item in subgraph.edges]),
            type=edge_type,
            source=parent_node.id,
            target=node.id,
            label=_relation_label(edge_type),
        )

    next_nodes = [*subgraph.nodes, node]
    next_edges = [*subgraph.edges, *([edge] if edge else [])]
    next_subgraph = KnowledgeSubgraphResponse(
        course_id=subgraph.course_id,
        root_node_ids=subgraph.root_node_ids,
        nodes=next_nodes,
        edges=next_edges,
        meta=KnowledgeSubgraphMeta(
            partial=subgraph.meta.partial,
            depth=subgraph.meta.depth,
            generated_at=now_iso(),
            relation_types=sorted({item.type for item in next_edges}) if next_edges else None,
            node_types=sorted({item.type for item in next_nodes}),
        ),
    )

    bundle["subgraph"] = next_subgraph.model_dump(mode="json", by_alias=True)

    graph_overview = bundle.get("graphOverview")
    if isinstance(graph_overview, dict):
        graph_overview["nodeCount"] = len(next_nodes)
        graph_overview["edgeCount"] = len(next_edges)

    course = bundle.get("course")
    if isinstance(course, dict):
        course["knowledgeNodeCount"] = len([item for item in next_nodes if item.type not in {"course", "chapter"}])

    node_details = dict(bundle.get("nodeDetails") or {})
    node_details[node.id] = KnowledgeNodeDetailResponse(
        node=node,
        prerequisites=[parent_node.id] if parent_node else [],
        downstream_node_ids=[],
        related_example_ids=[],
        related_exercise_ids=[],
        misconception_ids=[],
        objective_ids=[],
        recommended_evidence_ids=request.evidence_ids,
        common_questions=[],
    ).model_dump(mode="json", by_alias=True)

    if parent_node:
        parent_detail_payload = node_details.get(parent_node.id)
        if isinstance(parent_detail_payload, dict):
            downstream = parent_detail_payload.setdefault("downstreamNodeIds", [])
            if isinstance(downstream, list) and node.id not in downstream:
                downstream.append(node.id)

            relation_field = {
                "related_example": "relatedExampleIds",
                "related_exercise": "relatedExerciseIds",
                "common_misconception": "misconceptionIds",
                "supports_objective": "objectiveIds",
            }.get(edge_type)
            if relation_field:
                related = parent_detail_payload.setdefault(relation_field, [])
                if isinstance(related, list) and node.id not in related:
                    related.append(node.id)

    bundle["nodeDetails"] = node_details
    save_course_bundle(course_id=course_id, bundle=bundle)

    return KnowledgeGraphNodeCreateResponse(node=node, edge=edge, subgraph=next_subgraph)
