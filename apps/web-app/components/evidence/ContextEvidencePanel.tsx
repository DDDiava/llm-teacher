"use client";

import { FileSearch, Pin, TimerReset } from "lucide-react";

import { PanelShell } from "@/components/common/PanelShell";
import type { EvidenceRecord, TeachingState } from "@/types/teaching";

interface ContextEvidencePanelProps {
  teachingState: TeachingState;
  evidenceItems: EvidenceRecord[];
  selectedNodeId: string | null;
  selectedEvidenceId: string | null;
  onSelectEvidence: (evidenceId: string) => void;
  dataMode: "live" | "fallback";
}

export function ContextEvidencePanel({
  teachingState,
  evidenceItems,
  selectedNodeId,
  selectedEvidenceId,
  onSelectEvidence,
  dataMode,
}: ContextEvidencePanelProps) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] lg:items-start">
      <PanelShell title="课堂状态" eyebrow="Teaching context" className="lg:sticky lg:top-6">
        <div className="grid gap-3 text-sm text-slate-700">
          <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3">
            <span className="text-slate-500">当前模式</span>
            <span className="rounded-full bg-sky-50 px-3 py-1 text-sky-700">{teachingState.mode}</span>
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3">
            <span className="text-slate-500">当前知识点</span>
            <span>{teachingState.currentNodeId}</span>
          </div>
          <div className="rounded-2xl bg-slate-50 p-3">
            <p className="text-slate-500">最近问题</p>
            <ul className="mt-2 space-y-2">
              {teachingState.recentQuestions.map((question) => (
                <li key={question} className="flex gap-2">
                  <TimerReset className="mt-0.5 size-4 text-sky-600" />
                  <span>{question}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3">
            <span className="text-slate-500">数据模式</span>
            <span className="rounded-full bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200">
              {dataMode === "live" ? "Teacher API live" : "Fallback fixtures"}
            </span>
          </div>
        </div>
      </PanelShell>

      <PanelShell title="证据卡片" eyebrow="Evidence">
        <div className="space-y-3">
          {evidenceItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectEvidence(item.id)}
              className={`block w-full rounded-2xl border bg-white p-4 text-left transition ${
                selectedEvidenceId === item.id
                  ? "border-sky-300 shadow-[0_0_0_1px_rgba(56,189,248,0.32)]"
                  : item.relatedNodeIds.includes(selectedNodeId ?? "")
                    ? "border-emerald-200 bg-emerald-50"
                    : "border-slate-200 hover:border-sky-200"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-medium text-slate-900">{item.title}</h3>
                  <p className="mt-1 text-xs uppercase tracking-[0.2em] text-sky-700/75">{item.type}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{item.id}</span>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-700">{item.snippet}</p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1">
                  <Pin className="size-3.5" />
                  {item.source}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1">
                  <FileSearch className="size-3.5" />
                  {item.relatedNodeIds.join(", ")}
                </span>
              </div>
            </button>
          ))}
        </div>
      </PanelShell>
    </div>
  );
}
