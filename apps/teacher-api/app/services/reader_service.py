from __future__ import annotations

import re
from pathlib import Path

from app.schemas.courses import CourseReaderPage
from app.services.course_service import get_course
from app.services.runtime_store import load_course_bundle

_PDF_PAGE_HEADING_RE = re.compile(r"^##\s*PDF 第\s*(\d+)\s*页\s*$", re.MULTILINE)
_MARKDOWN_EXTENSIONS = {".md", ".markdown"}


def _resolve_reader_markdown_documents(bundle: dict) -> list[tuple[str, Path]]:
    documents: list[tuple[str, Path]] = []

    for index, item in enumerate(bundle.get("sourceDocuments", []), start=1):
        if not isinstance(item, dict):
            continue

        display_name = item.get("filename") if isinstance(item.get("filename"), str) else f"教材 {index}"
        candidate_paths: list[Path] = []

        extracted_markdown_path = item.get("extractedMarkdownPath")
        if isinstance(extracted_markdown_path, str) and extracted_markdown_path.strip():
            candidate_paths.append(Path(extracted_markdown_path))

        source_path = item.get("path")
        if isinstance(source_path, str) and source_path.strip():
            path = Path(source_path)
            if path.suffix.lower() in _MARKDOWN_EXTENSIONS:
                candidate_paths.append(path)

        for candidate_path in candidate_paths:
            try:
                if candidate_path.exists():
                    documents.append((display_name, candidate_path))
                    break
            except OSError:
                continue

    return documents


def _split_pdf_reader_pages(*, markdown_text: str, source_name: str, document_index: int) -> list[CourseReaderPage]:
    matches = list(_PDF_PAGE_HEADING_RE.finditer(markdown_text))
    if not matches:
        return []

    pages: list[CourseReaderPage] = []
    for index, match in enumerate(matches, start=1):
        start = match.end()
        end = matches[index].start() if index < len(matches) else len(markdown_text)
        page_number = int(match.group(1))
        title = f"PDF 第 {page_number} 页"
        content = markdown_text[start:end].strip()
        if not content:
            continue

        pages.append(
            CourseReaderPage(
                id=f"doc-{document_index}-pdf-page-{page_number:03d}",
                title=title,
                content=content,
                order=len(pages) + 1,
                page_number=page_number,
                source=f"{source_name} · {title}",
            )
        )

    return pages


def get_course_reader_pages(course_id: str) -> list[CourseReaderPage]:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if not bundle:
        get_course(course_id)
        return []

    pages: list[CourseReaderPage] = []
    for document_index, (source_name, markdown_path) in enumerate(_resolve_reader_markdown_documents(bundle), start=1):
        try:
            markdown_text = markdown_path.read_text(encoding="utf-8")
        except OSError:
            continue

        document_pages = _split_pdf_reader_pages(
            markdown_text=markdown_text,
            source_name=source_name,
            document_index=document_index,
        )
        for page in document_pages:
            page.order = len(pages) + 1
            pages.append(page)

    return pages