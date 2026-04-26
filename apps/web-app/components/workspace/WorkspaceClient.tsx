"use client";

import type { Route } from "next";
import { useEffect, useMemo, useState } from "react";

import { AvatarFloatingDock } from "@/components/avatar/AvatarFloatingDock";
import { BlackboardPanel } from "@/components/blackboard/BlackboardPanel";
import { CopilotPanel } from "@/components/copilot/CopilotPanel";
import { ContextEvidencePanel } from "@/components/evidence/ContextEvidencePanel";
import { ChapterReaderPanel, type ReaderViewMode } from "@/components/reader/ChapterReaderPanel";
import { FloatingEntryDock } from "@/components/workspace/FloatingEntryDock";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { WorkspaceToolBridge } from "@/components/workspace/WorkspaceToolBridge";
import { WorkspaceTopBar } from "@/components/workspace/WorkspaceTopBar";
import { createKnowledgeGraphNode } from "@/lib/api/teacher-api";
import type { AvatarVoiceInputRequest } from "@/types/avatar";
import type { KnowledgeGraphNodeCreateRequest, KnowledgeGraphNodeCreateResponse, KnowledgeSubgraphResponse } from "@/types/graph";
import type { CourseChapter, CourseDetail, CourseReaderPage, EvidenceRecord, TeachingMode, TeachingState } from "@/types/teaching";

interface WorkspaceClientProps {
  course: CourseDetail;
  chapters: CourseChapter[];
  subgraph: KnowledgeSubgraphResponse;
  teachingState: TeachingState;
  evidenceItems: EvidenceRecord[];
  readerPages: CourseReaderPage[];
  dataMode: "live" | "fallback";
  copilotMode: "runtime" | "demo";
}

function readEvidenceMetadataString(item: EvidenceRecord, key: string) {
  const value = item.metadata?.[key];
  return typeof value === "string" ? value : undefined;
}

function getSelectedTeachingSectionNodeId(evidenceItems: EvidenceRecord[], selectedNodeId: string | null) {
  if (!selectedNodeId) {
    return null;
  }

  const sectionEvidence = evidenceItems.find((item) => (
    readEvidenceMetadataString(item, "teachingUnit") === "section" && item.relatedNodeIds.includes(selectedNodeId)
  ));

  if (sectionEvidence) {
    return selectedNodeId;
  }

  const selectedNodeEvidence = evidenceItems.find((item) => item.relatedNodeIds.includes(selectedNodeId));
  return (
    selectedNodeEvidence ? readEvidenceMetadataString(selectedNodeEvidence, "sectionNodeId") : undefined
  ) ?? (
    selectedNodeEvidence ? readEvidenceMetadataString(selectedNodeEvidence, "anchorNodeId") : undefined
  ) ?? null;
}

function isEvidenceInTeachingSection(item: EvidenceRecord, sectionNodeId: string) {
  return (
    item.relatedNodeIds.includes(sectionNodeId) ||
    readEvidenceMetadataString(item, "sectionNodeId") === sectionNodeId ||
    readEvidenceMetadataString(item, "anchorNodeId") === sectionNodeId
  );
}

export function WorkspaceClient({
  course,
  chapters,
  subgraph,
  teachingState,
  evidenceItems,
  readerPages,
  dataMode,
  copilotMode,
}: WorkspaceClientProps) {
  const [currentSubgraph, setCurrentSubgraph] = useState(subgraph);
  const [isChatSidebarOpen, setIsChatSidebarOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    teachingState.currentNodeId ?? subgraph.rootNodeIds[0] ?? subgraph.nodes[0]?.id ?? null,
  );
  const [highlightedNodeIds, setHighlightedNodeIds] = useState<string[]>(subgraph.rootNodeIds);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState<string | null>(evidenceItems[0]?.id ?? null);
  const [teachingMode, setTeachingMode] = useState<TeachingMode>(teachingState.mode);
  const [blackboardNotes, setBlackboardNotes] = useState<string[]>(teachingState.blackboardSummary);
  const [readerViewMode, setReaderViewMode] = useState<ReaderViewMode>("textbook");
  const [graphLayout, setGraphLayout] = useState<"force" | "dagre" | "radial">("force");
  const [voiceInputRequest, setVoiceInputRequest] = useState<AvatarVoiceInputRequest | null>(null);

  useEffect(() => {
    setCurrentSubgraph(subgraph);
  }, [subgraph]);

  const graphHref = useMemo<Route>(() => {
    const params = new URLSearchParams();
    if (selectedNodeId) {
      params.set("nodeId", selectedNodeId);
    }
    if (highlightedNodeIds.length > 0) {
      params.set("highlight", highlightedNodeIds.join(","));
    }
    if (highlightedNodeIds.length > 1) {
      params.set("depth", "3");
    }
    if (graphLayout !== "force") {
      params.set("layout", graphLayout);
    }

    const query = params.toString();
    return (query ? `/graph?${query}` : "/graph") as Route;
  }, [graphLayout, highlightedNodeIds, selectedNodeId]);

  const selectedNode = useMemo(
    () => currentSubgraph.nodes.find((node) => node.id === selectedNodeId) ?? currentSubgraph.nodes[0],
    [currentSubgraph.nodes, selectedNodeId],
  );

  const activeChapterTitle = useMemo(() => {
    const chapterId = selectedNode?.chapterId ?? teachingState.chapterId;
    return chapters.find((chapter) => chapter.id === chapterId)?.title ?? chapterId;
  }, [chapters, selectedNode?.chapterId, teachingState.chapterId]);

  const activeChapter = useMemo(
    () =>
      chapters.find((chapter) => chapter.id === (selectedNode?.chapterId ?? teachingState.chapterId)) ??
      chapters[0] ?? { id: teachingState.chapterId, title: activeChapterTitle, order: 1 },
    [activeChapterTitle, chapters, selectedNode?.chapterId, teachingState.chapterId],
  );

  const chapterNodes = useMemo(
    () =>
      currentSubgraph.nodes.filter(
        (node) => node.chapterId === activeChapter.id || node.id === activeChapter.id,
      ),
    [activeChapter.id, currentSubgraph.nodes],
  );

  const currentTeachingSectionNodeId = useMemo(
    () => getSelectedTeachingSectionNodeId(evidenceItems, selectedNodeId),
    [evidenceItems, selectedNodeId],
  );

  const scopedEvidenceItems = useMemo(() => {
    if (readerViewMode !== "detail" || !currentTeachingSectionNodeId) {
      return evidenceItems;
    }

    const sectionEvidenceItems = evidenceItems.filter((item) => (
      isEvidenceInTeachingSection(item, currentTeachingSectionNodeId)
    ));

    return sectionEvidenceItems.length > 0 ? sectionEvidenceItems : evidenceItems;
  }, [currentTeachingSectionNodeId, evidenceItems, readerViewMode]);

  const orderedEvidenceItems = useMemo(() => {
    const nodeId = selectedNodeId ?? "";
    const evidenceId = selectedEvidenceId ?? "";

    return [...scopedEvidenceItems].sort((left, right) => {
      const leftScore = Number(left.id === evidenceId) * 10 + Number(left.relatedNodeIds.includes(nodeId));
      const rightScore = Number(right.id === evidenceId) * 10 + Number(right.relatedNodeIds.includes(nodeId));
      return rightScore - leftScore;
    });
  }, [scopedEvidenceItems, selectedEvidenceId, selectedNodeId]);

  const copilotEvidenceItems = useMemo(() => orderedEvidenceItems.slice(0, 4), [orderedEvidenceItems]);

  const effectiveTeachingState = useMemo<TeachingState>(
    () => ({
      ...teachingState,
      currentNodeId: selectedNodeId ?? teachingState.currentNodeId,
      mode: teachingMode,
      blackboardSummary: blackboardNotes,
    }),
    [blackboardNotes, selectedNodeId, teachingMode, teachingState],
  );

  const handleFocusNodeIds = (nodeIds: string[]) => {
    setHighlightedNodeIds(nodeIds);
    setSelectedNodeId(nodeIds[0] ?? null);
  };

  const handleHighlightPath = (nodeIds: string[]) => {
    setHighlightedNodeIds(nodeIds);
    if (nodeIds[0]) {
      setSelectedNodeId(nodeIds[0]);
    }
  };

  const handleOpenEvidenceIds = (evidenceIds: string[]) => {
    setSelectedEvidenceId(evidenceIds[0] ?? null);
  };

  const handleAppendBlackboardNotes = (notes: string[]) => {
    setBlackboardNotes((current) => Array.from(new Set([...current, ...notes])));
  };

  const handleAddGraphNode = async (payload: KnowledgeGraphNodeCreateRequest): Promise<KnowledgeGraphNodeCreateResponse> => {
    const parentNodeId = payload.parentNodeId ?? selectedNode?.id;
    const response = await createKnowledgeGraphNode(course.id, {
      ...payload,
      parentNodeId,
    });
    setCurrentSubgraph(response.subgraph);
    setSelectedNodeId(response.node.id);
    setHighlightedNodeIds([parentNodeId, response.node.id].filter((nodeId): nodeId is string => Boolean(nodeId)));
    return response;
  };

  const openChatSidebar = () => {
    setIsChatSidebarOpen(true);
  };

  const handleAvatarVoiceInput = (text: string) => {
    setVoiceInputRequest({
      id: crypto.randomUUID(),
      text,
      source: "avatar-voice",
      createdAt: Date.now(),
    });
    setIsChatSidebarOpen(true);
  };

  const handleVoiceInputHandled = (requestId: string) => {
    setVoiceInputRequest((current) => (current?.id === requestId ? null : current));
  };

  return (
    <>
      {copilotMode === "runtime" ? (
        <WorkspaceToolBridge
          onSetTeachingMode={setTeachingMode}
          onFocusNodeIds={handleFocusNodeIds}
          onHighlightPath={handleHighlightPath}
          onOpenEvidenceIds={handleOpenEvidenceIds}
          onAppendBlackboardNotes={handleAppendBlackboardNotes}
          onSwitchGraphLayout={setGraphLayout}
          onAddGraphNode={handleAddGraphNode}
        />
      ) : null}

      <WorkspaceShell
        topBar={
          <WorkspaceTopBar
            courseName={course.name}
            chapterName={`第 ${chapters.find((chapter) => chapter.title === activeChapterTitle)?.order ?? 1} 章：${activeChapterTitle}`}
            teachingMode={teachingMode}
            graphHref={graphHref}
            onOpenChat={openChatSidebar}
          />
        }
        mainPanel={
          <ChapterReaderPanel
            courseName={course.name}
            chapter={activeChapter}
            selectedNode={selectedNode}
            chapterNodes={chapterNodes}
            highlightedNodeIds={highlightedNodeIds}
            evidenceItems={orderedEvidenceItems}
            readerPages={readerPages}
            blackboardNotes={blackboardNotes}
            teachingMode={teachingMode}
            onSelectNode={setSelectedNodeId}
            viewMode={readerViewMode}
            onViewModeChange={setReaderViewMode}
          />
        }
        supportPanel={readerViewMode === "detail" ? (
          <ContextEvidencePanel
            teachingState={effectiveTeachingState}
            evidenceItems={orderedEvidenceItems}
            selectedNodeId={selectedNodeId}
            selectedEvidenceId={selectedEvidenceId}
            onSelectEvidence={setSelectedEvidenceId}
            dataMode={dataMode}
          />
        ) : undefined}
        bottomPanel={readerViewMode === "detail" ? <BlackboardPanel notes={blackboardNotes} /> : undefined}
        chatSidebar={
          <CopilotPanel
            suggestions={teachingState.suggestedQuestions}
            recentQuestions={teachingState.recentQuestions}
            courseName={course.name}
            chapterName={activeChapterTitle}
            activeNodeId={selectedNode?.id}
            activeNodeLabel={selectedNode?.label}
            activeNodeSummary={selectedNode?.summary}
            graphNodes={currentSubgraph.nodes}
            teachingMode={teachingMode}
            blackboardNotes={blackboardNotes}
            evidenceItems={copilotEvidenceItems}
            dataMode={dataMode}
            copilotMode={copilotMode}
            voiceInputRequest={voiceInputRequest}
            onVoiceInputHandled={handleVoiceInputHandled}
            onSetTeachingMode={setTeachingMode}
            onFocusNodeIds={handleFocusNodeIds}
            onOpenEvidenceIds={handleOpenEvidenceIds}
            onAppendBlackboardNotes={handleAppendBlackboardNotes}
            onAddGraphNode={handleAddGraphNode}
          />
        }
        isChatSidebarOpen={isChatSidebarOpen}
        onCloseChatSidebar={() => setIsChatSidebarOpen(false)}
        floatingDock={
          <>
            <FloatingEntryDock graphHref={graphHref} onOpenChat={openChatSidebar} />
            <AvatarFloatingDock onCommitUserInput={handleAvatarVoiceInput} />
          </>
        }
      />
    </>
  );
}
