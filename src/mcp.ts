// A minimal MCP client: JSON-RPC 2.0 over stdio, one message per line, as `solidcraft-cli mcp` speaks it.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

export const PROTOCOL_VERSION = '2025-06-18';

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Message {
  jsonrpc: '2.0';
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface ToolResult {
  content?: { type: string; text?: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

/** A tool call the server answered with `isError: true`; the message is the server's own text. */
export class ToolError extends Error {}

export class McpClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closedWith: Error | null = null;
  private readonly output: Writable;

  constructor(input: Readable, output: Writable) {
    this.output = output;
    const lines = createInterface({ input, crlfDelay: Infinity });
    lines.on('line', (line) => this.receive(line));
    lines.on('close', () => this.fail(new Error('the MCP server closed its output')));
  }

  get closed(): boolean {
    return this.closedWith !== null;
  }

  /** Rejects every waiting request; later requests fail at once. */
  fail(error: Error): void {
    if (this.closedWith) return;
    this.closedWith = error;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
  }

  private send(message: Message): void {
    this.output.write(`${JSON.stringify(message)}\n`);
  }

  private receive(line: string): void {
    if (line.trim() === '') return;
    let msg: Message;
    try {
      msg = JSON.parse(line) as Message;
    } catch {
      return; // stdout carries only protocol messages; ignore anything else rather than fail every call
    }
    if (msg.method !== undefined) {
      // A request from the server: answer ping, refuse the rest. Notifications need no answer.
      if (msg.id === undefined || msg.id === null) return;
      if (msg.method === 'ping') this.send({ jsonrpc: '2.0', id: msg.id, result: {} });
      else this.send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `method not supported: ${msg.method}` } });
      return;
    }
    const p = typeof msg.id === 'number' ? this.pending.get(msg.id) : undefined;
    if (!p || typeof msg.id !== 'number') return;
    this.pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
    else p.resolve(msg.result);
  }

  request(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    if (this.closedWith) return Promise.reject(this.closedWith);
    const id = this.nextId++;
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const timer = setTimeout(() => {
      this.pending.delete(id);
      reject(new Error(`${method} got no answer within ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    this.pending.set(id, { resolve, reject, timer });
    this.send({ jsonrpc: '2.0', id, method, params });
    return promise;
  }

  notify(method: string, params?: unknown): void {
    if (!this.closedWith) this.send({ jsonrpc: '2.0', method, params });
  }

  async initialize(clientName: string, clientVersion: string, timeoutMs = 60_000): Promise<unknown> {
    const result = await this.request(
      'initialize',
      { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: clientName, version: clientVersion } },
      timeoutMs,
    );
    this.notify('notifications/initialized');
    return result;
  }

  /** Calls a tool and returns its result as data: `structuredContent`, else the text parsed as JSON, else the text. */
  async callTool(name: string, args: unknown, timeoutMs = 120_000): Promise<unknown> {
    const result = (await this.request('tools/call', { name, arguments: args }, timeoutMs)) as ToolResult;
    const text = (result.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n');
    if (result.isError) throw new ToolError(text || `${name} failed`);
    if (result.structuredContent !== undefined) return result.structuredContent;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}

/** An MCP server run as a child process; its last stderr lines go into the error when it exits. */
export class McpProcess {
  readonly client: McpClient;
  private readonly child: ChildProcessWithoutNullStreams;
  private stderr = '';

  /** `env`: the child's environment, else this process's. */
  constructor(command: string, args: string[], env?: NodeJS.ProcessEnv) {
    this.child = spawn(command, args, { stdio: 'pipe', windowsHide: true, ...(env ? { env } : {}) });
    this.client = new McpClient(this.child.stdout, this.child.stdin);
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    this.child.stdin.on('error', () => undefined); // a dead server shows up as 'exit' below
    this.child.on('error', (e) => this.client.fail(new Error(`could not start ${command}: ${e.message}`)));
    this.child.on('exit', (code, signal) => {
      const last = this.stderr.trim().split('\n').slice(-3).join('\n');
      this.client.fail(new Error(`${command} exited (${signal ?? code})${last ? `: ${last}` : ''}`));
    });
  }

  get alive(): boolean {
    return !this.client.closed;
  }

  close(): void {
    this.child.stdin.end();
    this.child.kill();
  }
}
