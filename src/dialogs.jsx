import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CircleAlert, Download, FlaskConical, Plus, Search, Server } from 'lucide-react';
import { cases, caseChoices, endpoints, isAgent, protocols } from '../shared/protocols';
import { Button, Empty, Field, Form, Modal, ProviderMark, Status, api, date, download, int, localDay, money, pct, reportText, requests } from './ui';

const ScopeOptions = ({ scopes }) => scopes.map((s) => <option key={s.id} value={s.id}>{s.org} / {s.project} / {s.member}</option>);
const ProviderOptions = ({ providers }) => providers.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.model}</option>);
const optionalNumber = (value) => value === '' || value === undefined ? null : Number(value);
const localDateTime = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 19);
const previousMonth = () => {
  const first = Date.parse(localDay().slice(0, 7) + '-01T00:00:00+08:00');
  return localDay(first - 1).slice(0, 7);
};

export function AppDialog({ dialog, data, source, close, open, notify, refresh, changeSource, navigate, pages }) {
  if (dialog.type === 'test') return <TestDialog {...{ dialog, data, source, close, open, notify, refresh }} />;
  if (dialog.type === 'report') {
    return <ReportDialog item={data.runs.find((r) => r.id === dialog.item.id) || dialog.item} {...{ close, refresh, notify }} />;
  }
  if (dialog.type === 'provider') return <ProviderDialog {...{ dialog, close, open, refresh, notify, changeSource, navigate }} scopes={source === 'live' ? data.scopes : []} />;
  if (dialog.type === 'providerDetail') {
    const p = data.providers.find((item) => item.id === dialog.item.id) || dialog.item;
    const spec = protocols[p.protocol];
    return <Modal title="服务详情" description={p.source === 'demo' ? '演示服务' : '实调用服务'} close={close}>
      <div className="dialog-body">
        <div className="provider-detail"><ProviderMark item={p} /><div><b>{p.name}</b><small>{p.model}</small></div><Status value={p.status} /></div>
        <dl className="detail-grid"><dt>接入协议</dt><dd>{spec.name}</dd><dt>成功率</dt><dd>{pct(p.stats.success)}</dd><dt>P95 耗时</dt><dd>{requests(p.stats.latency)}</dd><dt>最近观测</dt><dd>{date(p.latest)}</dd>
          <dt>每日限额</dt><dd>{p.daily_limit ? int(p.daily_limit) + ' 次' : '未配置'}</dd>
          <dt>自动探测</dt><dd>{p.interval_minutes ? '每 ' + p.interval_minutes + ' 分钟' + (p.next_probe ? ' · 下次 ' + date(p.next_probe) : '') : '关闭'}</dd>
          {p.last_error && <><dt>探测错误</dt><dd>{p.last_error}</dd></>}
          <dt>服务 ID</dt><dd className="mono">{p.id}</dd>{p.endpoint && <><dt>服务端点</dt><dd className="mono">{p.endpoint}</dd></>}
          {p.source === 'live' && <><dt>凭据状态</dt><dd>{p.has_key ? '已加密保存 API Key' : p.credential ? (p.ready ? '已配置' : '缺少环境变量') + ' · ' + p.credential : '无需认证'}</dd></>}</dl>
      </div>
      <div className="modal-footer">{p.source === 'live' && <Button onClick={() => open({ type: 'provider', item: p })}>编辑服务</Button>}<Button primary icon={FlaskConical} disabled={!p.enabled} onClick={() => open({ type: 'test', provider: p.id })}>运行测试</Button></div>
    </Modal>;
  }
  if (dialog.type === 'search') return <SearchDialog {...{ data, close, open, navigate, pages }} />;
  if (dialog.type === 'alerts') {
    const alerts = data.anomalies.filter((e) => !e.resolved).slice(0, 8);
    return <Modal title="监控提醒" description={data.anomalyCount + ' 条计费异常待处理'} close={close}><div className="dialog-body">
      {alerts.length ? <div className="alert-list">{alerts.map((e) => <button key={e.id} onClick={() => open({ type: 'anomaly', item: e })}><span className="metric-icon orange"><CircleAlert size={18} /></span><span><b>{e.anomaly} · {e.providerName}</b><small>{e.project} · {date(e.at)}</small></span><ArrowUpRight size={16} /></button>)}</div>
        : <Empty title="暂无待处理提醒" text="用量记录异常时会在这里显示。" />}
    </div><div className="modal-footer"><Button onClick={() => { close(); navigate('billing'); }}>查看计费与账单</Button></div></Modal>;
  }
  if (dialog.type === 'protocol') {
    const p = dialog.item;
    return <Modal title={p.title} description="协议规范与平台接入边界" close={close} wide><div className="dialog-body">
      <dl className="detail-grid">{[['端点', p.path], ['认证', p.auth], ['请求', p.input], ['响应', p.output], ['用量', p.usage], ['流式机制', p.stream], ['验证边界', p.boundary]].map(([key, value]) => <React.Fragment key={key}><dt>{key}</dt><dd>{value}</dd></React.Fragment>)}</dl>
    </div><div className="modal-footer"><a className="button primary" href={p.url} rel="noreferrer" target="_blank">查看官方文档 <ArrowUpRight size={16} /></a></div></Modal>;
  }
  const saved = (text) => { refresh(); close(); notify(text); };
  if (dialog.type === 'scope') return <Modal title="新增资源归属" description="定义一组可用于调用测试及用量入账的组织、项目和用户。" close={close}>
    <Form label="创建归属" close={close} onSubmit={async (values) => {
      await api('scopes', { ...values, source });
      if (dialog.next) { refresh(); open(dialog.next); notify('资源归属已创建'); }
      else saved('资源归属已创建');
    }}>
      <Field label="组织"><input required maxLength={100} name="org" placeholder="例如：算法研发部" /></Field>
      <Field label="项目"><input required maxLength={100} name="project" placeholder="例如：模型评测" /></Field>
      <Field label="用户"><input required maxLength={100} name="member" placeholder="例如：陈晓" /></Field>
    </Form>
  </Modal>;
  if (dialog.type === 'usage') return <Modal title="录入用量事件" description="使用固定事件 ID 和时间戳去重，空 Token 字段会进入计费异常。" close={close}>
    {!data.providers.length ? <NoProviders {...{ open }} /> : !data.scopes.length ? <NoScopes next={{ type: 'usage' }} {...{ open }} /> :
      <Form label="录入用量" close={close} onSubmit={async (v) => {
        const result = await api('usage', { id: v.id, provider: v.provider, scope: v.scope, at: v.at + '+08:00',
          input: optionalNumber(v.input), output: optionalNumber(v.output), latency: optionalNumber(v.latency), successful: v.successful === 'true' });
        saved(result.duplicate ? '已存在相同事件，无需重复入账' : '用量事件已入账');
      }}>
        <div className="form-grid"><Field label="事件 ID"><input name="id" defaultValue={crypto.randomUUID()} required maxLength={120} /></Field>
          <Field label="调用时间（UTC+8）"><input type="datetime-local" step="1" name="at" defaultValue={localDateTime()} required /></Field></div>
        <Field label="服务"><select name="provider" required><ProviderOptions providers={data.providers} /></select></Field>
        <Field label="资源归属"><select name="scope" required><ScopeOptions scopes={data.scopes} /></select></Field>
        <div className="form-grid"><Field label="输入 Token"><input type="number" min="0" max="1000000000" name="input" placeholder="未知" /></Field><Field label="输出 Token"><input type="number" min="0" max="1000000000" name="output" placeholder="未知" /></Field></div>
        <div className="form-grid"><Field label="调用结果"><select name="successful"><option value="true">成功</option><option value="false">失败</option></select></Field><Field label="耗时（ms）"><input type="number" min="0" max="1000000000" name="latency" placeholder="未知" /></Field></div>
      </Form>}
  </Modal>;
  if (dialog.type === 'rate') return <Modal title="新增费率版本" description="按人民币元 / 百万 Token 定价，费率在生效日 00:00（UTC+8）启用。" close={close}>
    {source === 'demo' ? <div className="dialog-body"><Empty title="请切换到实调用工作区" text="演示服务使用内置费率。" action={<Button primary onClick={() => { close(); changeSource('live'); }}>切换到实调用</Button>} /></div> : !data.providers.length ? <NoProviders {...{ close, open }} /> :
      <Form close={close} label="保存费率" onSubmit={async (v) => {
        const result = await api('rates', { ...v, input: Number(v.input), output: Number(v.output), reconcile: v.reconcile === 'on' });
        saved('新费率版本已保存' + (result.reconciled ? '，已重算 ' + result.reconciled + ' 条用量' : ''));
      }}>
        <Field label="服务"><select name="provider" defaultValue={dialog.provider}><ProviderOptions providers={data.providers} /></select></Field>
        <Field label="生效日期"><input name="effective" type="date" defaultValue={localDay()} required /></Field>
        <div className="form-grid"><Field label="输入单价"><input name="input" type="number" step=".000001" min="0" max="100000" required placeholder="0.000000" /></Field><Field label="输出单价"><input name="output" type="number" step=".000001" min="0" max="100000" required placeholder="0.000000" /></Field></div>
        <label className="check-field"><input type="checkbox" name="reconcile" />同时重算符合生效日期的待计费事件</label>
      </Form>}
  </Modal>;
  if (dialog.type === 'bill') return <Modal title="生成组织账单" description="选择一个已结束自然月。按组织归集未出账记录，补录或更正后可生成补充账单。" close={close}>
    <Form close={close} label="生成账单" onSubmit={async (v) => {
      const r = await api('bills', { ...v, source });
      saved((r.bills.length ? '已生成 ' + r.bills.length + ' 张组织账单' : '该账期没有可出账的新记录') + (r.pending ? '，另有 ' + r.pending + ' 条待处理异常' : ''));
    }}><Field label="账期（UTC+8）"><input type="month" name="month" defaultValue={previousMonth()} max={previousMonth()} required /></Field></Form>
  </Modal>;
  if (dialog.type === 'anomaly') return <AnomalyDialog item={dialog.item} close={close} saved={saved} />;
  return null;
}

function NoProviders({ open }) {
  return <div className="dialog-body"><Empty title="请先接入服务" text="保存端点后即可运行试验和接收用量。" icon={Server}
    action={<Button primary icon={Plus} onClick={() => open({ type: 'provider' })}>接入服务</Button>} /></div>;
}
function NoScopes({ next, open }) {
  return <div className="dialog-body"><Empty title="请先创建资源归属" text="将真实调用归集到对应的组织、项目与用户。" action={<Button primary icon={Plus} onClick={() => open({ type: 'scope', next })}>创建归属</Button>} /></div>;
}
function ProviderDialog({ dialog, scopes, close, open, refresh, notify, changeSource, navigate }) {
  const p = dialog.item;
  const [protocol, setProtocol] = useState(p?.protocol || 'openai');
  const [interval, setInterval] = useState(p?.interval_minutes || 0);
  const [credentialMode, setCredentialMode] = useState(p ? p.has_key ? 'key' : p.credential ? 'env' : 'none' : 'key');
  const [model, setModel] = useState(p?.model || '');
  const [endpoint, setEndpoint] = useState(p?.endpoint ?? endpoints.openai);
  const preset = endpoints[protocol]?.replace('{model}', model.trim().replace(/^models\//, '') || 'MODEL_ID') || '';
  const spec = protocols[protocol];
  return <Modal title={p ? '编辑服务' : '接入模型或 Agent'} description="选择接口协议，填入真实模型标识并连接供应商 API。" close={close}>
    <Form close={close} label={p ? '保存修改' : '接入服务'} onSubmit={async (v) => {
      const result = await api('providers', { ...v, protocol, credentialMode, id: p?.id, enabled: v.enabled !== 'off', dailyLimit: Number(v.dailyLimit), interval });
      changeSource('live'); refresh(); navigate('providers');
      if (p) close();
      else open({ type: 'test', provider: result.id, setup: true, providerName: result.name });
      notify(p ? '服务配置已保存' : '服务配置已保存，运行测试即可验证连接');
    }}>
      <div className="form-grid"><Field label="服务名称"><input name="name" required maxLength={100} defaultValue={p?.name} placeholder="例如：研发 OpenAI" /></Field>
        <Field label="接入协议"><select value={protocol} disabled={Boolean(p)} onChange={(e) => {
          const selected = e.target.value;
          setProtocol(selected);
          setEndpoint(endpoints[selected]?.replace('{model}', model.trim().replace(/^models\//, '') || 'MODEL_ID') || '');
          setCredentialMode(isAgent(selected) ? 'none' : 'key');
        }}>{Object.entries(protocols).map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}</select></Field></div>
      <Field label={isAgent(protocol) ? 'Agent 标识' : '模型标识'}><input name="model" required disabled={Boolean(p)} maxLength={100} value={model} onChange={(e) => {
        const value = e.target.value;
        setModel(value);
        if (protocol === 'gemini' && endpoint === preset) setEndpoint(endpoints.gemini.replace('{model}', value.trim().replace(/^models\//, '') || 'MODEL_ID'));
      }} placeholder={isAgent(protocol) ? '例如：research-agent' : '填写供应商中启用的模型 ID'} /></Field>
      <Field label="API 端点" hint={spec.path}><input type="url" name="endpoint" required value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder={preset || 'https://gateway.example.com/agent'} /></Field>
      <div className="form-grid">
        <Field label="凭据方式"><select value={credentialMode} onChange={(e) => setCredentialMode(e.target.value)}><option value="key">输入 API Key</option><option value="env">环境变量</option><option value="none">无需认证</option></select></Field>
        {credentialMode !== 'none' && <Field label="认证头"><select name="authStyle" defaultValue={p?.auth_style || 'default'}><option value="default">协议默认</option><option value="bearer">Authorization Bearer</option></select></Field>}
      </div>
      {credentialMode === 'key' && <Field label="API Key" hint={p?.has_key ? '留空保留现有凭据。' : '服务端加密保存，保存后可直接验证连接。'}><input type="password" name="apiKey" required={!p?.has_key} maxLength={4096} autoComplete="new-password" placeholder={p?.has_key ? '已保存' : '粘贴提供商 API Key'} /></Field>}
      {credentialMode === 'env' && <Field label="凭据环境变量" hint="应用读取服务端环境变量。"><input name="credential" defaultValue={p?.credential} placeholder="MASSLINK_KEY_OPENAI" required pattern="MASSLINK_KEY_[A-Z0-9_]*" /></Field>}
      <div className="form-grid">
        <Field label="每日调用限额" hint="用于成本页计算限额利用率"><input name="dailyLimit" type="number" min="0" max="1000000000" defaultValue={p?.daily_limit || ''} placeholder="未配置" /></Field>
        <Field label="自动探测" hint={scopes.length ? '每次探测会产生调用和用量' : '创建实调用归属后可启用'}><select value={interval} disabled={!scopes.length} onChange={(e) => setInterval(Number(e.target.value))}><option value="0">关闭</option><option value="5">每 5 分钟</option><option value="15">每 15 分钟</option><option value="60">每 60 分钟</option></select></Field>
      </div>
      {interval > 0 && <Field label="探测用量归属"><select name="monitorScope" defaultValue={p?.monitor_scope} required><ScopeOptions scopes={scopes} /></select></Field>}
      {p && <Field label="服务状态"><select name="enabled" defaultValue={p.enabled ? 'on' : 'off'}><option value="on">启用</option><option value="off">停用</option></select></Field>}
    </Form>
  </Modal>;
}
function TestDialog({ dialog, data, source, close, open, notify, refresh }) {
  const providers = data.providers.filter((p) => p.enabled);
  const [provider, setProvider] = useState(dialog.provider || providers[0]?.id || '');
  const p = providers.find((item) => item.id === provider) || (!dialog.setup && providers[0]);
  const [kind, setKind] = useState('basic');
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  return <Modal title={dialog.setup ? '验证服务连接' : '新建接口测试'} description={source === 'demo' ? '在演示工作区运行模拟测试，报告会标明来源。' : '向服务端点发送请求，并保存结果、用量和报告。'} close={close}>
    {!p ? dialog.setup ? <div className="dialog-body"><Empty title={'正在加载 ' + dialog.providerName} /></div> : <NoProviders {...{ open }} /> : !data.scopes.length ? <NoScopes next={dialog} {...{ open }} /> : <Form close={close} label="运行测试" busyLabel="正在运行" onSubmit={async (v) => {
      const id = crypto.randomUUID();
      const result = await api('runs', { ...v, id, latencyLimit: optionalNumber(v.latencyLimit) });
      refresh(); notify(result.status === 'passed' ? '测试已通过，报告已保存' : '测试已结束，请查看报告');
      if (mounted.current) open({ type: 'report', item: result });
    }}>
      <Field label="测试名称"><input name="title" maxLength={100} placeholder="留空按模型与用例自动命名" /></Field>
      <div className="form-grid"><Field label="模型或 Agent"><select name="provider" value={p.id} onChange={(e) => { setProvider(e.target.value); setKind('basic'); }}><ProviderOptions providers={providers} /></select></Field>
        <Field label="测试用例"><select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>{caseChoices(p.protocol).map((id) => <option key={id} value={id}>{cases[id]}</option>)}</select></Field></div>
      <Field label="资源归属"><select name="scope"><ScopeOptions scopes={data.scopes} /></select></Field>
      {p.protocol !== 'mcp' && <Field label="测试提示词" hint={kind === 'stability' ? '相同用例连续运行 3 次，分别记录耗时与错误。' : kind === 'json' ? '断言回复为 JSON 对象，含字符串类型的 status。' : undefined}>
        <textarea name="prompt" maxLength={5000} rows="3" placeholder={kind === 'json' ? '{"status":"ok"}' : '请只回复 OK。'} /></Field>}
      <details className="case-assertions"><summary>验收条件（可选）</summary><div className="form-grid">
        {!isAgent(p.protocol) && <Field label="输出应包含" hint="按文本匹配，忽略大小写。"><input name="expectedText" maxLength={500} placeholder="例如 Paris" /></Field>}
        <Field label="单次耗时上限（ms）"><input type="number" min="1" max="60000" name="latencyLimit" placeholder="不设上限" /></Field>
      </div></details>
    </Form>}
  </Modal>;
}
function ReportDialog({ item, close, refresh, notify }) {
  const [notes, setNotes] = useState(item.notes);
  const [savedNotes, setSavedNotes] = useState(item.notes);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  async function saveNotes() {
    setSaving(true);
    setProblem('');
    try { const result = await api('runs', { id: item.id, notes }, 'PATCH'); setSavedNotes(result.notes); refresh(); notify('问题反馈已保存'); }
    catch (err) { setProblem(err.message); }
    finally { setSaving(false); }
  }
  return <Modal title={item.title} description="结构化测试报告" close={close} wide>
    <div className="dialog-body">
      <div className="report-summary"><Status value={item.status} /><span>{item.providerName} · {item.model}</span><span>{cases[item.kind]}</span><span>{date(item.at)}</span><span>{item.source === 'demo' ? '演示' : '实调用'}</span></div>
      <dl className="detail-grid"><dt>资源归属</dt><dd>{item.org} / {item.project} / {item.member}</dd><dt>最长耗时</dt><dd>{requests(item.latency)}</dd><dt>输入 / 输出</dt><dd>{int(item.input)} / {int(item.output)} Token</dd></dl>
      <div className="report-steps"><h3>调用明细</h3>{item.result.length ? item.result.map((r, i) => <section key={i} className="report-step">
        <strong>第 {i + 1} 次调用</strong><Status value={r.ok ? 'passed' : 'failed'} /><small>HTTP {r.http ?? '—'} · {requests(r.latency)} · {int(r.input)} / {int(r.output)} Token</small>
        {r.requestId && <small className="request-id">上游请求 ID {r.requestId}</small>}
        <p>{r.message}</p>{r.guidance && <p className="muted">{r.guidance}</p>}{r.preview && <pre>{r.preview}</pre>}
        {r.expectation && <small>预期包含「{r.expectation.text}」 · {r.expectation.matched ? '通过' : '未通过'}</small>}
        {r.latencyLimit != null && <small>单次耗时上限 {int(r.latencyLimit)} ms · {r.latencyOk ? '通过' : '超出上限'}</small>}
      </section>) : <p className="muted">尚无调用结果。</p>}</div>
      <Field label="问题反馈"><textarea rows="3" maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="记录复现条件、问题归因与后续处理" /></Field>
      {problem && <div className="inline-alert">{problem}</div>}
    </div>
    <div className="modal-footer"><Button onClick={saveNotes} disabled={saving || notes === savedNotes}>保存反馈</Button><Button icon={Download} primary onClick={() => download('MaaS-测试报告-' + item.id + '.md', reportText({ ...item, notes }))}>导出报告</Button></div>
  </Modal>;
}
function AnomalyDialog({ item, close, saved }) {
  const [action, setAction] = useState('reprice');
  return <Modal title="处理计费异常" description={item.providerName + ' · ' + item.anomaly + ' · ' + date(item.at)} close={close}>
    <Form close={close} label="提交处理" onSubmit={async (v) => {
      const result = await api('anomalies', { ...v, id: item.id, input: optionalNumber(v.input), output: optionalNumber(v.output) });
      saved('异常已处理，计量金额为 ' + money(result.amount, 6));
    }}>
      <Field label="处理方式"><select name="action" value={action} onChange={(e) => setAction(e.target.value)}><option value="reprice">补全用量并按原时点重算</option><option value="waive">免计费</option></select></Field>
      {action === 'reprice' && <div className="form-grid"><Field label="输入 Token"><input type="number" name="input" min="0" max="1000000000" defaultValue={item.input ?? ''} required /></Field><Field label="输出 Token"><input type="number" name="output" min="0" max="1000000000" defaultValue={item.output ?? ''} required /></Field></div>}
      <Field label="处理依据"><textarea name="note" rows="3" maxLength={500} placeholder="填写供应商记录、对账结论或免计费理由" required /></Field>
    </Form>
  </Modal>;
}
function SearchDialog({ data, close, open, navigate, pages }) {
  const [query, setQuery] = useState('');
  const match = (text) => text.toLowerCase().includes(query.trim().toLowerCase());
  const results = [
    ...pages.filter((p) => match(p.label)).map((p) => ({ id: p.id, label: p.label, type: '导航', action: () => { close(); navigate(p.id); } })),
    ...data.providers.filter((p) => match(p.name + p.model)).map((p) => ({ id: p.id, label: p.name, type: p.model, action: () => open({ type: 'providerDetail', item: p }) })),
    ...data.runs.filter((p) => match(p.title + p.model)).slice(0, 5).map((p) => ({ id: p.id, label: p.title, type: '测试', action: () => open({ type: 'report', item: p }) })),
  ].slice(0, 14);
  return <Modal title="搜索工作区" close={close}><div className="dialog-body search-dialog">
    <label className="search-box"><Search size={18} /><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} aria-label="搜索工作区" placeholder="输入页面、服务或测试名称" /></label>
    {results.length ? <div className="search-results">{results.map((r) => <button key={r.id} onClick={r.action}><span>{r.label}</span><small>{r.type}</small><ArrowUpRight size={15} /></button>)}</div> : <Empty title="找不到匹配项" text="试试其他关键词。" />}
  </div></Modal>;
}
