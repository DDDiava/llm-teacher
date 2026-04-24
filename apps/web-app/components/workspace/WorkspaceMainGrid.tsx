import type { ReactNode } from "react";

interface WorkspaceMainGridProps {
  leftPanel: ReactNode;
  centerPanel: ReactNode;
  rightPanel: ReactNode;
}

export function WorkspaceMainGrid({ leftPanel, centerPanel, rightPanel }: WorkspaceMainGridProps) {
  return (
    <section className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)_360px]">
      <div className="min-h-[520px]">{leftPanel}</div>
      <div className="min-h-[520px]">{centerPanel}</div>
      <div className="min-h-[520px]">{rightPanel}</div>
    </section>
  );
}
