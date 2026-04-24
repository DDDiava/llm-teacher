from app.chunking.splitter import split_markdown_sections
from app.graph_build.builder import build_graph_artifact
from app.vector_index.indexer import build_vector_index_artifact


def run_rebuild_course_job(*, course_id: str, source_text: str) -> dict[str, int | str]:
    chunks = split_markdown_sections(source_id=f"{course_id}-source", text=source_text)
    graph_artifact = build_graph_artifact(course_id=course_id, chunks=chunks)
    vector_artifact = build_vector_index_artifact(course_id=course_id, chunks=chunks)

    return {
        "course_id": course_id,
        "chunk_count": len(chunks),
        "node_count": len(graph_artifact.nodes),
        "edge_count": len(graph_artifact.edges),
        "vector_record_count": len(vector_artifact.records),
        "status": "ok",
    }
