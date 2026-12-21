/**
 * Minimal client for any OpenAI-compatible chat endpoint with tool calling.
 * Works with OpenAI and with a local Ollama server (http://localhost:11434/v1),
 * so study sessions can run without sending participants' code to a third party.
 */

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatResult {
  content: string | null;
  toolCalls: ToolCall[];
}

export interface LLMProvider {
  chat(messages: ChatMessage[], tools?: ToolDef[]): Promise<ChatResult>;
}

export class OpenAICompatibleProvider implements LLMProvider {
  constructor(private baseUrl: string, private model: string, private apiKey?: string) {}

  async chat(messages: ChatMessage[], tools?: ToolDef[]): Promise<ChatResult> {
    const body: Record<string, unknown> = { model: this.model, messages, temperature: 0.2 };
    if (tools && tools.length > 0) {
      body.tools = tools.map((t) => ({ type: 'function', function: t }));
    }
    const res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`LLM request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
    const json: any = await res.json();
    const msg = json.choices?.[0]?.message ?? {};
    return { content: msg.content ?? null, toolCalls: msg.tool_calls ?? [] };
  }
}

/** Ask for a JSON object and parse it leniently (models sometimes wrap JSON in code fences). */
export async function chatJSON<T>(provider: LLMProvider, messages: ChatMessage[]): Promise<T> {
  const { content } = await provider.chat(messages);
  const text = content ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`Expected JSON from model, got: ${text.slice(0, 200)}`);
  return JSON.parse(match[0]) as T;
}
