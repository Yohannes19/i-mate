import { HttpError } from "./http";

/** Talking to Google's Gemini API with function calling. Pure request/response code with no
 * Worker or database in it, so the same code serves the Worker AND the offline eval harness. */

/** One piece of a message. A model turn that wants data has `functionCall` parts; the answer to
 * it comes back as a user turn of `functionResponse` parts. `thoughtSignature` is opaque data
 * some Gemini models attach to a turn and require us to send back unchanged. */
export interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
  thoughtSignature?: string;
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

/** A tool the model may ask for. `parameters` is a JSON-schema-style object. */
export interface ToolDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export type ModelTurn =
  | { kind: "answer"; text: string; usage: Usage }
  | { kind: "calls"; content: GeminiContent; calls: { name: string; args: Record<string, unknown> }[]; usage: Usage };

interface GeminiResponse {
  candidates?: { content?: { role?: string; parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  error?: { message?: string };
}

export interface GenerateArgs {
  apiKey: string;
  model: string;
  system: string;
  contents: GeminiContent[];
  tools: ToolDeclaration[];
  /** False for the last round: the model may still SEE the tools (its history mentions them) but must answer in words. */
  allowTools?: boolean;
  fetchFn?: typeof fetch;
}

/** Ask Gemini for the next turn. Either it answers in words, or it asks for tools to be run. */
export async function generate({ apiKey, model, system, contents, tools, allowTools = true, fetchFn = fetch }: GenerateArgs): Promise<ModelTurn> {
  const response = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: "POST",
      // The key goes in a header, not the address: addresses end up in logs.
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        ...(tools.length > 0
          ? { tools: [{ functionDeclarations: tools }], toolConfig: { functionCallingConfig: { mode: allowTools ? "AUTO" : "NONE" } } }
          : {}),
        generationConfig: { maxOutputTokens: 1024, temperature: 0.2 },
      }),
    },
  );
  if (!response.ok) {
    // Keep Google's own explanation (it names a bad field, not the person's data) for the logs only.
    const body = (await response.json().catch(() => ({}))) as GeminiResponse;
    const detail = (body.error?.message ?? "").split(apiKey).join("<key>").slice(0, 200);
    throw Object.assign(new Error(`gemini ${response.status}`), { status: response.status, detail });
  }
  const data = (await response.json()) as GeminiResponse;
  if (data.promptFeedback?.blockReason) throw new HttpError(502, "The AI declined to answer that.");
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason === "SAFETY" || candidate?.finishReason === "RECITATION") {
    throw new HttpError(502, "The AI declined to answer that.");
  }
  const usage = {
    inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
  };
  const parts = candidate?.content?.parts ?? [];
  const calls = parts.flatMap((p) => (p.functionCall ? [{ name: p.functionCall.name, args: p.functionCall.args ?? {} }] : []));
  if (calls.length > 0) {
    // Hand the model's own turn back untouched: it must be sent again, signatures and all.
    return { kind: "calls", content: { role: "model", parts }, calls, usage };
  }
  return { kind: "answer", text: parts.map((p) => p.text ?? "").join("").trim(), usage };
}
