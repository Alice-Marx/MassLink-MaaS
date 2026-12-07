import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, Bell, Blocks, ChartNoAxesCombined, Check, ChevronDown, ChevronRight, ChevronsUpDown, CircleAlert, FlaskConical, GitCompareArrows, LayoutDashboard, Layers3, LogOut, Menu, PanelTop, ReceiptText, Search, Server, Wallet, X } from 'lucide-react';
import '@fontsource-variable/inter';
import './styles.css';
import { AppDialog } from './dialogs';
import { Billing, Costs, Overview, Protocols, Providers, Tests, Usage } from './pages';
import { api, Button, Empty } from './ui';
import { SessionGate } from './login';

const groups = [
  { label: '工作台', pages: [{ id: 'overview', label: '运营总览', icon: LayoutDashboard }] },
  { label: '模型与评测', pages: [
    { id: 'providers', label: '模型服务', icon: Server },
    { id: 'tests', label: '测试实验室', icon: FlaskConical },
    { id: 'protocols', label: '协议对比', icon: GitCompareArrows },
  ] },
  { label: '用量与财务', pages: [
    { id: 'usage', label: '用量统计', icon: ChartNoAxesCombined },
    { id: 'billing', label: '计费与账单', icon: ReceiptText },
    { id: 'costs', label: '成本分析', icon: Wallet },
  ] },
];
const pages = groups.flatMap((group) => group.pages.map((page) => ({ ...page, group: group.label })));
const readPage = () => pages.find((page) => page.id === location.hash.slice(1))?.id || 'overview';
const readSource = () => {
  const requested = new URLSearchParams(location.search).get('workspace');
  if (requested === 'demo' || requested === 'live') return requested;
  return localStorage.getItem('masslink-source') === 'live' ? 'live' : 'demo';
};
const vacant = { providers: [], runs: [], scopes: [], anomalies: [], anomalyCount: 0, eventCount: 0, events: [],
  from: '', to: '', trend: [], groups: { org: [], project: [], member: [], provider: [] },
  stats: { calls: 0, ok: 0, input: 0, output: 0, amount: 0, billed: 0, success: null, latency: null, pending: 0 }, previous: {},
};

function Logo() {
  return <div className="brand"><span className="brand-mark"><Layers3 size={24} strokeWidth={2.2} /></span><div><b>MassLink</b><small>MaaS 管理平台</small></div></div>;
}
function Sidebar({ page, source, changeSource, navigate, mobile, setMobile, failed }) {
  const [workspace, setWorkspace] = useState(false);
  return <>
    {mobile && <button className="mobile-cover" aria-label="关闭导航" onClick={() => setMobile(false)} />}
    <aside className={'sidebar ' + (mobile ? 'opened' : '')}>
      <Logo />
      <div className="workspace-wrap">
        <button className="workspace" aria-expanded={workspace} onClick={() => setWorkspace(!workspace)}>
          <span className="workspace-icon"><Blocks size={17} /></span><span><b>{source === 'demo' ? '研发工作区' : '实调用工作区'}</b><small>{source === 'demo' ? '演示环境' : '实际数据'}</small></span><ChevronsUpDown size={15} className="workspace-chevron" />
        </button>
        {workspace && <><button className="workspace-cover" aria-label="关闭工作区列表" onClick={() => setWorkspace(false)} /><div className="workspace-menu">{[['demo', '研发工作区', '演示环境'], ['live', '实调用工作区', '实际数据']].map(([id, title, caption]) => <button key={id} onClick={() => { changeSource(id); setWorkspace(false); }}><span><b>{title}</b><small>{caption}</small></span>{source === id && <Check size={16} />}</button>)}</div></>}
      </div>
      <nav>{groups.map((g) => <div key={g.label} className="nav-group"><div className="nav-label">{g.label}</div>{g.pages.map((p) => <a key={p.id} className={'nav-item ' + (page === p.id ? 'active' : '')} href={'#' + p.id} aria-current={page === p.id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); navigate(p.id); }}><p.icon size={18} strokeWidth={1.8} /><span>{p.label}</span>{page === p.id && <ChevronRight size={15} className="active-chevron" />}</a>)}</div>)}</nav>
      <div className="sidebar-bottom"><div className="system-card"><span className={'system-activity ' + (failed ? 'problem' : '')}><Activity size={16} /></span><div><b>{failed ? '连接中断' : '监控服务在线'}</b><small>MassLink Monitor</small></div><i className={failed ? 'problem' : ''} /></div><div className="sidebar-version"><span>MassLink Console</span><span>v1.0</span></div></div>
    </aside>
  </>;
}

function Profile({ session, signOut, onError }) {
  const [leaving, setLeaving] = useState(false);
  const identity = <><span className="avatar">M</span><span><b>运营管理员</b><small>{session.username || 'MaaS Ops'}</small></span></>;
  if (!session.required) return <div className="profile">{identity}</div>;
  return <details className="account-menu">
    <summary className="profile" aria-label="运营账号">{identity}<ChevronDown size={13} className="account-chevron" /></summary>
    <div className="account-dropdown">
      <button type="button" disabled={leaving} onClick={async () => {
        setLeaving(true);
        try { await signOut(); } catch (err) { onError(err.message); setLeaving(false); }
      }}><LogOut size={16} />{leaving ? '正在退出' : '退出登录'}</button>
    </div>
  </details>;
}

function App({ session, signOut }) {
  const [page, setPage] = useState(readPage);
  const [source, setSource] = useState(readSource);
  const [days, setDays] = useState(7);
  const [snapshot, setSnapshot] = useState(null);
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);
  const [mobile, setMobile] = useState(false);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const navigate = useCallback((id) => { if (location.hash !== '#' + id) location.hash = id; setPage(id); setMobile(false); window.scrollTo(0, 0); }, []);
  const changeSource = (id) => {
    if (source === id) return;
    localStorage.setItem('masslink-source', id);
    const url = new URL(location.href);
    if (url.searchParams.has('workspace')) {
      url.searchParams.set('workspace', id);
      history.replaceState(null, '', url);
    }
    setSource(id);
    setLoadError('');
    setSnapshot(null);
    setMobile(false);
  };
  const close = () => setDialog(null);
  const notify = useCallback((message) => setToast({ message, at: Date.now() }), []);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await api('overview?source=' + source + '&days=' + days);
        if (active) { setSnapshot(data); setLoadError(''); }
      } catch (err) { if (active) setLoadError(err.message); }
    }
    load();
    const interval = setInterval(load, 30_000);
    return () => { active = false; clearInterval(interval); };
  }, [source, days, version]);
  useEffect(() => {
    const update = () => { setPage(readPage()); setMobile(false); };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  useEffect(() => {
    const shortcut = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault(); setDialog({ type: 'search' });
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4800);
    return () => clearTimeout(id);
  }, [toast]);

  const pageInfo = pages.find((p) => p.id === page);
  const Page = { overview: Overview, providers: Providers, tests: Tests, protocols: Protocols, usage: Usage, billing: Billing, costs: Costs }[page];
  const data = snapshot || vacant;
  return <div className="app-shell">
    <Sidebar {...{ page, source, changeSource, navigate, mobile, setMobile }} failed={Boolean(loadError)} />
    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumbs"><button className="icon-button mobile-nav" aria-label="打开导航" onClick={() => setMobile(true)}><Menu size={21} /></button><PanelTop size={17} /><span>{pageInfo.group}</span><ChevronRight size={13} /><b>{pageInfo.label}</b></div>
        <div className="header-tools">
          <button className={'source-toggle ' + source} title={source === 'demo' ? '切换到实调用工作区' : '切换到演示工作区'}
            onClick={() => changeSource(source === 'demo' ? 'live' : 'demo')}><i />{source === 'demo' ? '演示数据' : '实调用'} <ChevronsUpDown size={12} /></button>
          <button className="global-search" aria-label="搜索工作区" onClick={() => setDialog({ type: 'search' })}><Search size={16} /><span>搜索工作区</span><kbd>Ctrl K</kbd></button>
          <button className="icon-button notifications" aria-label="监控提醒" onClick={() => setDialog({ type: 'alerts' })}><Bell size={19} />{data.anomalyCount > 0 && <i />}</button>
          <span className="header-divider" />
          <Profile session={session} signOut={signOut} onError={notify} />
        </div>
      </header>
      <main>
        {loadError && <div className="page-error"><CircleAlert size={18} /><span>{loadError}</span><Button onClick={refresh}>重试</Button></div>}
        {snapshot || page === 'protocols' ? <Page key={page + source} {...{ data, days, setDays, source, changeSource, navigate, version }} open={setDialog} /> :
          <div className="loading"><Empty title={loadError ? '无法加载工作区' : '正在读取工作区'} text={loadError ? '请检查服务进程后重试。' : undefined} icon={Activity} /></div>}
      </main>
    </div>
    {dialog && <AppDialog key={dialog.type + (dialog.item?.id || '')} {...{ dialog, data, source, close, notify, refresh, changeSource, navigate, pages }} open={setDialog} />}
    {toast && <div className="toast" role="status"><span><Check size={17} /></span>{toast.message}<button className="icon-button" aria-label="关闭提示" onClick={() => setToast(null)}><X size={17} /></button></div>}
  </div>;
}

createRoot(document.getElementById('root')).render(
  <SessionGate>{(session, signOut) => <App session={session} signOut={signOut} />}</SessionGate>,
);
