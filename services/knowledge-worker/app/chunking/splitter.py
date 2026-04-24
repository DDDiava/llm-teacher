from app.contracts import ChunkRecord


def split_markdown_sections(*, source_id: str, text: str) -> list[ChunkRecord]:
    sections = [section.strip() for section in text.split("\n\n") if section.strip()]
    return [
        ChunkRecord(
            id=f"chunk-{index + 1:03d}",
            source_id=source_id,
            content=section,
            metadata={"section_index": index + 1},
        )
        for index, section in enumerate(sections)
    ]
