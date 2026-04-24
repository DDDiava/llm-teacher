import type { Metadata } from "next";
import type { ReactNode } from "react";

import { getCopilotRuntimeConfig } from "@/lib/copilot/runtime-config";
import { AppProviders } from "@/providers/AppProviders";

import "./globals.css";

export const metadata: Metadata = {
  title: "LLM Teacher Workbench",
  description: "Frontend-first classroom teaching assistant workspace powered by CopilotKit and a knowledge graph.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const { enabled } = getCopilotRuntimeConfig();

  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>
        <AppProviders runtimeEnabled={enabled}>{children}</AppProviders>
      </body>
    </html>
  );
}
