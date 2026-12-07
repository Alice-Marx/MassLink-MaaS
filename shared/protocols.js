export const cases = {
  basic: '基础调用',
  stream: '流式响应',
  json: '结构化输出',
  stability: '稳定性测试',
  compatibility: '协议兼容性',
};

export const protocols = {
  openai: { name: 'OpenAI 兼容', title: 'OpenAI Chat Completions', type: '模型', path: 'POST /v1/chat/completions', auth: 'Authorization: Bearer', input: 'model · messages · max_completion_tokens', output: 'choices[0].message · finish_reason', usage: 'usage.prompt_tokens / completion_tokens', stream: 'SSE，choices[].delta；用量帧可选', boundary: '兼容服务对上限参数、流式用量、工具定义和 JSON 支持可能有差异。', url: 'https://developers.openai.com/api/reference/resources/chat' },
  dashscope: { name: '阿里云 · OpenAI 兼容', title: '阿里云百炼兼容模式', type: '模型', path: 'POST /compatible-mode/v1/chat/completions', auth: 'Authorization: Bearer', input: 'model · messages · max_tokens', output: 'choices[0].message · finish_reason', usage: 'usage.prompt_tokens / completion_tokens', stream: 'SSE，stream_options.include_usage', boundary: '使用与地域及工作空间匹配的端点。参数支持随模型与服务部署方式而变化。', url: 'https://www.alibabacloud.com/help/en/model-studio/qwen-api-via-openai-chat-completions' },
  anthropic: { name: 'Anthropic Messages', title: 'Anthropic Messages', type: '模型', path: 'POST /v1/messages', auth: 'x-api-key · anthropic-version', input: 'model · messages · max_tokens', output: 'content[] · stop_reason', usage: 'usage.input_tokens / output_tokens，缓存输入字段独立', stream: 'SSE，message_start / content_block_delta / message_stop', boundary: 'system 是独立字段。缓存读写用量需保留原始类别，当前按统一输入单价计量。', url: 'https://platform.claude.com/docs/en/api/messages' },
  gemini: { name: 'Gemini 原生', title: 'Gemini GenerateContent', type: '模型', path: 'POST /v1beta/models/{model}:generateContent', auth: 'x-goog-api-key', input: 'contents[].parts[] · generationConfig', output: 'candidates[].content.parts[] · finishReason', usage: 'usageMetadata.promptTokenCount / candidatesTokenCount / thoughtsTokenCount', stream: 'streamGenerateContent?alt=sse', boundary: '缓存输入含在 promptTokenCount 中，推理 Token 独立上报并归为输出。按端点返回字段校验。', url: 'https://aistudio.google.com/api-reference/generate-content' },
  a2a: { name: 'A2A JSON-RPC', title: 'Agent-to-Agent JSON-RPC', type: 'Agent', path: 'POST <Agent JSON-RPC URL>', auth: '可选 Authorization: Bearer', input: 'SendMessage · message.role · parts · messageId', output: 'result.task 或 result.message', usage: '协议没有统一 Token 字段', stream: '规范支持 SSE，本平台验证单次 SendMessage', boundary: '验证消息接收和响应结构。异步任务状态随结果保留，平台未轮询任务至完成。', url: 'https://a2a-protocol.org/latest/specification/' },
  mcp: { name: 'MCP Streamable HTTP', title: 'Model Context Protocol', type: 'Agent', path: 'POST <MCP URL>', auth: '可选 Authorization: Bearer', input: 'initialize → notifications/initialized → tools/list', output: 'JSON-RPC result.tools[]，可用 JSON 或 SSE 封装', usage: '协议没有统一 Token 字段', stream: 'Streamable HTTP，协商版本与会话 ID', boundary: '验证初始化与工具发现。测试仅列举工具，不执行工具。', url: 'https://modelcontextprotocol.io/specification/2025-11-25/basic/transports' },
};
export const isAgent = (protocol) => protocols[protocol]?.type === 'Agent';
export const caseChoices = (protocol) => Object.keys(cases).filter((kind) => !isAgent(protocol) || !['stream', 'json'].includes(kind));

export const endpoints = {
  openai: 'https://api.openai.com/v1/chat/completions',
  dashscope: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  anthropic: 'https://api.anthropic.com/v1/messages',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
};

export function protocolReport(rows = Object.values(protocols)) {
  const sections = rows.map((p) => [
    '## ' + p.title, '', '- **类型** ' + p.type, '- **路径** `' + p.path + '`',
    '- **认证** ' + p.auth, '- **请求** ' + p.input, '- **响应** ' + p.output,
    '- **用量** ' + p.usage, '- **流式** ' + p.stream, '- **兼容边界** ' + p.boundary,
    '- [官方文档](' + p.url + ')', '',
  ].join('\n'));
  return ['# MaaS 接口协议对比', '', ...sections, '## 平台统一接口建议', '',
    '- 统一事件包含 request ID、服务与模型、组织 / 项目 / 用户、调用时间、成功状态、耗时、输入和输出 Token。',
    '- 将 HTTP 状态、供应商错误和兼容性断言分别保存。区分请求失败与用量缺失。',
    '- 用量按事件发生时间选择费率版本。用量或费率缺失时进入异常队列。',
    '- 将工具调用、缓存费率、多模态和 Agent 任务完成设为独立能力，逐模型补充验证。', ''].join('\n');
}
