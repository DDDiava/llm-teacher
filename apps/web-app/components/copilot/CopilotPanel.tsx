"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { useCopilotAdditionalInstructions, useCopilotChatInternal, useCopilotReadable } from "@copilotkit/react-core";
import { AlertCircle, Bot, Check, Copy, Loader2, Network, PlusCircle, RefreshCcw, SendHorizonal, Sparkles } from "lucide-react";
import Link from "next/link";
import type { Route } from "next";

import { PanelShell } from "@/components/common/PanelShell";
import type { AvatarVoiceInputRequest } from "@/types/avatar";
import type { KnowledgeGraphNode, KnowledgeGraphNodeCreateRequest, KnowledgeGraphNodeCreateResponse, KnowledgeGraphNodeType } from "@/types/graph";
import type { EvidenceRecord, TeachingMode } from "@/types/teaching";

interface CopilotPanelProps {
  suggestions: string[];
  recentQuestions: string[];
  courseName: string;
  chapterName: string;
  activeNodeId?: string;
  activeNodeLabel?: string;
  activeNodeSummary?: string;
  graphNodes: KnowledgeGraphNode[];
  teachingMode: TeachingMode;
  blackboardNotes: string[];
  evidenceItems: EvidenceRecord[];
  dataMode: "live" | "fallback";
  copilotMode: "runtime" | "demo";
  voiceInputRequest?: AvatarVoiceInputRequest | null;
  onVoiceInputHandled?: (requestId: string) => void;
  onSetTeachingMode?: (mode: TeachingMode) => void;
  onFocusNodeIds?: (nodeIds: string[]) => void;
  onOpenEvidenceIds?: (evidenceIds: string[]) => void;
  onAppendBlackboardNotes?: (notes: string[]) => void;
  onAddGraphNode?: (payload: KnowledgeGraphNodeCreateRequest) => Promise<KnowledgeGraphNodeCreateResponse>;
}

interface LocalChatMessage {
  id: string;
  role: "assistant" | "user";
  content: string;
  actions?: DemoActionDescriptor[];
}

interface RuntimeToolCallDescriptor {
  id: string;
  name: string;
}

interface CitationTarget {
  nodeId: string;
  nodeLabel: string;
  nodeType: KnowledgeGraphNodeType;
  evidenceId: string;
  evidenceTitle: string;
}

interface QuickAction {
  label: string;
  prompt: string;
}

const RUNTIME_TOOL_LABELS: Record<string, string> = {
  setTeachingMode: "切换教学模式",
  focusKnowledgeSubgraph: "聚焦知识子图",
  highlightKnowledgePath: "高亮知识路径",
  openEvidenceCard: "打开证据卡",
  appendBlackboardNote: "补充黑板要点",
  switchGraphLayout: "切换图谱布局",
  addKnowledgeGraphNode: "新增图谱节点",
};

type DemoActionDescriptor =
  | { kind: "set-mode"; label: string; mode: TeachingMode }
  | { kind: "focus-node"; label: string; nodeIds: string[] }
  | { kind: "open-evidence"; label: string; evidenceIds: string[] }
  | { kind: "append-blackboard"; label: string; notes: string[] }
  | { kind: "add-node"; label: string; payload: KnowledgeGraphNodeCreateRequest };

const TEACHING_MODE_LABELS: Record<TeachingMode, string> = {
  explain: "概念讲解",
  example: "案例带入",
  probe: "追问检查",
  summary: "总结归纳",
};

const MESSAGE_SCROLL_CLASS_NAME = "flex h-[340px] flex-col gap-3 overflow-y-scroll pr-1 [scrollbar-gutter:stable]";

function normalizeMessageContent(content: unknown) {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }

        if (isRecord(item)) {
          if (typeof item.text === "string") {
            return item.text;
          }

          if (typeof item.content === "string") {
            return item.content;
          }
        }

        return JSON.stringify(item);
      })
      .join("\n");
  }

  if (content && typeof content === "object") {
    if (isRecord(content)) {
      if (typeof content.text === "string") {
        return content.text;
      }

      if (typeof content.content === "string") {
        return content.content;
      }
    }

    return JSON.stringify(content, null, 2);
  }

  return "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getRuntimeMessageId(message: unknown, fallbackIndex: number) {
  return isRecord(message) && typeof message.id === "string"
    ? message.id
    : `runtime-message-${fallbackIndex}`;
}

function getRuntimeMessageRole(message: unknown) {
  return isRecord(message) && typeof message.role === "string" ? message.role : "";
}

function getRuntimeMessageContent(message: unknown) {
  return isRecord(message) && "content" in message ? message.content : "";
}

function getRuntimeToolCallId(message: unknown) {
  return isRecord(message) && typeof message.toolCallId === "string" ? message.toolCallId : undefined;
}

function getRuntimeToolCalls(message: unknown): RuntimeToolCallDescriptor[] {
  if (!isRecord(message) || !Array.isArray(message.toolCalls)) {
    return [];
  }

  return message.toolCalls.flatMap((toolCall, index) => {
    if (!isRecord(toolCall)) {
      return [];
    }

    const toolCallId = typeof toolCall.id === "string" ? toolCall.id : `runtime-tool-call-${index}`;
    const toolFunction = isRecord(toolCall.function) ? toolCall.function : undefined;
    const toolName =
      typeof toolCall.name === "string"
        ? toolCall.name
        : toolFunction && typeof toolFunction.name === "string"
          ? toolFunction.name
          : "frontendTool";

    return [{ id: toolCallId, name: toolName }];
  });
}

function graphNodeHref(nodeId: string) {
  const params = new URLSearchParams({
    nodeId,
    highlight: nodeId,
    depth: "3",
  });
  return `/graph?${params.toString()}`;
}

function buildCitationTargets(evidenceItems: EvidenceRecord[], graphNodes: KnowledgeGraphNode[]) {
  const nodesById = new Map(graphNodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const targets: CitationTarget[] = [];

  for (const evidence of evidenceItems) {
    for (const nodeId of evidence.relatedNodeIds) {
      const node = nodesById.get(nodeId);
      if (!node || node.type === "course" || node.type === "chapter" || seen.has(node.id)) {
        continue;
      }

      targets.push({
        nodeId: node.id,
        nodeLabel: node.label,
        nodeType: node.type,
        evidenceId: evidence.id,
        evidenceTitle: evidence.title,
      });
      seen.add(node.id);

      if (targets.length >= 6) {
        return targets;
      }
    }
  }

  return targets;
}

function buildDemoReply({
  prompt,
  courseName,
  chapterName,
  activeNodeId,
  activeNodeLabel,
  activeNodeSummary,
  teachingMode,
  blackboardNotes,
  evidenceItems,
  recentQuestions,
}: {
  prompt: string;
  courseName: string;
  chapterName: string;
  activeNodeId?: string;
  activeNodeLabel?: string;
  activeNodeSummary?: string;
  teachingMode: TeachingMode;
  blackboardNotes: string[];
  evidenceItems: EvidenceRecord[];
  recentQuestions: string[];
}) {
  const normalizedPrompt = prompt.toLowerCase();
  const focusLabel = activeNodeLabel ?? chapterName;
  const topEvidence = evidenceItems.slice(0, 3);
  const recentNotes = blackboardNotes.slice(-3);
  const recentQuestionsPreview = recentQuestions.slice(0, 3);
  const generatedBlackboardNotes = activeNodeSummary
    ? [`${focusLabel}：${activeNodeSummary}`, `${focusLabel}：课堂例子 / 易错点`, `${focusLabel}：与前置知识的连接`]
    : [`${focusLabel}：核心概念`, `${focusLabel}：关键条件`, `${focusLabel}：常见误区`];
  const actions: DemoActionDescriptor[] = [];

  const sections = [
    "当前处于本地课堂助教模式（尚未配置真实 LLM key），我先基于工作台上下文给出可执行建议。",
    `当前焦点：${focusLabel}｜章节：${chapterName}｜教学模式：${TEACHING_MODE_LABELS[teachingMode]}。`,
  ];

  if (/新增|添加|加入.*节点|add.*node|graph node/.test(normalizedPrompt)) {
    const label = `${focusLabel}：补充说明`;
    sections.push(`我可以把“${label}”作为补充知识点挂到当前焦点下面。点击动作按钮后会写入当前知识图谱。`);
    actions.push({
      kind: "add-node",
      label: `添加节点：${label}`,
      payload: {
        label,
        summary: `由课堂助教根据当前对话补充：${focusLabel} 的讲解延伸。`,
        type: "knowledge",
        parentNodeId: activeNodeId,
        relationType: "related_knowledge",
        evidenceIds: topEvidence[0] ? [topEvidence[0].id] : [],
      },
    });
  } else if (/例|example|案例|举例/.test(normalizedPrompt)) {
    sections.push(
      `如果你现在要把 ${focusLabel} 讲得更落地，建议采用“定义 → 最小例子 → 与易混点对比 → 学生复述”四步节奏。`,
    );
    actions.push({ kind: "set-mode", label: "切到案例带入", mode: "example" });
  } else if (/总结|归纳|summary|梳理/.test(normalizedPrompt)) {
    sections.push(
      `可以把 ${focusLabel} 总结成“四件套”：核心定义、成立条件、常见误区、在本课程里的作用位置。这样更适合课堂收束。`,
    );
    actions.push({ kind: "set-mode", label: "切到总结归纳", mode: "summary" });
    actions.push({ kind: "append-blackboard", label: "写入黑板要点", notes: generatedBlackboardNotes });
  } else if (/提问|probe|追问|检查|理解/.test(normalizedPrompt)) {
    sections.push(
      `建议先抛 3 个检查题：它解决什么问题、和前置知识的关系是什么、如果条件改变会发生什么。这样最容易判断学生是否真正理解。`,
    );
    actions.push({ kind: "set-mode", label: "切到追问检查", mode: "probe" });
  } else if (/证据|材料|依据|reference|资料/.test(normalizedPrompt)) {
    sections.push(
      `如果你要找讲解依据，优先引用右侧证据卡里的教材或讲义片段，再补一个例题或课堂笔记，课堂说服力会更稳。`,
    );
  } else {
    sections.push(
      `我建议先围绕 ${focusLabel} 做一轮短讲：先讲“是什么”，再讲“为什么重要”，最后用一个例子或反例落地。这样最适合当前工作台节奏。`,
    );
    actions.push({ kind: "set-mode", label: "切到概念讲解", mode: "explain" });
  }

  if (activeNodeId) {
    actions.push({ kind: "focus-node", label: `聚焦 ${focusLabel}`, nodeIds: [activeNodeId] });
  }

  if (topEvidence[0]) {
    actions.push({ kind: "open-evidence", label: "查看相关证据", evidenceIds: [topEvidence[0].id] });
  }

  if (activeNodeSummary) {
    sections.push(`知识点摘要：${activeNodeSummary}`);
  }

  if (topEvidence.length > 0) {
    sections.push(
      ["建议优先查看的证据卡：", ...topEvidence.map((item) => `- ${item.title}（${item.type}）`)].join("\n"),
    );
  }

  if (recentNotes.length > 0) {
    sections.push(["可同步补到黑板的要点：", ...recentNotes.map((item) => `- ${item}`)].join("\n"));
  }

  if (recentQuestionsPreview.length > 0) {
    sections.push(
      ["学生近期关注的问题方向：", ...recentQuestionsPreview.map((item) => `- ${item}`)].join("\n"),
    );
  }

  sections.push(
    `当前课程《${courseName}》的聊天 UI 已经接通；只要把根目录 .env 里的 LLM_API_KEY 换成真实值，我下一步就能切回真实 Copilot runtime，并直接联动图谱、证据和黑板工具。`,
  );

  return {
    content: sections.join("\n\n"),
    actions: actions.slice(0, 3),
  };
}

function MessageBubble({ role, content }: { role: "assistant" | "user"; content: string }) {
  const isUser = role === "user";
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={[
          "max-w-[92%] rounded-2xl border px-4 py-3 text-[14px] leading-6 shadow-sm",
          isUser
            ? "border-slate-200/60 bg-slate-50 text-slate-800"
            : "border-slate-200/80 bg-white text-slate-800",
        ].join(" ")}
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-[10px] uppercase tracking-[0.2em] font-medium text-slate-400">{isUser ? "Teacher" : "Copilot"}</p>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-[10px] uppercase tracking-wider font-medium text-slate-500 transition hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700"
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="whitespace-pre-wrap">{content}</p>
      </div>
    </div>
  );
}

function CitationButtons({
  targets,
  onFocusNodeIds,
}: {
  targets: CitationTarget[];
  onFocusNodeIds?: (nodeIds: string[]) => void;
}) {
  if (targets.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2 pl-2">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">相关引用</p>
      <div className="flex flex-wrap gap-2">
        {targets.map((target) => (
          <Link
            key={`${target.evidenceId}-${target.nodeId}`}
            href={graphNodeHref(target.nodeId) as Route}
            onClick={() => onFocusNodeIds?.([target.nodeId])}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1.5 text-[11px] font-medium text-sky-800 shadow-sm transition hover:border-sky-300 hover:bg-sky-100"
            title={`${target.evidenceTitle} -> ${target.nodeLabel}`}
          >
            <Network className="size-3.5 shrink-0" />
            <span className="truncate">图谱：{target.nodeLabel}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function ToolActivityList({
  toolCalls,
  toolResultsByCallId,
}: {
  toolCalls: RuntimeToolCallDescriptor[];
  toolResultsByCallId: Map<string, string>;
}) {
  return (
    <div className="space-y-2 pl-2">
      {toolCalls.map((toolCall) => {
        const result = toolResultsByCallId.get(toolCall.id);
        const label = RUNTIME_TOOL_LABELS[toolCall.name] ?? toolCall.name;

        return (
          <div
            key={toolCall.id}
            className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm"
          >
            <div className="flex items-center gap-2 font-medium text-slate-900">
              {result ? (
                <Check className="size-4 text-emerald-500" />
              ) : (
                <Loader2 className="size-4 animate-spin text-sky-500" />
              )}
              <span>{label}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-500">
              {result ?? "正在同步工作台操作…"}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function QuickActionBar({
  actions,
  disabled,
  onSelect,
}: {
  actions: QuickAction[];
  disabled: boolean;
  onSelect: (value: string) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">Quick actions</p>
      <div className="flex flex-wrap gap-2">
        {actions.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onSelect(item.prompt)}
            disabled={disabled}
            className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[13px] font-medium tracking-[0.01em] text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function PromptPills({
  suggestions,
  disabled,
  onSelect,
}: {
  suggestions: string[];
  disabled: boolean;
  onSelect: (value: string) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-slate-400">Suggested prompts</p>
      <div className="flex flex-col gap-2">
        {suggestions.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => onSelect(item)}
            disabled={disabled}
            className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left text-[14px] leading-snug text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="size-4 shrink-0 text-slate-400" />
            <span className="line-clamp-2">{item}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ChatComposer({
  draft,
  disabled,
  isRunning,
  onChange,
  onSubmit,
  onStop,
}: {
  draft: string;
  disabled: boolean;
  isRunning: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
}) {
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <textarea
        value={draft}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="输入你的课堂问题，或者让 Copilot 切换模式、聚焦知识点、整理黑板要点..."
        disabled={disabled}
        className="min-h-24 w-full resize-none bg-transparent text-sm leading-6 text-slate-700 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed"
      />
      <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <p className="text-xs text-slate-500">Enter 发送，Shift + Enter 换行</p>
        <div className="flex items-center gap-2">
          {isRunning && onStop ? (
            <button
              type="button"
              onClick={onStop}
              className="rounded-full border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
            >
              停止生成
            </button>
          ) : null}
          <button
            type="button"
            onClick={onSubmit}
            disabled={disabled || !draft.trim()}
            className="inline-flex items-center gap-2 rounded-full bg-sky-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
          >
            {isRunning ? <Loader2 className="size-4 animate-spin" /> : <SendHorizonal className="size-4" />}
            发送
          </button>
        </div>
      </div>
    </div>
  );
}

function RuntimeConversation({
  suggestions,
  quickActions,
  citationTargets,
  voiceInputRequest,
  onVoiceInputHandled,
  onFocusNodeIds,
}: {
  suggestions: string[];
  quickActions: QuickAction[];
  citationTargets: CitationTarget[];
  voiceInputRequest?: AvatarVoiceInputRequest | null;
  onVoiceInputHandled?: (requestId: string) => void;
  onFocusNodeIds?: (nodeIds: string[]) => void;
}) {
  const { messages: rawMessages, sendMessage, reloadMessages, stopGeneration, reset, isLoading, isAvailable } = useCopilotChatInternal({
    suggestions: "manual",
  });
  const runtimeMessages = rawMessages ?? [];
  const [draft, setDraft] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const handledVoiceRequestIdRef = useRef<string | null>(null);

  const lastAssistantMessage = useMemo(
    () =>
      [...runtimeMessages]
        .reverse()
        .find((message) => getRuntimeMessageRole(message) === "assistant"),
    [runtimeMessages],
  );

  const toolResultsByCallId = useMemo(() => {
    const results = new Map<string, string>();

    for (const message of runtimeMessages) {
      const role = getRuntimeMessageRole(message);
      const toolCallId = getRuntimeToolCallId(message);

      if (role !== "tool" || !toolCallId) {
        continue;
      }

      results.set(toolCallId, normalizeMessageContent(getRuntimeMessageContent(message)));
    }

    return results;
  }, [runtimeMessages]);

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      scrollContainer.scrollTop = scrollContainer.scrollHeight;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isLoading, runtimeMessages]);

  const handleSend = useCallback(async (nextMessage?: string) => {
    const value = (nextMessage ?? draft).trim();

    if (!value || isLoading) {
      return;
    }

    setErrorMessage(null);
    setDraft("");

    try {
      await sendMessage({
        id: crypto.randomUUID(),
        role: "user",
        content: value,
      });
    } catch (error) {
      setDraft(value);
      setErrorMessage(error instanceof Error ? error.message : "Copilot runtime 暂时不可用，请稍后再试。");
    }
  }, [draft, isLoading, sendMessage]);

  useEffect(() => {
    if (!voiceInputRequest || isLoading || handledVoiceRequestIdRef.current === voiceInputRequest.id) {
      return;
    }

    const value = voiceInputRequest.text.trim();
    handledVoiceRequestIdRef.current = voiceInputRequest.id;

    if (!value) {
      onVoiceInputHandled?.(voiceInputRequest.id);
      return;
    }

    void handleSend(value).finally(() => {
      onVoiceInputHandled?.(voiceInputRequest.id);
    });
  }, [handleSend, isLoading, onVoiceInputHandled, voiceInputRequest]);

  return (
    <>
      <div className="flex-1 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs text-sky-800">
            {isAvailable ? "Runtime 已连接" : "正在连接 runtime"}
          </span>
          {runtimeMessages.length > 0 ? (
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 transition hover:border-sky-300 hover:text-sky-800"
            >
              <RefreshCcw className="size-3.5" />
              清空对话
            </button>
          ) : null}
          {lastAssistantMessage && !isLoading ? (
            <button
              type="button"
              onClick={() => reloadMessages(lastAssistantMessage.id)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 transition hover:border-sky-300 hover:text-sky-800"
            >
              <RefreshCcw className="size-3.5" />
              重试回答
            </button>
          ) : null}
        </div>

        {errorMessage ? (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p>{errorMessage}</p>
          </div>
        ) : null}

        <div ref={scrollContainerRef} className={MESSAGE_SCROLL_CLASS_NAME}>
          {runtimeMessages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700">
              <p className="font-medium text-slate-900">真实 Copilot 聊天已接入</p>
              <p className="mt-2">
                现在可以直接提问，或者让它调用前端工具来切换教学模式、聚焦图谱节点、打开证据卡、补充黑板要点。
              </p>
            </div>
          ) : null}

          {runtimeMessages.map((message, index) => {
            const messageRole = getRuntimeMessageRole(message);
            const toolCalls = getRuntimeToolCalls(message);
            const isToolMessage = messageRole === "tool";
            const isConversationMessage = messageRole === "assistant" || messageRole === "user";
            const textContent = normalizeMessageContent(getRuntimeMessageContent(message));
            const hasTextContent = textContent.trim().length > 0;

            if (isToolMessage || (!isConversationMessage && toolCalls.length === 0) || (!hasTextContent && toolCalls.length === 0)) {
              return null;
            }

            return (
              <div key={getRuntimeMessageId(message, index)} className="space-y-2">
                {hasTextContent ? (
                  <MessageBubble
                    role={messageRole === "user" ? "user" : "assistant"}
                    content={textContent}
                  />
                ) : null}
                {messageRole === "assistant" && hasTextContent ? (
                  <CitationButtons targets={citationTargets} onFocusNodeIds={onFocusNodeIds} />
                ) : null}
                {toolCalls.length > 0 ? (
                  <ToolActivityList toolCalls={toolCalls} toolResultsByCallId={toolResultsByCallId} />
                ) : null}
              </div>
            );
          })}

          {isLoading ? (
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="size-4 animate-spin" />
              Copilot 正在生成回答…
            </div>
          ) : null}
        </div>
      </div>

      <QuickActionBar actions={quickActions} disabled={isLoading} onSelect={(value) => void handleSend(value)} />
      <PromptPills suggestions={suggestions} disabled={isLoading} onSelect={(value) => void handleSend(value)} />
      <ChatComposer
        draft={draft}
        disabled={false}
        isRunning={isLoading}
        onChange={setDraft}
        onSubmit={() => void handleSend()}
        onStop={stopGeneration}
      />
    </>
  );
}

function DemoConversation({
  suggestions,
  quickActions,
  citationTargets,
  courseName,
  chapterName,
  activeNodeId,
  activeNodeLabel,
  activeNodeSummary,
  teachingMode,
  blackboardNotes,
  evidenceItems,
  recentQuestions,
  voiceInputRequest,
  onVoiceInputHandled,
  onSetTeachingMode,
  onFocusNodeIds,
  onOpenEvidenceIds,
  onAppendBlackboardNotes,
  onAddGraphNode,
}: Omit<CopilotPanelProps, "dataMode" | "copilotMode" | "graphNodes"> & {
  quickActions: QuickAction[];
  citationTargets: CitationTarget[];
}) {
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<LocalChatMessage[]>([]);
  const [lastAppliedActionLabel, setLastAppliedActionLabel] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const handledVoiceRequestIdRef = useRef<string | null>(null);

  useEffect(() => {
    const scrollContainer = scrollContainerRef.current;
    if (!scrollContainer) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      scrollContainer.scrollTop = scrollContainer.scrollHeight;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [messages]);

  const handleSend = useCallback((nextMessage?: string) => {
    const value = (nextMessage ?? draft).trim();

    if (!value) {
      return;
    }

    const userMessage: LocalChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: value,
    };

    const assistantMessage: LocalChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      ...buildDemoReply({
        prompt: value,
        courseName,
        chapterName,
        activeNodeId,
        activeNodeLabel,
        activeNodeSummary,
        teachingMode,
        blackboardNotes,
        evidenceItems,
        recentQuestions,
      }),
    };

    setMessages((current) => [...current, userMessage, assistantMessage]);
    setDraft("");
  }, [
    activeNodeId,
    activeNodeLabel,
    activeNodeSummary,
    blackboardNotes,
    chapterName,
    courseName,
    draft,
    evidenceItems,
    recentQuestions,
    teachingMode,
  ]);

  useEffect(() => {
    if (!voiceInputRequest || handledVoiceRequestIdRef.current === voiceInputRequest.id) {
      return;
    }

    const value = voiceInputRequest.text.trim();
    handledVoiceRequestIdRef.current = voiceInputRequest.id;

    if (value) {
      handleSend(value);
    }

    onVoiceInputHandled?.(voiceInputRequest.id);
  }, [handleSend, onVoiceInputHandled, voiceInputRequest]);

  const handleAction = (action: DemoActionDescriptor) => {
    switch (action.kind) {
      case "set-mode":
        onSetTeachingMode?.(action.mode);
        break;
      case "focus-node":
        onFocusNodeIds?.(action.nodeIds);
        break;
      case "open-evidence":
        onOpenEvidenceIds?.(action.evidenceIds);
        break;
      case "append-blackboard":
        onAppendBlackboardNotes?.(action.notes);
        break;
      case "add-node":
        void onAddGraphNode?.(action.payload).then((response) => {
          setLastAppliedActionLabel(`已添加节点：${response.node.label}`);
        });
        return;
      default:
        break;
    }

    setLastAppliedActionLabel(action.label);
  };

  return (
    <>
      <div className="flex-1 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-4 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700 shadow-sm">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-slate-400" />
          <div>
            <p className="font-medium text-slate-900">使用本地助教体验</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              因为缺失 `LLM_API_KEY`，目前运行在 fallback 模式。配置大模型 Key 后即可解锁完整对话流。
            </p>
          </div>
        </div>

        {lastAppliedActionLabel ? (
          <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-medium text-slate-600">
            工作台响应：{lastAppliedActionLabel}
          </div>
        ) : null}

        <div ref={scrollContainerRef} className={MESSAGE_SCROLL_CLASS_NAME}>
          {messages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-sm leading-6 text-slate-500 text-center">
              <p>本地助教已就绪，你可以点击下方建议卡片体验交互联动的效果。</p>
            </div>
          ) : null}

          {messages.map((message) => (
            <div key={message.id} className="space-y-2">
              <MessageBubble role={message.role} content={message.content} />
              {message.role === "assistant" ? (
                <CitationButtons targets={citationTargets} onFocusNodeIds={onFocusNodeIds} />
              ) : null}
              {message.role === "assistant" && message.actions?.length ? (
                <div className="flex flex-wrap gap-2 pl-2">
                  {message.actions.map((action) => (
                    <button
                      key={`${message.id}-${action.label}`}
                      type="button"
                      onClick={() => handleAction(action)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-medium tracking-[0.02em] text-slate-600 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
                    >
                      {action.kind === "add-node" ? <PlusCircle className="size-3.5" /> : null}
                      {action.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <QuickActionBar actions={quickActions} disabled={false} onSelect={handleSend} />
      <PromptPills suggestions={suggestions} disabled={false} onSelect={handleSend} />
      <ChatComposer draft={draft} disabled={false} isRunning={false} onChange={setDraft} onSubmit={() => handleSend()} />
    </>
  );
}

function RuntimeCopilotBindings({
  workspaceSnapshot,
  evidenceSnapshot,
  copilotInstructions,
}: {
  workspaceSnapshot: {
    courseName: string;
    chapterName: string;
    activeNodeId?: string;
    activeNodeLabel?: string;
    activeNodeSummary?: string;
    teachingMode: TeachingMode;
    dataMode: "live" | "fallback";
    blackboardNotes: string[];
    recentQuestions: string[];
  };
  evidenceSnapshot: Array<{
    id: string;
    title: string;
    type: EvidenceRecord["type"];
    snippet: string;
    relatedNodes: Array<{
      id: string;
      label: string;
      type: KnowledgeGraphNodeType;
    }>;
  }>;
  copilotInstructions: string;
}) {
  useCopilotReadable(
    {
      description: "Current teaching workspace snapshot",
      value: workspaceSnapshot,
    },
    [workspaceSnapshot],
  );

  useCopilotReadable(
    {
      description: "Visible evidence cards in the evidence panel",
      value: evidenceSnapshot,
    },
    [evidenceSnapshot],
  );

  useCopilotAdditionalInstructions(
    {
      instructions: copilotInstructions,
    },
    [copilotInstructions],
  );

  return null;
}

export function CopilotPanel({
  suggestions,
  recentQuestions,
  courseName,
  chapterName,
  activeNodeId,
  activeNodeLabel,
  activeNodeSummary,
  graphNodes,
  teachingMode,
  blackboardNotes,
  evidenceItems,
  dataMode,
  copilotMode,
  voiceInputRequest,
  onVoiceInputHandled,
  onSetTeachingMode,
  onFocusNodeIds,
  onOpenEvidenceIds,
  onAppendBlackboardNotes,
  onAddGraphNode,
}: CopilotPanelProps) {
  const workspaceSnapshot = useMemo(
    () => ({
      courseName,
      chapterName,
      activeNodeId,
      activeNodeLabel,
      activeNodeSummary,
      teachingMode,
      dataMode,
      blackboardNotes,
      recentQuestions,
    }),
    [activeNodeId, activeNodeLabel, activeNodeSummary, blackboardNotes, chapterName, courseName, dataMode, recentQuestions, teachingMode],
  );

  const graphNodesById = useMemo(() => new Map(graphNodes.map((node) => [node.id, node])), [graphNodes]);

  const evidenceSnapshot = useMemo(
    () => evidenceItems.slice(0, 4).map((item) => ({
      id: item.id,
      title: item.title,
      type: item.type,
      snippet: item.snippet,
      relatedNodes: item.relatedNodeIds
        .map((nodeId) => graphNodesById.get(nodeId))
        .filter((node): node is KnowledgeGraphNode => Boolean(node))
        .map((node) => ({ id: node.id, label: node.label, type: node.type })),
    })),
    [evidenceItems, graphNodesById],
  );

  const citationTargets = useMemo(
    () => buildCitationTargets(evidenceItems, graphNodes),
    [evidenceItems, graphNodes],
  );

  const copilotInstructions = useMemo(
    () =>
      [
        "You are the classroom copilot for an interactive teaching workbench.",
        "Always answer in Simplified Chinese unless the user explicitly requests another language.",
        "Ground your response in the current course, chapter, active graph node, visible evidence cards, and blackboard notes.",
        "For normal teaching or explanation questions, answer directly in text and do not call frontend tools unless the user explicitly asks to manipulate the workspace.",
        "If the user explicitly asks to switch teaching mode, focus graph nodes, highlight a path, open evidence cards, append blackboard notes, change graph layout, or add a supplemental graph node, use the available frontend tools.",
        "When adding a graph node, prefer parentNodeId = activeNodeId unless the user names another parent. Use visible evidence ids only when they directly support the new node.",
        "When referencing evidence, mention its title so the UI citation buttons remain meaningful.",
        "Whenever you use a frontend tool, include a short textual confirmation in the same answer and do not rely on a follow-up turn.",
        "Keep answers concise, teacher-facing, and operational.",
      ].join(" "),
    [],
  );

  const quickActions = useMemo<QuickAction[]>(() => {
    const focusLabel = activeNodeLabel ?? chapterName;

    return [
      {
        label: "讲解当前知识点",
        prompt: `请用课堂语言讲解 ${focusLabel}，并说明它在《${courseName}》中的作用。`,
      },
      {
        label: "给我一个例子",
        prompt: `围绕 ${focusLabel} 给我一个适合课堂讲解的例子，并指出常见误区。`,
      },
      {
        label: "设计 3 个追问",
        prompt: `请围绕 ${focusLabel} 设计 3 个由浅入深的课堂追问，用来检查学生理解。`,
      },
      {
        label: "整理黑板要点",
        prompt: `请根据当前知识点和右侧证据卡，整理一版可以直接写到黑板上的要点。`,
      },
    ];
  }, [activeNodeLabel, chapterName, courseName]);

  return (
    <>
      {copilotMode === "runtime" ? (
        <RuntimeCopilotBindings
          workspaceSnapshot={workspaceSnapshot}
          evidenceSnapshot={evidenceSnapshot}
          copilotInstructions={copilotInstructions}
        />
      ) : null}

      <PanelShell
        title="Copilot 助教区"
        eyebrow={copilotMode === "runtime" ? "Copilot runtime online" : "Copilot fallback mode"}
      >
        <div className="flex h-full min-h-[520px] flex-col gap-4">
          <div className="rounded-2xl border border-sky-200 bg-sky-50 shadow-sm p-4 text-sm text-slate-700">
            <div className="flex items-center gap-3">
              <span className="rounded-2xl bg-sky-100 p-2.5 text-sky-600">
                <Bot className="size-4" />
              </span>
              <div>
                <p className="font-semibold text-slate-900">
                  {copilotMode === "runtime" ? "真实 Copilot 聊天已接通" : "聊天 UI 已就绪，当前为本地 fallback"}
                </p>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  {copilotMode === "runtime"
                    ? "当前已接入 CopilotKit runtimeUrl 与 frontend tools，开始享受真实课堂助教交互。"
                    : "当前使用本地课堂助教 fallback；配置大模型 Key 后即可解锁完整对话流。"}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-[10px] uppercase font-medium tracking-[0.1em]">
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-slate-600 shadow-sm">
                    数据源：{dataMode === "live" ? "Teacher API" : "Fallback fixtures"}
                  </span>
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-slate-600 shadow-sm">
                    聊天模式：{copilotMode === "runtime" ? "LLM Runtime" : "Local Demo"}
                  </span>
                  <span className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1 text-slate-600 shadow-sm">
                    教学模式：{TEACHING_MODE_LABELS[teachingMode]}
                  </span>
                  {activeNodeLabel ? (
                    <span className="rounded-full border border-sky-300 bg-sky-100 px-2.5 py-1 text-sky-800 shadow-sm">
                      当前聚焦：{activeNodeLabel}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {copilotMode === "runtime" ? (
            <RuntimeConversation
              suggestions={suggestions}
              quickActions={quickActions}
              citationTargets={citationTargets}
              voiceInputRequest={voiceInputRequest}
              onVoiceInputHandled={onVoiceInputHandled}
              onFocusNodeIds={onFocusNodeIds}
            />
          ) : (
            <DemoConversation
              suggestions={suggestions}
              quickActions={quickActions}
              citationTargets={citationTargets}
              voiceInputRequest={voiceInputRequest}
              onVoiceInputHandled={onVoiceInputHandled}
              recentQuestions={recentQuestions}
              courseName={courseName}
              chapterName={chapterName}
              activeNodeId={activeNodeId}
              activeNodeLabel={activeNodeLabel}
              activeNodeSummary={activeNodeSummary}
              teachingMode={teachingMode}
              blackboardNotes={blackboardNotes}
              evidenceItems={evidenceItems}
              onSetTeachingMode={onSetTeachingMode}
              onFocusNodeIds={onFocusNodeIds}
              onOpenEvidenceIds={onOpenEvidenceIds}
              onAppendBlackboardNotes={onAppendBlackboardNotes}
              onAddGraphNode={onAddGraphNode}
            />
          )}
        </div>
      </PanelShell>
    </>
  );
}
