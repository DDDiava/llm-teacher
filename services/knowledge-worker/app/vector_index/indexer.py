from app.contracts import ChunkRecord, VectorIndexArtifact


def build_vector_index_artifact(*, course_id: str, chunks: list[ChunkRecord]) -> VectorIndexArtifact:
    records = [
        {
            "id": f"embedding-{chunk.id}",
            "courseId": course_id,
            "chunkId": chunk.id,
            "text": chunk.content,
            "metadata": chunk.metadata,
        }
        for chunk in chunks
    ]
    return VectorIndexArtifact(course_id=course_id, records=records)
