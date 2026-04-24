from typing import Literal

from pydantic import Field

from app.schemas.base import CamelModel

KnowledgeGraphNodeType = Literal[
    "course",
    "chapter",
    "knowledge",
    "example",
    "exercise",
    "misconception",
    "objective",
]

KnowledgeGraphEdgeType = Literal[
    "contains",
    "prerequisite",
    "related_knowledge",
    "related_example",
    "related_exercise",
    "common_misconception",
    "supports_objective",
]


class KnowledgeGraphNode(CamelModel):
    id: str
    type: KnowledgeGraphNodeType
    label: str
    summary: str
    course_id: str
    chapter_id: str | None = None
    evidence_ids: list[str] = Field(default_factory=list)


class KnowledgeGraphEdge(CamelModel):
    id: str
    type: KnowledgeGraphEdgeType
    source: str
    target: str
    label: str | None = None


class KnowledgeGraphOverview(CamelModel):
    course_id: str
    node_count: int
    edge_count: int
    chapter_roots: list[str]
    recommended_entry_nodes: list[str]


class KnowledgeSubgraphMeta(CamelModel):
    partial: bool
    depth: int
    generated_at: str
    relation_types: list[KnowledgeGraphEdgeType] | None = None
    node_types: list[KnowledgeGraphNodeType] | None = None


class KnowledgeSubgraphResponse(CamelModel):
    course_id: str
    root_node_ids: list[str]
    nodes: list[KnowledgeGraphNode]
    edges: list[KnowledgeGraphEdge]
    meta: KnowledgeSubgraphMeta


class KnowledgeNodeDetailResponse(CamelModel):
    node: KnowledgeGraphNode
    prerequisites: list[str]
    downstream_node_ids: list[str]
    related_example_ids: list[str]
    related_exercise_ids: list[str]
    misconception_ids: list[str]
    objective_ids: list[str]
    recommended_evidence_ids: list[str]
    common_questions: list[str] = Field(default_factory=list)
