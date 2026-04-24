"use client";

import type { Route } from "next";
import Link from "next/link";
import { MessageCircleMore, Network } from "lucide-react";

interface FloatingEntryDockProps {
  graphHref: Route;
  onOpenChat: () => void;
}

export function FloatingEntryDock({ graphHref, onOpenChat }: FloatingEntryDockProps) {
  return (
    <div className="fixed bottom-6 left-6 z-30 flex flex-col gap-3">
      <button
        type="button"
        onClick={onOpenChat}
        className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 shadow-[0_10px_30px_rgba(15,23,42,0.12)] transition hover:-translate-y-0.5 hover:border-sky-200 hover:text-sky-700"
      >
        <MessageCircleMore className="size-4" />
        打开助教聊天
      </button>

      <Link
        href={graphHref}
        className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-sky-600 px-4 py-3 text-sm font-medium text-white shadow-[0_10px_30px_rgba(14,116,144,0.25)] transition hover:-translate-y-0.5 hover:bg-sky-500"
      >
        <Network className="size-4" />
        进入知识图谱
      </Link>
    </div>
  );
}
