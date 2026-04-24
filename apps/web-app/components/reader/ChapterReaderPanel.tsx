"use client";

import { useEffect, useMemo, useState } from "react";

import { AnimatePresence, motion } from "framer-motion";
import {
  BookOpenText,
  CircleAlert,
  Lightbulb,
  NotebookPen,
  Quote,
  Sparkles,
  BookType,
  LayoutTemplate,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { PanelShell } from "@/components/common/PanelShell";
import type { KnowledgeGraphNode } from "@/types/graph";
import type { CourseChapter, CourseReaderPage, EvidenceRecord, TeachingMode } from "@/types/teaching";

type ReaderPanelRole = "body" | "case" | "misconception" | "supporting";

interface ReaderTextPage {
  id: string;
  title: string;
  markdown: string;
  anchorNodeId?: string;
  nodeIds: string[];
  summary?: string;
  sources: string[];
  order: number;
  pageNumber?: number;
}

interface ChapterReaderPanelProps {
  courseName: string;
  chapter: CourseChapter;
  selectedNode: KnowledgeGraphNode;
  chapterNodes: KnowledgeGraphNode[];
  highlightedNodeIds: string[];
  evidenceItems: EvidenceRecord[];
  readerPages: CourseReaderPage[];
  blackboardNotes: string[];
  teachingMode: TeachingMode;
  onSelectNode: (nodeId: string) => void;
  viewMode: ReaderViewMode;
  onViewModeChange: (mode: ReaderViewMode) => void;
}

export type ReaderViewMode = "textbook" | "detail";

const TEACHING_MODE_COPY: Record<TeachingMode, string> = {
  explain: "当前正文采用概念讲解节奏，适合直接用于课堂讲授。",
  example: "当前正文更偏向案例串讲，适合把抽象知识点压到具体业务情境里。",
  probe: "当前正文强调追问和理解检查，适合边讲边问。",
  summary: "当前正文按总结归纳方式组织，适合课末收束与板书整理。",
};

const NODE_TYPE_LABEL: Record<KnowledgeGraphNode["type"], string> = {
  course: "课程",
  chapter: "章节",
  knowledge: "知识点",
  example: "案例",
  exercise: "练习",
  misconception: "误区",
  objective: "目标",
};

const READER_TEXT_EVIDENCE_TYPES = new Set<EvidenceRecord["type"]>(["textbook", "slides", "lesson_note"]);

const CARD_TYPE_LABELS: Record<string, string> = {
  learning_objective: "学习目标",
  prerequisite: "前置知识",
  core_concept: "核心概念",
  definition: "定义",
  term: "术语",
  formula: "公式",
  method_step: "方法步骤",
  process: "流程",
  comparison: "对比",
  rule: "规则",
  example: "案例",
  case: "情境案例",
  exercise: "练习",
  assessment_question: "检查问题",
  misconception: "常见误区",
  pitfall: "易错点",
  teaching_tip: "讲授提示",
  summary: "小结",
  extension: "延伸",
};

function splitIntoParagraphs(text: string | null | undefined) {
  return (text ?? "")
    .split(/\n\s*\n/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeReaderMatchText(text: string | null | undefined) {
  return (text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/[>*_`#~-]/g, " ")
    .replace(/\s+/g, "")
    .trim();
}

function uniqueParagraphs(values: string[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    if (seen.has(value)) {
      return false;
    }
    seen.add(value);
    return true;
  });
}

function normalizeReaderMarkdown(text: string | null | undefined) {
  const normalized = (text ?? "").trim();
  if (normalized) {
    return normalized;
  }

  return splitIntoParagraphs(text).join("\n\n");
}

function mergeMarkdownBlocks(values: string[]) {
  return uniqueParagraphs(
    values
      .map((value) => value.trim())
      .filter(Boolean),
  ).join("\n\n");
}

function uniqueNodes(values: KnowledgeGraphNode[]) {
  const seen = new Set<string>();
  return values.filter((value) => {
    if (seen.has(value.id)) {
      return false;
    }
    seen.add(value.id);
    return true;
  });
}

function readMetadataString(item: EvidenceRecord, key: string) {
  const value = item.metadata?.[key];
  return typeof value === "string" ? value : undefined;
}

function readMetadataNumber(item: EvidenceRecord, key: string) {
  const value = item.metadata?.[key];

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return undefined;
}

function readMetadataStringArray(item: EvidenceRecord, key: string) {
  const value = item.metadata?.[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string");
}

function buildEvidenceMatchFragments(item: EvidenceRecord) {
  const fragments = new Set<string>();
  const candidates = [item.content ?? "", item.snippet, ...splitIntoParagraphs(item.content ?? item.snippet)];

  for (const candidate of candidates) {
    const normalized = normalizeReaderMatchText(candidate);
    if (normalized.length < 20) {
      continue;
    }

    fragments.add(normalized);

    if (normalized.length > 160) {
      fragments.add(normalized.slice(0, 160));
      fragments.add(normalized.slice(Math.max(normalized.length - 160, 0)));
    }
  }

  return [...fragments];
}

function getEvidenceAnchorNodeId(item: EvidenceRecord) {
  return readMetadataString(item, "anchorNodeId");
}

function getEvidencePrimaryNodeId(item: EvidenceRecord) {
  return item.relatedNodeIds[0];
}

function getEvidenceCardType(item: EvidenceRecord) {
  return readMetadataString(item, "cardType") ?? readMetadataString(item, "nodeType") ?? item.type;
}

function getCardTypeLabel(item: EvidenceRecord) {
  const cardType = getEvidenceCardType(item);
  return CARD_TYPE_LABELS[cardType] ?? cardType;
}

function formatEvidencePageRange(item: EvidenceRecord) {
  const pageStart = readMetadataNumber(item, "pageStart");
  const pageEnd = readMetadataNumber(item, "pageEnd") ?? pageStart;

  if (typeof pageStart !== "number" || typeof pageEnd !== "number") {
    return null;
  }

  return pageStart === pageEnd ? `第 ${pageStart} 页` : `第 ${Math.min(pageStart, pageEnd)}-${Math.max(pageStart, pageEnd)} 页`;
}

function normalizeSectionKey(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function getEvidenceNodeType(item: EvidenceRecord, chapterNodesById: Map<string, KnowledgeGraphNode>) {
  const metadataType = readMetadataString(item, "nodeType");
  if (metadataType) {
    return metadataType as KnowledgeGraphNode["type"];
  }

  const primaryNode = chapterNodesById.get(getEvidencePrimaryNodeId(item));
  return primaryNode?.type;
}

function getEvidenceReaderRoles(item: EvidenceRecord, chapterNodesById: Map<string, KnowledgeGraphNode>): ReaderPanelRole[] {
  const metadataRoles = readMetadataStringArray(item, "readerRoles").filter(
    (role): role is ReaderPanelRole => ["body", "case", "misconception", "supporting"].includes(role),
  );
  if (metadataRoles.length > 0) {
    return metadataRoles;
  }

  const nodeType = getEvidenceNodeType(item, chapterNodesById);
  if (nodeType === "example") {
    return ["case", "supporting"];
  }
  if (nodeType === "misconception") {
    return ["misconception", "supporting"];
  }
  if (nodeType === "objective") {
    return ["body", "supporting"];
  }
  return ["body"];
}

function buildReaderParagraphs(selectedNode: KnowledgeGraphNode, teachingMode: TeachingMode, chapterTitle: string) {
  const intro = `在《${chapterTitle}》这一章里，${selectedNode.label} 是最容易被讲浅、也最容易被讲歪的核心概念。${selectedNode.summary}`;
  const context = `如果把它放到软件需求分析的课堂语境里，它承担的作用不是单纯“定义一个术语”，而是帮助学生明确系统职责、外部环境与需求范围之间的边界关系。`;

  const modeParagraphs: Record<TeachingMode, string> = {
    explain:
      "讲解时建议先从定义入手，再补上它为什么重要、如果忽略会出现什么后果，最后再给学生一个可以马上复述的判断标准。",
    example:
      "讲案例时不要直接堆业务细节，而是要先说清楚谁在系统内、谁在系统外，再让学生观察边界划错之后会怎样影响需求范围。",
    probe:
      "如果你要检查学生理解，可以追问三个层次：这个概念约束了什么、它与前置知识的关系是什么、当系统场景变化时边界会不会随之变化。",
    summary:
      "做总结时最好把它压缩成一句定义、一个判断规则、一个典型误区和一个业务例子，这样学生会更容易带着结构离开课堂。",
  };

  return [intro, context, modeParagraphs[teachingMode]];
}

function buildChapterTextPages({
  evidenceItems,
  chapterNodesById,
}: {
  evidenceItems: EvidenceRecord[];
  chapterNodesById: Map<string, KnowledgeGraphNode>;
}) {
  const groupedPages = new Map<string, ReaderTextPage>();

  const bodyEvidence = [...evidenceItems]
    .filter((item) => {
      if (!READER_TEXT_EVIDENCE_TYPES.has(item.type)) {
        return false;
      }

      const primaryNodeId = getEvidencePrimaryNodeId(item);
      const primaryNode = chapterNodesById.get(primaryNodeId);

      if (!primaryNode || primaryNode.type === "chapter" || primaryNode.type === "course") {
        return false;
      }

      return true;
    })
    .sort((left, right) => {
      const leftOrder = readMetadataNumber(left, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = readMetadataNumber(right, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;

      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }

      return left.id.localeCompare(right.id, "zh-CN");
    });

  for (const item of bodyEvidence) {
    const primaryNodeId = getEvidencePrimaryNodeId(item);
    const primaryNode = chapterNodesById.get(primaryNodeId);
    const sectionTitle = readMetadataString(item, "sectionTitle")?.trim();
    const order = readMetadataNumber(item, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;
    const groupKey = sectionTitle
      ? `section:${normalizeSectionKey(sectionTitle)}`
      : `node:${primaryNodeId}`;
    const title = sectionTitle || primaryNode?.label || item.title;
    const pageMarkdown = normalizeReaderMarkdown(item.content ?? item.snippet);
    const existingPage = groupedPages.get(groupKey);

    if (existingPage) {
      existingPage.markdown = mergeMarkdownBlocks([existingPage.markdown, pageMarkdown]);
      existingPage.nodeIds = Array.from(new Set([...existingPage.nodeIds, ...item.relatedNodeIds]));
      existingPage.sources = Array.from(new Set([...existingPage.sources, item.source]));
      existingPage.order = Math.min(existingPage.order, order);
      continue;
    }

    groupedPages.set(groupKey, {
      id: `${groupKey}-${item.id}`,
      title,
      markdown: pageMarkdown,
      anchorNodeId: primaryNodeId,
      nodeIds: Array.from(new Set(item.relatedNodeIds)),
      summary: primaryNode?.summary,
      sources: [item.source],
      order,
    });
  }

  return [...groupedPages.values()].sort((left, right) => {
    if (left.order !== right.order) {
      return left.order - right.order;
    }

    return left.title.localeCompare(right.title, "zh-CN");
  });
}

function buildPdfTextPages({
  readerPages,
  evidenceItems,
  chapterNodesById,
  chapterNodeIds,
}: {
  readerPages: CourseReaderPage[];
  evidenceItems: EvidenceRecord[];
  chapterNodesById: Map<string, KnowledgeGraphNode>;
  chapterNodeIds: Set<string>;
}) {
  const mappedPages = readerPages.map((page) => {
    return {
      id: page.id,
      title: page.title,
      markdown: normalizeReaderMarkdown(page.content),
      anchorNodeId: undefined as string | undefined,
      nodeIds: [] as string[],
      summary: undefined as string | undefined,
      sources: page.source ? [page.source] : [],
      order: page.order,
      pageNumber: typeof page.pageNumber === "number" ? page.pageNumber : undefined,
      normalizedContent: normalizeReaderMatchText(page.content),
    };
  });
  const mappedPageIndexesByNumber = new Map<number, number>();
  mappedPages.forEach((page, index) => {
    if (typeof page.pageNumber === "number") {
      mappedPageIndexesByNumber.set(page.pageNumber, index);
    }
  });

  const orderedEvidenceItems = [...evidenceItems].sort((left, right) => {
    const leftOrder = readMetadataNumber(left, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = readMetadataNumber(right, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;

    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }

    return left.id.localeCompare(right.id, "zh-CN");
  });

  for (const item of orderedEvidenceItems) {
    const pageStart = readMetadataNumber(item, "pageStart");
    const pageEnd = readMetadataNumber(item, "pageEnd") ?? pageStart;
    if (typeof pageStart === "number" && typeof pageEnd === "number") {
      const start = Math.min(pageStart, pageEnd);
      const end = Math.max(pageStart, pageEnd);
      const matchedNodeIds = item.relatedNodeIds.filter((nodeId) => chapterNodesById.has(nodeId));
      const primaryNodeId = getEvidencePrimaryNodeId(item);
      const metadataSectionNodeId = readMetadataString(item, "sectionNodeId");
      const metadataAnchorNodeId = getEvidenceAnchorNodeId(item);
      const anchorNodeId =
        (metadataSectionNodeId && chapterNodesById.has(metadataSectionNodeId) ? metadataSectionNodeId : undefined) ??
        (metadataAnchorNodeId && chapterNodesById.has(metadataAnchorNodeId) ? metadataAnchorNodeId : undefined) ??
        (chapterNodesById.has(primaryNodeId) ? primaryNodeId : matchedNodeIds[0]);

      for (let pageNumber = start; pageNumber <= end; pageNumber += 1) {
        const pageIndex = mappedPageIndexesByNumber.get(pageNumber);
        if (typeof pageIndex !== "number") {
          continue;
        }

        const page = mappedPages[pageIndex];
        page.nodeIds = Array.from(new Set([...page.nodeIds, ...matchedNodeIds]));
        if (!page.anchorNodeId && anchorNodeId) {
          page.anchorNodeId = anchorNodeId;
        }
        if (!page.summary && anchorNodeId) {
          page.summary = chapterNodesById.get(anchorNodeId)?.summary;
        }
      }

      continue;
    }

    const fragments = buildEvidenceMatchFragments(item);
    if (fragments.length === 0) {
      continue;
    }

    let bestPageIndex = -1;
    let bestScore = 0;

    for (const [index, page] of mappedPages.entries()) {
      let score = 0;

      for (const fragment of fragments) {
        if (page.normalizedContent.includes(fragment)) {
          score += Math.min(fragment.length, 160);
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestPageIndex = index;
      }
    }

    if (bestPageIndex < 0 || bestScore === 0) {
      continue;
    }

    const page = mappedPages[bestPageIndex];
    const matchedNodeIds = item.relatedNodeIds.filter((nodeId) => chapterNodesById.has(nodeId));
    page.nodeIds = Array.from(new Set([...page.nodeIds, ...matchedNodeIds]));

    const primaryNodeId = getEvidencePrimaryNodeId(item);
    const anchorNodeId = chapterNodesById.has(primaryNodeId) ? primaryNodeId : matchedNodeIds[0];

    if (!page.anchorNodeId && anchorNodeId) {
      page.anchorNodeId = anchorNodeId;
    }

    const summaryNodeId = anchorNodeId ?? matchedNodeIds[0];
    if (!page.summary && summaryNodeId) {
      page.summary = chapterNodesById.get(summaryNodeId)?.summary;
    }
  }

  const matchedPageIndexes = mappedPages.reduce<number[]>((indexes, page, index) => {
    if (page.nodeIds.some((nodeId) => chapterNodeIds.has(nodeId))) {
      indexes.push(index);
    }
    return indexes;
  }, []);

  const visiblePages = matchedPageIndexes.length > 0
    ? mappedPages.slice(Math.min(...matchedPageIndexes), Math.max(...matchedPageIndexes) + 1)
    : mappedPages;

  return visiblePages.map(({ normalizedContent, ...page }, index) => ({
    ...page,
    order: index + 1,
  }));
}

export function ChapterReaderPanel({
  courseName,
  chapter,
  selectedNode,
  chapterNodes,
  highlightedNodeIds,
  evidenceItems,
  readerPages,
  blackboardNotes,
  teachingMode,
  onSelectNode,
  viewMode,
  onViewModeChange,
}: ChapterReaderPanelProps) {
  const chapterNodesById = useMemo(() => new Map(chapterNodes.map((node) => [node.id, node])), [chapterNodes]);
  const chapterNodeIds = useMemo(() => new Set(chapterNodes.map((node) => node.id)), [chapterNodes]);
  const orderedSectionEvidence = useMemo(() => (
    [...evidenceItems].sort((left, right) => {
      const leftOrder = readMetadataNumber(left, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;
      const rightOrder = readMetadataNumber(right, "chunkOrder") ?? Number.MAX_SAFE_INTEGER;

      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }

      return left.id.localeCompare(right.id, "zh-CN");
    })
  ), [evidenceItems]);
  const teachingCardEvidence = useMemo(() => (
    orderedSectionEvidence.filter((item) => readMetadataString(item, "teachingUnit") === "card")
  ), [orderedSectionEvidence]);
  const detailNodes = useMemo(() => {
    const seenNodeIds = new Set<string>();
    const nodes: KnowledgeGraphNode[] = [];

    const addNode = (nodeId: string | undefined) => {
      if (!nodeId || seenNodeIds.has(nodeId)) {
        return;
      }

      const node = chapterNodesById.get(nodeId);
      if (!node || node.type === "chapter" || node.type === "course") {
        return;
      }

      seenNodeIds.add(nodeId);
      nodes.push(node);
    };

    for (const item of orderedSectionEvidence) {
      addNode(getEvidencePrimaryNodeId(item));
    }

    addNode(selectedNode.id);

    return nodes;
  }, [chapterNodesById, orderedSectionEvidence, selectedNode.id]);
  const detailPageRange = useMemo(() => {
    const pageStarts = orderedSectionEvidence
      .map((item) => readMetadataNumber(item, "pageStart"))
      .filter((value): value is number => typeof value === "number");
    const pageEnds = orderedSectionEvidence
      .map((item) => readMetadataNumber(item, "pageEnd") ?? readMetadataNumber(item, "pageStart"))
      .filter((value): value is number => typeof value === "number");

    if (pageStarts.length === 0 || pageEnds.length === 0) {
      return "未标注";
    }

    const start = Math.min(...pageStarts);
    const end = Math.max(...pageEnds);
    return start === end ? `第 ${start} 页` : `第 ${start}-${end} 页`;
  }, [orderedSectionEvidence]);
  const relatedEvidence = evidenceItems.filter((item) => (
    item.relatedNodeIds.includes(selectedNode.id) || getEvidenceAnchorNodeId(item) === selectedNode.id
  ));
  const primaryEvidence = relatedEvidence.filter((item) => {
    const primaryNodeId = getEvidencePrimaryNodeId(item);
    const readerRoles = getEvidenceReaderRoles(item, chapterNodesById);
    return primaryNodeId === selectedNode.id && readerRoles.includes("body");
  });
  const caseEvidence = relatedEvidence.filter((item) => getEvidenceReaderRoles(item, chapterNodesById).includes("case"));
  const misconceptionEvidence = relatedEvidence.filter((item) => getEvidenceReaderRoles(item, chapterNodesById).includes("misconception"));
  const exampleNodes = uniqueNodes(
    caseEvidence.flatMap((item) =>
      item.relatedNodeIds
        .map((nodeId) => chapterNodesById.get(nodeId))
        .filter((node): node is KnowledgeGraphNode => Boolean(node && node.type === "example")),
    ),
  );
  const misconceptionNodes = uniqueNodes(
    misconceptionEvidence.flatMap((item) =>
      item.relatedNodeIds
        .map((nodeId) => chapterNodesById.get(nodeId))
        .filter((node): node is KnowledgeGraphNode => Boolean(node && node.type === "misconception")),
    ),
  );
  const supportingEvidence = relatedEvidence.filter((item) => (
    getEvidenceReaderRoles(item, chapterNodesById).includes("supporting") && getEvidencePrimaryNodeId(item) !== selectedNode.id
  )).slice(0, 2);
  const chapterTextPages = useMemo(() => {
    if (readerPages.length > 0) {
      const pdfPages = buildPdfTextPages({
        readerPages,
        evidenceItems,
        chapterNodesById,
        chapterNodeIds,
      });

      if (pdfPages.length > 0) {
        return pdfPages;
      }
    }

    const pages = buildChapterTextPages({ evidenceItems, chapterNodesById });

    if (pages.length > 0) {
      return pages;
    }

    return [
      {
        id: `fallback-${selectedNode.id}`,
        title: selectedNode.label,
        markdown: buildReaderParagraphs(selectedNode, teachingMode, chapter.title).join("\n\n"),
        anchorNodeId: selectedNode.id,
        nodeIds: [selectedNode.id],
        summary: selectedNode.summary,
        sources: [],
        order: 1,
      },
    ];
  }, [chapter.title, chapterNodeIds, chapterNodesById, evidenceItems, readerPages, selectedNode, teachingMode]);
  const matchedPageIndex = useMemo(
    () => chapterTextPages.findIndex((page) => page.nodeIds.includes(selectedNode.id)),
    [chapterTextPages, selectedNode.id],
  );
  const [currentPageIndex, setCurrentPageIndex] = useState(matchedPageIndex >= 0 ? matchedPageIndex : 0);
  const [pageDirection, setPageDirection] = useState<1 | -1>(1);

  useEffect(() => {
    if (matchedPageIndex < 0 || matchedPageIndex === currentPageIndex) {
      return;
    }

    const currentPage = chapterTextPages[currentPageIndex];
    if (currentPage?.nodeIds.includes(selectedNode.id)) {
      return;
    }

    setPageDirection(matchedPageIndex > currentPageIndex ? 1 : -1);
    setCurrentPageIndex(matchedPageIndex);
  }, [chapterTextPages, currentPageIndex, matchedPageIndex, selectedNode.id]);

  useEffect(() => {
    if (currentPageIndex < chapterTextPages.length) {
      return;
    }

    setCurrentPageIndex(Math.max(chapterTextPages.length - 1, 0));
  }, [chapterTextPages.length, currentPageIndex]);

  const currentTextPage = chapterTextPages[currentPageIndex] ?? chapterTextPages[0];
  const isPdfPageMode = Boolean(currentTextPage?.pageNumber);
  const fallbackParagraphs = buildReaderParagraphs(selectedNode, teachingMode, chapter.title);
  const fallbackMarkdown = fallbackParagraphs.join("\n\n");
  const guideParagraphs = currentTextPage
    ? [
        currentTextPage.summary ?? selectedNode.summary,
        isPdfPageMode
          ? `当前教材正文已按 PDF 原始页码切分，共 ${chapterTextPages.length} 页，现在阅读的是「${currentTextPage.title}」。`
          : `当前章节正文已整理为 ${chapterTextPages.length} 个可翻页的小节，现在阅读的是「${currentTextPage.title}」。`,
        TEACHING_MODE_COPY[teachingMode],
      ]
    : fallbackParagraphs;
  const primarySource = currentTextPage?.sources[0] ?? primaryEvidence[0]?.source ?? relatedEvidence[0]?.source;
  const effectiveSupportingEvidence = supportingEvidence.length > 0 ? supportingEvidence : primaryEvidence.slice(0, 2);

  const handleTurnPage = (direction: 1 | -1) => {
    const nextIndex = currentPageIndex + direction;

    if (nextIndex < 0 || nextIndex >= chapterTextPages.length) {
      return;
    }

    const nextPage = chapterTextPages[nextIndex];
    setPageDirection(direction);
    setCurrentPageIndex(nextIndex);

    if (nextPage?.anchorNodeId) {
      onSelectNode(nextPage.anchorNodeId);
    }
  };

  return (
    <PanelShell
      title={`第 ${chapter.order} 章 · ${chapter.title}`}
      eyebrow="Textbook chapter"
      hideHeader
      className="overflow-hidden p-0 border-0 shadow-sm"
    >
      <div className="flex border-b border-slate-100 bg-white px-6 py-4 justify-between items-center">
        <div className="text-sm font-medium text-slate-500 uppercase tracking-widest">
          {courseName} / 第 {chapter.order} 章
        </div>
        <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => onViewModeChange("textbook")}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-medium transition ${
              viewMode === "textbook"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <BookType className="size-4" />
            课本原文
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange("detail")}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-medium transition ${
              viewMode === "detail"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <LayoutTemplate className="size-4" />
            教学拆解
          </button>
        </div>
      </div>

      {viewMode === "detail" ? (
        <div className="border-b border-slate-100 bg-white px-8 py-10">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-3xl space-y-4">
              <p className="text-sm font-medium tracking-[0.2em] text-slate-500 uppercase">{courseName}</p>
              <h2 className="text-3xl font-bold tracking-tight text-slate-900">{selectedNode.label}</h2>
              <p className="max-w-2xl text-[16px] leading-8 text-slate-600">{selectedNode.summary}</p>
            </div>

            <div className="max-w-sm rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <Sparkles className="size-4 text-sky-600" />
                阅读提示
              </div>
              <p className="mt-2 text-sm leading-7 text-slate-600">{TEACHING_MODE_COPY[teachingMode]}</p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-2">
            {detailNodes.map((node) => (
              <button
                key={node.id}
                type="button"
                onClick={() => onSelectNode(node.id)}
                className={[
                  "rounded-full border px-4 py-2 text-sm transition font-medium",
                  selectedNode.id === node.id
                    ? "border-slate-800 bg-slate-800 text-white"
                    : highlightedNodeIds.includes(node.id)
                      ? "border-slate-200 bg-slate-100 text-slate-800"
                      : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-900",
                ].join(" ")}
              >
                {node.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {viewMode === "textbook" ? (
        <div className="mx-auto max-w-3xl px-8 py-12">
          <article className="space-y-12 text-slate-800">
            <section className="space-y-5">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                <BookOpenText className="size-4 text-slate-500" />
                章节导读
              </h3>
              {guideParagraphs.map((paragraph) => (
                <p key={paragraph} className="text-lg leading-8 text-slate-700">
                  {paragraph}
                </p>
              ))}
              {primarySource ? <p className="text-sm text-slate-500">原文来源：{primarySource}</p> : null}
            </section>

            <section className="space-y-5">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                <Lightbulb className="size-4 text-slate-500" />
                正文展开
              </h3>
              <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-col gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-5 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-[0.24em] text-slate-500">
                      第 {currentPageIndex + 1} / {chapterTextPages.length} 页
                    </p>
                    <p className="mt-2 text-lg font-semibold text-slate-900">{currentTextPage?.title ?? "正文"}</p>
                    <p className="mt-1 text-sm leading-6 text-slate-500">
                      {isPdfPageMode
                        ? "按 PDF 原始页码逐页阅读正文，翻页时会保留课本式切换动画。"
                        : "按章 / 节逐页阅读正文，翻页时会保留课本式切换动画。"}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-start md:self-auto">
                    <button
                      type="button"
                      onClick={() => handleTurnPage(-1)}
                      disabled={currentPageIndex === 0}
                      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft className="size-4" />
                      上一页
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTurnPage(1)}
                      disabled={currentPageIndex >= chapterTextPages.length - 1}
                      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      下一页
                      <ChevronRight className="size-4" />
                    </button>
                  </div>
                </div>

                <div className="relative min-h-[320px] px-6 py-8 md:px-8" style={{ perspective: 1400 }}>
                  <AnimatePresence initial={false} mode="wait" custom={pageDirection}>
                    <motion.div
                      key={currentTextPage?.id ?? "empty-page"}
                      custom={pageDirection}
                      initial={{
                        opacity: 0,
                        x: pageDirection > 0 ? 120 : -120,
                        rotateY: pageDirection > 0 ? -18 : 18,
                        scale: 0.98,
                        filter: "blur(2px)",
                      }}
                      animate={{
                        opacity: 1,
                        x: 0,
                        rotateY: 0,
                        scale: 1,
                        filter: "blur(0px)",
                      }}
                      exit={{
                        opacity: 0,
                        x: pageDirection > 0 ? -120 : 120,
                        rotateY: pageDirection > 0 ? 18 : -18,
                        scale: 0.98,
                        filter: "blur(2px)",
                      }}
                      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                      style={{
                        transformOrigin: pageDirection > 0 ? "left center" : "right center",
                        backfaceVisibility: "hidden",
                      }}
                      className="reader-markdown"
                    >
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {currentTextPage?.markdown ?? fallbackMarkdown}
                      </ReactMarkdown>
                    </motion.div>
                  </AnimatePresence>
                </div>

                <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
                  <p>
                    {currentTextPage?.sources.length
                      ? `原文来源：${currentTextPage.sources.join(" · ")}`
                      : "当前页内容来自已整理的章节正文。"}
                  </p>
                  <p>当前聚焦节点：{selectedNode.label}</p>
                </div>
              </div>
            </section>

            {exampleNodes.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <NotebookPen className="size-4 text-slate-500" />
                  书中案例
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {exampleNodes.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                      <p className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Example</p>
                      <h4 className="mt-3 text-[17px] font-semibold text-slate-900">{item.label}</h4>
                      <p className="mt-3 text-[15px] leading-7 text-slate-600">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {misconceptionNodes.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <CircleAlert className="size-4 text-slate-500" />
                  常见误区
                </h3>
                <div className="space-y-4">
                  {misconceptionNodes.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-rose-100 bg-rose-50/50 p-6">
                      <h4 className="text-[17px] font-semibold text-slate-900">{item.label}</h4>
                      <p className="mt-2 text-[15px] leading-7 text-slate-700">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {effectiveSupportingEvidence.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <Quote className="size-4 text-slate-500" />
                  教材摘录与旁证
                </h3>
                <div className="space-y-4">
                  {effectiveSupportingEvidence.map((item) => (
                    <blockquote key={item.id} className="rounded-2xl border-l-4 border-l-slate-300 bg-slate-50 p-6">
                      <p className="text-[16px] italic leading-[1.8] text-slate-700">“{item.content ?? item.snippet}”</p>
                      <footer className="mt-4 flex items-center gap-2 text-[13px] font-medium text-slate-500">
                        <span className="h-px w-4 bg-slate-300"></span>
                        {item.source}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </div>
      ) : (
        <div className="mx-auto max-w-4xl px-8 py-12">
          <article className="space-y-10 text-slate-800">
            <section className="grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Teaching mode</p>
                <p className="mt-3 text-[15px] leading-7 text-slate-700">{TEACHING_MODE_COPY[teachingMode]}</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Cards</p>
                <p className="mt-3 text-[28px] font-semibold tracking-tight text-slate-900">{teachingCardEvidence.length}</p>
                <p className="mt-2 text-sm text-slate-600">当前 LLM 分段内的教学拆解卡片。</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Pages</p>
                <p className="mt-3 text-[22px] font-semibold tracking-tight text-slate-900">{detailPageRange}</p>
                <p className="mt-2 text-sm text-slate-600">和课本原文模式同步的 PDF 页码范围。</p>
              </div>
            </section>

            {teachingCardEvidence.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <LayoutTemplate className="size-4 text-slate-500" />
                  拆解卡片
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {teachingCardEvidence.map((item) => {
                    const pageRange = formatEvidencePageRange(item);
                    const teachingIntent = readMetadataString(item, "teachingIntent");
                    const classroomUse = readMetadataString(item, "classroomUse");
                    const commonConfusion = readMetadataString(item, "commonConfusion");
                    const tags = readMetadataStringArray(item, "tags");

                    return (
                      <article key={item.id} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs font-medium uppercase tracking-[0.2em] text-sky-700">{getCardTypeLabel(item)}</p>
                            <h4 className="mt-3 text-[17px] font-semibold text-slate-900">{item.title}</h4>
                          </div>
                          {pageRange ? (
                            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                              {pageRange}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-4 text-[15px] leading-7 text-slate-700">{item.content ?? item.snippet}</p>
                        {teachingIntent ? <p className="mt-4 text-sm leading-6 text-slate-600">讲授意图：{teachingIntent}</p> : null}
                        {classroomUse ? <p className="mt-2 text-sm leading-6 text-slate-600">课堂用法：{classroomUse}</p> : null}
                        {commonConfusion ? (
                          <p className="mt-2 text-sm leading-6 text-rose-700">易混点：{commonConfusion}</p>
                        ) : null}
                        {tags.length > 0 ? (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {tags.map((tag) => (
                              <span key={tag} className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600">
                                {tag}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <section className="space-y-5">
              <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                <Sparkles className="size-4 text-slate-500" />
                讲授主线
              </h3>
              <div className="grid gap-4">
                {guideParagraphs.map((paragraph, index) => (
                  <div key={`${index + 1}-${paragraph}`} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                    <p className="text-xs font-medium uppercase tracking-[0.2em] text-slate-500">Step 0{index + 1}</p>
                    <p className="mt-3 text-[16px] leading-8 text-slate-700">{paragraph}</p>
                  </div>
                ))}
              </div>
            </section>

            {blackboardNotes.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <LayoutTemplate className="size-4 text-slate-500" />
                  板书提要
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {blackboardNotes.map((note) => (
                    <div key={note} className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
                      <p className="text-[15px] leading-7 text-slate-700">{note}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {exampleNodes.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <NotebookPen className="size-4 text-slate-500" />
                  案例抓手
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {exampleNodes.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                      <p className="text-xs uppercase tracking-[0.2em] font-medium text-slate-500">Example</p>
                      <h4 className="mt-3 text-[17px] font-semibold text-slate-900">{item.label}</h4>
                      <p className="mt-3 text-[15px] leading-7 text-slate-600">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {misconceptionNodes.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <CircleAlert className="size-4 text-slate-500" />
                  易错点提醒
                </h3>
                <div className="space-y-4">
                  {misconceptionNodes.map((item) => (
                    <div key={item.id} className="rounded-2xl border border-rose-100 bg-rose-50/60 p-6">
                      <h4 className="text-[17px] font-semibold text-slate-900">{item.label}</h4>
                      <p className="mt-2 text-[15px] leading-7 text-slate-700">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {effectiveSupportingEvidence.length > 0 ? (
              <section className="space-y-5">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <Quote className="size-4 text-slate-500" />
                  可调用证据
                </h3>
                <div className="grid gap-4 md:grid-cols-2">
                  {effectiveSupportingEvidence.map((item) => (
                    <blockquote key={item.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-6 shadow-sm">
                      <p className="text-[15px] leading-7 text-slate-700">“{item.content ?? item.snippet}”</p>
                      <footer className="mt-4 flex items-center gap-2 text-[13px] font-medium text-slate-500">
                        <span className="h-px w-4 bg-slate-300"></span>
                        {item.source}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              </section>
            ) : null}
          </article>
        </div>
      )}
    </PanelShell>
  );
}
