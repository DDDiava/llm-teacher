"use client";

import type { ReactNode } from "react";

import { CopilotKit } from "@copilotkit/react-core";

const rawRuntimeUrl = process.env.NEXT_PUBLIC_COPILOTKIT_RUNTIME_URL ?? "/api/copilotkit";

function resolveCopilotRuntimeUrl(runtimeUrl: string): string {
  if (typeof window === "undefined") {
    return runtimeUrl;
  }

  try {
    const candidate = new URL(runtimeUrl, window.location.origin);
    const current = new URL(window.location.origin);
    const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1"]);
    const usesLoopbackAlias = loopbackHosts.has(candidate.hostname) && loopbackHosts.has(current.hostname);

    if (usesLoopbackAlias && candidate.protocol === current.protocol && candidate.port === current.port) {
      return `${candidate.pathname}${candidate.search}${candidate.hash}`;
    }
  } catch {
    return runtimeUrl;
  }

  return runtimeUrl;
}

interface AppProvidersProps {
  children: ReactNode;
  runtimeEnabled: boolean;
}

export function AppProviders({ children, runtimeEnabled }: AppProvidersProps) {
  if (!runtimeEnabled) {
    return <>{children}</>;
  }

  return <CopilotKit runtimeUrl={resolveCopilotRuntimeUrl(rawRuntimeUrl)}>{children}</CopilotKit>;
}
