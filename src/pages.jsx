import React, { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, Boxes, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Coins, Download, FileCode2, FlaskConical, Gauge, GitCompareArrows, ListFilter, Plus, ReceiptText, Search, Server, Wallet } from 'lucide-react';
import { cases, protocols, protocolReport } from '../shared/protocols';
import { Button, Donut, Empty, LinkButton, Metric, Panel, ProviderMark, RunTable, Status, Trend, api, apiURL, compact, date, download, int, localDay, money, palette, pct, requests } from './ui';

const equal = (value, base) => value == null || base == null || base === 0 ? null : (value - base) / base * 100;
const daysLabel = { 1: '今日', 7: '最近 7 天', 30: '最近 30 天' };

export function Range({ days, setDays }) {
  return <label className="range"><CalendarDays size={16} /><select value={days} aria-label="统计时间范围" onChange={(e) => setDays(Number(e.target.value))}>
    {Object.entries(daysLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
  </select></label>;
}
export function PageTitle({ title, description, actions, flag }) {
  return <div className="page-title"><div><div className="page-title-line"><h1>{title}</h1>{flag}</div><p>{description}</p></div><div className="page-actions">{actions}</div></div>;
}
export function Overview({ data, days, setDays, source, changeSource, navigate, open }) {
  const { stats, previous, providers, groups, trend, runs } = data;
  const serviceCount = providers.filter((p) => p.status === 'healthy').length;
  return <>
    <PageTitle title="运营总览" description="追踪模型调用、服务健康与资源成本。" flag={source === 'demo' ? <button className="demo-flag" onClick={() => changeSource('live')}>配置实调用 <ArrowUpRight size={12} /></button> : <span className="live-tag"><i />实时监控</span>}
      actions={<><Range days={days} setDays={setDays} /><Button primary icon={Plus} onClick={() => open({ type: 'test' })}>新建测试</Button></>} />
    {source === 'live' && (!data.scopes.length || !providers.some((p) => p.rate) || !runs.some((r) => r.status === 'passed')) && <SetupGuide {...{ data, open }} />}
    <div className="metrics-grid">
      <Metric title="模型调用总量" value={int(stats.calls)} suffix="次" icon={Activity} tone="purple" delta={equal(stats.calls, previous.calls)} />
      <Metric title="调用成功率" value={stats.success == null ? '—' : stats.success.toFixed(2)} suffix={stats.success == null ? '' : '%'} icon={CircleCheck} tone="green" delta={equal(stats.success, previous.success)} />
      <Metric title="P95 响应耗时" value={int(stats.latency)} suffix={stats.latency == null ? '' : 'ms'} icon={Gauge} tone="blue" delta={equal(stats.latency, previous.latency)} inverse />
      <Metric title="累计调用成本" value={money(stats.amount)} icon={Wallet} tone="orange" delta={equal(stats.amount, previous.amount)} />
    </div>
    <div className="dashboard-grid">
      <Trend rows={trend} />
      <Panel title="服务健康" subtitle={providers.length ? serviceCount + ' / ' + providers.length + ' 个服务运行正常' : '当前工作区可观测服务'} className="health-panel"
        actions={<span className="panel-icon"><Activity size={18} /></span>}>
        <div className="health-list">{providers.length ? providers.slice(0, 4).map((item) => <button key={item.id} className="health-row" onClick={() => open({ type: 'providerDetail', item })}>
          <ProviderMark item={item} /><div className="health-name"><b>{item.name}</b><span>{item.model}</span></div><Status value={item.status} />
        </button>) : <Empty title="尚未接入服务" text="添加模型或 Agent 接口开始观测。" icon={Server} />}</div>
        <footer className="panel-footer"><LinkButton onClick={() => navigate('providers')}>查看全部服务</LinkButton></footer>
      </Panel>
      <Panel title="最近测试" subtitle="跟踪接口验证、稳定性和协议兼容性" className="recent-panel" actions={<LinkButton onClick={() => navigate('tests')}>全部测试</LinkButton>}>
        <RunTable items={runs.slice(0, 4)} inspect={(item) => open({ type: 'report', item })} compactView />
      </Panel>
      <Panel title="组织成本分布" subtitle="本周期按组织归集的已计量成本" className="cost-panel" actions={<span className="panel-icon"><Coins size={18} /></span>}>
        <Donut groups={groups.org} />
        <footer className="panel-footer"><LinkButton onClick={() => navigate('costs')}>查看成本分析</LinkButton></footer>
      </Panel>
    </div>
  </>;
}

function SetupGuide({ data, open }) {
  const provider = data.providers.find((p) => p.enabled);
  const stages = [
    { title: '资源归属', detail: '创建组织、项目和用户', done: data.scopes.length > 0, icon: Boxes, action: { type: 'scope' } },
    { title: '连接服务', detail: '填写模型端点和 API Key', done: Boolean(provider), icon: Server, action: { type: 'provider' } },
    { title: '配置费率', detail: '设置输入和输出单价', done: data.providers.some((p) => p.rate), icon: Coins, action: { type: 'rate', provider: provider?.id } },
    { title: '首次验证', detail: '调用模型并生成报告', done: data.runs.some((r) => r.status === 'passed'), icon: FlaskConical, action: { type: 'test', provider: provider?.id } },
  ];
  return <Panel title="实调用接入" subtitle="完成配置后即可用真实数据验证接口与成本口径" className="setup-guide">
    <div className="setup-steps">{stages.map(({ title, detail, done, icon: Icon, action }) => <button key={title} type="button" className="setup-step" onClick={() => open(action)}>
      <span className={'metric-icon ' + (done ? 'green' : 'purple')}>{done ? <CircleCheck size={17} /> : <Icon size={17} />}</span><span><b>{title}</b><small>{done ? '已配置' : detail}</small></span><ChevronRight size={14} />
    </button>)}</div>
  </Panel>;
}

export function Providers({ data, open }) {
  const [needle, setNeedle] = useState('');
  const [kind, setKind] = useState('');
  const matches = data.providers.filter((p) => (!kind || protocols[p.protocol].type === kind) && [p.name, p.model, p.protocol].join(' ').toLowerCase().includes(needle.toLowerCase()));
  return <>
    <PageTitle title="模型服务" description="管理云模型与 Agent 接入，查看接口健康与最近调用。" actions={<Button primary icon={Plus} onClick={() => open({ type: 'provider' })}>接入服务</Button>} />
    <Panel title="服务列表" subtitle={data.providers.length + ' 个已配置服务'} actions={<div className="filters"><SearchBox value={needle} setValue={setNeedle} placeholder="搜索服务或模型" /><select className="compact-select" aria-label="服务类型" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">全部类型</option><option>模型</option><option>Agent</option></select></div>}>
      {matches.length ? <div className="table-wrap"><table><thead><tr><th>服务 / 模型</th><th>接入协议</th><th>健康状态</th><th>成功率</th><th>P95 耗时</th><th>最近观测</th><th>操作</th></tr></thead><tbody>{matches.map((p) => <tr key={p.id}>
        <td><div className="table-entity"><ProviderMark item={p} /><div><b>{p.name}</b><small>{p.model}</small></div></div></td><td><span className="chip">{protocols[p.protocol].name}</span></td>
        <td><Status value={p.status} /></td><td className="numeric">{pct(p.stats.success)}</td><td className="numeric">{requests(p.stats.latency)}</td><td className="muted numeric">{date(p.latest)}</td>
        <td><div className="row-actions"><button className="inline-link" onClick={() => open({ type: 'providerDetail', item: p })}>详情</button><button className="inline-link" disabled={!p.enabled} onClick={() => open({ type: 'test', provider: p.id })}>测试</button></div></td>
      </tr>)}</tbody></table></div> : <Empty title={data.providers.length ? '没有匹配的服务' : '尚未配置实调用服务'} text={data.providers.length ? '尝试清除筛选条件。' : '接入模型或 Agent 的完整 API 端点后即可发起测试。'} icon={Server} />}
    </Panel>
  </>;
}
function SearchBox({ value, setValue, placeholder }) {
  return <label className="search-box"><Search size={16} /><input value={value} onChange={(e) => setValue(e.target.value)} aria-label={placeholder} placeholder={placeholder} /></label>;
}
export function Tests({ data, open }) {
  const [filter, setFilter] = useState('');
  const [needle, setNeedle] = useState('');
  const items = data.runs.filter((r) => (!filter || r.status === filter) && [r.title, r.providerName, r.model].join(' ').toLowerCase().includes(needle.toLowerCase()));
  return <>
    <PageTitle title="测试实验室" description="验证模型与 Agent 接口，记录用例结果并导出测试报告。" actions={<Button primary icon={Plus} onClick={() => open({ type: 'test' })}>新建测试</Button>} />
    <div className="mini-metrics">{[
      ['测试记录', data.runs.length, FlaskConical, 'purple'], ['已通过', data.runs.filter((p) => p.status === 'passed').length, CircleCheck, 'green'],
      ['未通过 / 已中断', data.runs.filter((p) => ['failed', 'interrupted'].includes(p.status)).length, CircleAlert, 'orange'],
    ].map(([title, value, icon, tone]) => <Metric key={title} title={title} value={value} icon={icon} tone={tone} note="最近 100 条记录" />)}</div>
    <Panel title="测试记录" subtitle="打开记录可查看调用明细、编辑反馈与导出报告" actions={<div className="filters"><SearchBox value={needle} setValue={setNeedle} placeholder="搜索测试名称" /><select className="compact-select" value={filter} aria-label="测试状态" onChange={(e) => setFilter(e.target.value)}><option value="">全部状态</option><option value="passed">已通过</option><option value="failed">未通过</option><option value="running">进行中</option><option value="interrupted">已中断</option></select></div>}>
      <RunTable items={items} inspect={(item) => open({ type: 'report', item })} />
    </Panel>
  </>;
}

export function Protocols({ open }) {
  const [type, setType] = useState('');
  const rows = Object.values(protocols).filter((p) => !type || p.type === type);
  return <>
    <PageTitle title="协议对比" description="比较模型服务和 Agent 协议的认证、响应、用量口径与兼容边界。"
      actions={<Button primary icon={Download} onClick={() => download('MaaS-接口协议对比.md', protocolReport(rows))}>导出对比文档</Button>} />
    <Panel title="协议对比矩阵" subtitle="基于供应商与协议规范的公开接口文档" actions={<Tabs value={type} setValue={setType} options={[[ '', '全部协议'], ['模型', '模型'], ['Agent', 'Agent']]} />}>
      <div className="table-wrap"><table className="protocol-table"><thead><tr><th>协议 / 端点</th><th>认证方式</th><th>流式机制</th><th>用量口径</th><th>操作</th></tr></thead><tbody>{rows.map((p) => <tr key={p.title}>
        <td><div className="table-entity"><span className="metric-icon purple"><FileCode2 size={17} /></span><div><b>{p.title}</b><small>{p.path}</small></div></div></td><td>{p.auth}</td><td>{p.stream}</td><td>{p.usage}</td><td><button className="inline-link" onClick={() => open({ type: 'protocol', item: p })}>查看</button></td>
      </tr>)}</tbody></table></div>
    </Panel>
    <Panel title="接口标准化建议" className="standards-panel"><div className="guidelines">
      <div><GitCompareArrows size={19} /><b>统一请求与响应</b><p>在适配层统一服务、模型、请求 ID、耗时与错误类别，保留各协议的原始状态和能力字段。</p></div>
      <div><Gauge size={19} /><b>统一计量事件</b><p>分开记录输入与输出 Token，通过事件 ID 去重，按调用发生时间选择费率版本。</p></div>
      <div><ListFilter size={19} /><b>按能力验证</b><p>将文本、流式输出、JSON 结构与 Agent 任务响应拆成独立的协议断言。</p></div>
    </div></Panel>
  </>;
}
export function Tabs({ value, setValue, options }) {
  return <div className="tabs">{options.map(([id, label]) => <button type="button" key={id} aria-pressed={value === id} className={value === id ? 'selected' : ''} onClick={() => setValue(id)}>{label}</button>)}</div>;
}

export function Usage({ data, source, days, setDays, open, version }) {
  const [tab, setTab] = useState('events');
  const [filters, setFilters] = useState({ provider: '', org: '', state: '' });
  const [page, setPage] = useState(1);
  const [listing, setListing] = useState({ rows: [], page: 1, count: 0, pageSize: 25 });
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const query = new URLSearchParams({ source, days, ...filters });
  const exportPath = apiURL('export/usage?' + query);
  const listingPath = 'usage?' + query + '&page=' + page;
  useEffect(() => {
    let current = true;
    if (tab !== 'events') return;
    async function load() {
      if (current) { setLoading(true); setFailure(''); }
      try {
        const result = await api(listingPath);
        if (current) setListing(result);
      } catch (err) { if (current) setFailure(err.message); }
      finally { if (current) setLoading(false); }
    }
    load();
    return () => { current = false; };
  }, [listingPath, tab, version, data.stats.calls, data.anomalyCount]);
  const setFilter = (key, value) => { setFilters((old) => ({ ...old, [key]: value })); setPage(1); };
  const orgs = [...new Set(data.scopes.map((scope) => scope.org))];
  const s = data.stats;
  const scopeRows = data.scopes;
  return <>
    <PageTitle title="用量统计" description="查看调用事件、Token 用量与组织、项目、用户归属。" actions={<><Range days={days} setDays={(value) => { setPage(1); setDays(value); }} /><Button icon={Download} onClick={() => { location.href = exportPath; }}>导出用量</Button><Button primary icon={Plus} onClick={() => open({ type: 'usage' })}>录入用量</Button></>} />
    <div className="metrics-grid">
      <Metric title="调用次数" value={int(s.calls)} icon={Activity} tone="purple" note={data.from + ' 至 ' + data.to} />
      <Metric title="输入 Token" value={compact(s.input)} icon={ArrowUpRight} tone="blue" note="供应商已上报" />
      <Metric title="输出 Token" value={compact(s.output)} icon={Boxes} tone="green" note="供应商已上报" />
      <Metric title="待处理计量异常" value={s.pending} icon={CircleAlert} tone="orange" note="当前统计周期" />
    </div>
    <Panel title={tab === 'events' ? '用量流水' : '资源归属'} subtitle={tab === 'events' ? '当前筛选共 ' + listing.count + ' 条记录' : '组织、项目和用户的归属组合'}
      actions={<div className="filters"><Tabs value={tab} setValue={setTab} options={[[ 'events', '用量流水'], ['scopes', '资源归属']]} />{tab === 'scopes' && <Button icon={Plus} onClick={() => open({ type: 'scope' })}>新增归属</Button>}</div>}>
      {tab === 'events' && <div className="usage-filter">
        <ListFilter size={16} />
        <select className="compact-select" aria-label="筛选服务" value={filters.provider} onChange={(e) => setFilter('provider', e.target.value)}>
          <option value="">全部服务</option>{data.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="compact-select" aria-label="筛选组织" value={filters.org} onChange={(e) => setFilter('org', e.target.value)}>
          <option value="">全部组织</option>{orgs.map((org) => <option key={org}>{org}</option>)}
        </select>
        <select className="compact-select" aria-label="筛选计量状态" value={filters.state} onChange={(e) => setFilter('state', e.target.value)}>
          <option value="">全部计量状态</option><option value="pending">待处理</option><option value="unbilled">已计量未出账</option><option value="billed">已出账</option>
        </select>
      </div>}
      {tab === 'events' ? failure ? <Empty icon={CircleAlert} title="无法读取用量流水" text={failure} /> : loading ? <Empty title="正在读取用量流水" /> :
        listing.rows.length ? <><div className="table-wrap"><table><thead><tr><th>时间 / 事件</th><th>服务</th><th>归属</th><th>调用</th><th>输入 / 输出 Token</th><th>成本</th><th>状态</th></tr></thead><tbody>{listing.rows.map((e) => <tr key={e.id}>
        <td><b className="numeric">{date(e.at)}</b><small className="mono ellipsis" title={e.id}>{e.id}</small></td><td>{e.providerName}</td><td>{e.project}<small>{e.org} · {e.member}</small></td>
        <td>{int(e.calls)}</td><td className="numeric">{int(e.input)} / {int(e.output)}</td><td className="numeric">{money(e.amount, 4)}</td>
        <td>{e.anomaly && !e.resolved ? <button className="status orange" onClick={() => open({ type: 'anomaly', item: e })}><i />{e.anomaly}</button> : <span className={'status ' + (e.bill ? 'purple' : 'green')}><i />{e.bill ? '已出账' : '已计量'}</span>}</td>
      </tr>)}</tbody></table></div><footer className="usage-pagination">
        <span>{(listing.page - 1) * listing.pageSize + 1}–{Math.min(listing.page * listing.pageSize, listing.count)} / {listing.count}</span>
        <Button icon={ChevronLeft} onClick={() => setPage(listing.page - 1)} disabled={listing.page <= 1}>上一页</Button>
        <Button icon={ChevronRight} onClick={() => setPage(listing.page + 1)} disabled={listing.page * listing.pageSize >= listing.count}>下一页</Button>
      </footer></> : <Empty title="没有符合条件的用量记录" text="调整筛选条件，或发起测试后查看新用量。" /> :
        scopeRows.length ? <div className="table-wrap"><table><thead><tr><th>组织</th><th>项目</th><th>用户</th><th>归属 ID</th></tr></thead><tbody>{scopeRows.map((s) => <tr key={s.id}><td>{s.org}</td><td>{s.project}</td><td>{s.member}</td><td className="mono">{s.id}</td></tr>)}</tbody></table></div> :
          <Empty title="此工作区还没有资源归属" text="建立归属后即可按组织、项目和用户核算成本。" />}
    </Panel>
  </>;
}

export function Billing({ data, source, version, open }) {
  const [tab, setTab] = useState('bills');
  const [record, setRecord] = useState({ bills: [], rates: [], error: '' });
  useEffect(() => {
    let mounted = true;
    Promise.all([api('bills?source=' + source), api('rates?source=' + source)]).then(([bills, rates]) => {
      if (mounted) setRecord({ bills, rates, error: '' });
    }).catch((err) => { if (mounted) setRecord({ bills: [], rates: [], error: err.message }); });
    return () => { mounted = false; };
  }, [source, version]);
  return <>
    <PageTitle title="计费与账单" description="管理费率版本、按组织生成账单并处理计量异常。" actions={<><Button icon={Plus} onClick={() => open({ type: 'rate' })}>配置费率</Button><Button primary icon={ReceiptText} onClick={() => open({ type: 'bill' })}>生成账单</Button></>} />
    {record.error && <p className="inline-alert">{record.error}</p>}
    <Panel title={{ bills: '组织账单', rates: '费率版本', anomalies: '计费异常' }[tab]} subtitle={{ bills: '按自然月出账 · CNY', rates: '按事件发生时间选择生效费率，金额以元 / 百万 Token 计', anomalies: data.anomalyCount + ' 条异常待处理，处理记录保留依据' }[tab]}
      actions={<Tabs value={tab} setValue={setTab} options={[['bills', '账单'], ['rates', '费率'], ['anomalies', '计费异常' + (data.anomalyCount ? ' ' + data.anomalyCount : '')]]} />}>
      {tab === 'bills' && (record.bills.length ? <div className="table-wrap"><table><thead><tr><th>账期</th><th>组织</th><th>类型</th><th>条目</th><th>账单金额</th><th>生成时间</th><th>操作</th></tr></thead><tbody>{record.bills.map((b) => <tr key={b.id}>
        <td><b>{b.month}</b></td><td>{b.org}</td><td><span className="chip">{b.kind === 'regular' ? '月度账单' : '补充账单'}</span></td><td>{b.items}</td><td className="numeric">{money(b.total)}</td><td>{date(b.created)}</td><td><a className="inline-link" href={apiURL('export/bill?id=' + encodeURIComponent(b.id))}>下载明细</a></td>
      </tr>)}</tbody></table></div> : <Empty title="暂无组织账单" text="选择已结束月份生成账单。待处理异常可在处理后补充出账。" icon={ReceiptText} />)}
      {tab === 'rates' && (record.rates.length ? <div className="table-wrap"><table><thead><tr><th>服务</th><th>模型</th><th>生效日期</th><th>输入单价</th><th>输出单价</th><th>费率版本</th></tr></thead><tbody>{record.rates.map((r) => <tr key={r.id}>
        <td><b>{r.providerName}</b></td><td>{r.model}</td><td>{r.effective ? localDay(r.effective) : '演示默认'}</td><td>{money(r.input, 6)}</td><td>{money(r.output, 6)}</td><td className="mono ellipsis" title={r.id}>{r.id}</td>
      </tr>)}</tbody></table></div> : <Empty title="暂无费率版本" text="为实调用服务配置输入与输出单价。" icon={Coins} />)}
      {tab === 'anomalies' && (data.anomalies.length ? <div className="table-wrap"><table><thead><tr><th>事件</th><th>服务</th><th>异常类型</th><th>处理状态</th><th>处理依据</th><th>操作</th></tr></thead><tbody>{data.anomalies.map((e) => <tr key={e.id}>
        <td className="mono ellipsis" title={e.id}>{e.id}</td><td>{e.providerName}</td><td>{e.anomaly}</td><td><span className={'status ' + (e.resolved ? 'green' : 'orange')}><i />{e.resolved ? '已处理' : '待处理'}</span></td><td className="ellipsis" title={e.resolution}>{e.resolution || '—'}</td>
        <td>{!e.resolved && <button className="inline-link" onClick={() => open({ type: 'anomaly', item: e })}>处理</button>}</td>
      </tr>)}</tbody></table></div> : <Empty title="暂无计费异常" text="缺少用量或费率的事件会在这里提醒。" icon={CircleCheck} />)}
    </Panel>
  </>;
}

const dimNames = { org: '组织', project: '项目', member: '用户', provider: '服务' };
export function Costs({ data, days, setDays }) {
  const [by, setBy] = useState('org');
  const rows = data.groups[by];
  const s = data.stats;
  const share = (amount, total) => total ? amount / total * 100 : 0;
  const utilization = (p) => p.capacity ? pct(share(p.calls, p.capacity)) : '—';
  const exportCosts = () => {
    const csvCell = (n) => '"' + (/^\s*[=+\-@]/.test(String(n)) ? "'" : '') + String(n).replaceAll('"', '""') + '"';
    download('MaaS-成本分摊-' + data.from + '-' + data.to + '.csv', '\uFEFF' + [
      [dimNames[by], '调用次数', '成功次数', '输入 Token', '输出 Token', '已计量成本 CNY', '已出账 CNY', '未处理异常', '成本占比', ...(by === 'provider' ? ['配置限额利用率'] : [])],
      ...rows.map((p) => [p.name, p.calls, p.ok, p.input, p.output, (p.amount / 1e6).toFixed(6), (p.billed / 1e6).toFixed(6), p.pending, share(p.amount, s.amount).toFixed(2) + '%',
        ...(by === 'provider' ? [utilization(p)] : [])]),
    ].map((arr) => arr.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  };
  return <>
    <PageTitle title="成本分析" description="按组织、项目、用户或服务归集成本，比较调用份额和支出份额。" actions={<><Range days={days} setDays={setDays} /><Button primary icon={Download} onClick={exportCosts}>导出分摊报表</Button></>} />
    <div className="mini-metrics">
      <Metric title="已计量成本" value={money(s.amount)} icon={Wallet} tone="purple" note="包括已出账与未出账" />
      <Metric title="已出账成本" value={money(s.billed)} icon={ReceiptText} tone="blue" note="统计区间内的已出账事件" />
      <Metric title="平均每千次调用成本" value={s.calls ? money(s.amount * 1000 / s.calls) : '—'} icon={Gauge} tone="green" note="已计量成本 ÷ 总调用数 × 1,000" />
    </div>
    <Panel title="成本分摊" subtitle={by === 'provider' ? '限额利用率 = 周期调用次数 ÷（配置的每日调用限额 × 天数）' : '调用占比用于衡量各归属的服务使用份额'} actions={<Tabs value={by} setValue={setBy} options={Object.entries(dimNames)} />}>
      {rows.length ? <div className="table-wrap"><table><thead><tr><th>{dimNames[by]}</th><th>调用次数</th><th>调用占比</th><th>成功率</th><th>Token</th><th>已计量成本</th><th>成本占比</th>{by === 'provider' && <th>限额利用率</th>}</tr></thead><tbody>{rows.map((p, i) => <tr key={p.id || p.name}>
        <td><b>{p.name}</b></td><td>{int(p.calls)}</td><td>{pct(share(p.calls, s.calls))}</td><td>{pct(p.success)}</td><td>{compact(p.input + p.output)}</td><td className="numeric">{money(p.amount)}</td>
        <td><div className="bar-cell"><span><i style={{ width: share(p.amount, s.amount) + '%', background: palette[i % palette.length] }} /></span><b>{pct(share(p.amount, s.amount))}</b></div></td>
        {by === 'provider' && <td className="numeric">{utilization(p)}</td>}
      </tr>)}</tbody></table></div> : <Empty title="当前统计周期暂无成本数据" text="运行模型测试或录入用量，计量后按归属自动分摊。" icon={Wallet} />}
    </Panel>
  </>;
}
