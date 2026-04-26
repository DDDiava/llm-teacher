"use client";

import { ArrowRight, Network, Route, Info } from "lucide-react";
import dynamic from "next/dynamic";
import { PanelShell } from "@/components/common/PanelShell";
import type { KnowledgeSubgraphResponse } from "@/types/graph";

// Dynamically import the 3D Force Graph to avoid SSR issues
const ForceGraph3DAdapter = dynamic(
  () => import("@/components/graph/ForceGraph3DAdapter"),
  { ssr: false, loading: () => <div className="flex w-full h-[520px] items-center justify-center text-slate-400 bg-slate-50/50 rounded-2xl border border-slate-200">Loading 3D Interactive Graph...</div> }
);

interface KnowledgeGraphPanelProps {
  subgraph: KnowledgeSubgraphResponse;
  graphLayout: "force" | "dagre" | "radial";
  selectedNodeId: string | null;
  highlightedNodeIds: string[];
  onSelectNode: (nodeId: string) => void;
  onChangeLayout: (layout: "force" | "dagre" | "radial") => void;
}

const nodeTypeLegend = [
  { key: "chapter", label: "Chapter", dotClassName: "bg-cyan-500" },
  { key: "knowledge", label: "Knowledge", dotClassName: "bg-emerald-500" },
  { key: "example", label: "Example", dotClassName: "bg-amber-500" },
  { key: "exercise", label: "Exercise", dotClassName: "bg-rose-500" },
  { key: "misconception", label: "Misconception", dotClassName: "bg-red-400" },
  { key: "objective", label: "Objective", dotClassName: "bg-violet-500" },
] as const;

export function KnowledgeGraphPanel({
  subgraph,
  graphLayout,
  selectedNodeId,
  highlightedNodeIds,
  onSelectNode,
  onChangeLayout,
}: KnowledgeGraphPanelProps) {
  const selectedNode = subgraph.nodes.find((node) => node.id === selectedNodeId) ?? subgraph.nodes[0];

  return (
    <PanelShell title="知识图谱主画布" eyebrow="Interactive 3D Graph" className="h-full min-h-[600px] flex flex-col">
      <div className="flex h-full flex-col gap-4">
        {/* Controls Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 shadow-sm relative z-20">
          <div className="flex items-center gap-3">
            <p className="font-medium text-slate-900 flex items-center gap-1.5"><Network className="w-4 h-4 text-sky-500" /> 图谱布局</p>
            <div className="flex items-center gap-4 text-xs font-medium ml-4 border-l border-slate-200 pl-4">
              {nodeTypeLegend.map((item) => (
                <div key={item.key} className="flex items-center gap-1.5 opacity-80">
                  <div className={`w-2.5 h-2.5 rounded-full shadow-sm ${item.dotClassName}`} />
                  <span className="text-slate-600">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            {(["force", "dagre", "radial"] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                onClick={() => onChangeLayout(layout)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  graphLayout === layout
                    ? "bg-sky-600 text-white shadow-md shadow-sky-200"
                    : "border border-slate-200 bg-white text-slate-700 hover:border-sky-200 hover:text-sky-700"
                }`}
              >
                {layout}
              </button>
            ))}
          </div>
        </div>

        {/* 3D Graph Canvas */}
        <div className="flex-1 w-full relative rounded-2xl border border-slate-200 shadow-inner overflow-hidden bg-slate-50 min-h-[500px]">
          {(!subgraph || subgraph.nodes.length === 0) ? (
            <div className="absolute inset-0 flex items-center justify-center text-slate-400">
              <p>暂无数据 / No graph data available.</p>
            </div>
          ) : (
            <ForceGraph3DAdapter
              subgraph={subgraph}
              layout={graphLayout}
              selectedNodeId={selectedNodeId || undefined}
              highlightedNodeIds={highlightedNodeIds}
              onSelectNode={onSelectNode}
            />
          )}

          {/* Floating Instructions */}
          <div className="absolute bottom-4 left-4 z-10 pointer-events-none">
            <div className="p-3 bg-white/80 backdrop-blur-md rounded-xl border border-slate-200 shadow-lg flex items-start gap-3 max-w-sm">
              <Info className="w-4 h-4 text-sky-500 mt-0.5 shrink-0" />
              <div className="text-xs text-slate-700 leading-relaxed">
                <p>鼠标左键拖拽旋转视角，滚轮缩放；拉近到一定距离后会显示全部节点文字，单击节点可将其锁定为<strong className="text-sky-600">讲解焦点</strong>。</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </PanelShell>
  );
}

