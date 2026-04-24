import {
  CopilotRuntime,
  OpenAIAdapter,
  copilotRuntimeNextJSAppRouterEndpoint,
} from "@copilotkit/runtime";
import { BuiltInAgent } from "@copilotkit/runtime/v2";
import { createOpenAI } from "@ai-sdk/openai";
import { NextRequest, NextResponse } from "next/server";

import { getCopilotRuntimeConfig } from "@/lib/copilot/runtime-config";

export async function POST(req: NextRequest) {
  const config = getCopilotRuntimeConfig();

  if (!config.enabled || !config.apiKey) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "COPILOT_RUNTIME_NOT_CONFIGURED",
          message: "LLM runtime is not configured. Set LLM_API_KEY to enable Copilot chat.",
        },
      },
      { status: 503 },
    );
  }

  const chatModel = createOpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseUrl,
    name: "siliconflow",
  }).chat(config.model);

  const runtime = new CopilotRuntime({
    agents: {
      default: new BuiltInAgent({
        model: chatModel,
      }),
    },
  });

  process.env.OPENAI_API_KEY = config.apiKey;
  process.env.OPENAI_BASE_URL = config.baseUrl;

  const serviceAdapter = new OpenAIAdapter({
    model: config.model,
  });

  const { handleRequest } = copilotRuntimeNextJSAppRouterEndpoint({
    runtime,
    serviceAdapter,
    endpoint: "/api/copilotkit",
  });

  return handleRequest(req);
}
