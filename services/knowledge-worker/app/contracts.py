from dataclasses import dataclass, field
from typing import Any


@dataclass(slots=True)
class ChunkRecord:
    id: str
    source_id: str
    content: str
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class GraphBuildArtifact:
    course_id: str
    nodes: list[dict[str, Any]]
    edges: list[dict[str, Any]]


@dataclass(slots=True)
class VectorIndexArtifact:
    course_id: str
    records: list[dict[str, Any]]
