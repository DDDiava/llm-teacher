from app.contracts import ChunkRecord, GraphBuildArtifact


def build_graph_artifact(*, course_id: str, chunks: list[ChunkRecord]) -> GraphBuildArtifact:
    nodes = [
        {
            "id": f"knowledge-{index + 1:03d}",
            "type": "knowledge",
            "label": chunk.content.split("\n", maxsplit=1)[0][:24],
            "summary": chunk.content[:120],
            "courseId": course_id,
        }
        for index, chunk in enumerate(chunks)
    ]

    edges = [
        {
            "id": f"edge-{index + 1:03d}",
            "type": "related_knowledge",
            "source": nodes[index]["id"],
            "target": nodes[index + 1]["id"],
            "label": "邻近知识",
        }
        for index in range(max(0, len(nodes) - 1))
    ]

    return GraphBuildArtifact(course_id=course_id, nodes=nodes, edges=edges)
