"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, LibraryBig, Map } from "lucide-react";

import { PanelShell } from "@/components/common/PanelShell";
import { KnowledgeGraphPanel } from "@/components/graph/KnowledgeGraphPanel";
import type { KnowledgeSubgraphResponse } from "@/types/graph";
import type { CourseChapter, CourseDetail, TeachingState } from "@/types/teaching";

type GraphLayout = "force" | "dagre" | "radial";

interface GraphExplorerClientProps {
  course: CourseDetail;
  chapters: CourseChapter[];
  subgraph: KnowledgeSubgraphResponse;
  teachingState: TeachingState;
  dataMode: "live" | "fallback";
  initialFocusNodeId?: string | null;
  initialGraphLayout?: GraphLayout;
  initialHighlightedNodeIds?: string[];
}

export function GraphExplorerClient({
  course,
  chapters,
  subgraph,
  teachingState,
  dataMode,
  initialFocusNodeId,
  initialGraphLayout = "force",
  initialHighlightedNodeIds = [],
}: GraphExplorerClientProps) {
  const availableNodeIds = useMemo(() => new Set(subgraph.nodes.map((node) => node.id)), [subgraph.nodes]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialFocusNodeId && availableNodeIds.has(initialFocusNodeId)
      ? initialFocusNodeId
      : teachingState.currentNodeId && availableNodeIds.has(teachingState.currentNodeId)
        ? teachingState.currentNodeId
        : subgraph.rootNodeIds.find((nodeId) => availableNodeIds.has(nodeId)) ?? subgraph.nodes[0]?.id ?? null,
  );
  const [graphLayout, setGraphLayout] = useState<GraphLayout>(initialGraphLayout);
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<string[]>(
    initialHighlightedNodeIds.filter((nodeId) => availableNodeIds.has(nodeId)).length > 0
      ? initialHighlightedNodeIds.filter((nodeId) => availableNodeIds.has(nodeId))
      : subgraph.rootNodeIds.filter((nodeId) => availableNodeIds.has(nodeId)),
  );

  const selectedNode = useMemo(
    () => subgraph.nodes.find((node) => node.id === selectedNodeId) ?? subgraph.nodes[0],
    [selectedNodeId, subgraph.nodes],
  );

  const activeChapterTitle = useMemo(() => {
    const chapterId = selectedNode?.chapterId ?? teachingState.chapterId;
    return chapters.find((chapter) => chapter.id === chapterId)?.title ?? chapterId;
  }, [chapters, selectedNode?.chapterId, teachingState.chapterId]);

  const handleSelectNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setHighlightedNodeIds([nodeId]);
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-[1600px] flex-col gap-6 px-4 py-4 lg:px-6 lg:py-6">
      <PanelShell title={`${course.name} · 知识图谱`} eyebrow="Graph explorer" className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p className="text-sm text-slate-600">当前章节：第 {chapters.find((chapter) => chapter.title === activeChapterTitle)?.order ?? 1} 章 · {activeChapterTitle}</p>
            <p className="text-sm text-slate-600">当前聚焦：{selectedNode?.label ?? "未选择节点"}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="inline-flex items-center gap-2 rounded-full border border-sky-100 bg-sky-50 px-3 py-1 text-sky-700">
              <Map className="size-4" />
              数据模式：{dataMode === "live" ? "Teacher API" : "Fallback fixtures"}
            </span>
            <Link href="/" className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2 text-slate-700 transition hover:border-sky-200 hover:text-sky-700">
              <ArrowLeft className="size-4" />
              返回章节正文
            </Link>
            <Link href="/courses" className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2 text-slate-700 transition hover:border-sky-200 hover:text-sky-700">
              <LibraryBig className="size-4" />
              切换课程
            </Link>
          </div>
        </div>
      </PanelShell>

      <section className="w-full">
        <KnowledgeGraphPanel
          subgraph={subgraph}
          graphLayout={graphLayout}
          selectedNodeId={selectedNodeId}
          highlightedNodeIds={highlightedNodeIds}
          onSelectNode={handleSelectNode}
          onChangeLayout={setGraphLayout}
        />

        {/* 证据面板暂不挂载，保留图谱页的主画布视野。 */}
      </section>

      {/* 黑板摘要仍在主工作台的教学拆解视图中承载。 */}
    </main>
  );
}
