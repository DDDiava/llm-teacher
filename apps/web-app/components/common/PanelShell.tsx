import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface PanelShellProps {
  title: string;
  eyebrow?: string;
  className?: string;
  hideHeader?: boolean;
  children: ReactNode;
}

export function PanelShell({ title, eyebrow, className, hideHeader, children }: PanelShellProps) {
  return (
    <section
      className={cn(
        "rounded-[28px] border border-slate-200 bg-white/92 p-5 shadow-[0_18px_50px_rgba(15,23,42,0.08)] backdrop-blur",
        className,
      )}
    >
      {!hideHeader && (
        <div className="mb-4 space-y-1">
          {eyebrow ? <p className="text-xs uppercase tracking-[0.28em] text-cyan-700/75">{eyebrow}</p> : null}
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        </div>
      )}
      {children}
    </section>
  );
}
