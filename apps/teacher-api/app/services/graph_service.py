from app.core.errors import ResourceNotFoundError
from app.schemas.graph import KnowledgeGraphOverview, KnowledgeNodeDetailResponse, KnowledgeSubgraphResponse
from app.services.course_service import get_course
from app.services.mock_fixtures import GRAPH_OVERVIEW, NODE_DETAIL, SUBGRAPH
from app.services.runtime_store import find_bundle_by_node_id, load_course_bundle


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
