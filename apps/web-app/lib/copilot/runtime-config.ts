import "server-only";

const PLACEHOLDER_PATTERNS = [/^your_/i, /^replace_with_/i, /^changeme$/i, /^placeholder$/i];

function isConfiguredValue(value?: string) {
  const normalized = value?.trim();

  if (!normalized) {
    return false;
  }

  return !PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function getCopilotRuntimeConfig() {
  const apiKey = process.env.LLM_API_KEY?.trim();
  const baseUrl = process.env.LLM_API_BASE_URL?.trim() || "https://api.openai.com/v1";
  const model = process.env.LLM_MODEL?.trim() || "gpt-4o-mini";
  const enabled = isConfiguredValue(apiKey);

  return {
    enabled,
    mode: enabled ? ("runtime" as const) : ("demo" as const),
    apiKey: enabled ? apiKey : undefined,
    baseUrl,
    model,
  };
}
