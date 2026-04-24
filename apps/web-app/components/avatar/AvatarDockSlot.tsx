import { Mic, Video } from "lucide-react";

import { PanelShell } from "@/components/common/PanelShell";

export function AvatarDockSlot() {
  return (
    <PanelShell title="Avatar Dock" eyebrow="Phase 2 reserve">
      <div className="flex h-full min-h-[220px] flex-col justify-between rounded-2xl border border-dashed border-sky-200 bg-sky-50/70 p-4 text-sm text-slate-700">
        <p>
          数字人组件位已经预留，但当前不会侵入 MVP 主链路。后续可在这里挂载独立的
          <code className="mx-1 rounded bg-white px-1 py-0.5 text-sky-700 ring-1 ring-slate-200">AvatarStage</code>
          与控制器。
        </p>
        <div className="flex gap-3 text-sky-700">
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1">
            <Video className="size-4" />
            Video surface
          </span>
          <span className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1">
            <Mic className="size-4" />
            Speech I/O later
          </span>
        </div>
      </div>
    </PanelShell>
  );
}
