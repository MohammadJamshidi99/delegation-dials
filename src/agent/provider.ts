import * as http from 'http';
import * as https from 'https';

/**
 * Minimal client for any OpenAI-compatible chat endpoint with tool calling.
 * Works with OpenAI and with a local Ollama server (http://127.0.0.1:11434/v1),
 * so study sessions can run without sending participants' code to a third party.
 *
 * Requests use Node's http/https modules with a dedicated agent instead of the
 * global fetch, which editors may route through a system proxy. A proxy cannot
 * reach a model server on the developer's own machine, so requests would hang.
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

const httpAgent = new http.Agent({ keepAlive: true });
const httpsAgent = new https.Agent({ keepAlive: true });

export class OpenAICompatibleProvider implements LLMProvider {
  private cancelled = false;
  private abortCurrent: ((err: Error) => void) | null = null;

  /**
   * @param timeoutMs per request. Local models on CPU can be slow, so the default is generous.
   */
  constructor(
    private baseUrl: string,
    private model: string,
    private apiKey?: string,
    private timeoutMs = 300_000,
    /** Upper bound on the length of each reply; shorter replies are much faster on local hardware. */
    private maxTokens = 1200,
  ) {
    // On Windows, Node may resolve "localhost" to IPv6 (::1) while Ollama listens on 127.0.0.1 only.
    this.baseUrl = baseUrl.replace('://localhost', '://127.0.0.1').replace(/\/$/, '');
  }

  /** Stop the request in flight and refuse later ones (used by the Cancel button). Always takes effect immediately. */
  cancel(): void {
    this.cancelled = true;
    this.abortCurrent?.(new Error('Cancelled.'));
  }

  async chat(messages: ChatMessage[], tools?: ToolDef[]): Promise<ChatResult> {
    if (this.cancelled) throw new Error('Cancelled.');
    const body: Record<string, unknown> = { model: this.model, messages, max_tokens: this.maxTokens };
    // A low temperature makes small local models more consistent. Anthropic's
    // OpenAI-compatible endpoint rejects temperatures below 1 on recent models,
    // so it is only sent to other endpoints.
    if (!/anthropic\.com/i.test(this.baseUrl)) body.temperature = 0.2;
    if (tools && tools.length > 0) {
      body.tools = tools.map((t) => ({ type: 'function', function: t }));
    }
    const res = await this.post(`${this.baseUrl}/chat/completions`, JSON.stringify(body));

    if (res.status < 200 || res.status >= 300) {
      const text = res.text.slice(0, 300);
      if (res.status === 404 && text.includes('model')) {
        throw new Error(`Model "${this.model}" not found at ${this.baseUrl}. Run: ollama pull ${this.model}`);
      }
      throw new Error(`LLM request failed (${res.status}): ${text}`);
    }
    let json: any;
    try {
      json = JSON.parse(res.text);
    } catch {
      throw new Error(`The model server returned invalid JSON: ${res.text.slice(0, 200)}`);
    }
    const msg = json.choices?.[0]?.message ?? {};
    return { content: msg.content ?? null, toolCalls: msg.tool_calls ?? [] };
  }

  private post(url: string, payload: string): Promise<{ status: number; text: string }> {
    const u = new URL(url);
    const isHttps = u.protocol === 'https:';
    const lib = isHttps ? https : http;

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.abortCurrent = null;
        fn();
      };

      const req = lib.request(
        {
          protocol: u.protocol,
          hostname: u.hostname,
          port: u.port || (isHttps ? 443 : 80),
          path: u.pathname + u.search,
          method: 'POST',
          agent: isHttps ? httpsAgent : httpAgent,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => finish(() => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') })));
          res.on('error', (err) => finish(() => reject(err)));
        },
      );

      // Cancel and timeout settle the promise directly, so the caller is never
      // left waiting even if the underlying socket does not close.
      this.abortCurrent = (err) => finish(() => {
        req.destroy();
        reject(err);
      });
      const timer = setTimeout(() => {
        this.abortCurrent?.(
          new Error(`The model did not answer within ${Math.round(this.timeoutMs / 1000)} s. It may be too slow on this machine; try a smaller model or a hosted endpoint.`),
        );
      }, this.timeoutMs);

      req.on('error', (err: any) =>
        finish(() => {
          if (this.cancelled) return reject(new Error('Cancelled.'));
          const code = err?.code ?? '';
          reject(new Error(`Cannot reach the model server at ${this.baseUrl} (${code || err?.message}). Is Ollama running? Try: curl ${this.baseUrl}/models`));
        }),
      );
      req.end(payload);
    });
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
