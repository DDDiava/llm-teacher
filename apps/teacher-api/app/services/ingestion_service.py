from __future__ import annotations

import asyncio
import io
import json
import logging
import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

_logger = logging.getLogger(__name__)

import httpx
from docx import Document
import pymupdf4llm

from app.core.errors import DomainValidationError
from app.schemas.courses import CourseChapter, CourseContext, CourseDetail
from app.schemas.evidence import EvidenceRecord
from app.schemas.graph import (
    KnowledgeGraphEdge,
    KnowledgeGraphEdgeType,
    KnowledgeGraphOverview,
    KnowledgeGraphNode,
    KnowledgeGraphNodeType,
    KnowledgeNodeDetailResponse,
    KnowledgeSubgraphMeta,
    KnowledgeSubgraphResponse,
)
from app.schemas.ingestion import CourseIngestionResponse, UploadedDocumentSummary
from app.schemas.teaching import TeachingState
from app.services.runtime_store import (
    derive_course_id,
    now_iso,
    save_course_bundle,
    save_extracted_markdown,
    save_uploaded_source,
    set_active_course,
    slugify,
)
from app.services.siliconflow_client import SiliconFlowClient, async_chat_json_raw


@dataclass(slots=True)
class PreparedChunk:
    id: str
    title: str
    content: str
    order: int
    metadata: dict[str, Any]


@dataclass(slots=True)
class PdfMarkdownPage:
    page_number: int
    marker: str
    content: str
    text: str
    headings: list[str]
    head: str
    tail: str


_SUPPORTED_EXTENSIONS = {".txt", ".md", ".markdown", ".pdf", ".docx"}
_HEADING_RE = re.compile(r"^(#{1,6})\s*(.+)$")
_GENERIC_SECTION_TITLE_RE = re.compile(r"^(pdf\s*第\s*\d+\s*页|page\s*\d+)$", re.IGNORECASE)
_IMAGE_PLACEHOLDER_RE = re.compile(r"\*\*==>\s*picture\s*\[[^\]]+\]\s*intentionally omitted\s*<==\*\*", re.IGNORECASE)
_PICTURE_TEXT_BLOCK_RE = re.compile(
    r"\*\*-----\s*start of picture text\s*-----\*\*<br\s*/?>.*?\*\*-----\s*end of picture text\s*-----\*\*<br\s*/?>",
    re.IGNORECASE | re.DOTALL,
)
_NOISY_TITLE_RE = re.compile(r"^(start|end) of picture text|^picture text|<br\s*/?>$", re.IGNORECASE)
_CONTENT_NODE_TYPES = {"knowledge", "example", "exercise", "misconception", "objective"}
_ALLOWED_LLM_EDGE_TYPES = {
    "prerequisite",
    "related_knowledge",
    "related_example",
    "related_exercise",
    "common_misconception",
    "supports_objective",
}

_NODE_TYPE_MARKERS: tuple[tuple[KnowledgeGraphNodeType, tuple[str, ...]], ...] = (
    ("objective", ("学习目标", "教学目标", "本章目标", "目标与要求", "learning objective", "objective")),
    ("exercise", ("练习", "习题", "思考题", "作业", "练一练", "exercise", "quiz")),
    ("misconception", ("误区", "易错", "陷阱", "误解", "常见错误", "反例")),
    ("example", ("案例", "示例", "实例", "例子", "举例", "example", "case")),
)

_RELATION_TO_DETAIL_FIELD: dict[KnowledgeGraphNodeType, str] = {
    "example": "related_example_ids",
    "exercise": "related_exercise_ids",
    "misconception": "misconception_ids",
    "objective": "objective_ids",
}

_RELATION_TO_EDGE: dict[KnowledgeGraphNodeType, tuple[KnowledgeGraphEdgeType, str]] = {
    "example": ("related_example", "相关案例"),
    "exercise": ("related_exercise", "相关练习"),
    "misconception": ("common_misconception", "常见误区"),
    "objective": ("supports_objective", "支撑目标"),
}

_DEFAULT_EDGE_LABELS: dict[str, str] = {
    "prerequisite": "前置依赖",
    "related_knowledge": "相关知识",
    "related_example": "相关案例",
    "related_exercise": "相关练习",
    "common_misconception": "常见误区",
    "supports_objective": "支撑目标",
}

_PDF_PAGE_MARKER_RE = re.compile(r"^##\s*PDF\s*第\s*\d+\s*页\s*$", re.MULTILINE | re.IGNORECASE)
_PDF_PAGE_SPLIT_RE = re.compile(r"^##\s*PDF\s*第\s*(\d+)\s*页\s*$", re.MULTILINE | re.IGNORECASE)
_PDF_PAGES_PER_CHUNK = 3
_TEXT_CHUNK_TARGET_CHARS = 3500
_LLM_GRAPH_MODEL_FALLBACK = "zai-org/GLM-4.6"
_LLM_GRAPH_SEMAPHORE_SIZE = 3
_LLM_GRAPH_TIMEOUT_SECONDS = 180.0
_PAGE_SAMPLE_HEAD_CHARS = 260
_PAGE_SAMPLE_TAIL_CHARS = 260
_TEACHING_SECTION_MAX_PAGES = 6
_TEACHING_SECTION_MIN_CARDS = 5
_TEACHING_SECTION_MAX_CARDS = 14
_LLM_BOUNDARY_MAX_TOKENS = 4500
_LLM_TEACHING_CARD_MAX_TOKENS = 6500

_TEACHING_CARD_TYPES = {
    "learning_objective",
    "prerequisite",
    "core_concept",
    "definition",
    "term",
    "formula",
    "method_step",
    "process",
    "comparison",
    "rule",
    "example",
    "case",
    "exercise",
    "assessment_question",
    "misconception",
    "pitfall",
    "teaching_tip",
    "summary",
    "extension",
}

_CARD_TYPE_ALIASES = {
    "objective": "learning_objective",
    "目标": "learning_objective",
    "学习目标": "learning_objective",
    "前置知识": "prerequisite",
    "知识点": "core_concept",
    "核心概念": "core_concept",
    "概念": "core_concept",
    "定义": "definition",
    "术语": "term",
    "公式": "formula",
    "步骤": "method_step",
    "方法步骤": "method_step",
    "流程": "process",
    "对比": "comparison",
    "规则": "rule",
    "案例": "case",
    "示例": "example",
    "例题": "example",
    "练习": "exercise",
    "问题": "assessment_question",
    "误区": "misconception",
    "易错点": "pitfall",
    "教学提示": "teaching_tip",
    "总结": "summary",
    "拓展": "extension",
}

_CARD_TYPE_TO_NODE_TYPE: dict[str, KnowledgeGraphNodeType] = {
    "learning_objective": "objective",
    "example": "example",
    "case": "example",
    "exercise": "exercise",
    "assessment_question": "exercise",
    "misconception": "misconception",
    "pitfall": "misconception",
}


def _reindex_chunks(chunks: list[PreparedChunk]) -> list[PreparedChunk]:
    reindexed: list[PreparedChunk] = []
    for index, chunk in enumerate(chunks, start=1):
        metadata = {**chunk.metadata, "chunkOrder": index}
        reindexed.append(
            PreparedChunk(
                id=f"chunk-{index:03d}",
                title=chunk.title,
                content=chunk.content,
                order=index,
                metadata=metadata,
            )
        )
    return reindexed


def _split_text_into_chunks(*, source_text: str, max_chunk_chars: int, overlap_chars: int) -> list[PreparedChunk]:
    text = source_text.strip()
    if not text:
        return []

    max_chunk_chars = max(300, max_chunk_chars)
    overlap_chars = max(0, min(overlap_chars, max_chunk_chars // 2))
    lines = source_text.splitlines()

    raw_chunks: list[PreparedChunk] = []
    current_lines: list[str] = []
    current_len = 0
    current_title: str | None = None

    def flush() -> None:
        nonlocal current_lines, current_len
        content = "\n".join(current_lines).strip()
        if not content:
            current_lines = []
            current_len = 0
            return
        title = current_title or _guess_title(content, fallback_index=len(raw_chunks) + 1)
        raw_chunks.append(
            PreparedChunk(
                id="temp",
                title=title,
                content=content,
                order=len(raw_chunks) + 1,
                metadata={"splitStrategy": "heuristic-window"},
            )
        )

        if overlap_chars <= 0:
            current_lines = []
            current_len = 0
            return

        kept: list[str] = []
        kept_len = 0
        for previous in reversed(current_lines):
            if not previous.strip():
                continue
            kept.insert(0, previous)
            kept_len += len(previous) + 1
            if kept_len >= overlap_chars:
                break
        current_lines = kept
        current_len = sum(len(line) + 1 for line in current_lines)

    for raw_line in lines:
        line = raw_line.rstrip()
        heading_match = _HEADING_RE.match(line.strip())
        if heading_match:
            heading_text = heading_match.group(2).strip()
            if heading_text and not _GENERIC_SECTION_TITLE_RE.match(heading_text):
                current_title = heading_text
            if current_lines and current_len >= max(400, max_chunk_chars // 2):
                flush()

        current_lines.append(raw_line)
        current_len += len(raw_line) + 1
        if current_len >= max_chunk_chars:
            flush()

    if current_lines:
        flush()

    if not raw_chunks:
        raw_chunks = [
            PreparedChunk(
                id="temp",
                title=_guess_title(text, fallback_index=1),
                content=text,
                order=1,
                metadata={"splitStrategy": "heuristic-window"},
            )
        ]

    return _reindex_chunks(raw_chunks)


def _dedupe_keep_order(values: list[str]) -> list[str]:
    seen: set[str] = set()
    ordered: list[str] = []
    for value in values:
        if not value or value in seen:
            continue
        seen.add(value)
        ordered.append(value)
    return ordered


# ── Full-LLM chunking helpers ──────────────────────────────────────────────────

def _is_pdf_markdown(text: str) -> bool:
    """True when text came from PDF extraction (has ## PDF 第 N 页 markers)."""
    return bool(_PDF_PAGE_MARKER_RE.search(text))


def _split_pdf_markdown_chunks(text: str, pages_per_chunk: int = _PDF_PAGES_PER_CHUNK) -> list[str]:
    """Group PDF page sections into chunks of `pages_per_chunk` pages each."""
    splitter = re.compile(r"(^##\s*PDF\s*第\s*\d+\s*页\s*$)", re.MULTILINE | re.IGNORECASE)
    parts = splitter.split(text)
    # parts: [pre, marker1, body1, marker2, body2, ...]
    pages: list[str] = []
    i = 1
    while i < len(parts):
        marker = parts[i].strip() if i < len(parts) else ""
        body = parts[i + 1].strip() if i + 1 < len(parts) else ""
        if marker:
            page_text = f"{marker}\n\n{body}" if body else marker
            pages.append(page_text)
        i += 2

    if not pages:
        return [text.strip()] if text.strip() else []

    chunks: list[str] = []
    for start in range(0, len(pages), pages_per_chunk):
        group = pages[start : start + pages_per_chunk]
        chunks.append("\n\n".join(group))
    return chunks


def _split_text_fixed_chunks(text: str, target_chars: int = _TEXT_CHUNK_TARGET_CHARS) -> list[str]:
    """Split plain text into ~target_chars chunks, always breaking on complete lines."""
    lines = text.splitlines(keepends=True)
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0

    for line in lines:
        current.append(line)
        current_len += len(line)
        if current_len >= target_chars:
            chunk = "".join(current).strip()
            if chunk:
                chunks.append(chunk)
            current = []
            current_len = 0

    if current:
        remaining = "".join(current).strip()
        if remaining:
            chunks.append(remaining)

    return chunks if chunks else ([text.strip()] if text.strip() else [])


def _chunk_text_for_llm(text: str) -> list[str]:
    """Dispatch to PDF or fixed-char splitter depending on source type."""
    if _is_pdf_markdown(text):
        return _split_pdf_markdown_chunks(text)
    return _split_text_fixed_chunks(text)


def _extract_markdown_headings(text: str, *, limit: int = 8) -> list[str]:
    headings: list[str] = []
    for raw_line in text.splitlines():
        match = _HEADING_RE.match(raw_line.strip())
        if not match:
            continue
        title = _normalize_section_title(match.group(2))
        if title and title not in headings:
            headings.append(title)
        if len(headings) >= limit:
            break
    return headings


def _compact_page_sample(text: str, *, limit: int) -> str:
    cleaned = _clean_display_content(text)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:limit]


def _split_pdf_markdown_pages(text: str) -> list[PdfMarkdownPage]:
    matches = list(_PDF_PAGE_SPLIT_RE.finditer(text))
    if not matches:
        return []

    pages: list[PdfMarkdownPage] = []
    for index, match in enumerate(matches):
        page_number = _normalize_positive_int(match.group(1))
        if page_number is None:
            continue
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        content = text[start:end].strip()
        marker = f"## PDF 第 {page_number} 页"
        page_text = f"{marker}\n\n{content}" if content else marker
        cleaned = _clean_display_content(content)
        compact = re.sub(r"\s+", " ", cleaned).strip()
        pages.append(
            PdfMarkdownPage(
                page_number=page_number,
                marker=marker,
                content=content,
                text=page_text,
                headings=_extract_markdown_headings(content),
                head=compact[:_PAGE_SAMPLE_HEAD_CHARS],
                tail=compact[-_PAGE_SAMPLE_TAIL_CHARS:] if len(compact) > _PAGE_SAMPLE_TAIL_CHARS else compact,
            )
        )
    return pages


def _teaching_section_count_bounds(page_count: int) -> tuple[int, int, int]:
    if page_count <= 0:
        return 0, 0, 0
    minimum = max(4, min(page_count, (page_count + 5) // 6))
    target = max(minimum, min(page_count, (page_count + 3) // 4))
    maximum = max(target, min(page_count, (page_count + 1) // 2))
    return minimum, target, maximum


def _fallback_teaching_sections_from_pages(
    pages: list[PdfMarkdownPage],
    *,
    course_name: str,
    max_pages_per_section: int = _TEACHING_SECTION_MAX_PAGES,
) -> list[dict[str, Any]]:
    sections: list[dict[str, Any]] = []
    if not pages:
        return sections

    for start in range(0, len(pages), max_pages_per_section):
        group = pages[start : start + max_pages_per_section]
        first = group[0].page_number
        last = group[-1].page_number
        title = next((heading for page in group for heading in page.headings if heading), None)
        if not title:
            title = f"{course_name} 第 {first}-{last} 页" if first != last else f"{course_name} 第 {first} 页"
        sections.append(
            {
                "section_id": f"section-{len(sections) + 1:03d}",
                "title": title,
                "page_start": first,
                "page_end": last,
                "source_pages": [page.page_number for page in group],
                "teaching_focus": title,
                "boundary_reason": "fallback_page_window",
            }
        )
    return sections


def _normalize_page_list(value: Any, *, fallback_pages: list[int]) -> list[int]:
    pages: list[int] = []
    if isinstance(value, list):
        for item in value:
            page = _normalize_positive_int(item)
            if page is not None:
                pages.append(page)
    elif isinstance(value, str):
        for start_text, end_text in re.findall(r"(\d+)(?:\s*[-~—至到]\s*(\d+))?", value):
            start = _normalize_positive_int(start_text)
            end = _normalize_positive_int(end_text) if end_text else start
            if start is None or end is None:
                continue
            if start > end:
                start, end = end, start
            pages.extend(range(start, end + 1))
    else:
        page = _normalize_positive_int(value)
        if page is not None:
            pages.append(page)

    if not pages:
        pages = list(fallback_pages)
    return sorted({page for page in pages if page >= 1})


def _section_source_pages(section: dict[str, Any]) -> list[int]:
    start = _normalize_positive_int(section.get("page_start")) or 1
    end = _normalize_positive_int(section.get("page_end")) or start
    if start > end:
        start, end = end, start
    return list(range(start, end + 1))


def _section_content(section: dict[str, Any], pages_by_number: dict[int, PdfMarkdownPage]) -> str:
    page_texts = [pages_by_number[page].text for page in _section_source_pages(section) if page in pages_by_number]
    return "\n\n".join(page_texts).strip()


def _split_large_teaching_sections(
    sections: list[dict[str, Any]],
    *,
    pages_by_number: dict[int, PdfMarkdownPage],
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for section in sections:
        pages = [page for page in _section_source_pages(section) if page in pages_by_number]
        if len(pages) <= _TEACHING_SECTION_MAX_PAGES:
            item = dict(section)
            item["source_pages"] = pages
            normalized.append(item)
            continue

        for offset in range(0, len(pages), _TEACHING_SECTION_MAX_PAGES):
            group = pages[offset : offset + _TEACHING_SECTION_MAX_PAGES]
            part_index = offset // _TEACHING_SECTION_MAX_PAGES + 1
            title = _normalize_short_text(section.get("title"), limit=120) or "教学部分"
            normalized.append(
                {
                    **section,
                    "section_id": f"{section.get('section_id') or 'section'}-{part_index}",
                    "title": f"{title}（{part_index}）",
                    "page_start": group[0],
                    "page_end": group[-1],
                    "source_pages": group,
                    "boundary_reason": f"{section.get('boundary_reason') or 'llm_boundary'}; split_large_range",
                }
            )
    for index, section in enumerate(normalized, start=1):
        section["section_id"] = f"section-{index:03d}"
    return normalized


def _coerce_teaching_sections_payload(
    payload: Any,
    *,
    pages: list[PdfMarkdownPage],
    course_name: str,
) -> list[dict[str, Any]]:
    if not pages:
        return []
    pages_by_number = {page.page_number: page for page in pages}
    first_page = pages[0].page_number
    last_page = pages[-1].page_number
    raw_sections = payload.get("sections") if isinstance(payload, dict) else None
    if not isinstance(raw_sections, list) or not raw_sections:
        return _fallback_teaching_sections_from_pages(pages, course_name=course_name)

    collected: list[dict[str, Any]] = []
    for item in raw_sections:
        if not isinstance(item, dict):
            continue
        page_start = _normalize_positive_int(item.get("page_start"))
        page_end = _normalize_positive_int(item.get("page_end"))
        if page_start is None or page_end is None:
            pages_value = _normalize_page_list(item.get("source_pages"), fallback_pages=[])
            if pages_value:
                page_start = min(pages_value)
                page_end = max(pages_value)
        if page_start is None or page_end is None:
            continue
        if page_start > page_end:
            page_start, page_end = page_end, page_start
        page_start = max(first_page, min(page_start, last_page))
        page_end = max(first_page, min(page_end, last_page))
        if page_end < page_start:
            continue
        collected.append(
            {
                "section_id": _normalize_short_text(item.get("section_id"), limit=40) or f"section-{len(collected) + 1:03d}",
                "title": _normalize_short_text(item.get("title"), limit=120) or f"{course_name} 第 {page_start}-{page_end} 页",
                "page_start": page_start,
                "page_end": page_end,
                "teaching_focus": _normalize_short_text(item.get("teaching_focus"), limit=240),
                "boundary_reason": _normalize_short_text(item.get("reason") or item.get("boundary_reason"), limit=240) or "llm_boundary",
            }
        )

    if not collected:
        return _fallback_teaching_sections_from_pages(pages, course_name=course_name)

    collected.sort(key=lambda item: (item["page_start"], item["page_end"]))
    contiguous: list[dict[str, Any]] = []
    cursor = first_page
    for item in collected:
        start = item["page_start"]
        end = item["page_end"]
        if end < cursor:
            continue
        if start > cursor:
            gap_pages = [pages_by_number[page] for page in range(cursor, start) if page in pages_by_number]
            contiguous.extend(_fallback_teaching_sections_from_pages(gap_pages, course_name=course_name))
        start = max(start, cursor)
        if end < start:
            continue
        normalized = dict(item)
        normalized["page_start"] = start
        normalized["page_end"] = end
        normalized["source_pages"] = [page for page in range(start, end + 1) if page in pages_by_number]
        contiguous.append(normalized)
        cursor = end + 1
        if cursor > last_page:
            break

    if cursor <= last_page:
        tail_pages = [pages_by_number[page] for page in range(cursor, last_page + 1) if page in pages_by_number]
        contiguous.extend(_fallback_teaching_sections_from_pages(tail_pages, course_name=course_name))

    contiguous = _split_large_teaching_sections(contiguous, pages_by_number=pages_by_number)
    minimum, _, _ = _teaching_section_count_bounds(len(pages))
    if len(contiguous) < minimum:
        return _fallback_teaching_sections_from_pages(
            pages,
            course_name=course_name,
            max_pages_per_section=max(2, min(4, _TEACHING_SECTION_MAX_PAGES)),
        )
    for index, section in enumerate(contiguous, start=1):
        section["section_id"] = f"section-{index:03d}"
    return contiguous


async def _judge_teaching_sections_async(
    *,
    session: httpx.AsyncClient,
    settings: Any,
    pages: list[PdfMarkdownPage],
    course_name: str,
    chapter_title: str,
    debug_dir: Path | None = None,
) -> list[dict[str, Any]]:
    minimum, target, maximum = _teaching_section_count_bounds(len(pages))
    page_samples = [
        {
            "page": page.page_number,
            "headings": page.headings[:5],
            "head": page.head,
            "tail": page.tail,
            "charCount": len(page.content),
        }
        for page in pages
    ]
    system_prompt = (
        "你是教材页级结构切分助手。你只根据每页的页码、标题、开头和结尾判断哪些连续页应该合并成一个教学部分。"
        "输出必须是严格 JSON 对象，不要输出解释文本。"
        "切分目标：每个部分是一个可独立讲授的教学单元，必须覆盖所有页，页码连续无重叠。"
        f"本教材共 {len(pages)} 页，目标约 {target} 个部分，最少 {minimum} 个，最多 {maximum} 个；不要把整本书合成过少的大块。"
        "通常每部分 2-6 页，遇到章/节/主题明显变化应切分。"
    )
    user_prompt = json.dumps(
        {
            "courseName": course_name,
            "chapterTitle": chapter_title,
            "pageSamples": page_samples,
            "outputSchema": {
                "sections": [
                    {
                        "section_id": "section-001",
                        "title": "教学部分标题",
                        "page_start": 1,
                        "page_end": 4,
                        "teaching_focus": "这一部分课堂上要解决的核心问题",
                        "reason": "为什么这些页应该合并",
                    }
                ]
            },
            "constraints": [
                "sections 必须按页码升序排列。",
                "page_start/page_end 必须是整数，并且每个部分覆盖连续页。",
                "所有页必须且只能覆盖一次。",
                "不要输出少于最少部分数。",
                "title 要短而具体，优先使用教材原有章/节/主题。",
            ],
        },
        ensure_ascii=False,
        indent=2,
    )
    try:
        payload = await async_chat_json_raw(
            settings=settings,
            session=session,
            model=getattr(settings, "siliconflow_chat_model", None) or _LLM_GRAPH_MODEL_FALLBACK,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            temperature=0.1,
            max_tokens=_LLM_BOUNDARY_MAX_TOKENS,
            response_format={"type": "json_object"},
            debug_dir=debug_dir,
            debug_label="page-boundaries",
        )
    except Exception as exc:
        _logger.exception("LLM page boundary judge failed; using fallback windows [debug_dir=%s]", debug_dir)
        return _fallback_teaching_sections_from_pages(pages, course_name=course_name)
    return _coerce_teaching_sections_payload(payload, pages=pages, course_name=course_name)


def _normalize_teaching_card_type(value: Any) -> str:
    raw = _normalize_short_text(value, limit=48)
    if not raw:
        return "core_concept"
    lowered = raw.strip().lower().replace("-", "_").replace(" ", "_")
    if lowered in _TEACHING_CARD_TYPES:
        return lowered
    alias = _CARD_TYPE_ALIASES.get(raw) or _CARD_TYPE_ALIASES.get(lowered)
    if alias:
        return alias
    return "core_concept"


def _card_type_to_node_type(card_type: str) -> KnowledgeGraphNodeType:
    return _CARD_TYPE_TO_NODE_TYPE.get(card_type, "knowledge")


def _reader_roles_for_card(*, card_type: str, node_type: KnowledgeGraphNodeType) -> list[str]:
    if node_type == "example":
        return ["case", "supporting"]
    if node_type == "misconception":
        return ["misconception", "supporting"]
    if node_type == "exercise":
        return ["supporting"]
    if node_type == "objective":
        return ["body", "supporting"]
    if card_type in {"summary", "teaching_tip", "prerequisite"}:
        return ["body", "supporting"]
    return ["supporting"]


def _fallback_teaching_cards_for_section(
    *,
    section: dict[str, Any],
    section_text: str,
) -> dict[str, Any]:
    title = _normalize_short_text(section.get("title"), limit=120) or "教学部分"
    pages = _section_source_pages(section)
    cleaned = _clean_display_content(section_text)
    paragraphs = _paragraphs_from_content(cleaned)
    cards: list[dict[str, Any]] = [
        {
            "card_id": "card-001",
            "card_type": "learning_objective",
            "title": f"{title}学习目标",
            "summary": f"理解“{title}”这一教学部分的核心问题、关键概念和应用语境。",
            "clean_text": paragraphs[0] if paragraphs else cleaned[:1000],
            "source_pages": pages,
        }
    ]
    for paragraph in paragraphs[:6]:
        card_title = _guess_title(paragraph, fallback_index=len(cards) + 1)
        cards.append(
            {
                "card_id": f"card-{len(cards) + 1:03d}",
                "card_type": "core_concept",
                "title": card_title,
                "summary": _build_summary(paragraph),
                "clean_text": paragraph,
                "source_pages": pages,
            }
        )
    cards.append(
        {
            "card_id": f"card-{len(cards) + 1:03d}",
            "card_type": "summary",
            "title": f"{title}课堂小结",
            "summary": _build_summary(cleaned),
            "clean_text": cleaned[:1600],
            "source_pages": pages,
        }
    )
    return {
        "section_id": section["section_id"],
        "section_title": title,
        "section_summary": _build_summary(cleaned),
        "cards": cards,
        "suggested_questions": [f"请概括“{title}”这一部分的核心内容。"],
        "blackboard_summary": [title],
    }


def _validate_teaching_decomposition_payload(
    payload: Any,
    *,
    section: dict[str, Any],
    section_text: str,
) -> dict[str, Any]:
    if not isinstance(payload, dict):
        payload = {}
    fallback = _fallback_teaching_cards_for_section(section=section, section_text=section_text)
    title = _normalize_short_text(payload.get("section_title"), limit=120) or _normalize_short_text(section.get("title"), limit=120) or fallback["section_title"]
    summary = _normalize_short_text(payload.get("section_summary"), limit=320) or fallback["section_summary"]
    section_pages = _section_source_pages(section)
    raw_cards = payload.get("cards")
    if not isinstance(raw_cards, list) or not raw_cards:
        raw_cards = fallback["cards"]

    cards: list[dict[str, Any]] = []
    for index, item in enumerate(raw_cards, start=1):
        if not isinstance(item, dict):
            continue
        card_type = _normalize_teaching_card_type(item.get("card_type") or item.get("type"))
        clean_text = _normalize_long_text(item.get("clean_text") or item.get("content"), limit=10000)
        card_summary = _normalize_short_text(item.get("summary"), limit=360)
        if not clean_text and card_summary:
            clean_text = card_summary
        if not clean_text:
            continue

        source_pages = _normalize_page_list(item.get("source_pages"), fallback_pages=section_pages)
        source_pages = [page for page in source_pages if section_pages[0] <= page <= section_pages[-1]]
        if not source_pages:
            source_pages = section_pages
        page_start = _normalize_positive_int(item.get("page_start")) or min(source_pages)
        page_end = _normalize_positive_int(item.get("page_end")) or max(source_pages)
        if page_start > page_end:
            page_start, page_end = page_end, page_start

        title_value = _normalize_short_text(item.get("title"), limit=120) or _guess_title(clean_text, fallback_index=index)
        cards.append(
            {
                "card_id": _normalize_short_text(item.get("card_id"), limit=40) or f"card-{index:03d}",
                "card_type": card_type,
                "title": title_value,
                "summary": card_summary or _build_summary(clean_text),
                "clean_text": clean_text,
                "page_start": page_start,
                "page_end": page_end,
                "source_pages": source_pages,
                "teaching_intent": _normalize_short_text(item.get("teaching_intent"), limit=240),
                "classroom_use": _normalize_short_text(item.get("classroom_use"), limit=240),
                "common_confusion": _normalize_short_text(item.get("common_confusion"), limit=240),
                "prerequisites": _normalize_string_list(item.get("prerequisites"), item_limit=80, max_items=8),
                "tags": _normalize_string_list(item.get("tags"), item_limit=40, max_items=8),
            }
        )
        if len(cards) >= _TEACHING_SECTION_MAX_CARDS:
            break

    if len(cards) < _TEACHING_SECTION_MIN_CARDS:
        for fallback_card in fallback["cards"]:
            if len(cards) >= _TEACHING_SECTION_MIN_CARDS:
                break
            fallback_title = _normalize_short_text(fallback_card.get("title"), limit=120)
            if fallback_title and any(card["title"] == fallback_title for card in cards):
                continue
            fallback_text = _normalize_long_text(fallback_card.get("clean_text"), limit=10000)
            if not fallback_text:
                continue
            fallback_pages = _normalize_page_list(fallback_card.get("source_pages"), fallback_pages=section_pages)
            cards.append(
                {
                    "card_id": _normalize_short_text(fallback_card.get("card_id"), limit=40) or f"card-{len(cards) + 1:03d}",
                    "card_type": _normalize_teaching_card_type(fallback_card.get("card_type")),
                    "title": fallback_title or _guess_title(fallback_text, fallback_index=len(cards) + 1),
                    "summary": _normalize_short_text(fallback_card.get("summary"), limit=360) or _build_summary(fallback_text),
                    "clean_text": fallback_text,
                    "page_start": min(fallback_pages) if fallback_pages else section_pages[0],
                    "page_end": max(fallback_pages) if fallback_pages else section_pages[-1],
                    "source_pages": fallback_pages or section_pages,
                    "teaching_intent": None,
                    "classroom_use": None,
                    "common_confusion": None,
                    "prerequisites": [],
                    "tags": [],
                }
            )

    return {
        "section_id": section["section_id"],
        "section_title": title,
        "section_summary": summary,
        "cards": cards,
        "suggested_questions": _collect_llm_list(payload.get("suggested_questions") or payload.get("suggestedQuestions"), limit=4),
        "blackboard_summary": _collect_llm_list(payload.get("blackboard_summary") or payload.get("blackboardSummary"), limit=4),
    }


async def _analyze_teaching_section_async(
    *,
    semaphore: asyncio.Semaphore,
    session: httpx.AsyncClient,
    settings: Any,
    section: dict[str, Any],
    section_text: str,
    section_index: int,
    total_sections: int,
    course_name: str,
    chapter_title: str,
    debug_dir: Path | None = None,
) -> dict[str, Any]:
    pages = _section_source_pages(section)
    system_prompt = (
        "你是教材“教学拆解”卡片生成助手。"
        "请把一个已经按页边界合并好的教学部分拆解成可用于课堂的子卡片。"
        "不要只输出知识点、定义、误区三类；应根据原文覆盖学习目标、前置知识、核心概念、定义、术语、方法步骤、流程、对比、规则、案例、练习、常见误区、教学提示、课堂小结等。"
        "只基于原文和合理教学归纳，不要引入无关事实。输出严格 JSON 对象，不要解释文本。"
    )
    user_prompt = json.dumps(
        {
            "courseName": course_name,
            "chapterTitle": chapter_title,
            "sectionIndex": f"{section_index}/{total_sections}",
            "section": section,
            "allowedCardTypes": sorted(_TEACHING_CARD_TYPES),
            "expectedCardCount": f"{_TEACHING_SECTION_MIN_CARDS}-{_TEACHING_SECTION_MAX_CARDS}",
            "outputSchema": {
                "section_id": section["section_id"],
                "section_title": "教学部分标题",
                "section_summary": "这一部分的教学主线摘要",
                "cards": [
                    {
                        "card_id": "card-001",
                        "card_type": "core_concept",
                        "title": "卡片标题",
                        "summary": "卡片摘要",
                        "clean_text": "忠于原文的依据文本或教学化归纳",
                        "page_start": pages[0],
                        "page_end": pages[-1],
                        "source_pages": pages,
                        "teaching_intent": "课堂上这张卡片解决什么问题",
                        "classroom_use": "教师如何使用",
                        "common_confusion": "学生可能的混淆点；没有则空字符串",
                        "prerequisites": ["前置知识"],
                        "tags": ["关键词"],
                    }
                ],
                "suggested_questions": ["最多 4 条课堂追问"],
                "blackboard_summary": ["最多 4 条板书提要"],
            },
            "constraints": [
                "cards 数量不要少于 5，除非原文极短。",
                "clean_text 必须与本部分原文相关，可摘录、整理或做紧扣原文的教学归纳。",
                "source_pages 必须落在本 section 的页码范围内。",
                "卡片类型要多样，不要全部写 core_concept。",
                "只输出 JSON 对象。",
            ],
            "sectionText": section_text,
        },
        ensure_ascii=False,
        indent=2,
    )
    async with semaphore:
        last_error: Exception | None = None
        for attempt in range(1, 4):
            try:
                payload = await async_chat_json_raw(
                    settings=settings,
                    session=session,
                    model=getattr(settings, "siliconflow_chat_model", None) or _LLM_GRAPH_MODEL_FALLBACK,
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    temperature=0.1,
                    max_tokens=_LLM_TEACHING_CARD_MAX_TOKENS,
                    response_format={"type": "json_object"},
                    debug_dir=debug_dir,
                    debug_label=f"section-{section_index:03d}-a{attempt}",
                )
                validated = _validate_teaching_decomposition_payload(payload, section=section, section_text=section_text)
                validated["_llm_used"] = True
                return validated
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                last_error = exc
                _logger.exception(
                    "LLM teaching section decomposition failed [section=%s/%s, attempt=%s, pages=%s-%s, debug_dir=%s]",
                    section_index,
                    total_sections,
                    attempt,
                    pages[0],
                    pages[-1],
                    debug_dir,
                )
                await asyncio.sleep(1.0)

    fallback = _fallback_teaching_cards_for_section(section=section, section_text=section_text)
    fallback["_llm_used"] = False
    fallback["_error"] = f"{type(last_error).__name__}: {last_error}" if last_error else "unknown_error"
    return _validate_teaching_decomposition_payload(fallback, section=section, section_text=section_text)


async def _run_teaching_decomposition_pipeline_async(
    *,
    pages: list[PdfMarkdownPage],
    course_name: str,
    chapter_title: str,
    settings: Any,
) -> tuple[list[PreparedChunk], list[dict[str, Any]], dict[str, Any]]:
    semaphore = asyncio.Semaphore(_LLM_GRAPH_SEMAPHORE_SIZE)
    debug_dir = settings.runtime_root / "debug" / f"llm-teaching-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    debug_dir.mkdir(parents=True, exist_ok=True)
    _logger.info("LLM teaching decomposition debug output -> %s", debug_dir)

    timeout = httpx.Timeout(_LLM_GRAPH_TIMEOUT_SECONDS, connect=20.0)
    limits = httpx.Limits(
        max_connections=_LLM_GRAPH_SEMAPHORE_SIZE,
        max_keepalive_connections=_LLM_GRAPH_SEMAPHORE_SIZE,
    )
    pages_by_number = {page.page_number: page for page in pages}

    async with httpx.AsyncClient(base_url=settings.siliconflow_base_url, timeout=timeout, limits=limits) as session:
        sections = await _judge_teaching_sections_async(
            session=session,
            settings=settings,
            pages=pages,
            course_name=course_name,
            chapter_title=chapter_title,
            debug_dir=debug_dir,
        )
        section_tasks = [
            _analyze_teaching_section_async(
                semaphore=semaphore,
                session=session,
                settings=settings,
                section=section,
                section_text=_section_content(section, pages_by_number),
                section_index=index,
                total_sections=len(sections),
                course_name=course_name,
                chapter_title=chapter_title,
                debug_dir=debug_dir,
            )
            for index, section in enumerate(sections, start=1)
        ]
        section_payloads: list[dict[str, Any]] = list(await asyncio.gather(*section_tasks))

    chunks: list[PreparedChunk] = []
    drafts: list[dict[str, Any]] = []
    suggested_questions: list[str] = []
    blackboard_points: list[str] = []
    teaching_sections: list[dict[str, Any]] = []
    failed_sections = 0
    global_order = 0

    for section, payload in zip(sections, section_payloads, strict=False):
        section_text = _section_content(section, pages_by_number)
        section_pages = _section_source_pages(section)
        global_order += 1
        section_chunk_id = f"chunk-{global_order:03d}"
        section_title = _normalize_short_text(payload.get("section_title"), limit=120) or _normalize_short_text(section.get("title"), limit=120) or f"第 {section_pages[0]}-{section_pages[-1]} 页"
        section_summary = _normalize_short_text(payload.get("section_summary"), limit=320) or _build_summary(section_text)
        if not payload.get("_llm_used", False):
            failed_sections += 1

        section_metadata = {
            "chunkOrder": global_order,
            "splitStrategy": "llm-page-section",
            "teachingUnit": "section",
            "teachingSectionId": section["section_id"],
            "sectionTitle": section_title,
            "pageStart": section_pages[0],
            "pageEnd": section_pages[-1],
            "sourcePages": section_pages,
            "teachingFocus": section.get("teaching_focus"),
            "boundaryReason": section.get("boundary_reason"),
            "cardCount": len(payload.get("cards", [])),
        }
        section_chunk = PreparedChunk(
            id=section_chunk_id,
            title=section_title,
            content=section_text,
            order=global_order,
            metadata=section_metadata,
        )
        chunks.append(section_chunk)
        drafts.append(
            {
                "chunk": section_chunk,
                "nodeType": "knowledge",
                "title": section_title,
                "summary": section_summary,
                "readerRoles": ["body"],
                "readerRoleSource": "llm",
                "teachingUnit": "section",
            }
        )

        card_refs: list[dict[str, Any]] = []
        for card_index, card in enumerate(payload.get("cards", []), start=1):
            if not isinstance(card, dict):
                continue
            card_type = _normalize_teaching_card_type(card.get("card_type"))
            node_type = _card_type_to_node_type(card_type)
            card_text = _normalize_long_text(card.get("clean_text"), limit=10000)
            if not card_text:
                continue
            global_order += 1
            card_title = _normalize_short_text(card.get("title"), limit=120) or _guess_title(card_text, fallback_index=global_order)
            card_summary = _normalize_short_text(card.get("summary"), limit=320) or _build_summary(card_text)
            card_pages = _normalize_page_list(card.get("source_pages"), fallback_pages=section_pages)
            card_pages = [page for page in card_pages if section_pages[0] <= page <= section_pages[-1]] or section_pages
            page_start = _normalize_positive_int(card.get("page_start")) or min(card_pages)
            page_end = _normalize_positive_int(card.get("page_end")) or max(card_pages)
            if page_start > page_end:
                page_start, page_end = page_end, page_start

            card_metadata = {
                "chunkOrder": global_order,
                "splitStrategy": "llm-teaching-card",
                "teachingUnit": "card",
                "teachingSectionId": section["section_id"],
                "sectionTitle": section_title,
                "parentChunkId": section_chunk_id,
                "anchorChunkId": section_chunk_id,
                "cardId": card.get("card_id") or f"card-{card_index:03d}",
                "cardType": card_type,
                "pageStart": page_start,
                "pageEnd": page_end,
                "sourcePages": card_pages,
                "teachingIntent": card.get("teaching_intent"),
                "classroomUse": card.get("classroom_use"),
                "commonConfusion": card.get("common_confusion"),
                "prerequisites": card.get("prerequisites") or [],
                "tags": card.get("tags") or [],
            }
            card_chunk = PreparedChunk(
                id=f"chunk-{global_order:03d}",
                title=card_title,
                content=card_text,
                order=global_order,
                metadata=card_metadata,
            )
            chunks.append(card_chunk)
            drafts.append(
                {
                    "chunk": card_chunk,
                    "nodeType": node_type,
                    "title": card_title,
                    "summary": card_summary,
                    "readerRoles": _reader_roles_for_card(card_type=card_type, node_type=node_type),
                    "readerRoleSource": "llm",
                    "parentChunkId": section_chunk_id,
                    "teachingUnit": "card",
                }
            )
            card_refs.append(
                {
                    "chunkId": card_chunk.id,
                    "cardType": card_type,
                    "title": card_title,
                    "pageStart": page_start,
                    "pageEnd": page_end,
                }
            )

        suggested_questions.extend(payload.get("suggested_questions", []))
        blackboard_points.extend(payload.get("blackboard_summary", []))
        teaching_sections.append(
            {
                "id": section["section_id"],
                "chunkId": section_chunk_id,
                "title": section_title,
                "summary": section_summary,
                "pageStart": section_pages[0],
                "pageEnd": section_pages[-1],
                "sourcePages": section_pages,
                "cards": card_refs,
            }
        )

    edge_sections = [
        {
            "id": draft["chunk"].id,
            "type": draft["nodeType"],
            "title": draft["title"],
            "summary": draft["summary"],
        }
        for draft in drafts
        if draft.get("teachingUnit") == "section"
    ]
    async with httpx.AsyncClient(base_url=settings.siliconflow_base_url, timeout=timeout, limits=limits) as edge_session:
        extra_edges = await _propose_edges_async(
            semaphore=semaphore,
            session=edge_session,
            settings=settings,
            sections=edge_sections,
            debug_dir=debug_dir,
        )

    return chunks, drafts, {
        "attempted": True,
        "used": failed_sections < len(sections),
        "reason": "ok" if failed_sections == 0 else ("partial_failure" if failed_sections < len(sections) else "all_failed"),
        "extraEdges": extra_edges,
        "suggestedQuestions": _dedupe_keep_order(suggested_questions)[:4],
        "blackboardSummary": _dedupe_keep_order(blackboard_points)[:4],
        "teachingSections": teaching_sections,
        "teachingSectionCount": len(teaching_sections),
        "failedSectionCount": failed_sections,
        "debugDir": str(debug_dir),
    }


# ── Per-chunk async LLM analysis ───────────────────────────────────────────────

_LLM_SEGMENT_TYPES = {
        "intro",
        "definition",
        "concept",
        "list",
        "example",
        "story",
        "question",
        "summary",
        "note",
        "paragraph",
}

_SEGMENT_TYPE_TO_NODE_TYPE: dict[str, KnowledgeGraphNodeType] = {
        "example": "example",
        "story": "example",
        "question": "exercise",
}

_LLM_CHUNK_SYSTEM = """
你是“教材正文教学化拆分”助手。

你的任务是：把从 PDF 提取出来的教材正文（Markdown / OCR 清洗文本）拆分成“语义完整、适合教学使用”的正文片段，并输出为严格符合给定 JSON Schema 的 JSON。

这不是单纯的信息抽取任务，而是“正文拆分 + 教学增强标注”任务：
1. clean_text 必须忠于原文，尽量保留原文细节，不要改写成摘要，不要凭空补充原文事实。
2. 对于“课程结构、知识依赖、教学示例、练习关联、常见误区、教学目标”这 6 个字段，允许基于原文做教学化归纳和适度展开，但必须紧扣原文主旨，不得引入与原文无关的知识。
3. 这 6 个字段必须在每个 segment 中都出现，且内容必须具体、详细、可教学，不能只写空泛短句。
4. 不需要 figure 类型，也不要输出任何图片相关字段。
5. 遇到图片占位、图注、图片推送等内容时：
     - 若只有占位且无可提取教学文本，直接忽略；
     - 若其前后文体现了教学意图，可并入相邻 segment 的 note / example / paragraph 中进行表达。

输入文本可能包含以下内容：
- 分页标记，例如：## PDF 第 1 页
- Markdown 标题，例如：## 第一章……、## **1.1** 什么是需求？
- 粗体、列表、编号条目
- OCR 造成的断行、断句、空格异常
- 故事、案例、课堂提问、定义、小结、教学说明等

请严格遵守以下规则：

一、拆分目标
- 按“章节层级 + 语义完整单元”拆分，而不是按句子机械拆分。
- 每个 segment 必须是一个可以独立理解、独立教学、独立检索的最小语义块。
- 不要因为翻页就强制切断语义连续的内容。
- 不要拆得过碎。优先保证一个 segment 内部主题完整、教学意图完整、说明链条完整。
- clean_text 要尽可能详细保留原文信息；除非原文本身极短，否则不要只保留一句话。

二、层级识别
- chapter：如“第一章 软件需求工程基础——闯入需求的海洋”
- section：如“1.1 什么是需求？”
- subsection：如“1. 什么是软件？”
- 若当前段落没有更细层级，则沿用最近一次已识别的层级。

三、segment_type 取值
仅可使用以下类型：
- intro：章节或小节引入
- definition：定义、标准定义、规范性表述
- concept：概念解释、原理说明
- list：分类、枚举、分点说明
- example：举例说明
- story：故事、案例、情景叙述
- question：课堂提问、练习、选择题、讨论题
- summary：总结性内容
- note：提示、补充说明、过渡说明、教学提醒
- paragraph：其他普通正文

四、清洗规则
- 忽略“## PDF 第 N 页”这类分页标题本身，但要用它记录 page_start、page_end、source_pages。
- 去除无意义的 Markdown 标记和多余空白。
- 合并被换行打断但语义连续的句子。
- 保留原文语义和信息密度，不要过度压缩。
- 无法判断的字段可以填 null，但以下 6 个教学字段不得缺失、不得为 null：课程结构、知识依赖、教学示例、练习关联、常见误区、教学目标。

五、列表处理
- 遇到分类、枚举、条目说明时，优先输出为 list 类型 segment。
- list 类型时，list_items 中必须提取每个条目。
- 若某段正文先总述后分点，允许合并为一个 list segment，但 clean_text 仍应保留完整总述和分点说明。

六、教学字段生成要求
对每个 segment，都必须补充以下 6 个字段，并且内容要写具体：

1. 课程结构
- 说明该 segment 在本章、本节中的位置。
- 说明它与前文的衔接关系、与后文的展开关系。
- 说明它在课堂讲授中的教学作用。
- 不要只写“起承转合”这类空话，要明确写出“承接什么、引出什么、服务什么”。

2. 知识依赖
- 明确列出学习本段前需要知道的前置知识。
- 明确列出本段的当前核心知识。
- 明确列出本段学完后会衔接到哪些后续知识。
- 用依赖说明解释为什么这些知识有关联。

3. 教学示例
- 至少给出 1 个具体教学示例。
- 原文已有故事、例子、案例时，优先用原文例子并展开其教学用途。
- 原文没有现成例子时，可基于原文主题设计一个贴合课堂讲授的示例。
- 示例必须写清楚：示例内容、对应知识点、课堂如何使用。

4. 练习关联
- 至少给出 1 条与本段直接相关的练习设计。
- 要写清楚：练习类型、练习目标、题目建议、参考要点。
- 练习必须能真正检验学生是否理解了本段内容，而不是泛泛而谈。

5. 常见误区
- 至少给出 1 条学生在学习本段时容易产生的误区。
- 写清楚误区内容、形成原因、纠正说明。
- 纠正说明要具体，不能只写“注意区分”“加强理解”。

6. 教学目标
- 至少给出 2 条教学目标。
- 优先使用“学生能够……”的表达方式。
- 目标应具有可观察性，例如“能够解释……”“能够区分……”“能够根据案例判断……”。

七、详细度要求
- 所有教学字段都必须避免空泛表述。
- 禁止出现类似以下低信息量写法：
    - “帮助学生理解本段内容”
    - “与前文有关”
    - “可设计相关练习”
    - “学生掌握该知识点”
- 必须写成具体、完整、可落地的表述。

八、编号与顺序
- segment_id 按出现顺序编号，格式必须为 seg_0001、seg_0002……
- order 从 1 开始递增。

九、输出要求
- 输出必须是一个 JSON 对象。
- 输出内容必须严格符合给定 JSON Schema。
- 不要输出解释、不要输出注释、不要输出 Markdown 代码块、不要输出额外文字。

教材正文会通过用户消息提供，请直接处理用户给出的正文内容。
""".strip()

_LLM_CHUNK_JSON_SCHEMA: dict[str, Any] = json.loads(
        r'''{
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "教材正文教学化拆分结果",
    "type": "object",
    "additionalProperties": false,
    "required": [
        "schema_version",
        "source_type",
        "document_title",
        "segments"
    ],
    "properties": {
        "schema_version": {
            "type": "string",
            "const": "2.0.0"
        },
        "source_type": {
            "type": "string",
            "const": "textbook_markdown_from_pdf"
        },
        "document_title": {
            "type": ["string", "null"]
        },
        "segments": {
            "type": "array",
            "minItems": 1,
            "items": {
                "$ref": "#/$defs/segment"
            }
        }
    },
    "$defs": {
        "hierarchy": {
            "type": "object",
            "additionalProperties": false,
            "required": ["chapter", "section", "subsection"],
            "properties": {
                "chapter": {
                    "type": ["string", "null"]
                },
                "section": {
                    "type": ["string", "null"]
                },
                "subsection": {
                    "type": ["string", "null"]
                }
            }
        },
        "课程结构": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "所属章节",
                "本段定位",
                "上承内容",
                "下启内容",
                "教学作用"
            ],
            "properties": {
                "所属章节": {
                    "type": ["string", "null"]
                },
                "本段定位": {
                    "type": "string",
                    "minLength": 20
                },
                "上承内容": {
                    "type": "string",
                    "minLength": 10
                },
                "下启内容": {
                    "type": "string",
                    "minLength": 10
                },
                "教学作用": {
                    "type": "string",
                    "minLength": 20
                }
            }
        },
        "知识依赖": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "前置知识",
                "当前核心知识",
                "后续衔接知识",
                "依赖说明"
            ],
            "properties": {
                "前置知识": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "string",
                        "minLength": 2
                    }
                },
                "当前核心知识": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "string",
                        "minLength": 2
                    }
                },
                "后续衔接知识": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "string",
                        "minLength": 2
                    }
                },
                "依赖说明": {
                    "type": "string",
                    "minLength": 30
                }
            }
        },
        "教学示例项": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "示例标题",
                "示例内容",
                "对应知识点",
                "使用方式"
            ],
            "properties": {
                "示例标题": {
                    "type": "string",
                    "minLength": 4
                },
                "示例内容": {
                    "type": "string",
                    "minLength": 40
                },
                "对应知识点": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "type": "string",
                        "minLength": 2
                    }
                },
                "使用方式": {
                    "type": "string",
                    "minLength": 20
                }
            }
        },
        "练习关联项": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "练习类型",
                "练习目标",
                "题目建议",
                "参考要点"
            ],
            "properties": {
                "练习类型": {
                    "type": "string",
                    "minLength": 2
                },
                "练习目标": {
                    "type": "string",
                    "minLength": 20
                },
                "题目建议": {
                    "type": "string",
                    "minLength": 20
                },
                "参考要点": {
                    "type": "array",
                    "minItems": 2,
                    "items": {
                        "type": "string",
                        "minLength": 4
                    }
                }
            }
        },
        "常见误区项": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "误区",
                "成因",
                "纠正说明"
            ],
            "properties": {
                "误区": {
                    "type": "string",
                    "minLength": 6
                },
                "成因": {
                    "type": "string",
                    "minLength": 20
                },
                "纠正说明": {
                    "type": "string",
                    "minLength": 30
                }
            }
        },
        "教学目标项": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "目标层级",
                "目标描述",
                "可观察表现"
            ],
            "properties": {
                "目标层级": {
                    "type": "string",
                    "enum": ["识记", "理解", "应用", "分析", "综合"]
                },
                "目标描述": {
                    "type": "string",
                    "minLength": 20
                },
                "可观察表现": {
                    "type": "string",
                    "minLength": 20
                }
            }
        },
        "segment": {
            "type": "object",
            "additionalProperties": false,
            "required": [
                "segment_id",
                "order",
                "segment_type",
                "title",
                "hierarchy",
                "page_start",
                "page_end",
                "source_pages",
                "clean_text",
                "list_items",
                "is_continuation",
                "confidence",
                "课程结构",
                "知识依赖",
                "教学示例",
                "练习关联",
                "常见误区",
                "教学目标"
            ],
            "properties": {
                "segment_id": {
                    "type": "string",
                    "pattern": "^seg_[0-9]{4}$"
                },
                "order": {
                    "type": "integer",
                    "minimum": 1
                },
                "segment_type": {
                    "type": "string",
                    "enum": [
                        "intro",
                        "definition",
                        "concept",
                        "list",
                        "example",
                        "story",
                        "question",
                        "summary",
                        "note",
                        "paragraph"
                    ]
                },
                "title": {
                    "type": ["string", "null"]
                },
                "hierarchy": {
                    "$ref": "#/$defs/hierarchy"
                },
                "page_start": {
                    "type": "integer",
                    "minimum": 1
                },
                "page_end": {
                    "type": "integer",
                    "minimum": 1
                },
                "source_pages": {
                    "type": "array",
                    "minItems": 1,
                    "uniqueItems": true,
                    "items": {
                        "type": "integer",
                        "minimum": 1
                    }
                },
                "clean_text": {
                    "type": "string",
                    "minLength": 20
                },
                "list_items": {
                    "type": "array",
                    "items": {
                        "type": "string",
                        "minLength": 2
                    }
                },
                "is_continuation": {
                    "type": "boolean"
                },
                "confidence": {
                    "type": "number",
                    "minimum": 0,
                    "maximum": 1
                },
                "课程结构": {
                    "$ref": "#/$defs/课程结构"
                },
                "知识依赖": {
                    "$ref": "#/$defs/知识依赖"
                },
                "教学示例": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "$ref": "#/$defs/教学示例项"
                    }
                },
                "练习关联": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "$ref": "#/$defs/练习关联项"
                    }
                },
                "常见误区": {
                    "type": "array",
                    "minItems": 1,
                    "items": {
                        "$ref": "#/$defs/常见误区项"
                    }
                },
                "教学目标": {
                    "type": "array",
                    "minItems": 2,
                    "items": {
                        "$ref": "#/$defs/教学目标项"
                    }
                }
            },
            "allOf": [
                {
                    "if": {
                        "properties": {
                            "segment_type": {
                                "const": "list"
                            }
                        },
                        "required": ["segment_type"]
                    },
                    "then": {
                        "properties": {
                            "list_items": {
                                "minItems": 1
                            }
                        }
                    }
                }
            ]
        }
    }
}'''
)

_LLM_CHUNK_RESPONSE_FORMAT: dict[str, Any] = {
        "type": "json_schema",
        "json_schema": {
                "name": "textbook_teaching_segments",
                "strict": True,
                "schema": _LLM_CHUNK_JSON_SCHEMA,
        },
}

_LLM_CHUNK_MAX_TOKENS_PRIMARY = 8192
_LLM_CHUNK_MAX_TOKENS_RETRY = 8192
_LLM_CHUNK_TEMPERATURE = 0.1
_LLM_EDGE_MAX_TOKENS = 900



def _normalize_positive_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value >= 1:
        return value
    if isinstance(value, float) and value.is_integer() and value >= 1:
        return int(value)
    if isinstance(value, str) and value.strip().isdigit():
        parsed = int(value.strip())
        return parsed if parsed >= 1 else None
    return None


def _normalize_confidence(value: Any, *, default: float = 0.85) -> float:
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return max(0.0, min(float(value), 1.0))
    return default


def _normalize_string_list(value: Any, *, item_limit: int = 200, max_items: int = 12) -> list[str]:
    if not isinstance(value, list):
        return []
    items: list[str] = []
    for item in value:
        normalized = _normalize_short_text(item, limit=item_limit)
        if not normalized:
            continue
        items.append(normalized)
        if len(items) >= max_items:
            break
    return _dedupe_keep_order(items)


def _extract_list_items_from_text(text: str) -> list[str]:
    items: list[str] = []
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        cleaned = re.sub(r"^(?:[-•●▪◦*]|\d+[\.、\)）])\s*", "", line)
        if cleaned != line:
            normalized = _normalize_short_text(cleaned, limit=200)
            if normalized:
                items.append(normalized)
    return _dedupe_keep_order(items)


def _extract_pdf_source_pages(text: str) -> list[int]:
    pages: list[int] = []
    for match in re.finditer(r"^##\s*PDF\s*第\s*(\d+)\s*页\s*$", text, re.MULTILINE | re.IGNORECASE):
        page = _normalize_positive_int(match.group(1))
        if page is not None and page not in pages:
            pages.append(page)
    return pages


def _segment_type_to_node_type(*, segment_type: str, title: str, content: str) -> KnowledgeGraphNodeType:
    mapped = _SEGMENT_TYPE_TO_NODE_TYPE.get(segment_type)
    if mapped is not None:
        return mapped
    return _infer_node_type(title=title, content=content)


def _default_teaching_fields(*, title: str, hierarchy: dict[str, Any], clean_text: str) -> dict[str, Any]:
    core_topic = title or _guess_title(clean_text, fallback_index=1)
    chapter_name = hierarchy.get("chapter")
    section_name = hierarchy.get("subsection") or hierarchy.get("section") or chapter_name or core_topic
    return {
        "课程结构": {
            "所属章节": chapter_name,
            "本段定位": f"本段围绕“{core_topic}”展开，位于当前章节的“{section_name}”语义单元中，可作为课堂讲授时的独立说明块。",
            "上承内容": f"上承前文对“{core_topic}”相关背景、定义或问题情境的引入，为本段核心讲解建立上下文。",
            "下启内容": f"下启后续对“{core_topic}”的展开、案例分析、练习设计或知识比较。",
            "教学作用": f"本段可作为讲授“{core_topic}”时的主体材料，帮助学生建立概念理解，并支撑后续课堂练习和误区纠正。",
        },
        "知识依赖": {
            "前置知识": [chapter_name or "本章前文背景", "相关基础概念"],
            "当前核心知识": [core_topic],
            "后续衔接知识": [f"{core_topic}的应用", f"{core_topic}与后续知识点的关系"],
            "依赖说明": f"学习本段前需要理解前文中的背景与基础概念；本段聚焦“{core_topic}”的关键内容；掌握后可进一步衔接到应用、案例和更复杂的知识关系。",
        },
        "教学示例": [
            {
                "示例标题": f"{core_topic}课堂示例",
                "示例内容": f"教师可围绕“{core_topic}”设计一个贴近教材语境的课堂示例，引导学生根据本段原文定位关键句，并说明为什么这些句子体现了该知识点。",
                "对应知识点": [core_topic],
                "使用方式": "课堂上先展示示例，再让学生回到原文定位依据，最后由教师总结知识点与教材语境的对应关系。",
            }
        ],
        "练习关联": [
            {
                "练习类型": "课堂理解题",
                "练习目标": f"检验学生是否真正理解“{core_topic}”的核心内容及其在章节中的作用，而不是只会机械复述。",
                "题目建议": f"请结合本段教材内容，用自己的话解释“{core_topic}”的核心含义，并说明它与前后文知识点的关系。",
                "参考要点": ["能够提炼本段核心概念", "能够说明与章节上下文的联系"],
            }
        ],
        "常见误区": [
            {
                "误区": f"学生可能把“{core_topic}”只当作孤立结论记忆，而忽略它在整章知识结构中的作用。",
                "成因": "学习者如果没有结合教材的上下文和层级结构，就容易只记住局部结论而忽略知识点之间的关系。",
                "纠正说明": f"教学中应带领学生回到本段原文，结合上承与下启内容解释“{core_topic}”的作用，再通过示例和练习帮助其建立结构化理解。",
            }
        ],
        "教学目标": [
            {
                "目标层级": "理解",
                "目标描述": f"学生能够解释“{core_topic}”在本段教材中的核心含义，并说明它与章节主题的关系。",
                "可观察表现": "能够在课堂回答或书面表达中准确复述本段要点，并指出该知识点在章节结构中的位置。",
            },
            {
                "目标层级": "应用",
                "目标描述": f"学生能够依据教材中的示例或教师提供的情境，运用“{core_topic}”分析简单问题。",
                "可观察表现": "能够结合教材原文中的关键词或句子，完成针对本段内容的分析题或解释题。",
            },
        ],
    }


def _normalize_segment_type(value: Any) -> str:
    segment_type = _normalize_short_text(value, limit=24) or "paragraph"
    return segment_type if segment_type in _LLM_SEGMENT_TYPES else "paragraph"


def _validate_llm_chunk_payload(
    payload: Any,
    *,
    fallback_title: str,
    fallback_pages: list[int],
) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise ValueError("LLM payload must be a JSON object")

    raw_segments = payload.get("segments")
    if not isinstance(raw_segments, list) or not raw_segments:
        raise ValueError("LLM payload must contain non-empty segments")

    document_title = _normalize_short_text(payload.get("document_title"), limit=160) or fallback_title
    normalized_segments: list[dict[str, Any]] = []
    default_pages = fallback_pages or [1]

    for index, item in enumerate(raw_segments, start=1):
        if not isinstance(item, dict):
            continue

        clean_text = _normalize_long_text(item.get("clean_text"), limit=12000)
        if not clean_text:
            continue

        hierarchy_value = item.get("hierarchy")
        hierarchy_raw: dict[str, Any] = hierarchy_value if isinstance(hierarchy_value, dict) else {}
        hierarchy = {
            "chapter": _normalize_short_text(hierarchy_raw.get("chapter"), limit=160),
            "section": _normalize_short_text(hierarchy_raw.get("section"), limit=160),
            "subsection": _normalize_short_text(hierarchy_raw.get("subsection"), limit=160),
        }

        segment_type = _normalize_segment_type(item.get("segment_type"))
        title = _normalize_short_text(item.get("title"), limit=160) or _guess_title(clean_text, fallback_index=index)

        source_pages = [_normalize_positive_int(page) for page in item.get("source_pages", [])] if isinstance(item.get("source_pages"), list) else []
        source_pages = [page for page in source_pages if page is not None]
        if not source_pages:
            source_pages = list(default_pages)

        deduped_pages: list[int] = []
        for page in source_pages:
            if page not in deduped_pages:
                deduped_pages.append(page)
        source_pages = deduped_pages or [1]

        page_start = _normalize_positive_int(item.get("page_start")) or min(source_pages)
        page_end = _normalize_positive_int(item.get("page_end")) or max(source_pages)
        if page_start > page_end:
            page_start, page_end = page_end, page_start

        filtered_pages = [page for page in source_pages if page_start <= page <= page_end]
        source_pages = filtered_pages or source_pages

        list_items = _normalize_string_list(item.get("list_items"), item_limit=300, max_items=20)
        if segment_type == "list" and not list_items:
            list_items = _extract_list_items_from_text(clean_text)

        fallback_fields = _default_teaching_fields(title=title, hierarchy=hierarchy, clean_text=clean_text)
        course_structure = item.get("课程结构") if isinstance(item.get("课程结构"), dict) else fallback_fields["课程结构"]
        knowledge_dependency = item.get("知识依赖") if isinstance(item.get("知识依赖"), dict) else fallback_fields["知识依赖"]
        teaching_examples = [entry for entry in item.get("教学示例", []) if isinstance(entry, dict)] if isinstance(item.get("教学示例"), list) else []
        practice_links = [entry for entry in item.get("练习关联", []) if isinstance(entry, dict)] if isinstance(item.get("练习关联"), list) else []
        misconceptions = [entry for entry in item.get("常见误区", []) if isinstance(entry, dict)] if isinstance(item.get("常见误区"), list) else []
        teaching_objectives = [entry for entry in item.get("教学目标", []) if isinstance(entry, dict)] if isinstance(item.get("教学目标"), list) else []

        segment_id = _normalize_short_text(item.get("segment_id"), limit=16)
        if not segment_id or not re.fullmatch(r"seg_[0-9]{4}", segment_id):
            segment_id = f"seg_{index:04d}"

        normalized_segments.append(
            {
                "segment_id": segment_id,
                "order": _normalize_positive_int(item.get("order")) or index,
                "segment_type": segment_type,
                "title": title,
                "hierarchy": hierarchy,
                "page_start": page_start,
                "page_end": page_end,
                "source_pages": source_pages,
                "clean_text": clean_text,
                "list_items": list_items,
                "is_continuation": bool(item.get("is_continuation")),
                "confidence": _normalize_confidence(item.get("confidence"), default=0.85),
                "课程结构": course_structure,
                "知识依赖": knowledge_dependency,
                "教学示例": teaching_examples or fallback_fields["教学示例"],
                "练习关联": practice_links or fallback_fields["练习关联"],
                "常见误区": misconceptions or fallback_fields["常见误区"],
                "教学目标": teaching_objectives or fallback_fields["教学目标"],
            }
        )

    if not normalized_segments:
        raise ValueError("LLM payload did not produce usable segments")

    return {
        "schema_version": "2.0.0",
        "source_type": "textbook_markdown_from_pdf",
        "document_title": document_title,
        "segments": normalized_segments,
    }


def _validate_llm_extra_edges(*, payload: Any, allowed_ids: set[str]) -> list[dict[str, str]]:
    if not isinstance(payload, dict):
        return []
    raw_edges = payload.get("extraEdges")
    if not isinstance(raw_edges, list):
        return []

    edges: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    for item in raw_edges:
        if not isinstance(item, dict):
            continue
        source = _normalize_short_text(item.get("source"), limit=40)
        target = _normalize_short_text(item.get("target"), limit=40)
        edge_type = _normalize_short_text(item.get("type"), limit=32)
        label = _normalize_short_text(item.get("label"), limit=32)
        if not source or not target or not edge_type:
            continue
        if source == target:
            continue
        if source not in allowed_ids or target not in allowed_ids:
            continue
        if edge_type not in _ALLOWED_LLM_EDGE_TYPES:
            continue
        key = (source, target, edge_type)
        if key in seen:
            continue
        seen.add(key)
        edges.append(
            {
                "source": source,
                "target": target,
                "type": edge_type,
                "label": label or _DEFAULT_EDGE_LABELS.get(edge_type, "知识关联"),
            }
        )
        if len(edges) >= 12:
            break
    return edges


async def _analyze_chunk_async(
    *,
    semaphore: asyncio.Semaphore,
    session: httpx.AsyncClient,
    settings: Any,
    chunk_text: str,
    chunk_index: int,
    total_chunks: int,
    course_name: str,
    chapter_title: str,
    debug_dir: Path | None = None,
) -> dict[str, Any]:
    """Analyze one chunk with GLM-4.6 and return structured teaching segments. Never raises."""
    fallback_pages = _extract_pdf_source_pages(chunk_text)
    user_prompt = (
        f"文档标题：{course_name}\n"
        f"章节标题：{chapter_title}\n"
        f"分片序号：{chunk_index}/{total_chunks}\n"
        "source_type：textbook_markdown_from_pdf\n"
        "请处理下面这段教材正文：\n\n"
        f"{chunk_text}"
    )

    async with semaphore:
        last_error: Exception | None = None
        for attempt, max_tokens in enumerate((_LLM_CHUNK_MAX_TOKENS_PRIMARY, _LLM_CHUNK_MAX_TOKENS_RETRY), start=1):
            try:
                payload = await async_chat_json_raw(
                    settings=settings,
                    session=session,
                    model=getattr(settings, "siliconflow_chat_model", None) or _LLM_GRAPH_MODEL_FALLBACK,
                    system_prompt=_LLM_CHUNK_SYSTEM,
                    user_prompt=user_prompt,
                    temperature=_LLM_CHUNK_TEMPERATURE,
                    max_tokens=max_tokens,
                    response_format=_LLM_CHUNK_RESPONSE_FORMAT,
                    debug_dir=debug_dir,
                    debug_label=f"chunk-{chunk_index:03d}-a{attempt}",
                )
                return _validate_llm_chunk_payload(payload, fallback_title=course_name, fallback_pages=fallback_pages)
            except asyncio.CancelledError:
                _logger.exception(
                    "LLM chunk analysis cancelled [chunk=%s/%s, attempt=%s, max_tokens=%s, debug_dir=%s]",
                    chunk_index,
                    total_chunks,
                    attempt,
                    max_tokens,
                    debug_dir,
                )
                raise
            except Exception as exc:
                last_error = exc
                if isinstance(exc, httpx.TimeoutException):
                    _logger.warning(
                        "LLM chunk analysis timed out [chunk=%s/%s, attempt=%s, max_tokens=%s, timeout_seconds=%s, debug_dir=%s]",
                        chunk_index,
                        total_chunks,
                        attempt,
                        max_tokens,
                        _LLM_GRAPH_TIMEOUT_SECONDS,
                        debug_dir,
                    )
                else:
                    _logger.exception(
                        "LLM chunk analysis attempt failed [chunk=%s/%s, attempt=%s, max_tokens=%s, debug_dir=%s]",
                        chunk_index,
                        total_chunks,
                        attempt,
                        max_tokens,
                        debug_dir,
                    )
                if attempt == 1:
                    await asyncio.sleep(1.5)
                continue
        if last_error is not None:
            _logger.error(
                "LLM chunk analysis exhausted retries chunk=%s/%s (%s: %s)",
                chunk_index,
                total_chunks,
                type(last_error).__name__,
                last_error,
            )
        return {"_error": f"{type(last_error).__name__}: {last_error}" if last_error else "unknown_error"}


async def _propose_edges_async(
    *,
    semaphore: asyncio.Semaphore,
    session: httpx.AsyncClient,
    settings: Any,
    sections: list[dict[str, Any]],
    debug_dir: Path | None = None,
) -> list[dict[str, str]]:
    if len(sections) < 2:
        return []

    allowed_types_str = ", ".join(sorted(_ALLOWED_LLM_EDGE_TYPES))
    system_prompt = (
        "你是教学知识图谱关系抽取助手。"
        "仅基于已给节点提议少量高价值边，输出严格 JSON，不得输出任何解释文本。\n"
        f"允许的边类型：{allowed_types_str}\n"
        "输出格式：{{\"extraEdges\": [{{\"source\": \"chunk-001\", \"target\": \"chunk-002\", \"type\": \"prerequisite\", \"label\": \"前置依赖\"}}]}}\n"
        "约束：source/target 必须来自给定节点的 id；禁止自环与重复边；最多 12 条边。"
    )
    user_prompt = json.dumps({"nodes": sections}, ensure_ascii=False)

    async with semaphore:
        try:
            payload = await async_chat_json_raw(
                settings=settings,
                session=session,
                model=getattr(settings, "siliconflow_chat_model", None) or _LLM_GRAPH_MODEL_FALLBACK,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.1,
                max_tokens=_LLM_EDGE_MAX_TOKENS,
                response_format={"type": "json_object"},
                debug_dir=debug_dir,
                debug_label="edges",
            )
        except asyncio.CancelledError:
            _logger.exception("LLM extra edge proposal cancelled [section_count=%s, debug_dir=%s]", len(sections), debug_dir)
            raise
        except Exception as exc:
            if isinstance(exc, httpx.TimeoutException):
                _logger.warning("LLM extra edge proposal timed out [section_count=%s, debug_dir=%s]", len(sections), debug_dir)
            else:
                _logger.exception("LLM extra edge proposal failed [section_count=%s, debug_dir=%s]", len(sections), debug_dir)
            return []

    return _validate_llm_extra_edges(payload=payload, allowed_ids={item["id"] for item in sections})


async def _run_llm_graph_pipeline_async(
    *,
    raw_chunks: list[str],
    course_name: str,
    chapter_title: str,
    settings: Any,
) -> tuple[list[PreparedChunk], list[dict[str, Any]], dict[str, Any]]:
    """Run concurrent LLM segmentation on all raw chunks and flatten segments into final graph chunks."""
    semaphore = asyncio.Semaphore(_LLM_GRAPH_SEMAPHORE_SIZE)
    total = len(raw_chunks)
    debug_dir = settings.runtime_root / "debug" / f"llm-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    debug_dir.mkdir(parents=True, exist_ok=True)
    _logger.info("LLM pipeline debug output → %s", debug_dir)

    timeout = httpx.Timeout(_LLM_GRAPH_TIMEOUT_SECONDS, connect=20.0)
    limits = httpx.Limits(
        max_connections=_LLM_GRAPH_SEMAPHORE_SIZE,
        max_keepalive_connections=_LLM_GRAPH_SEMAPHORE_SIZE,
    )
    async with httpx.AsyncClient(base_url=settings.siliconflow_base_url, timeout=timeout, limits=limits) as session:
        tasks = [
            _analyze_chunk_async(
                semaphore=semaphore,
                session=session,
                settings=settings,
                chunk_text=chunk_text,
                chunk_index=i,
                total_chunks=total,
                course_name=course_name,
                chapter_title=chapter_title,
                debug_dir=debug_dir,
            )
            for i, chunk_text in enumerate(raw_chunks, start=1)
        ]
        results: list[dict[str, Any]] = list(await asyncio.gather(*tasks))

    chunks: list[PreparedChunk] = []
    drafts: list[dict[str, Any]] = []
    suggested_questions: list[str] = []
    blackboard_points: list[str] = []
    failed = 0
    global_order = 0

    for source_chunk_index, (raw_text, llm_result) in enumerate(zip(raw_chunks, results), start=1):
        if llm_result.get("_error"):
            failed += 1
            global_order += 1
            _logger.warning(
                "LLM chunk %s/%s fell back to heuristic parsing because of error: %s (debug_dir=%s)",
                source_chunk_index,
                total,
                llm_result.get("_error"),
                debug_dir,
            )
            fallback_title = _guess_title(raw_text, fallback_index=global_order)
            fallback_node_type = _infer_node_type(title=fallback_title, content=raw_text)
            fallback_chunk = PreparedChunk(
                id=f"chunk-{global_order:03d}",
                title=fallback_title,
                content=raw_text,
                order=global_order,
                metadata={
                    "chunkOrder": global_order,
                    "splitStrategy": "llm-teaching-fallback",
                    "sourceChunkIndex": source_chunk_index,
                    "llmError": llm_result.get("_error"),
                },
            )
            chunks.append(fallback_chunk)
            drafts.append(
                {
                    "chunk": fallback_chunk,
                    "nodeType": fallback_node_type,
                    "title": fallback_title,
                    "summary": _build_summary(raw_text),
                    "readerRoles": _default_reader_roles(node_type=fallback_node_type, content=raw_text),
                    "readerRoleSource": "heuristic",
                }
            )
            continue

        for segment in llm_result.get("segments", []):
            if not isinstance(segment, dict):
                continue

            global_order += 1
            clean_text = _normalize_long_text(segment.get("clean_text"), limit=12000) or raw_text
            title = _normalize_short_text(segment.get("title"), limit=160) or _guess_title(clean_text, fallback_index=global_order)
            segment_type = _normalize_segment_type(segment.get("segment_type"))
            node_type = _segment_type_to_node_type(segment_type=segment_type, title=title, content=clean_text)
            reader_roles = _default_reader_roles(node_type=node_type, content=clean_text)
            if segment_type in {"example", "story"}:
                reader_roles = ["case", "supporting"]
            elif segment_type == "question":
                reader_roles = ["supporting"]

            metadata = {
                "chunkOrder": global_order,
                "splitStrategy": "llm-teaching-schema",
                "sourceChunkIndex": source_chunk_index,
                "segmentId": f"seg_{global_order:04d}",
                "localSegmentId": segment.get("segment_id"),
                "segmentType": segment_type,
                "hierarchy": segment.get("hierarchy") or {},
                "pageStart": segment.get("page_start"),
                "pageEnd": segment.get("page_end"),
                "sourcePages": segment.get("source_pages") or [],
                "listItems": segment.get("list_items") or [],
                "isContinuation": bool(segment.get("is_continuation")),
                "confidence": segment.get("confidence"),
                "课程结构": segment.get("课程结构"),
                "知识依赖": segment.get("知识依赖"),
                "教学示例": segment.get("教学示例"),
                "练习关联": segment.get("练习关联"),
                "常见误区": segment.get("常见误区"),
                "教学目标": segment.get("教学目标"),
            }
            chunk = PreparedChunk(
                id=f"chunk-{global_order:03d}",
                title=title,
                content=clean_text,
                order=global_order,
                metadata=metadata,
            )
            chunks.append(chunk)

            summary_source = None
            if isinstance(segment.get("课程结构"), dict):
                summary_source = segment["课程结构"].get("本段定位")
            summary = _normalize_short_text(summary_source, limit=240) or _build_summary(clean_text)

            drafts.append(
                {
                    "chunk": chunk,
                    "nodeType": node_type,
                    "title": title,
                    "summary": summary,
                    "readerRoles": reader_roles,
                    "readerRoleSource": "llm",
                }
            )

            if isinstance(segment.get("练习关联"), list) and segment["练习关联"]:
                first_practice = segment["练习关联"][0]
                if isinstance(first_practice, dict):
                    question = _normalize_short_text(first_practice.get("题目建议"), limit=120)
                    if question:
                        suggested_questions.append(question)

            if isinstance(segment.get("知识依赖"), dict):
                blackboard = _normalize_string_list(segment["知识依赖"].get("当前核心知识"), item_limit=40, max_items=2)
                blackboard_text = _normalize_short_text(" / ".join(blackboard), limit=80)
                if blackboard_text:
                    blackboard_points.append(blackboard_text)

    edge_sections = [
        {
            "id": draft["chunk"].id,
            "type": draft["nodeType"],
            "title": draft["title"],
            "summary": draft["summary"],
        }
        for draft in drafts
    ]
    async with httpx.AsyncClient(base_url=settings.siliconflow_base_url, timeout=timeout, limits=limits) as edge_session:
        extra_edges = await _propose_edges_async(
            semaphore=semaphore,
            session=edge_session,
            settings=settings,
            sections=edge_sections,
            debug_dir=debug_dir,
        )

    llm_meta: dict[str, Any] = {
        "attempted": True,
        "used": failed < total,
        "reason": "ok" if failed == 0 else ("partial_failure" if failed < total else "all_failed"),
        "extraEdges": extra_edges,
        "suggestedQuestions": _dedupe_keep_order(suggested_questions)[:4],
        "blackboardSummary": _dedupe_keep_order(blackboard_points)[:4],
    }
    return chunks, drafts, llm_meta


_READER_PANEL_ROLES = {"body", "case", "misconception", "supporting"}
_ROLE_CLASSIFICATION_HINT_RE = re.compile(r"案例|示例|故事|误区|目标|练习|习题|思考题", re.IGNORECASE)
_LLM_ROLE_CLASSIFICATION_BATCH_SIZE = 8
_LLM_ROLE_CLASSIFICATION_EXCERPT_LIMIT = 600


def _normalize_text(value: str) -> str:
    normalized = value.replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    return normalized.strip()


def _clean_display_content(content: str) -> str:
    cleaned = _normalize_text(content)
    cleaned = _PICTURE_TEXT_BLOCK_RE.sub("", cleaned)
    cleaned = _IMAGE_PLACEHOLDER_RE.sub("", cleaned)
    cleaned = re.sub(r"<br\s*/?>", "\n", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"^##\s*PDF\s*第\s*\d+\s*页\s*$", "", cleaned, flags=re.MULTILINE | re.IGNORECASE)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _paragraphs_from_content(content: str) -> list[str]:
    return [paragraph.strip() for paragraph in re.split(r"\n\s*\n", content) if paragraph.strip()]


def _normalize_section_title(title: str | None) -> str | None:
    if not title:
        return None
    normalized = re.sub(r"^#{1,6}\s*", "", title).strip().strip("*").strip()
    normalized = re.sub(r"\s+", " ", normalized)
    if not normalized or _GENERIC_SECTION_TITLE_RE.match(normalized) or _NOISY_TITLE_RE.match(normalized):
        return None
    return normalized[:80]


def _guess_title(content: str, *, fallback_index: int) -> str:
    cleaned = _clean_display_content(content)
    for paragraph in _paragraphs_from_content(cleaned):
        first_line = paragraph.splitlines()[0].strip()
        title = _normalize_section_title(first_line) or _normalize_short_text(first_line, limit=80)
        if title:
            return title
    return f"片段 {fallback_index}"


def _infer_node_type(*, title: str, content: str) -> KnowledgeGraphNodeType:
    search_text = f"{title}\n{_clean_display_content(content)[:800]}".lower()
    for node_type, markers in _NODE_TYPE_MARKERS:
        if any(marker.lower() in search_text for marker in markers):
            return node_type
    return "knowledge"


def _extract_pdf_markdown(saved_path: Path) -> str:
    markdown = pymupdf4llm.to_markdown(str(saved_path), page_chunks=True)
    if isinstance(markdown, str):
        return _normalize_text(markdown)
    if isinstance(markdown, list):
        pages: list[str] = []
        for index, page in enumerate(markdown, start=1):
            if isinstance(page, dict):
                page_text = page.get("text") or page.get("markdown") or page.get("content") or ""
            else:
                page_text = str(page)
            page_text = _normalize_text(str(page_text))
            if page_text:
                pages.append(f"## PDF 第 {index} 页\n\n{page_text}")
        return "\n\n".join(pages).strip()
    return _normalize_text(str(markdown))


def _extract_text_from_source(*, filename: str, raw_bytes: bytes, saved_path: Path) -> tuple[str, str | None]:
    suffix = Path(filename).suffix.lower()

    if suffix == ".pdf":
        markdown = _extract_pdf_markdown(saved_path)
        return markdown, markdown

    if suffix in {".txt", ".md", ".markdown"}:
        for encoding in ("utf-8-sig", "utf-8", "gb18030"):
            try:
                return _normalize_text(raw_bytes.decode(encoding)), None
            except UnicodeDecodeError:
                continue
        return _normalize_text(raw_bytes.decode("utf-8", errors="ignore")), None

    if suffix == ".docx":
        doc = Document(io.BytesIO(raw_bytes))
        paragraphs = [paragraph.text for paragraph in doc.paragraphs if paragraph.text and paragraph.text.strip()]
        return _normalize_text("\n\n".join(paragraphs)), None

    raise DomainValidationError(code="DOCUMENT_TYPE_UNSUPPORTED", message=f"暂不支持的教材文件类型：{suffix or 'unknown'}")


def _build_questions(node_labels: list[str]) -> list[str]:
    labels = [label for label in node_labels if label][:3]
    if not labels:
        return ["请先概括这份教材的核心内容。"]
    first = labels[0]
    return [
        f"请解释“{first}”的核心含义。",
        f"“{first}”与其它知识点之间有什么联系？",
        f"如果把“{first}”讲给学生，最容易出现什么误解？",
    ]


def _build_source_label(*, filename: str, chunk: PreparedChunk) -> str:
    page_start = _normalize_positive_int(chunk.metadata.get("pageStart"))
    page_end = _normalize_positive_int(chunk.metadata.get("pageEnd"))
    source_pages_raw = chunk.metadata.get("sourcePages")
    if page_start is None and isinstance(source_pages_raw, list):
        normalized_pages = [_normalize_positive_int(page) for page in source_pages_raw]
        normalized_pages = [page for page in normalized_pages if page is not None]
        if normalized_pages:
            page_start = min(normalized_pages)
            page_end = max(normalized_pages)
    if page_start is not None and page_end is not None:
        if page_start == page_end:
            return f"{filename} · 第 {page_start} 页 · 片段 {chunk.order}"
        return f"{filename} · 第 {page_start}-{page_end} 页 · 片段 {chunk.order}"
    page_number = _normalize_positive_int(chunk.metadata.get("page"))
    if page_number is not None:
        return f"{filename} · 第 {page_number} 页 · 片段 {chunk.order}"
    return f"{filename} · 片段 {chunk.order}"


def _build_summary(content: str, *, limit: int = 240) -> str:
    cleaned_content = _clean_display_content(content) or content
    paragraphs = _paragraphs_from_content(cleaned_content)
    if paragraphs:
        summary = paragraphs[0].strip()
    else:
        summary = cleaned_content.strip()
    summary = re.sub(r"\s+", " ", summary)
    return summary[:limit]


def _default_reader_roles(*, node_type: KnowledgeGraphNodeType, content: str) -> list[str]:
    if node_type == "example":
        return ["case", "supporting"]
    if node_type == "misconception":
        return ["misconception", "supporting"]
    if node_type == "exercise":
        return ["supporting"]
    if node_type == "objective":
        return ["body", "supporting"]

    cleaned_content = _clean_display_content(content)
    if len(cleaned_content) <= 220:
        return ["body", "supporting"]
    return ["body"]


def _normalize_reader_roles(value: Any, *, fallback_roles: list[str]) -> list[str]:
    if not isinstance(value, list):
        return fallback_roles

    roles: list[str] = []
    for entry in value:
        role = _normalize_short_text(entry, limit=32)
        if role and role in _READER_PANEL_ROLES and role not in roles:
            roles.append(role)

    return roles or fallback_roles


def _coerce_node_type(value: Any, *, fallback: KnowledgeGraphNodeType = "knowledge") -> KnowledgeGraphNodeType:
    if value in _CONTENT_NODE_TYPES:
        return value
    return fallback


def _should_llm_classify_reader_roles(draft: dict[str, Any]) -> bool:
    if draft["nodeType"] != "knowledge":
        return True

    if _ROLE_CLASSIFICATION_HINT_RE.search(draft["title"]):
        return True

    return False


def _maybe_llm_classify_reader_roles(
    *,
    course_name: str,
    chapter_title: str,
    drafts: list[dict[str, Any]],
) -> dict[str, Any]:
    client = SiliconFlowClient()
    if not client.settings.llm_enrichment_enabled:
        return {"attempted": False, "used": False, "reason": "disabled"}

    if not client.is_configured:
        return {"attempted": False, "used": False, "reason": "not_configured"}

    candidates = [draft for draft in drafts if _should_llm_classify_reader_roles(draft)]
    if not candidates:
        return {"attempted": False, "used": False, "reason": "no_candidates"}

    drafts_by_chunk_id = {draft["chunk"].id: draft for draft in drafts}
    attempted = False
    used = False
    successful_batches = 0
    failed_batches = 0

    for start in range(0, len(candidates), _LLM_ROLE_CLASSIFICATION_BATCH_SIZE):
        batch = candidates[start : start + _LLM_ROLE_CLASSIFICATION_BATCH_SIZE]
        system_prompt = (
            "你是教材阅读块分类助手。"
            "你只负责把教材片段判定成更准确的知识节点类型，并给出阅读区块角色标签。"
            "不要扩写内容，不要虚构事实，只返回严格 JSON。"
        )
        user_prompt = json.dumps(
            {
                "task": "Classify textbook chunks for reader panels.",
                "courseName": course_name,
                "chapterTitle": chapter_title,
                "allowedNodeTypes": sorted(_CONTENT_NODE_TYPES),
                "allowedReaderRoles": ["body", "case", "misconception", "supporting"],
                "definitions": {
                    "knowledge": "概念定义、原理说明、方法步骤、正文讲解。",
                    "example": "明确案例、故事、业务场景、示例分析、walkthrough。",
                    "misconception": "明确指出误区、错误做法、反面理解、纠偏提醒。",
                    "objective": "学习目标、教学目标、章节目标。",
                    "exercise": "习题、思考题、作业、课堂练习。",
                    "body": "适合放入“正文展开”的主体讲解内容。",
                    "case": "适合放入“书中案例”的案例/场景内容。",
                    "misconception": "适合放入“常见误区”的纠偏内容。",
                    "supporting": "适合放入“教材摘录与旁证”的可引用片段。",
                },
                "sections": [
                    {
                        "id": draft["chunk"].id,
                        "heuristicType": draft["nodeType"],
                        "title": draft["title"],
                        "excerpt": _clean_display_content(draft["chunk"].content)[:_LLM_ROLE_CLASSIFICATION_EXCERPT_LIMIT],
                    }
                    for draft in batch
                ],
                "outputSchema": {
                    "classifications": [
                        {
                            "id": "chunk-001",
                            "type": "knowledge",
                            "readerRoles": ["body"],
                        }
                    ]
                },
                "constraints": [
                    "必须为每个 section 返回一条 classifications 记录。",
                    "如果只是普通正文讲解，不要误判成 example 或 misconception。",
                    "只有内容明确是案例/业务故事时，才标记 case。",
                    "只有内容明确在讲误解、易错点、错误做法、纠偏提醒时，才标记 misconception。",
                    "readerRoles 至少返回 1 个。",
                    "只输出 JSON 对象。",
                ],
            },
            ensure_ascii=False,
            indent=2,
        )

        attempted = True
        try:
            payload = client.chat_json(system_prompt=system_prompt, user_prompt=user_prompt, temperature=0.1, max_tokens=1200)
        except Exception:
            failed_batches += 1
            continue

        successful_batches += 1

        for item in payload.get("classifications", []):
            if not isinstance(item, dict):
                continue
            chunk_id = _normalize_short_text(item.get("id"), limit=40)
            if not chunk_id or chunk_id not in drafts_by_chunk_id:
                continue

            draft = drafts_by_chunk_id[chunk_id]
            changed = False
            node_type = _normalize_short_text(item.get("type"), limit=32)
            if node_type in _CONTENT_NODE_TYPES and node_type != draft["nodeType"]:
                draft["nodeType"] = node_type
                changed = True

            resolved_node_type = _coerce_node_type(draft["nodeType"])
            draft["nodeType"] = resolved_node_type
            fallback_roles = _default_reader_roles(node_type=resolved_node_type, content=draft["chunk"].content)
            reader_roles = _normalize_reader_roles(item.get("readerRoles"), fallback_roles=fallback_roles)
            if reader_roles != draft["readerRoles"]:
                draft["readerRoles"] = reader_roles
                changed = True

            draft["readerRoleSource"] = "llm"
            if changed:
                used = True

        if payload.get("classifications"):
            used = True

    if successful_batches == 0 and failed_batches > 0:
        return {"attempted": attempted, "used": used, "reason": "request_failed"}
    if successful_batches > 0 and failed_batches > 0:
        return {"attempted": attempted, "used": used, "reason": "partial_failure"}
    return {"attempted": attempted, "used": used, "reason": "ok"}


def _build_chunk_drafts(chunks: list[PreparedChunk]) -> list[dict[str, Any]]:
    drafts: list[dict[str, Any]] = []
    for chunk in chunks:
        node_type = _infer_node_type(title=chunk.title, content=chunk.content)
        drafts.append(
            {
                "chunk": chunk,
                "nodeType": node_type,
                "title": _normalize_section_title(chunk.title) or _guess_title(chunk.content, fallback_index=chunk.order),
                "summary": _build_summary(chunk.content),
                "readerRoles": _default_reader_roles(node_type=node_type, content=chunk.content),
                "readerRoleSource": "heuristic",
            }
        )
    return drafts


def _normalize_short_text(value: Any, *, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = re.sub(r"\s+", " ", value).strip()
    if not normalized:
        return None
    return normalized[:limit]


def _normalize_long_text(value: Any, *, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    normalized = value.replace("\r\n", "\n").replace("\r", "\n").strip()
    normalized = re.sub(r"\n{3,}", "\n\n", normalized)
    if not normalized:
        return None
    return normalized[:limit]


def _collect_llm_list(value: Any, *, limit: int) -> list[str]:
    if not isinstance(value, list):
        return []
    items: list[str] = []
    for entry in value:
        normalized = _normalize_short_text(entry, limit=120)
        if normalized:
            items.append(normalized)
        if len(items) >= limit:
            break
    return _dedupe_keep_order(items)


def _maybe_enrich_chunk_drafts(
    *,
    course_name: str,
    chapter_title: str,
    drafts: list[dict[str, Any]],
) -> dict[str, Any]:
    client = SiliconFlowClient()
    if not client.settings.llm_enrichment_enabled:
        return {
            "attempted": False,
            "used": False,
            "reason": "disabled",
            "extraEdges": [],
            "suggestedQuestions": [],
            "blackboardSummary": [],
        }

    if not client.is_configured:
        return {
            "attempted": False,
            "used": False,
            "reason": "not_configured",
            "extraEdges": [],
            "suggestedQuestions": [],
            "blackboardSummary": [],
        }

    candidate_drafts = drafts[: client.settings.llm_enrichment_max_sections]
    if not candidate_drafts:
        return {
            "attempted": False,
            "used": False,
            "reason": "no_sections",
            "extraEdges": [],
            "suggestedQuestions": [],
            "blackboardSummary": [],
        }

    system_prompt = (
        "你是教材解析与教学知识图谱整理助手。"
        "请基于给定 section 草稿，返回严格 JSON 对象。"
        "只允许复用已有 section id，不能虚构新的节点。"
        "你的目标是提升教学可用性：判断更准确的节点类型、精炼标题与摘要、补充少量高价值关系。"
    )
    user_prompt = json.dumps(
        {
            "task": "Refine textbook sections for a teaching knowledge graph.",
            "courseName": course_name,
            "chapterTitle": chapter_title,
            "allowedNodeTypes": sorted(_CONTENT_NODE_TYPES),
            "allowedEdgeTypes": sorted(_ALLOWED_LLM_EDGE_TYPES),
            "sections": [
                {
                    "id": draft["chunk"].id,
                    "heuristicType": draft["nodeType"],
                    "title": draft["title"],
                    "excerpt": draft["chunk"].content[:600],
                }
                for draft in candidate_drafts
            ],
            "outputSchema": {
                "nodeUpdates": [
                    {"id": "chunk-001", "type": "knowledge", "label": "节点标题", "summary": "简洁摘要"}
                ],
                "extraEdges": [
                    {"source": "chunk-001", "target": "chunk-002", "type": "prerequisite", "label": "前置依赖"}
                ],
                "suggestedQuestions": ["最多 4 条教学追问"],
                "blackboardSummary": ["最多 4 条板书提要"],
            },
            "constraints": [
                "仅输出 JSON 对象。",
                "不要创建新的 id。",
                "label 最多 24 个汉字或等价长度。",
                "summary 最多 120 个汉字或等价长度。",
                "extraEdges 最多 8 条，避免重复和自环。",
            ],
        },
        ensure_ascii=False,
        indent=2,
    )

    try:
        payload = client.chat_json(system_prompt=system_prompt, user_prompt=user_prompt, temperature=0.1, max_tokens=1600)
    except Exception:
        return {
            "attempted": True,
            "used": False,
            "reason": "request_failed",
            "extraEdges": [],
            "suggestedQuestions": [],
            "blackboardSummary": [],
        }

    drafts_by_chunk_id = {draft["chunk"].id: draft for draft in drafts}
    used = False

    for update in payload.get("nodeUpdates", []):
        if not isinstance(update, dict):
            continue
        chunk_id = _normalize_short_text(update.get("id"), limit=40)
        if not chunk_id or chunk_id not in drafts_by_chunk_id:
            continue

        draft = drafts_by_chunk_id[chunk_id]
        node_type = _normalize_short_text(update.get("type"), limit=32)
        if node_type in _CONTENT_NODE_TYPES and node_type != draft["nodeType"]:
            draft["nodeType"] = node_type
            used = True

        label = _normalize_short_text(update.get("label"), limit=48)
        if label and label != draft["title"]:
            draft["title"] = label
            used = True

        summary = _normalize_short_text(update.get("summary"), limit=240)
        if summary and summary != draft["summary"]:
            draft["summary"] = summary
            used = True

    extra_edges: list[dict[str, str]] = []
    seen_edge_keys: set[tuple[str, str, str]] = set()
    for edge in payload.get("extraEdges", []):
        if not isinstance(edge, dict):
            continue
        source = _normalize_short_text(edge.get("source"), limit=40)
        target = _normalize_short_text(edge.get("target"), limit=40)
        edge_type = _normalize_short_text(edge.get("type"), limit=32)
        label = _normalize_short_text(edge.get("label"), limit=32)
        if not source or not target or not edge_type:
            continue
        if source == target or source not in drafts_by_chunk_id or target not in drafts_by_chunk_id:
            continue
        if edge_type not in _ALLOWED_LLM_EDGE_TYPES:
            continue
        edge_key = (source, target, edge_type)
        if edge_key in seen_edge_keys:
            continue
        seen_edge_keys.add(edge_key)
        extra_edges.append(
            {
                "source": source,
                "target": target,
                "type": edge_type,
                "label": label or _DEFAULT_EDGE_LABELS.get(edge_type, "知识关联"),
            }
        )

    suggested_questions = _collect_llm_list(payload.get("suggestedQuestions"), limit=4)
    blackboard_summary = _collect_llm_list(payload.get("blackboardSummary"), limit=4)

    return {
        "attempted": True,
        "used": used or bool(extra_edges) or bool(suggested_questions) or bool(blackboard_summary),
        "reason": "ok",
        "extraEdges": extra_edges,
        "suggestedQuestions": suggested_questions,
        "blackboardSummary": blackboard_summary,
    }


async def ingest_textbook_document(
    *,
    filename: str,
    content_type: str | None,
    raw_bytes: bytes,
    course_name: str | None,
    course_id: str | None,
    description: str | None,
    chapter_title: str | None,
    max_chunk_chars: int = 1200,
    overlap_chars: int = 120,
) -> CourseIngestionResponse:
    if not filename:
        raise DomainValidationError(code="DOCUMENT_NAME_REQUIRED", message="上传文件必须包含文件名。")

    resolved_course_name = (course_name or Path(filename).stem or "导入课程").strip()
    resolved_course_id = slugify(course_id) if course_id and course_id.strip() else derive_course_id(course_name=resolved_course_name, filename=filename)
    upload_path = save_uploaded_source(course_id=resolved_course_id, filename=filename, content=raw_bytes)

    extracted_text_raw, extracted_markdown = _extract_text_from_source(filename=filename, raw_bytes=raw_bytes, saved_path=upload_path)
    extracted_markdown_path: Path | None = None
    if Path(filename).suffix.lower() == ".pdf" and extracted_markdown:
        extracted_markdown_path = save_extracted_markdown(
            course_id=resolved_course_id,
            filename=filename,
            markdown_text=extracted_markdown,
        )

    extracted_text = _normalize_text(extracted_text_raw)
    if not extracted_text:
        raise DomainValidationError(code="DOCUMENT_TEXT_EMPTY", message="未能从教材文件中提取到可用文本内容。")

    resolved_description = (description or f"基于上传教材《{filename}》自动生成的课程内容与 RAG 检索索引。").strip()
    resolved_chapter_title = (chapter_title or resolved_course_name or "教材导入").strip()

    # ── New full-LLM pipeline ───────────────────────────────────────────────────
    from app.core.settings import get_settings as _get_settings
    _settings = _get_settings()

    pdf_pages = _split_pdf_markdown_pages(extracted_text)
    raw_chunk_texts = _chunk_text_for_llm(extracted_text)
    if not raw_chunk_texts and not pdf_pages:
        raise DomainValidationError(code="DOCUMENT_CHUNK_EMPTY", message="教材文本分片失败，未生成任何可用片段。")

    if _settings.siliconflow_api_key and pdf_pages:
        chunks, chunk_drafts, llm_enrichment = await _run_teaching_decomposition_pipeline_async(
            pages=pdf_pages,
            course_name=resolved_course_name,
            chapter_title=resolved_chapter_title,
            settings=_settings,
        )
        try:
            embeddings = await asyncio.to_thread(SiliconFlowClient().embed_texts, [chunk.content for chunk in chunks])
            _logger.info("embed_texts: %d embeddings for %d chunks", len(embeddings), len(chunks))
        except Exception as _emb_exc:
            _logger.warning("embed_texts failed: %s", _emb_exc)
            embeddings = []
        parser_mode = "llm-teaching-decomposition"
        llm_role_classification: dict[str, Any] = {"attempted": True, "used": True, "reason": "integrated"}
    elif _settings.siliconflow_api_key:
        chunks, chunk_drafts, llm_enrichment = await _run_llm_graph_pipeline_async(
            raw_chunks=raw_chunk_texts,
            course_name=resolved_course_name,
            chapter_title=resolved_chapter_title,
            settings=_settings,
        )
        try:
            embeddings = await asyncio.to_thread(SiliconFlowClient().embed_texts, [chunk.content for chunk in chunks])
            _logger.info("embed_texts: %d embeddings for %d chunks", len(embeddings), len(chunks))
        except Exception as _emb_exc:
            _logger.warning("embed_texts failed: %s", _emb_exc)
            embeddings = []
        parser_mode = "llm-full"
        llm_role_classification: dict[str, Any] = {"attempted": True, "used": True, "reason": "integrated"}
    else:
        # Fallback: heuristic-only (no API key configured)
        chunks = _split_text_into_chunks(
            source_text=extracted_text,
            max_chunk_chars=max(300, min(max_chunk_chars, 4000)),
            overlap_chars=max(0, min(overlap_chars, 400)),
        )
        if not chunks:
            raise DomainValidationError(code="DOCUMENT_CHUNK_EMPTY", message="教材文本分片失败，未生成任何可用片段。")
        chunk_drafts = _build_chunk_drafts(chunks)
        try:
            embeddings = await asyncio.to_thread(SiliconFlowClient().embed_texts, [c.content for c in chunks])
            _logger.info("embed_texts (heuristic): %d embeddings", len(embeddings))
        except Exception as _emb_exc:
            _logger.warning("embed_texts failed: %s", _emb_exc)
            embeddings = []
        llm_enrichment = {
            "attempted": False,
            "used": False,
            "reason": "not_configured",
            "extraEdges": [],
            "suggestedQuestions": [],
            "blackboardSummary": [],
        }
        llm_role_classification = {"attempted": False, "used": False, "reason": "not_configured"}
        parser_mode = "heuristic"
    # ───────────────────────────────────────────────────────────────────────────

    chapter_id = f"{resolved_course_id}-chapter-01"
    course_node = KnowledgeGraphNode(
        id=resolved_course_id,
        type="course",
        label=resolved_course_name,
        summary=resolved_description,
        course_id=resolved_course_id,
        chapter_id=None,
        evidence_ids=[],
    )
    chapter_node = KnowledgeGraphNode(
        id=chapter_id,
        type="chapter",
        label=resolved_chapter_title,
        summary=chunks[0].content[:180],
        course_id=resolved_course_id,
        chapter_id=chapter_id,
        evidence_ids=[],
    )

    content_nodes: list[KnowledgeGraphNode] = []
    evidence_items: list[EvidenceRecord] = []
    vector_records: list[dict[str, Any]] = []
    node_details: dict[str, dict[str, Any]] = {}
    anchor_node_by_node_id: dict[str, str] = {}
    node_id_by_chunk_id: dict[str, str] = {}
    draft_by_node_id: dict[str, dict[str, Any]] = {}
    metadata_by_node_id: dict[str, dict[str, Any]] = {}
    parent_chunk_id_by_node_id: dict[str, str] = {}
    last_knowledge_node_id: str | None = None

    for index, draft in enumerate(chunk_drafts, start=1):
        chunk = draft["chunk"]
        node_type = _coerce_node_type(draft["nodeType"])
        node_id = f"{resolved_course_id}-{node_type}-{index:03d}"
        evidence_id = f"{resolved_course_id}-evidence-{index:03d}"
        node = KnowledgeGraphNode(
            id=node_id,
            type=node_type,
            label=draft["title"],
            summary=draft["summary"],
            course_id=resolved_course_id,
            chapter_id=chapter_id,
            evidence_ids=[evidence_id],
        )
        node_id_by_chunk_id[chunk.id] = node_id
        draft_by_node_id[node_id] = draft
        metadata_by_node_id[node_id] = chunk.metadata
        parent_chunk_id = (
            _normalize_short_text(draft.get("parentChunkId"), limit=40)
            or _normalize_short_text(chunk.metadata.get("parentChunkId"), limit=40)
            or _normalize_short_text(chunk.metadata.get("anchorChunkId"), limit=40)
        )
        if parent_chunk_id:
            parent_chunk_id_by_node_id[node_id] = parent_chunk_id

        if parent_chunk_id:
            pass
        elif node_type == "knowledge":
            last_knowledge_node_id = node_id
        elif last_knowledge_node_id:
            anchor_node_by_node_id[node_id] = last_knowledge_node_id

        evidence = EvidenceRecord.model_validate(
            {
                "id": evidence_id,
                "type": "textbook",
                "title": draft["title"],
                "snippet": _build_summary(chunk.content, limit=320),
                "content": chunk.content,
                "source": _build_source_label(filename=filename, chunk=chunk),
                "courseId": resolved_course_id,
                "chapterId": chapter_id,
                "relatedNodeIds": [node_id],
                "metadata": {
                    **chunk.metadata,
                    "nodeType": node_type,
                    "readerRoles": draft["readerRoles"],
                    "readerRoleSource": draft["readerRoleSource"],
                    "chunkOrder": chunk.order,
                    "sourceFilename": filename,
                    "anchorNodeId": anchor_node_by_node_id.get(node_id),
                    "parserMode": parser_mode,
                    "llmEnriched": llm_enrichment["used"],
                    "llmReaderRoleClassified": llm_role_classification["used"],
                },
            }
        )
        content_nodes.append(node)
        evidence_items.append(evidence)

        vector_records.append(
            {
                "id": f"embedding-{chunk.id}",
                "courseId": resolved_course_id,
                "chunkId": chunk.id,
                "nodeId": node_id,
                "evidenceId": evidence_id,
                "text": chunk.content,
                "embedding": embeddings[index - 1] if index - 1 < len(embeddings) else [],
                "metadata": {
                    **chunk.metadata,
                    "title": draft["title"],
                    "sourceFilename": filename,
                    "nodeType": node_type,
                    "readerRoles": draft["readerRoles"],
                    "readerRoleSource": draft["readerRoleSource"],
                    "anchorNodeId": anchor_node_by_node_id.get(node_id),
                    "parserMode": parser_mode,
                    "llmEnriched": llm_enrichment["used"],
                    "llmReaderRoleClassified": llm_role_classification["used"],
                    "relatedNodeIds": [node_id],
                },
            }
        )

    parent_node_id_by_node_id: dict[str, str] = {}
    for node_id, parent_chunk_id in parent_chunk_id_by_node_id.items():
        parent_node_id = node_id_by_chunk_id.get(parent_chunk_id)
        if parent_node_id and parent_node_id != node_id:
            parent_node_id_by_node_id[node_id] = parent_node_id
            anchor_node_by_node_id[node_id] = parent_node_id

    knowledge_positions = [(index, node.id) for index, node in enumerate(content_nodes) if node.type == "knowledge"]
    if knowledge_positions:
        for index, node in enumerate(content_nodes):
            if node.type == "knowledge" or node.id in anchor_node_by_node_id or node.type not in _RELATION_TO_EDGE:
                continue
            _, nearest_knowledge_node_id = min(knowledge_positions, key=lambda item: abs(item[0] - index))
            anchor_node_by_node_id[node.id] = nearest_knowledge_node_id

    for evidence, record in zip(evidence_items, vector_records, strict=False):
        anchor_node_id = anchor_node_by_node_id.get(record["nodeId"])
        if anchor_node_id and anchor_node_id not in evidence.related_node_ids:
            evidence.related_node_ids.append(anchor_node_id)
        evidence.metadata["anchorNodeId"] = anchor_node_id
        if anchor_node_id:
            evidence.metadata["sectionNodeId"] = anchor_node_id
        record["metadata"]["anchorNodeId"] = anchor_node_id
        if anchor_node_id:
            record["metadata"]["sectionNodeId"] = anchor_node_id
        record["metadata"]["relatedNodeIds"] = list(evidence.related_node_ids)

    all_nodes = [course_node, chapter_node, *content_nodes]
    edges: list[KnowledgeGraphEdge] = [
        KnowledgeGraphEdge(
            id=f"{resolved_course_id}-edge-course-chapter",
            type="contains",
            source=course_node.id,
            target=chapter_node.id,
            label="包含章节",
        )
    ]

    prerequisite_map: dict[str, list[str]] = {node.id: [] for node in all_nodes}
    downstream_map: dict[str, list[str]] = {node.id: [] for node in all_nodes}
    relation_map: dict[str, dict[str, list[str]]] = {
        node.id: {
            "related_example_ids": [],
            "related_exercise_ids": [],
            "misconception_ids": [],
            "objective_ids": [],
        }
        for node in all_nodes
    }

    prerequisite_map[chapter_node.id].append(course_node.id)
    downstream_map[course_node.id].append(chapter_node.id)

    previous_knowledge_node_id: str | None = None

    for index, node in enumerate(content_nodes, start=1):
        parent_node_id = parent_node_id_by_node_id.get(node.id)
        if parent_node_id:
            edges.append(
                KnowledgeGraphEdge(
                    id=f"{resolved_course_id}-edge-parent-{index:03d}",
                    type="contains",
                    source=parent_node_id,
                    target=node.id,
                    label="包含教学卡片",
                )
            )
            prerequisite_map[node.id].append(parent_node_id)
            downstream_map[parent_node_id].append(node.id)
        else:
            edges.append(
                KnowledgeGraphEdge(
                    id=f"{resolved_course_id}-edge-chapter-{index:03d}",
                    type="contains",
                    source=chapter_node.id,
                    target=node.id,
                    label="包含教学部分" if metadata_by_node_id.get(node.id, {}).get("teachingUnit") == "section" else "包含知识点",
                )
            )
            prerequisite_map[node.id].append(chapter_node.id)
            downstream_map[chapter_node.id].append(node.id)

        if node.type == "knowledge" and not parent_node_id:
            if previous_knowledge_node_id:
                edges.append(
                    KnowledgeGraphEdge(
                        id=f"{resolved_course_id}-edge-knowledge-flow-{index:03d}",
                        type="related_knowledge",
                        source=previous_knowledge_node_id,
                        target=node.id,
                        label="知识递进",
                    )
                )
                prerequisite_map[node.id].append(previous_knowledge_node_id)
                downstream_map[previous_knowledge_node_id].append(node.id)
            previous_knowledge_node_id = node.id
            continue

        anchor_node_id = anchor_node_by_node_id.get(node.id)
        if anchor_node_id and node.type in _RELATION_TO_EDGE:
            relation_type, relation_label = _RELATION_TO_EDGE[node.type]
            detail_field = _RELATION_TO_DETAIL_FIELD[node.type]
            edges.append(
                KnowledgeGraphEdge(
                    id=f"{resolved_course_id}-edge-{node.type}-{index:03d}",
                    type=relation_type,
                    source=anchor_node_id,
                    target=node.id,
                    label=relation_label,
                )
            )
            prerequisite_map[node.id].append(anchor_node_id)
            downstream_map[anchor_node_id].append(node.id)
            relation_map[anchor_node_id][detail_field].append(node.id)

    seen_edge_keys = {(edge.source, edge.target, edge.type) for edge in edges}
    relation_detail_field_by_edge_type = {
        "related_example": "related_example_ids",
        "related_exercise": "related_exercise_ids",
        "common_misconception": "misconception_ids",
        "supports_objective": "objective_ids",
    }
    for index, edge_hint in enumerate(llm_enrichment["extraEdges"], start=1):
        source_node_id = node_id_by_chunk_id.get(edge_hint["source"])
        target_node_id = node_id_by_chunk_id.get(edge_hint["target"])
        edge_type = edge_hint["type"]
        if not source_node_id or not target_node_id:
            continue
        edge_key = (source_node_id, target_node_id, edge_type)
        if edge_key in seen_edge_keys:
            continue
        seen_edge_keys.add(edge_key)
        edges.append(
            KnowledgeGraphEdge(
                id=f"{resolved_course_id}-edge-llm-{index:03d}",
                type=edge_type,
                source=source_node_id,
                target=target_node_id,
                label=edge_hint.get("label") or _DEFAULT_EDGE_LABELS.get(edge_type, "知识关联"),
            )
        )
        prerequisite_map[target_node_id].append(source_node_id)
        downstream_map[source_node_id].append(target_node_id)
        detail_field = relation_detail_field_by_edge_type.get(edge_type)
        if detail_field is not None:
            relation_map[source_node_id][detail_field].append(target_node_id)

    recommended_entry_nodes = [
        node.id
        for node in content_nodes
        if metadata_by_node_id.get(node.id, {}).get("teachingUnit") == "section"
    ][:3]
    if not recommended_entry_nodes:
        recommended_entry_nodes = [node.id for node in content_nodes if node.type in {"knowledge", "objective"}][:3]
    if not recommended_entry_nodes:
        recommended_entry_nodes = [node.id for node in content_nodes[:3]] or [chapter_node.id]

    for node in all_nodes:
        recommended_evidence_ids = node.evidence_ids if node.evidence_ids else [item.id for item in evidence_items[:2]]
        node_details[node.id] = KnowledgeNodeDetailResponse(
            node=node,
            prerequisites=_dedupe_keep_order(prerequisite_map[node.id]),
            downstream_node_ids=_dedupe_keep_order(downstream_map[node.id]),
            related_example_ids=_dedupe_keep_order(relation_map[node.id]["related_example_ids"]),
            related_exercise_ids=_dedupe_keep_order(relation_map[node.id]["related_exercise_ids"]),
            misconception_ids=_dedupe_keep_order(relation_map[node.id]["misconception_ids"]),
            objective_ids=_dedupe_keep_order(relation_map[node.id]["objective_ids"]),
            recommended_evidence_ids=recommended_evidence_ids,
        ).model_dump(mode="json", by_alias=True)

    graph_overview = KnowledgeGraphOverview(
        course_id=resolved_course_id,
        node_count=len(all_nodes),
        edge_count=len(edges),
        chapter_roots=[chapter_node.id],
        recommended_entry_nodes=recommended_entry_nodes,
    )
    subgraph = KnowledgeSubgraphResponse(
        course_id=resolved_course_id,
        root_node_ids=[chapter_node.id],
        nodes=all_nodes,
        edges=edges,
        meta=KnowledgeSubgraphMeta(
            partial=False,
            depth=2,
            generated_at=now_iso(),
            relation_types=sorted({edge.type for edge in edges}),
            node_types=sorted({node.type for node in all_nodes}),
        ),
    )
    course = CourseDetail(
        id=resolved_course_id,
        name=resolved_course_name,
        description=resolved_description,
        chapter_count=1,
        knowledge_node_count=len(content_nodes),
        recommended_entry_node_ids=graph_overview.recommended_entry_nodes,
    )
    chapters = [CourseChapter(id=chapter_id, title=resolved_chapter_title, order=1)]
    context = CourseContext(
        course_id=resolved_course_id,
        current_chapter_id=chapter_id,
        current_knowledge_node_id=recommended_entry_nodes[0],
        recommended_entry_nodes=graph_overview.recommended_entry_nodes,
    )
    teaching_state = TeachingState(
        course_id=resolved_course_id,
        chapter_id=chapter_id,
        current_node_id=context.current_knowledge_node_id,
        mode="explain",
        recent_questions=[],
        suggested_questions=llm_enrichment["suggestedQuestions"] or _build_questions([node.label for node in content_nodes]),
        blackboard_summary=llm_enrichment["blackboardSummary"] or [item.title for item in evidence_items[:3]],
    )

    bundle = {
        "course": course.model_dump(mode="json", by_alias=True),
        "chapters": [chapter.model_dump(mode="json", by_alias=True) for chapter in chapters],
        "context": context.model_dump(mode="json", by_alias=True),
        "graphOverview": graph_overview.model_dump(mode="json", by_alias=True),
        "subgraph": subgraph.model_dump(mode="json", by_alias=True),
        "nodeDetails": node_details,
        "evidenceItems": [item.model_dump(mode="json", by_alias=True) for item in evidence_items],
        "teachingSections": llm_enrichment.get("teachingSections", []),
        "teachingState": teaching_state.model_dump(mode="json", by_alias=True),
        "chunks": [
            {
                "id": chunk.id,
                "title": chunk.title,
                "content": chunk.content,
                "order": chunk.order,
                "metadata": chunk.metadata,
            }
            for chunk in chunks
        ],
        "vectorRecords": vector_records,
        "parserMeta": {
            "mode": parser_mode,
            "llmRoleClassificationAttempted": llm_role_classification["attempted"],
            "llmRoleClassificationUsed": llm_role_classification["used"],
            "llmRoleClassificationReason": llm_role_classification["reason"],
            "llmAttempted": llm_enrichment["attempted"],
            "llmUsed": llm_enrichment["used"],
            "reason": llm_enrichment["reason"],
            "teachingSectionCount": llm_enrichment.get("teachingSectionCount"),
            "failedTeachingSectionCount": llm_enrichment.get("failedSectionCount"),
            "llmDebugDir": llm_enrichment.get("debugDir"),
        },
        "sourceDocuments": [
            {
                "filename": filename,
                "contentType": content_type,
                "characterCount": len(extracted_text),
                "path": str(upload_path),
                **({"extractedMarkdownPath": str(extracted_markdown_path)} if extracted_markdown_path else {}),
            }
        ],
    }
    save_course_bundle(course_id=resolved_course_id, bundle=bundle)
    set_active_course(resolved_course_id)

    return CourseIngestionResponse(
        course_id=resolved_course_id,
        course_name=resolved_course_name,
        chapter_count=course.chapter_count,
        knowledge_node_count=course.knowledge_node_count,
        evidence_count=len(evidence_items),
        vector_record_count=len([record for record in vector_records if record.get("embedding")]),
        source_document=UploadedDocumentSummary(
            filename=filename,
            content_type=content_type,
            character_count=len(extracted_text),
            chunk_count=len(chunks),
        ),
        next_course_overview_path=f"/courses/{resolved_course_id}/overview",
        next_workspace_path="/",
    )
