import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, ChevronRight, CircleAlert, CircleCheck, Clock3, Database, FlaskConical, Layers3, LoaderCircle, X } from 'lucide-react';
import { Chart, LineController, LineElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip } from 'chart.js';
import { cases, protocols } from '../shared/protocols';

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Filler, Tooltip);

export const int = (n) => n == null ? '—' : Number(n).toLocaleString('zh-CN');
export const compact = (n) => {
  if (n == null) return '—';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return int(n);
};
export const money = (n, digits = 2) => n == null ? '—' : '¥' + (n / 1e6).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const pct = (n) => n == null ? '—' : n.toFixed(2) + '%';
export const date = (at) => at ? new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(at) : '—';
export const localDay = (at = Date.now()) => new Date(at + 8 * 3600_000).toISOString().slice(0, 10);
export const segment = (time) => time.slice(5).replace('-', '/');
export const palette = ['#6359ea', '#39a7ee', '#27bc9a', '#f5ad55', '#a770ec', '#a5b1c5'];
export const requests = (n) => n == null ? '—' : int(n) + ' ms';

export const apiURL = (path) => import.meta.env.BASE_URL + 'api/' + path;

export async function api(path, data, method) {
  const res = await fetch(apiURL(path), data === undefined ? {} : {
    method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const body = await res.json();
  if (res.status === 401 && body.code === 'AUTH_REQUIRED') window.dispatchEvent(new Event('masslink-auth-required'));
  if (!res.ok) throw new Error(body.error || '请求失败');
  return body;
}
export function download(name, content, type = 'text/markdown;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function reportText(run) {
  const body = [
    '# ' + run.title, '', '- 测试 ID：' + run.id, '- 时间（UTC）：' + new Date(run.at).toISOString(),
    '- 数据来源：' + (run.source === 'demo' ? '演示数据' : '实际数据'),
    '- 服务与模型：' + run.providerName + ' / ' + run.model, '- 协议：' + protocols[run.protocol]?.name,
    '- 归属：' + [run.org, run.project, run.member].join(' / '), '- 用例：' + cases[run.kind],
    '- 结论：' + (statusLabels[run.status] || run.status), '- 最长耗时：' + requests(run.latency),
    '- 输入 / 输出 Token：' + int(run.input) + ' / ' + int(run.output), '',
    '## 调用明细', '',
    ...run.result.flatMap((item, i) => [
      '### 第 ' + (i + 1) + ' 次调用', '',
      '- 验证结果：' + (item.ok ? '通过' : '失败'),
      '- HTTP：' + (item.http ?? '—') + ' · 耗时 ' + requests(item.latency),
      ...(item.requestId ? ['- 上游请求 ID：' + item.requestId] : []),
      '- SSE / JSON 帧数：' + (item.frames ?? '—'),
      '- 输入 / 输出 Token：' + int(item.input) + ' / ' + int(item.output),
      '- 问题定位：' + item.message, ...(item.guidance ? ['- 排查方向：' + item.guidance] : []), '', item.preview ? '响应摘要\n\n' + item.preview : '', '',
      ...(item.expectation ? ['- 预期包含「' + item.expectation.text + '」 · ' + (item.expectation.matched ? '通过' : '未通过')] : []),
      ...(item.latencyLimit != null ? ['- 单次耗时上限 ' + int(item.latencyLimit) + ' ms · ' + (item.latencyOk ? '通过' : '超出上限')] : []), '',
    ]),
    '## 问题反馈', '', run.notes || '暂无反馈。', '',
  ];
  return body.join('\n');
}

export function ProviderMark({ item, size = '' }) {
  const glyphs = { openai: '✺', anthropic: 'A', qwen: '❖', gemini: '✦' };
  const icon = glyphs[item.id || item.provider] ?? ((item.providerName || item.name)?.[0] || 'M').toUpperCase();
  return <span aria-hidden="true" className={`provider-mark ${item.tone || 'blue'} ${size}`}>{icon}</span>;
}
const statusLabels = { passed: '已通过', failed: '未通过', running: '进行中', interrupted: '已中断', healthy: '正常', degraded: '需关注', idle: '待观测', disabled: '已停用' };
export function Status({ value }) {
  const hue = { passed: 'green', failed: 'red', running: 'blue', healthy: 'green', degraded: 'orange', interrupted: 'orange' }[value] || 'gray';
  return <span className={'status ' + hue}><i />{statusLabels[value] || value}</span>;
}
export function Empty({ title = '暂无数据', text, icon: Icon = Database, action }) {
  return <div className="empty"><span className="empty-icon"><Icon size={23} /></span><strong>{title}</strong>{text && <p>{text}</p>}{action}</div>;
}
export function Button({ children, icon: Icon, primary, className = '', ...props }) {
  return <button className={`button ${primary ? 'primary' : ''} ${className}`} {...props}>{Icon && <Icon size={16} />} {children}</button>;
}
export function LinkButton({ children, onClick }) {
  return <button className="text-button" onClick={onClick}>{children}<ChevronRight size={15} /></button>;
}
export function Panel({ title, subtitle, actions, children, className = '' }) {
  return <section className={'panel ' + className}>
    {title && <header className="panel-header"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{actions}</header>}
    {children}
  </section>;
}
export function Metric({ title, value, suffix, icon: Icon, tone, delta, inverse = false, note = '较上一周期' }) {
  const good = inverse ? delta <= 0 : delta >= 0;
  const Arrow = delta < 0 ? ArrowDownRight : ArrowUpRight;
  return <article className="metric">
    <div className="metric-header"><span>{title}</span><span className={'metric-icon ' + tone}><Icon size={19} strokeWidth={1.9} /></span></div>
    <div className="metric-value">{value}{suffix && <small>{suffix}</small>}</div>
    <div className="metric-foot">{delta != null && (Math.abs(delta) >= .05 ? <span className={'delta ' + (good ? 'up' : 'down')}><Arrow size={13} />{Math.abs(delta).toFixed(1)}%</span> : <span className="delta">持平</span>)}<span>{note}</span></div>
  </article>;
}
export function LineChart({ rows, metric }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!rows.length) return;
    const ctx = ref.current.getContext('2d');
    const map = {
      calls: [{ name: '本周期调用', read: (p) => p.calls }, { name: '上一周期', read: (p) => p.previousCalls }],
      tokens: [{ name: '输入 Token', read: (p) => p.input }, { name: '输出 Token', read: (p) => p.output }],
      cost: [{ name: '已计量成本', read: (p) => p.amount / 1e6 }, { name: '已出账成本', read: (p) => p.billed / 1e6 }],
    };
    const colors = ['#6256e9', '#34b6c8'];
    const chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: rows.map((p) => segment(p.date)),
        datasets: map[metric].map((series, i) => ({
          label: series.name, data: rows.map(series.read), fill: i === 0, tension: .37,
          borderColor: colors[i], borderWidth: i === 0 ? 2.7 : 1.8, borderDash: i === 1 ? [5, 4] : [],
          backgroundColor: ({ chart: c }) => {
            const gradient = c.ctx.createLinearGradient(0, 8, 0, c.chartArea?.bottom ?? 190);
            gradient.addColorStop(0, '#6d61f32e');
            gradient.addColorStop(1, '#6d61f303');
            return gradient;
          },
          pointRadius: rows.length === 1 ? 5 : 0, pointHoverRadius: 5, pointHoverBorderWidth: 2,
          pointHoverBorderColor: '#fff', pointHoverBackgroundColor: colors[i],
        })),
      },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        layout: { padding: { left: 3, right: 9, top: 7 } },
        scales: {
          x: { grid: { display: false }, border: { color: '#e9edf5' }, ticks: { color: '#78839a', maxTicksLimit: 8, maxRotation: 0, padding: 10, font: { family: 'Inter Variable', size: 11 } } },
          y: { beginAtZero: true, suggestedMax: metric === 'calls' && rows.length === 7 ? 30000 : undefined,
            grid: { color: '#edf0f6', drawTicks: false }, border: { display: false, dash: [4, 4] },
            ticks: { maxTicksLimit: 6, color: '#78839a', padding: 10, font: { family: 'Inter Variable', size: 11 }, callback: (n) => metric === 'cost' ? '¥' + compact(n) : compact(n).replace('.0K', 'K') },
          },
        },
        plugins: { tooltip: { backgroundColor: '#172039', titleFont: { size: 12 }, padding: 11, boxPadding: 4, usePointStyle: true,
          callbacks: { label: ({ dataset, raw }) => ' ' + dataset.label + '  ' + (metric === 'cost' ? money(raw * 1e6) : int(raw)) },
        } },
      },
    });
    return () => chart.destroy();
  }, [rows, metric]);
  return <div className="chart-canvas"><canvas ref={ref} aria-label="按日展示模型调用趋势" role="img" /></div>;
}

export function Trend({ rows }) {
  const [metric, setMetric] = useState('calls');
  const series = { calls: ['本周期调用', '上一周期'], tokens: ['输入 Token', '输出 Token'], cost: ['已计量成本', '已出账成本'] }[metric];
  return <Panel className="trend-panel" title="模型调用趋势" subtitle="按日查看模型服务的调用表现" actions={<select className="compact-select" aria-label="趋势指标" value={metric} onChange={(e) => setMetric(e.target.value)}><option value="calls">调用次数</option><option value="tokens">Token 用量</option><option value="cost">调用成本</option></select>}>
    <div className="chart-legend">{series.map((label, i) => <span key={label}><i className={i ? 'dash' : ''} />{label}</span>)}</div>
    <LineChart rows={rows} metric={metric} />
  </Panel>;
}

export function Donut({ groups }) {
  const values = groups.slice(0, 5);
  if (groups.length > 5) values.push({ name: '其他', amount: groups.slice(5).reduce((sum, x) => sum + x.amount, 0) });
  const total = values.reduce((sum, g) => sum + g.amount, 0);
  let percent = 0;
  const fill = values.map((g, i) => {
    const start = percent;
    percent += total ? g.amount / total * 100 : 0;
    return palette[i] + ' ' + start + '% ' + percent + '%';
  }).join(', ');
  return total ? <div className="donut-wrap">
    <div className="donut" style={{ background: 'conic-gradient(' + fill + ')' }}><div><small>总成本</small><strong>{money(total)}</strong></div></div>
    <div className="donut-legend">{values.map((g, i) => <div key={g.name}><span style={{ background: palette[i] }} /><span title={g.name}>{g.name}</span><b>{(g.amount / total * 100).toFixed(1)}%</b></div>)}</div>
  </div> : <Empty title="暂无已计量成本" text="有费率且完成计量的事件会出现在这里。" />;
}

export function Modal({ title, description, close, children, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className={'modal' + (wide ? ' wide' : '')} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === e.currentTarget && e.nativeEvent.offsetX < 0) close(); }}>
    <div className="modal-top"><div><h2>{title}</h2>{description && <p>{description}</p>}</div><button className="icon-button" aria-label="关闭" onClick={close}><X size={20} /></button></div>
    {children}
  </dialog>;
}
export function Form({ onSubmit, close, children, label = '保存', busyLabel = '正在保存' }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try { await onSubmit(data); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  return <form onSubmit={submit} className="form"><fieldset disabled={busy}>{children}</fieldset>
    {error && <div className="inline-alert"><CircleAlert size={16} />{error}</div>}
    <div className="modal-footer"><Button type="button" onClick={close}>{busy ? '返回' : '取消'}</Button><Button primary type="submit" disabled={busy} icon={busy ? LoaderCircle : Check}>{busy ? busyLabel : label}</Button></div>
  </form>;
}
export function Field({ label, hint, children }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function RunTable({ items, inspect, compactView }) {
  if (!items.length) return <Empty title="暂无测试记录" text="运行测试后，可在这里查看结果和问题反馈。" icon={FlaskConical} />;
  return <div className="table-wrap"><table><thead><tr><th>测试任务</th><th>状态</th>{!compactView && <th>用例</th>}<th>耗时</th><th>测试时间</th><th><span className="sr-only">详情</span></th></tr></thead><tbody>
    {items.map((item) => <tr key={item.id} onClick={() => inspect(item)}>
      <td><div className="table-entity"><ProviderMark item={item} size="mini" /><div><button className="table-title" onClick={(e) => { e.stopPropagation(); inspect(item); }}>{item.title}</button><small>{item.model}</small></div></div></td>
      <td><Status value={item.status} /></td>{!compactView && <td>{cases[item.kind]}</td>}<td className="numeric">{requests(item.latency)}</td><td className="muted numeric">{date(item.at)}</td><td><ChevronRight size={15} className="row-arrow" /></td>
    </tr>)}
  </tbody></table></div>;
}

export { ArrowUpRight, Check, CircleAlert, CircleCheck, Clock3, Layers3 };
