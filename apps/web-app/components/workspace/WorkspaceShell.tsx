import type { ReactNode } from "react";

import { X } from "lucide-react";

import { cn } from "@/lib/utils";

interface WorkspaceShellProps {
  topBar: ReactNode;
  mainPanel: ReactNode;
  supportPanel?: ReactNode;
  bottomPanel?: ReactNode;
  avatarSlot?: ReactNode;
  chatSidebar?: ReactNode;
  isChatSidebarOpen?: boolean;
  onCloseChatSidebar?: () => void;
  floatingDock?: ReactNode;
}

export function WorkspaceShell({
  topBar,
  mainPanel,
  supportPanel,
  bottomPanel,
  avatarSlot,
  chatSidebar,
  isChatSidebarOpen = false,
  onCloseChatSidebar,
  floatingDock,
}: WorkspaceShellProps) {
  const hasSupplementaryPanels = Boolean(supportPanel || bottomPanel || avatarSlot);
  const hasRightRailPanels = Boolean(supportPanel || avatarSlot);

  return (
    <>
      <main className="mx-auto flex min-h-screen max-w-[1024px] flex-col gap-6 px-4 py-4 lg:px-6 lg:py-6 pb-32">
        {topBar}
        <section className="w-full">
          {mainPanel}
        </section>

        {hasSupplementaryPanels ? (
          <section className="space-y-6">
            {bottomPanel ? <div>{bottomPanel}</div> : null}

            {hasRightRailPanels ? (
              <div className="mx-auto w-full max-w-[920px] space-y-6">
                {avatarSlot ? <div>{avatarSlot}</div> : null}
                {supportPanel ? <div>{supportPanel}</div> : null}
              </div>
            ) : null}
          </section>
        ) : null}
      </main>

      {floatingDock}

      <div
        className={cn(
          "fixed inset-0 z-40 transition",
          isChatSidebarOpen ? "pointer-events-auto bg-slate-900/24 opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <button type="button" aria-label="关闭聊天侧边栏" className="absolute inset-0" onClick={onCloseChatSidebar} />

        <aside
          className={cn(
            "absolute inset-y-0 right-0 flex w-full max-w-[460px] flex-col overflow-hidden border-l border-slate-200 bg-[#f8fafc] p-4 shadow-[0_24px_60px_rgba(15,23,42,0.18)] transition-transform duration-300",
            isChatSidebarOpen ? "translate-x-0" : "translate-x-full",
          )}
        >
          <div className="mb-4 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-900">助教聊天侧边栏</p>
              <p className="mt-1 text-xs text-slate-500">聊天不再抢正文戏份，但随时一键召唤。</p>
            </div>
            <button
              type="button"
              onClick={onCloseChatSidebar}
              className="rounded-full border border-slate-200 p-2 text-slate-500 transition hover:border-sky-200 hover:text-sky-700"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-scroll pr-1 [scrollbar-gutter:stable]">
            {chatSidebar}
          </div>
        </aside>
      </div>
    </>
  );
}
