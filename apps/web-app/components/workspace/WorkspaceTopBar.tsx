"use client";

import type { Route } from "next";
import Link from "next/link";
import { BookOpen, MessageCircleMore, Network, Sparkles } from "lucide-react";

import { PanelShell } from "@/components/common/PanelShell";

interface WorkspaceTopBarProps {
  courseName: string;
  chapterName: string;
  teachingMode: string;
  graphHref: Route;
  onOpenChat: () => void;
}

export function WorkspaceTopBar({ courseName, chapterName, teachingMode, graphHref, onOpenChat }: WorkspaceTopBarProps) {
  return (
    <PanelShell title={courseName} eyebrow="Teaching workspace" className="p-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <div className="rounded-2xl bg-sky-100 p-3 text-sky-700">
            <BookOpen className="size-5" />
          </div>
          <div>
            <p className="text-sm text-slate-700">{chapterName}</p>
            <p className="mt-1 text-xs uppercase tracking-[0.24em] text-slate-500">Mode · {teachingMode}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-100 bg-sky-50 px-3 py-1 text-sky-700">
            <Sparkles className="size-4" />
            阅读优先工作台
          </span>
          <button
            type="button"
            onClick={onOpenChat}
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-slate-700 transition hover:border-sky-200 hover:text-sky-700"
          >
            <MessageCircleMore className="size-4" />
            助教聊天
          </button>
          <Link
            href={graphHref}
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-slate-700 transition hover:border-sky-200 hover:text-sky-700"
          >
            <Network className="size-4" />
            知识图谱
          </Link>
          <Link
            href="/ingest"
            className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-3 py-1.5 text-slate-700 transition hover:border-sky-200 hover:text-sky-700"
          >
            <Sparkles className="size-4" />
            导入教材
          </Link>
          <Link href="/courses" className="rounded-full border border-slate-200 px-3 py-1.5 text-slate-700 transition hover:border-sky-200 hover:text-sky-700">
            切换课程
          </Link>
        </div>
      </div>
    </PanelShell>
  );
}
