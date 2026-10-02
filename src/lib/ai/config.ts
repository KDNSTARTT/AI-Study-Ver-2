// AI Gateway configuration. Env vars are validated at call time (not import
// time) so builds and test runs never require real AI credentials to exist.

export interface AIConfig {
  /** OpenAI-compatible root, e.g. "https://host/v1"; the gateway appends "/chat/completions". */
  baseUrl: string;
  apiKey: string;
  model: string;
  modelFast: string;
}

export function getAIConfig(): AIConfig {
  const baseUrl = (process.env.AI_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.AI_API_KEY ?? "").trim();
  const model = (process.env.AI_MODEL ?? "").trim();
  const modelFast = (process.env.AI_MODEL_FAST ?? "").trim();

  const missing: string[] = [];
  if (!baseUrl) missing.push("AI_BASE_URL");
  if (!apiKey) missing.push("AI_API_KEY");
  if (!model) missing.push("AI_MODEL");
  if (!modelFast) missing.push("AI_MODEL_FAST");
  if (missing.length > 0) {
    throw new Error(`AI gateway is not configured, missing env vars: ${missing.join(", ")}`);
  }

  return { baseUrl, apiKey, model, modelFast };
}
