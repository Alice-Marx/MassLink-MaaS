import { randomUUID } from 'node:crypto';
import { error } from './store.js';

const timeout = 14_000;
const responseLimit = 1_000_000;
const token = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1e9 ? value : null;
const validTokenPair = ({ input, output }) => token(input) !== null && token(output) !== null;

async function readFrames(response, stopAt) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const frames = [];
  let buffer = '';
  let received = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      received += value?.byteLength ?? 0;
      if (received > responseLimit) throw error('上游响应超过 1 MB');
      buffer += done ? decoder.decode() + '\n\n' : decoder.decode(value, { stream: true });
      const messages = buffer.split(/\r?\n\r?\n/);
      buffer = messages.pop();
      for (const message of messages) {
        const data = message.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
        if (!data) continue;
        const frame = data === '[DONE]' ? data : JSON.parse(data);
        frames.push(frame);
        if (stopAt?.(frame)) return frames;
      }
      if (done) return frames;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function readJson(response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > responseLimit) throw error('上游响应超过 1 MB');
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text ? JSON.parse(text) : null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function formats(provider, kind, prompt, secret) {
  const url = new URL(provider.endpoint);
  const headers = { 'Content-Type': 'application/json' };
  if (secret && provider.auth_style === 'bearer') headers.Authorization = 'Bearer ' + secret;
  const model = provider.model;
  const stream = kind === 'stream';
  const json = kind === 'json';
  const messages = [{ role: 'user', content: prompt }];
  if (provider.protocol === 'anthropic') {
    if (secret && !headers.Authorization) headers['x-api-key'] = secret;
    headers['anthropic-version'] = '2023-06-01';
    return { url, headers, body: { model, messages, max_tokens: 256, stream } };
  }
  if (provider.protocol === 'gemini') {
    if (secret && !headers.Authorization) headers['x-goog-api-key'] = secret;
    if (stream) {
      url.pathname = url.pathname.replace(/:generateContent$/, ':streamGenerateContent');
      url.searchParams.set('alt', 'sse');
    }
    const generationConfig = { maxOutputTokens: 512 };
    if (json) generationConfig.responseMimeType = 'application/json';
    return { url, headers, body: { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig } };
  }
  if (secret) headers.Authorization = 'Bearer ' + secret;
  if (provider.protocol === 'a2a') {
    headers['A2A-Version'] = '1.0';
    return { url, headers, body: { jsonrpc: '2.0', id: 1, method: 'SendMessage',
      params: { message: { role: 'ROLE_USER', messageId: randomUUID(), parts: [{ text: prompt }] } },
    } };
  }
  if (provider.protocol === 'mcp') {
    headers.Accept = 'application/json, text/event-stream';
    return { url, headers };
  }
  const outputLimit = provider.protocol === 'dashscope' || url.hostname !== 'api.openai.com' ? { max_tokens: 256 } : { max_completion_tokens: 256 };
  return { url, headers, body: {
    model, messages, stream, ...outputLimit,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  } };
}

function normalize(protocol, frames) {
  let input = null;
  let output = null;
  let content = '';
  let finished = false;
  for (const item of frames) {
    if (item === '[DONE]') {
      finished = true;
      continue;
    }
    if (item?.error || item?.type === 'error') throw error(item.error?.message || '供应商返回错误');
    if (protocol === 'anthropic') {
      const usage = item?.message?.usage ?? item?.usage;
      if (token(usage?.input_tokens) !== null) {
        input = usage.input_tokens + (token(usage.cache_creation_input_tokens) ?? 0) + (token(usage.cache_read_input_tokens) ?? 0);
      }
      output = token(usage?.output_tokens) ?? output;
      content += item?.delta?.text ?? item?.content_block?.text ?? item?.content?.map((part) => part.text ?? '').join('') ?? '';
      finished ||= item?.type === 'message_stop' || Boolean(item?.stop_reason);
    } else if (protocol === 'gemini') {
      const candidate = item?.candidates?.[0];
      const usage = item?.usageMetadata;
      input = token(usage?.promptTokenCount) ?? input;
      if (usage && (token(usage.candidatesTokenCount) !== null || token(usage.thoughtsTokenCount) !== null)) {
        output = (token(usage.candidatesTokenCount) ?? 0) + (token(usage.thoughtsTokenCount) ?? 0);
      }
      content += candidate?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? '').join('') ?? '';
      finished ||= Boolean(candidate?.finishReason);
    } else {
      const choice = item?.choices?.[0];
      input = token(item?.usage?.prompt_tokens) ?? input;
      output = token(item?.usage?.completion_tokens) ?? output;
      content += choice?.delta?.content ?? choice?.message?.content ?? '';
      finished ||= Boolean(choice?.finish_reason);
    }
  }
  return { input, output, content, finished };
}

export async function probe(provider, kind, prompt, secret = '', expectedText = '') {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  if (provider.source === 'demo') {
    const latency = 285 + Math.round(Math.random() * 185);
    await new Promise((resolve) => setTimeout(resolve, latency));
    const preview = kind === 'json' ? '{"status":"ok"}' : 'OK';
    const matched = !expectedText || preview.toLowerCase().includes(expectedText.toLowerCase());
    return { ok: matched, callOk: true, http: 200, latency, input: 66, output: 11, frames: kind === 'stream' ? 4 : 1,
      message: matched ? '演示用例通过' : '演示响应未包含预期文本', preview,
      expectation: expectedText ? { text: expectedText, matched } : undefined };
  }
  const { url, headers, body } = formats(provider, kind, prompt, secret);
  let http = null;
  let requestId = null;
  let verifiedHttp = false;
  let observed = { input: null, output: null };
  const redact = (value) => (secret ? String(value).replaceAll(secret, '[已隐藏]') : String(value)).slice(0, 3000);
  const signal = AbortSignal.timeout(timeout);
  const request = async (payload) => {
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), redirect: 'error', signal });
    http = response.status;
    requestId = response.headers.get('x-request-id') || response.headers.get('request-id')
      || response.headers.get('x-dashscope-request-id') || response.headers.get('x-goog-request-id') || requestId;
    if (!response.ok) {
      const data = await readJson(response).catch(() => null);
      throw error('HTTP ' + http + (data?.error?.message ? ' · ' + data.error.message : ''));
    }
    return response;
  };
  const rpc = async (payload) => {
    const response = await request(payload);
    const frames = response.headers.get('content-type')?.includes('text/event-stream')
      ? await readFrames(response, (item) => item?.id === payload.id) : [await readJson(response)];
    const data = frames.find((item) => item?.id === payload.id);
    if (!data || data.jsonrpc !== '2.0' || data.error) throw error(data?.error?.message || 'JSON-RPC 响应与请求不匹配');
    return { data: data.result, response };
  };
  try {
    if (provider.protocol === 'mcp') {
      const initialized = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
        protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'MassLink', version: '1.0.0' },
      } });
      const version = initialized.data?.protocolVersion;
      if (!['2025-11-25', '2025-06-18', '2025-03-26'].includes(version)) throw error('MCP 返回不支持的协议版本');
      headers['MCP-Protocol-Version'] = version;
      const session = initialized.response.headers.get('mcp-session-id');
      if (session) headers['MCP-Session-Id'] = session;
      try {
        const notice = await request({ jsonrpc: '2.0', method: 'notifications/initialized' });
        await notice.body?.cancel();
        const { data } = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
        if (!Array.isArray(data?.tools)) throw error('MCP 返回不含 tools 列表');
        return { ok: true, callOk: true, http, requestId: requestId ? redact(requestId) : null, latency: elapsed(), input: null, output: null,
          message: 'MCP ' + version + ' 初始化与工具发现通过', preview: redact(data.tools.map((tool) => tool.name).join(', ')) };
      } finally {
        if (session) {
          await fetch(url, { method: 'DELETE', headers, redirect: 'error', signal: AbortSignal.timeout(1500) })
            .then((response) => response.body?.cancel()).catch(() => {});
        }
      }
    }
    if (provider.protocol === 'a2a') {
      const { data } = await rpc(body);
      if (Boolean(data?.task) === Boolean(data?.message)) throw error('A2A 响应应包含 task 或 message');
      const state = data.task?.status?.state;
      const failed = ['TASK_STATE_FAILED', 'TASK_STATE_REJECTED', 'TASK_STATE_CANCELED'].includes(state);
      return { ok: !failed, callOk: true, http, requestId: requestId ? redact(requestId) : null, latency: elapsed(), input: null, output: null,
        message: state ? 'Agent 任务状态 · ' + state : 'Agent 消息响应通过', preview: redact(JSON.stringify(data, null, 2)) };
    }
    const response = await request(body);
    const streaming = response.headers.get('content-type')?.includes('text/event-stream');
    const frames = streaming ? await readFrames(response) : [await readJson(response)];
    requestId ||= frames.find((frame) => typeof frame?.id === 'string')?.id || null;
    observed = normalize(provider.protocol, frames);
    verifiedHttp = observed.finished || Boolean(observed.content);
    if (kind === 'stream' && (!streaming || !observed.finished)) throw error('缺少有效 SSE 帧或流式结束标记');
    if (!observed.content.trim()) throw error('接口没有返回可验证的文本');
    if (kind === 'json') {
      let parsed;
      try { parsed = JSON.parse(observed.content); } catch { throw error('回复无法解析为 JSON'); }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.status !== 'string') {
        throw error('JSON 回复应为包含字符串 status 的对象');
      }
    }
    const matched = !expectedText || observed.content.toLowerCase().includes(expectedText.toLowerCase());
    return { ok: matched, callOk: true, latency: elapsed(), http, requestId: requestId ? redact(requestId) : null, input: observed.input, output: observed.output,
      frames: frames.length, preview: redact(observed.content),
      expectation: expectedText ? { text: redact(expectedText), matched } : undefined,
      message: !matched ? '接口响应正常，但输出未包含预期文本' : validTokenPair(observed) ? '响应通过断言' : '响应通过断言，上游用量字段不完整' };
  } catch (err) {
    const suggestions = {
      401: '检查 API Key 是否有效，以及认证头是否与服务要求一致。',
      403: '检查项目、模型访问权限和服务提供商的区域限制。',
      404: '检查完整端点、模型标识和服务所在地域。',
      429: '检查提供商配额或速率限额，再调整探测频率。',
    };
    const message = err.name === 'TimeoutError' ? '上游请求超时' : err.message;
    return { ok: false, callOk: verifiedHttp, latency: elapsed(), http, requestId: requestId ? redact(requestId) : null, input: observed.input, output: observed.output,
      message: redact(message), guidance: suggestions[http] || (err.name === 'TimeoutError' || message === 'fetch failed'
        ? '检查服务端网络、证书和端点连通性。' : undefined) };
  }
}
