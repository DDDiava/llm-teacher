import { GraduationCap } from "lucide-react";

import { PanelShell } from "@/components/common/PanelShell";

interface BlackboardPanelProps {
  notes: string[];
}

export function BlackboardPanel({ notes }: BlackboardPanelProps) {
  return (
    <PanelShell title="课堂黑板" eyebrow="Key takeaways">
      <div className="grid gap-3 md:grid-cols-2">
        {notes.map((note) => (
          <div
            key={note}
            className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-slate-700"
          >
            <span className="mt-0.5 rounded-full bg-emerald-100 p-2 text-emerald-700">
              <GraduationCap className="size-4" />
            </span>
            <p className="leading-6">{note}</p>
          </div>
        ))}
      </div>
    </PanelShell>
  );
}
