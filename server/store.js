import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';

export const dayMs = 86_400_000;
export const day = (time = Date.now()) => new Date(time + 8 * 3_600_000).toISOString().slice(0, 10);
export const midnight = (date) => Date.parse(date + 'T00:00:00+08:00');
export const databaseFile = process.env.MASSLINK_DB || resolve('data/masslink.sqlite');
const file = databaseFile;
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
export const db = new DatabaseSync(file);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, model TEXT NOT NULL, protocol TEXT NOT NULL,
    endpoint TEXT NOT NULL, credential TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL, tone TEXT NOT NULL DEFAULT 'blue'
  );
  CREATE TABLE IF NOT EXISTS scopes (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, project TEXT NOT NULL, member TEXT NOT NULL, UNIQUE(org, project, member)
  );
  CREATE TABLE IF NOT EXISTS provider_settings (
    provider TEXT PRIMARY KEY REFERENCES providers(id), daily_limit INTEGER NOT NULL,
    interval_minutes INTEGER NOT NULL, scope TEXT REFERENCES scopes(id), next_probe INTEGER, last_error TEXT
  );
  CREATE TABLE IF NOT EXISTS provider_auth (
    provider TEXT PRIMARY KEY REFERENCES providers(id), style TEXT NOT NULL, payload BLOB
  );
  CREATE TABLE IF NOT EXISTS scope_workspaces (
    scope TEXT NOT NULL REFERENCES scopes(id), source TEXT NOT NULL,
    PRIMARY KEY(scope, source)
  );
  CREATE TABLE IF NOT EXISTS rates (
    id TEXT PRIMARY KEY, provider TEXT NOT NULL REFERENCES providers(id),
    effective INTEGER NOT NULL, input INTEGER NOT NULL, output INTEGER NOT NULL,
    UNIQUE(provider, effective)
  );
  CREATE TABLE IF NOT EXISTS bills (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, month TEXT NOT NULL, org TEXT NOT NULL, created INTEGER NOT NULL,
    total INTEGER NOT NULL, kind TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY, source TEXT NOT NULL, provider TEXT NOT NULL REFERENCES providers(id),
    scope TEXT NOT NULL REFERENCES scopes(id), at INTEGER NOT NULL, calls INTEGER NOT NULL,
    ok INTEGER NOT NULL, input INTEGER, output INTEGER, latency INTEGER,
    amount INTEGER, rate TEXT REFERENCES rates(id), anomaly TEXT, resolution TEXT,
    resolved INTEGER, bill TEXT REFERENCES bills(id), fingerprint TEXT
  );
  CREATE INDEX IF NOT EXISTS events_source_at ON events(source, at);
  CREATE INDEX IF NOT EXISTS events_provider_at ON events(provider, at);
  CREATE INDEX IF NOT EXISTS events_bill ON events(bill);
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, provider TEXT NOT NULL REFERENCES providers(id), scope TEXT NOT NULL REFERENCES scopes(id),
    source TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL,
    status TEXT NOT NULL, latency INTEGER, input INTEGER, output INTEGER, result TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS runs_source_at ON runs(source, at);
`);

export const run = (sql, ...params) => db.prepare(sql).run(...params);
export const all = (sql, ...params) => db.prepare(sql).all(...params);
export const get = (sql, ...params) => db.prepare(sql).get(...params);
export function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export const error = (message, status = 400) => Object.assign(new Error(message), { status });
export const centsToMicros = (value) => Math.round(value * 1_000_000);
export const findRate = (provider, at) => get(
  'SELECT * FROM rates WHERE provider = ? AND effective <= ? ORDER BY effective DESC LIMIT 1', provider, at,
);
export function cost(input, output, rate) {
  const amount = (BigInt(input) * BigInt(rate.input) + BigInt(output) * BigInt(rate.output) + 500_000n) / 1_000_000n;
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw error('计费金额超出可记录范围');
  return Number(amount);
}
export function saveEvent({ id, provider, scope, at, successful, input, output, latency }) {
  const source = provider.source;
  const fingerprint = createHash('sha256').update(JSON.stringify([
    source, provider.id, scope, at, successful, input, output, latency,
  ])).digest('hex');
  const previous = get('SELECT * FROM events WHERE id = ?', id);
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw error('该事件 ID 已存在，提交内容与原记录不同', 409);
    return { event: previous, duplicate: true };
  }
  const rate = findRate(provider.id, at);
  let anomaly = null;
  let amount = null;
  if (input === null || output === null) anomaly = '用量缺失';
  else if (input === 0 && output === 0) amount = 0;
  else if (!rate) anomaly = '费率缺失';
  else amount = cost(input, output, rate);
  run(`INSERT INTO events(id,source,provider,scope,at,calls,ok,input,output,latency,amount,rate,anomaly,fingerprint)
       VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?,?)`,
    id, source, provider.id, scope, at, successful ? 1 : 0, input, output, latency, amount, rate?.id ?? null, anomaly, fingerprint);
  return { event: get('SELECT * FROM events WHERE id = ?', id), duplicate: false };
}

export const eventSelect = `SELECT e.*, p.name AS providerName, p.model, p.tone, s.org, s.project, s.member
  FROM events e JOIN providers p ON e.provider=p.id JOIN scopes s ON e.scope=s.id`;
export const runSelect = `SELECT r.*, p.name AS providerName, p.tone, p.model, p.protocol, s.org, s.project, s.member
  FROM runs r JOIN providers p ON r.provider=p.id JOIN scopes s ON r.scope=s.id`;

export function quantile(rows) {
  const sorted = rows.filter((event) => event.latency != null).sort((a, b) => a.latency - b.latency);
  const threshold = Math.ceil(sorted.reduce((sum, row) => sum + row.calls, 0) * .95);
  let seen = 0;
  for (const item of sorted) {
    seen += item.calls;
    if (seen >= threshold) return item.latency;
  }
  return null;
}
export function totals(rows) {
  const result = { calls: 0, ok: 0, input: 0, output: 0, amount: 0, pending: 0, billed: 0 };
  for (const e of rows) {
    result.calls += e.calls;
    result.ok += e.ok;
    result.input += e.input ?? 0;
    result.output += e.output ?? 0;
    result.amount += e.amount ?? 0;
    result.pending += e.anomaly && !e.resolved ? 1 : 0;
    result.billed += e.bill ? e.amount : 0;
  }
  return { ...result, latency: quantile(rows), success: result.calls ? result.ok / result.calls * 100 : null };
}
export function groupBy(rows, dimension) {
  const groups = Map.groupBy(rows, (row) => row[dimension]);
  return [...groups].map(([name, events]) => ({ name, ...totals(events) })).sort((a, b) => b.amount - a.amount || b.calls - a.calls);
}

const models = [
  ['openai', 'OpenAI', 'gpt-4o', 'openai', 'green', 19, 76],
  ['anthropic', 'Anthropic', 'claude-sonnet-4', 'anthropic', 'orange', 22, 105],
  ['qwen', '阿里云百炼', 'qwen-plus', 'openai', 'purple', 4, 12],
  ['gemini', 'Google Gemini', 'gemini-2.5-pro', 'gemini', 'blue', 9, 68],
];
const scopes = [
  ['research', '算法研发部', '模型评测', '林澈', .42],
  ['platform', '平台工程部', 'MaaS 网关', '周宁', .28],
  ['product', '产品创新部', '智能助手', '陈可', .18],
  ['data', '数据智能部', '数据洞察', '赵凡', .12],
];
transaction(() => {
  if (!get("SELECT value FROM settings WHERE key='scope_workspaces_v1'")) {
    db.exec(`
      INSERT OR IGNORE INTO scope_workspaces SELECT scope, source FROM events GROUP BY scope, source;
      INSERT OR IGNORE INTO scope_workspaces SELECT scope, source FROM runs GROUP BY scope, source;
      INSERT OR IGNORE INTO scope_workspaces SELECT ps.scope, p.source
        FROM provider_settings ps JOIN providers p ON p.id=ps.provider WHERE ps.scope IS NOT NULL;
      INSERT OR IGNORE INTO scope_workspaces SELECT id, 'live' FROM scopes
        WHERE id NOT IN ('research','platform','product','data')
        AND NOT EXISTS (SELECT 1 FROM scope_workspaces w WHERE w.scope=scopes.id);
    `);
    run('INSERT INTO settings VALUES(?,?)', 'scope_workspaces_v1', '1');
  }
  for (const [id, org, project, member] of scopes) {
    run('INSERT OR IGNORE INTO scopes VALUES(?,?,?,?)', id, org, project, member);
    run("INSERT OR IGNORE INTO scope_workspaces VALUES(?,'demo')", id);
  }
  for (const [id, name, model, protocol, tone, input, output] of models) {
    run('INSERT OR IGNORE INTO providers VALUES(?,?,?,?,?,?,1,?,?)', id, name, model, protocol, '', '', 'demo', tone);
    run('INSERT OR IGNORE INTO rates VALUES(?,?,?,?,?)', 'demo-' + id, id, 0, centsToMicros(input), centsToMicros(output));
  }
  models.forEach(([id], index) => {
    run('INSERT OR IGNORE INTO provider_settings(provider,daily_limit,interval_minutes) VALUES(?,?,0)',
      id, [12500, 8500, 5500, 4500][index]);
  });
  const today = midnight(day());
  const demoStart = today - 44 * dayMs;
  const recent = [13410, 16580, 15140, 20750, 18110, 23530, 24830];
  for (let date = demoStart; date <= today; date += dayMs) {
    const ago = Math.round((today - date) / dayMs);
    const volume = ago < 7 ? recent[6 - ago] : 12000 + Math.round((1 + Math.sin(ago * 1.82)) * 3800);
    for (const [index, [id]] of models.entries()) {
      for (const [j, [scope, , , , share]] of scopes.entries()) {
        const calls = Math.round(volume * [.39, .27, .21, .13][index] * share);
        const ok = Math.round(calls * (index === 3 ? .975 : .997));
        const input = calls * (230 + 31 * index + j * 17);
        const output = calls * (174 + 20 * index + j * 11);
        const rate = findRate(id, date);
        const latency = 385 + index * 141 + j * 9 + (ago % 5) * 16;
        run(`INSERT OR IGNORE INTO events(id,source,provider,scope,at,calls,ok,input,output,latency,amount,rate)
             VALUES(?,'demo',?,?,?,?,?,?,?,?,?,?)`, `demo-${day(date)}-${id}-${scope}`, id, scope, date + 9 * 3_600_000, calls, ok, input, output, latency, cost(input, output, rate), rate.id);
      }
    }
  }
  if (!get("SELECT value FROM settings WHERE key='seeded'")) {
    const examples = [
      ['openai', 'GPT-4o 流式响应验证', 'stream', 'passed', 482, 182, 89, '流式增量与结束标记正常，最终 SSE 帧包含用量。'],
      ['anthropic', 'Claude 结构化输出测试', 'json', 'passed', 746, 291, 105, '回复为可解析 JSON 对象，包含 status 字段。'],
      ['gemini', 'Gemini 接口稳定性测试', 'stability', 'failed', 1248, 122, 51, '3 次请求中 1 次返回 HTTP 429。反馈：检查项目级速率限制。'],
      ['qwen', 'Qwen API 协议兼容性', 'compatibility', 'passed', 351, 175, 68, '请求及响应通过 OpenAI Chat Completions 基础契约校验。'],
    ];
    const now = Date.now();
    examples.forEach(([provider, title, kind, status, latency, input, output, message], index) => {
      run('INSERT INTO runs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', 'demo-test-' + index, provider, 'research', 'demo', title,
        kind, now - (index + 1) * 23 * 60_000, status, latency, input, output, JSON.stringify([{ ok: status === 'passed', latency, input, output, message }]), '');
    });
    run(`INSERT INTO events(id,source,provider,scope,at,calls,ok,latency,anomaly)
         VALUES('demo-missing-usage','demo','gemini','research',?,1,0,1200,'用量缺失')`, now - 6 * 60_000);
    run('INSERT INTO settings VALUES(?,?)', 'seeded', '1');
  }
});
