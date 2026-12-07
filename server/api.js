import { randomUUID } from 'node:crypto';
import { all, run, get, transaction, error, day, dayMs, midnight, findRate, centsToMicros, cost,
  saveEvent, eventSelect, runSelect, totals, groupBy } from './store.js';
import { probe } from './adapters.js';
import { encryptCredential, readCredential } from './credentials.js';
import { login, logout, session } from './auth.js';
import { cases, caseChoices, isAgent, protocols } from '../shared/protocols.js';

const active = new Set();
const required = (value, label, max = 100) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw error('请填写有效的' + label);
  return value.trim();
};
const number = (value, label, max = 1e9, integer = true) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < 0 || value > max) {
    throw error(label + '必须是范围内的非负数');
  }
  return value;
};
const valueOrNull = (value, label) => value == null ? null : number(value, label);
const providerSelect = `SELECT p.*, pa.style AS auth_style, pa.payload IS NOT NULL AS has_key,
  ps.daily_limit, ps.interval_minutes, ps.scope AS monitor_scope, ps.next_probe, ps.last_error
  FROM providers p LEFT JOIN provider_auth pa ON pa.provider=p.id LEFT JOIN provider_settings ps ON p.id=ps.provider`;
function scopeRecord(id, source) {
  const item = get(`SELECT s.* FROM scopes s JOIN scope_workspaces w ON w.scope=s.id
    WHERE s.id=? AND w.source=?`, id ?? '', source);
  if (!item) throw error('请选择当前工作区内的资源归属');
  return item;
}
function providerRecord(id) {
  const item = get(providerSelect + ' WHERE p.id=?', id ?? '');
  if (!item) throw error('模型服务不存在', 404);
  return item;
}
const sourceOf = (value) => value === 'live' ? 'live' : 'demo';
const validDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(midnight(value)) && day(midnight(value)) === value;
const httpPort = (url) => url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) && process.env.MASSLINK_LOCAL_HTTP === '1';
const parseRun = (item) => ({ ...item, result: JSON.parse(item.result) });
const now = () => Date.now();

async function json(req) {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) throw error('请求必须使用 application/json', 415);
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 65_536) throw error('请求超过 64 KB', 413);
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks)); } catch { throw error('JSON 格式无效'); }
  if (!body || Array.isArray(body) || typeof body !== 'object') throw error('请求正文必须是 JSON 对象');
  return body;
}

function getProviders(source) {
  return all(providerSelect + ' WHERE p.source=? ORDER BY p.rowid', source).map((item) => {
    const pings = all('SELECT * FROM events WHERE provider=? AND at>=? ORDER BY at DESC', item.id, midnight(day()) - dayMs);
    const stats = totals(pings);
    const status = !item.enabled ? 'disabled' : item.last_error ? 'degraded' : !pings.length ? 'idle' : stats.success >= 99 ? 'healthy' : 'degraded';
    return { ...item, status, stats, latest: pings[0]?.at ?? null, rate: findRate(item.id, now()),
      ready: !item.credential || Boolean(process.env[item.credential]) };
  });
}

function dateRange(query) {
  const until = midnight(day()) + dayMs;
  const duration = query.get('days') === '30' ? 30 : query.get('days') === '1' ? 1 : 7;
  return { until, from: until - dayMs * duration, duration };
}

function usageQuery(query, source) {
  const { from, until } = dateRange(query);
  const args = [source, from, until];
  const filters = ['e.source=?', 'e.at>=?', 'e.at<?'];
  for (const [param, column] of [['provider', 'e.provider'], ['org', 's.org'], ['scope', 'e.scope']]) {
    const value = query.get(param);
    if (!value) continue;
    filters.push(column + '=?');
    args.push(value);
  }
  if (query.get('state') === 'pending') filters.push('e.anomaly IS NOT NULL AND e.resolved IS NULL');
  if (query.get('state') === 'unbilled') filters.push('e.amount IS NOT NULL AND e.bill IS NULL');
  if (query.get('state') === 'billed') filters.push('e.bill IS NOT NULL');
  return { where: ' WHERE ' + filters.join(' AND '), args };
}

function usagePage(query, source) {
  const { where, args } = usageQuery(query, source);
  const pageSize = 25;
  const count = get('SELECT count(*) AS n FROM events e JOIN scopes s ON s.id=e.scope' + where, ...args).n;
  const supplied = Number(query.get('page') ?? 1);
  const page = Math.min(Math.max(1, Number.isSafeInteger(supplied) ? supplied : 1), Math.max(1, Math.ceil(count / pageSize)));
  return { rows: all(eventSelect + where + ' ORDER BY e.at DESC, e.id DESC LIMIT ? OFFSET ?', ...args, pageSize, (page - 1) * pageSize), page, pageSize, count };
}

function getOverview(query) {
  const source = sourceOf(query.get('source'));
  const { until, from, duration } = dateRange(query);
  const group = { org: 's.org', project: 's.project', member: 's.member', provider: 'p.id' };
  let where = ' e.source=? AND e.at>=? AND e.at<?';
  const filters = [];
  for (const [key, column] of Object.entries(group)) {
    if (!query.get(key)) continue;
    if (key === 'project' || key === 'member') {
      const columns = key === 'project' ? "s.org || ' / ' || s.project" : "s.org || ' / ' || s.project || ' / ' || s.member";
      where += ' AND (' + columns + ')=?';
    } else where += ' AND ' + column + '=?';
    filters.push(query.get(key));
  }
  const load = (min, max) => all(eventSelect + ' WHERE' + where + ' ORDER BY e.at DESC, e.id', source, min, max, ...filters);
  const rows = load(from, until);
  const previous = load(from - duration * dayMs, from);
  const byDay = Map.groupBy(rows, (item) => day(item.at));
  const previousByDay = Map.groupBy(previous, (item) => day(item.at));
  const trend = Array.from({ length: duration }, (_, i) => {
    const date = day(from + i * dayMs);
    const prior = previousByDay.get(day(from + (i - duration) * dayMs)) || [];
    return { date, ...totals(byDay.get(date) || []), previousCalls: prior.reduce((sum, event) => sum + event.calls, 0) };
  });
  const providers = getProviders(source);
  const serviceGroups = Map.groupBy(rows, (item) => item.provider);
  const serviceUsage = providers.map((p) => ({
    id: p.id, name: p.name + ' · ' + p.model, capacity: (p.daily_limit || 0) * duration, ...totals(serviceGroups.get(p.id) || []),
  })).sort((a, b) => b.amount - a.amount || b.calls - a.calls);
  const projects = rows.map((item) => ({ ...item, projectKey: item.org + ' / ' + item.project, memberKey: item.org + ' / ' + item.project + ' / ' + item.member }));
  return {
    from: day(from), to: day(until - dayMs), stats: totals(rows), previous: totals(previous), trend,
    providers,
    groups: { org: groupBy(rows, 'org'), project: groupBy(projects, 'projectKey'), member: groupBy(projects, 'memberKey'), provider: serviceUsage },
    events: rows.slice(0, 100),
    eventCount: rows.length,
    runs: all(runSelect + ' WHERE r.source=? ORDER BY r.at DESC LIMIT 100', source).map(parseRun),
    scopes: all('SELECT s.* FROM scopes s JOIN scope_workspaces w ON w.scope=s.id WHERE w.source=? ORDER BY s.rowid', source),
    anomalies: all(eventSelect + ' WHERE e.source=? AND e.anomaly IS NOT NULL ORDER BY e.resolved IS NULL DESC, e.at DESC LIMIT 100', source),
    anomalyCount: get('SELECT count(*) AS n FROM events WHERE source=? AND anomaly IS NOT NULL AND resolved IS NULL', source).n,
  };
}

function saveProvider(body) {
  const old = body.id ? providerRecord(body.id) : null;
  if (old?.source === 'demo') throw error('演示服务的配置固定');
  const name = required(body.name, '服务名称');
  const model = required(old?.model || body.model, '模型或 Agent 标识');
  const protocol = old?.protocol || body.protocol;
  if (!Object.hasOwn(protocols, protocol)) throw error('请选择支持的协议');
  let url;
  try { url = new URL(required(body.endpoint, '服务完整 URL', 700)); } catch { throw error('请填写有效的服务 URL'); }
  if ((url.protocol !== 'https:' && !httpPort(url)) || url.username || url.password || url.hash) throw error('端点必须是无内嵌凭据的 HTTPS URL');
  for (const key of url.searchParams.keys()) {
    if (/key|token|secret|password|sign|credential/i.test(key)) throw error('请在凭据字段中配置 API Key');
  }
  if (protocol === 'gemini' && !url.pathname.endsWith(':generateContent')) throw error('Gemini URL 应以 :generateContent 结尾');
  const mode = body.credentialMode ?? (body.credential ? 'env' : old?.has_key ? 'key' : 'none');
  if (!['key', 'env', 'none'].includes(mode)) throw error('请选择有效的认证方式');
  const auth = body.authStyle ?? old?.auth_style ?? 'default';
  if (!['default', 'bearer'].includes(auth)) throw error('认证头类型无效');
  const credential = mode === 'env' ? required(body.credential, '凭据环境变量', 80) : '';
  if (credential && (!/^[A-Z_][A-Z0-9_]*$/.test(credential) || !/^MASSLINK_KEY_/.test(credential))) {
    throw error('凭据变量需以 MASSLINK_KEY_ 开头，并使用大写字母、数字或下划线');
  }
  const enabled = body.enabled === false ? 0 : 1;
  const dailyLimit = body.dailyLimit == null ? 0 : number(body.dailyLimit, '每日调用限额');
  const interval = body.interval ?? 0;
  if (![0, 5, 15, 60].includes(interval)) throw error('请选择可用的自动探测间隔');
  const monitorScope = interval ? scopeRecord(body.monitorScope, 'live').id : null;
  const id = old?.id ?? randomUUID();
  const secret = mode === 'key' && body.apiKey ? required(body.apiKey, 'API Key', 4096) : '';
  if (secret && !/^[\x21-\x7e]+$/.test(secret)) throw error('API Key 不能包含空格或控制字符');
  if (mode === 'key' && !secret && !old?.has_key) throw error('请输入 API Key，或为匿名服务选择无需认证');
  if (mode === 'key' && !secret && new URL(old.endpoint).origin !== url.origin) throw error('更换服务地址后请重新输入 API Key');
  transaction(() => {
    if (old) run('UPDATE providers SET name=?,endpoint=?,credential=?,enabled=? WHERE id=?', name, url.href, credential, enabled, id);
    else {
      const tone = { openai: 'green', dashscope: 'purple', anthropic: 'orange', gemini: 'blue', a2a: 'purple', mcp: 'blue' }[protocol];
      run('INSERT INTO providers VALUES(?,?,?,?,?,?,?,?,?)', id, name, model, protocol, url.href, credential, enabled, 'live', tone);
    }
    run(`INSERT INTO provider_settings(provider,daily_limit,interval_minutes,scope,next_probe) VALUES(?,?,?,?,?)
      ON CONFLICT(provider) DO UPDATE SET daily_limit=excluded.daily_limit,interval_minutes=excluded.interval_minutes,
      scope=excluded.scope,next_probe=excluded.next_probe,last_error=NULL`,
    id, dailyLimit, interval, monitorScope, enabled && interval ? now() + interval * 60_000 : null);
    if (mode === 'key' && !secret) {
      run('UPDATE provider_auth SET style=? WHERE provider=?', auth, id);
    } else {
      run(`INSERT INTO provider_auth(provider,style,payload) VALUES(?,?,?)
        ON CONFLICT(provider) DO UPDATE SET style=excluded.style,payload=excluded.payload`,
      id, auth, secret ? encryptCredential(id, secret) : null);
    }
  });
  return providerRecord(id);
}

async function runTest(body) {
  const id = body.id ? required(body.id, '试验 ID') : randomUUID();
  const existing = get(runSelect + ' WHERE r.id=?', id);
  if (existing) return parseRun(existing);
  const provider = providerRecord(body.provider);
  const scope = scopeRecord(body.scope, provider.source);
  if (!provider.enabled) throw error('该服务已停用');
  const secret = readCredential(provider);
  const kind = body.kind;
  if (!caseChoices(provider.protocol).includes(kind)) throw error('该协议不支持所选用例');
  if (active.size >= 4) throw error('并行试验已达上限，请等待正在执行的试验', 429);
  const title = body.title ? required(body.title, '试验名称') : provider.model + ' · ' + cases[kind];
  const defaultPrompt = kind === 'json' ? '仅返回 JSON 对象，包含字符串字段 status，值为 ok。' : '请只回复 OK。';
  const prompt = body.prompt ? required(body.prompt, '提示词', 5000) : defaultPrompt;
  const expectedText = body.expectedText && !isAgent(provider.protocol) ? required(body.expectedText, '预期文本', 500) : '';
  const latencyLimit = body.latencyLimit == null ? null : number(body.latencyLimit, '单次耗时上限', 60000);
  if (latencyLimit === 0) throw error('单次耗时上限必须大于 0');
  const count = kind === 'stability' ? 3 : 1;
  const started = now();
  run('INSERT INTO runs(id,provider,scope,source,title,kind,at,status,result) VALUES(?,?,?,?,?,?,?,\'running\',\'[]\')',
    id, provider.id, scope.id, provider.source, title, kind, started);
  active.add(id);
  try {
    const results = [];
    for (let index = 0; index < count; index++) {
      const at = now();
      const step = await probe(provider, kind, prompt, secret, expectedText);
      if (latencyLimit != null) {
        step.latencyLimit = latencyLimit;
        step.latencyOk = step.latency <= latencyLimit;
        step.ok &&= step.latencyOk;
      }
      results.push(step);
      const metrics = results.reduce((a, item) => ({
        latency: Math.max(a.latency, item.latency), input: a.input === null || item.input === null ? null : a.input + item.input,
        output: a.output === null || item.output === null ? null : a.output + item.output,
      }), { latency: 0, input: 0, output: 0 });
      transaction(() => {
        saveEvent({ id: 'test-' + id + '-' + index, provider, scope: scope.id, at, successful: Boolean(step.callOk),
          input: step.input, output: step.output, latency: step.latency });
        const status = index + 1 < count ? 'running' : results.every((item) => item.ok) ? 'passed' : 'failed';
        run('UPDATE runs SET status=?,latency=?,input=?,output=?,result=? WHERE id=?',
          status, metrics.latency, metrics.input, metrics.output, JSON.stringify(results), id);
      });
    }
  } catch (err) {
    run("UPDATE runs SET status='interrupted' WHERE id=?", id);
    throw err;
  } finally {
    active.delete(id);
  }
  return parseRun(get(runSelect + ' WHERE r.id=?', id));
}

function storeUsage(body) {
  const provider = providerRecord(body.provider);
  const scope = scopeRecord(body.scope, provider.source);
  if (!body.at) throw error('请提供固定的事件时间，确保重试幂等');
  const at = typeof body.at === 'number' ? body.at : Date.parse(body.at);
  if (!Number.isSafeInteger(at) || at < 0 || at > now() + 5 * 60_000) throw error('事件时间无效或超出当前时间');
  if (typeof body.successful !== 'boolean') throw error('successful 必须是布尔值');
  return saveEvent({
    id: 'external-' + required(body.id, '事件 ID', 120), provider, scope: scope.id, at, successful: body.successful,
    input: valueOrNull(body.input, '输入 Token'), output: valueOrNull(body.output, '输出 Token'),
    latency: valueOrNull(body.latency, '耗时'),
  });
}

function createRate(body) {
  const provider = providerRecord(body.provider);
  if (provider.source !== 'live') throw error('演示费率固定');
  if (!validDay(body.effective)) throw error('请选择费率生效日期');
  const effective = midnight(body.effective);
  const input = centsToMicros(number(body.input, '输入单价', 100000, false));
  const output = centsToMicros(number(body.output, '输出单价', 100000, false));
  return transaction(() => {
    if (get('SELECT id FROM rates WHERE provider=? AND effective=?', provider.id, effective)) throw error('该服务在该日期已有费率版本', 409);
    const id = randomUUID();
    run('INSERT INTO rates VALUES(?,?,?,?,?)', id, provider.id, effective, input, output);
    let reconciled = 0;
    if (body.reconcile === true) {
      const pending = all(`SELECT id,at,input,output FROM events WHERE provider=? AND at>=? AND anomaly='费率缺失'
        AND resolved IS NULL AND bill IS NULL AND input IS NOT NULL AND output IS NOT NULL`, provider.id, effective);
      for (const event of pending) {
        const rate = findRate(provider.id, event.at);
        const amount = cost(event.input, event.output, rate);
        reconciled += run('UPDATE events SET amount=?,rate=?,resolution=?,resolved=? WHERE id=?',
          amount, rate.id, '更正重算 · 新费率启用时重新计量', now(), event.id).changes;
      }
    }
    return { id, reconciled };
  });
}

function resolveAnomaly(body) {
  const id = required(body.id, '异常事件 ID', 145);
  const note = required(body.note, '处理依据', 500);
  return transaction(() => {
    const record = get('SELECT * FROM events WHERE id=?', id);
    if (!record?.anomaly) throw error('异常事件不存在', 404);
    if (record.resolved || record.bill) throw error('该事件已处理或出账', 409);
    const waived = body.action === 'waive';
    if (!waived && body.action !== 'reprice') throw error('请选择处理方式');
    const input = waived ? record.input : valueOrNull(body.input ?? record.input, '输入 Token');
    const output = waived ? record.output : valueOrNull(body.output ?? record.output, '输出 Token');
    const rate = findRate(record.provider, record.at);
    if (!waived && (input === null || output === null || !rate)) throw error('重算需要完整 Token 与事件发生时生效的费率');
    const amount = waived ? 0 : cost(input, output, rate);
    run('UPDATE events SET input=?,output=?,amount=?,rate=?,resolution=?,resolved=? WHERE id=?',
      input, output, amount, waived ? null : rate.id, (waived ? '免计费' : '更正重算') + ' · ' + note, now(), id);
    return { id, amount };
  });
}

function issue(body) {
  const month = body.month;
  const source = sourceOf(body.source);
  if (typeof month !== 'string' || !validDay(month + '-01')) throw error('请选择有效账期');
  if (month >= day().slice(0, 7)) throw error('账期结束后才可生成账单');
  const from = midnight(month + '-01');
  const until = midnight(day(from + 32 * dayMs).slice(0, 7) + '-01');
  return transaction(() => {
    const events = all(eventSelect + ' WHERE e.source=? AND e.at>=? AND e.at<? AND e.amount IS NOT NULL AND e.bill IS NULL AND (e.anomaly IS NULL OR e.resolved IS NOT NULL)',
      source, from, until);
    const created = now();
    const bills = [];
    for (const [org, records] of Map.groupBy(events, (e) => e.org)) {
      const id = randomUUID();
      const total = records.reduce((sum, e) => sum + e.amount, 0);
      const kind = get('SELECT id FROM bills WHERE source=? AND month=? AND org=? LIMIT 1', source, month, org) ? 'supplement' : 'regular';
      run('INSERT INTO bills VALUES(?,?,?,?,?,?,?)', id, source, month, org, created, total, kind);
      for (const e of records) run('UPDATE events SET bill=? WHERE id=?', id, e.id);
      bills.push({ id, org, total });
    }
    const pending = get('SELECT count(*) AS n FROM events WHERE source=? AND at>=? AND at<? AND anomaly IS NOT NULL AND resolved IS NULL', source, from, until).n;
    return { bills, pending };
  });
}

function csv(rows) {
  const cell = (value) => {
    const literal = typeof value === 'string' && /^[\s]*[=+\-@]/.test(value) ? "'" + value : value ?? '';
    return '"' + String(literal).replaceAll('"', '""') + '"';
  };
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
}
const eventCSV = (rows) => csv([['事件 ID', '时间（UTC）', '服务', '模型', '组织', '项目', '用户', '调用', '成功', '输入 Token', '输出 Token', '成本 CNY', '费率 ID', '异常', '处理依据'],
  ...rows.map((e) => [e.id, new Date(e.at).toISOString(), e.providerName, e.model, e.org, e.project, e.member, e.calls, e.ok,
    e.input, e.output, e.amount == null ? null : (e.amount / 1e6).toFixed(6), e.rate, e.anomaly, e.resolution])]);

function billList(source) {
  return all(`SELECT b.*, (SELECT count(*) FROM events e WHERE e.bill=b.id) AS items
    FROM bills b WHERE b.source=? ORDER BY b.created DESC, b.org`, source);
}

export async function api(req, res, next, base = '/') {
  const url = new URL(req.url, 'http://127.0.0.1');
  const path = url.pathname;
  if (!path.startsWith('/api/')) return next?.();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const source = sourceOf(url.searchParams.get('source'));
  const method = req.method;
  try {
    if (req.headers.origin && (req.headers.origin === 'null' || new URL(req.headers.origin).host !== req.headers.host)) throw error('请从管理台所在地址提交请求', 403);
    const sessionRoute = method === 'GET' && path === '/api/auth/session';
    const loginRoute = method === 'POST' && path === '/api/auth/login';
    const logoutRoute = method === 'POST' && path === '/api/auth/logout';
    if (!sessionRoute && !loginRoute && !logoutRoute && !session(req).authenticated) {
      throw Object.assign(error('请先登录管理台。', 401), { code: 'AUTH_REQUIRED' });
    }
    const body = ['POST', 'PATCH'].includes(method) ? await json(req) : {};
    let result;
    if (sessionRoute) result = session(req);
    else if (loginRoute) result = login(req, res, body, base);
    else if (logoutRoute) result = logout(req, res, base);
    else if (method === 'GET' && path === '/api/health') result = { status: 'ok' };
    else if (method === 'GET' && path === '/api/overview') result = getOverview(url.searchParams);
    else if (method === 'POST' && path === '/api/providers') result = saveProvider(body);
    else if (method === 'POST' && path === '/api/scopes') {
      const workspace = sourceOf(body.source ?? 'live');
      const org = required(body.org, '组织');
      const project = required(body.project, '项目');
      const member = required(body.member, '用户');
      result = transaction(() => {
        const old = get('SELECT id FROM scopes WHERE org=? AND project=? AND member=?', org, project, member);
        const id = old?.id ?? randomUUID();
        if (!old) run('INSERT INTO scopes VALUES(?,?,?,?)', id, org, project, member);
        if (!run('INSERT OR IGNORE INTO scope_workspaces VALUES(?,?)', id, workspace).changes) throw error('当前工作区已存在该归属', 409);
        return { id };
      });
    } else if (method === 'POST' && path === '/api/runs') result = await runTest(body);
    else if (method === 'PATCH' && path === '/api/runs') {
      const id = required(body.id, '试验 ID');
      const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 4000) : '';
      if (!run('UPDATE runs SET notes=? WHERE id=?', notes, id).changes) throw error('试验不存在', 404);
      result = { id, notes };
    } else if (method === 'GET' && path === '/api/usage') result = usagePage(url.searchParams, source);
    else if (method === 'POST' && path === '/api/usage') result = transaction(() => storeUsage(body));
    else if (method === 'POST' && path === '/api/usage/batch') {
      if (!Array.isArray(body.events) || !body.events.length || body.events.length > 100) throw error('请提交 1 至 100 条用量事件');
      result = transaction(() => {
        let inserted = 0;
        let duplicates = 0;
        for (const [i, event] of body.events.entries()) {
          try {
            if (!event || Array.isArray(event) || typeof event !== 'object') throw error('用量事件必须是 JSON 对象');
            if (storeUsage(event).duplicate) duplicates++;
            else inserted++;
          } catch (err) {
            if (!err.status) throw err;
            throw error('第 ' + (i + 1) + ' 条事件：' + err.message, err.status);
          }
        }
        return { inserted, duplicates };
      });
    }
    else if (method === 'GET' && path === '/api/rates') {
      result = all('SELECT r.*, p.name AS providerName, p.model FROM rates r JOIN providers p ON r.provider=p.id WHERE p.source=? ORDER BY r.effective DESC, p.name', source);
    } else if (method === 'POST' && path === '/api/rates') result = createRate(body);
    else if (method === 'POST' && path === '/api/anomalies') result = resolveAnomaly(body);
    else if (method === 'GET' && path === '/api/bills') result = billList(source);
    else if (method === 'POST' && path === '/api/bills') result = issue(body);
    else if (method === 'GET' && (path === '/api/export/bill' || path === '/api/export/usage')) {
      const params = url.searchParams;
      const billId = params.get('id') ?? '';
      const billing = path.endsWith('/bill');
      const { where, args } = usageQuery(params, source);
      if (billing && !get('SELECT id FROM bills WHERE id=?', billId)) throw error('账单不存在', 404);
      const rows = billing ? all(eventSelect + ' WHERE e.bill=? ORDER BY e.at,e.id', billId)
        : all(eventSelect + where + ' ORDER BY e.at DESC,e.id DESC', ...args);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="masslink-' + (billing ? 'bill-' + billId : 'usage') + '.csv"');
      res.end(eventCSV(rows));
      return;
    } else throw error('未找到接口', 404);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = err.status ?? 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (res.statusCode === 500) console.error(err);
    res.end(JSON.stringify({ error: err.status ? err.message : '服务暂时无法完成请求，请查看服务日志', code: err.status ? err.code : undefined }));
  }
}

run("UPDATE runs SET status='interrupted' WHERE status='running'");

function monitor() {
  const reading = now();
  const due = all(`SELECT ps.* FROM provider_settings ps JOIN providers p ON p.id=ps.provider
    WHERE p.source='live' AND p.enabled=1 AND ps.interval_minutes>0 AND ps.next_probe<=? ORDER BY ps.next_probe LIMIT ?`,
  reading, Math.max(0, 4 - active.size));
  for (const rule of due) {
    const claimed = run('UPDATE provider_settings SET next_probe=? WHERE provider=? AND next_probe=?',
      reading + rule.interval_minutes * 60_000, rule.provider, rule.next_probe).changes;
    if (!claimed) continue;
    runTest({ id: 'monitor-' + rule.provider + '-' + rule.next_probe,
      provider: rule.provider, scope: rule.scope, kind: 'basic', title: '定时健康探测',
    }).then((result) => {
      const reason = result.status === 'passed' ? null : result.result.at(-1)?.message || '探测未通过';
      run('UPDATE provider_settings SET last_error=? WHERE provider=? AND next_probe=?', reason, rule.provider, reading + rule.interval_minutes * 60_000);
    }).catch((err) => {
      run('UPDATE provider_settings SET last_error=? WHERE provider=? AND next_probe=?', err.message, rule.provider, reading + rule.interval_minutes * 60_000);
    });
  }
}
setInterval(() => {
  try { monitor(); } catch (err) { console.error('监控任务读取失败', err); }
}, 10_000).unref();
