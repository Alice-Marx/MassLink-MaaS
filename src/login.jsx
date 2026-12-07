import React, { useEffect, useState } from 'react';
import { ArrowRight, CircleAlert, Eye, EyeOff, FlaskConical, Layers3, LoaderCircle, LockKeyhole, Server, UserRound, Wallet } from 'lucide-react';
import { api } from './ui';
import './login.css';

function LoginBrand() {
  return <aside className="login-branding">
    <div className="login-wordmark">
      <span className="brand-mark"><Layers3 size={23} strokeWidth={2} /></span>
      <div><strong>MassLink</strong><span>MaaS 管理平台</span></div>
    </div>
    <div className="login-network" aria-hidden="true">
      <div className="network-orbit orbit-outer" />
      <div className="network-orbit orbit-inner" />
      <div className="network-line line-one" />
      <div className="network-line line-two" />
      <div className="network-line line-three" />
      <div className="network-node node-model"><Server size={24} strokeWidth={1.65} /></div>
      <div className="network-node node-test"><FlaskConical size={24} strokeWidth={1.65} /></div>
      <div className="network-node node-billing"><Wallet size={24} strokeWidth={1.65} /></div>
      <div className="network-core"><Layers3 size={75} strokeWidth={1.25} /></div>
      <i className="network-spark spark-one" /><i className="network-spark spark-two" /><i className="network-spark spark-three" />
    </div>
    <div className="login-capabilities"><span>模型服务</span><i /><span>接口测试</span><i /><span>用量计费</span></div>
  </aside>;
}

function LoginPage({ onLogin, checking, connectionError, retry, notice }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (busy || checking) return;
    const fields = new FormData(e.currentTarget);
    setProblem('');
    setBusy(true);
    try {
      await onLogin({ username: fields.get('username'), password: fields.get('password') });
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="login-shell">
    <LoginBrand />
    <main className="login-main">
      <section className="login-pane" aria-labelledby="login-title">
        <h1 id="login-title">登录管理台</h1>
        <p>使用您的运营账号进入 MassLink。</p>
        {notice && <div className="login-notice" role="status">{notice}</div>}
        {connectionError && <div className="login-error" role="alert">
          <CircleAlert size={17} /><span>无法连接管理台，请重试。</span><button type="button" onClick={retry}>重试</button>
        </div>}
        <form className="login-form" onSubmit={submit}>
          <label className="login-field" htmlFor="login-username">用户名</label>
          <div className="login-input">
            <UserRound size={19} aria-hidden="true" />
            <input id="login-username" name="username" autoComplete="username" placeholder="输入用户名" maxLength={100} required disabled={busy || checking} />
          </div>
          <label className="login-field" htmlFor="login-password">密码</label>
          <div className="login-input">
            <LockKeyhole size={19} aria-hidden="true" />
            <input id="login-password" type={visible ? 'text' : 'password'} name="password" autoComplete="current-password" placeholder="输入密码" maxLength={256} required disabled={busy || checking} />
            <button type="button" className="password-toggle" aria-label={visible ? '隐藏密码' : '显示密码'} onClick={() => setVisible((value) => !value)}>
              {visible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {problem && <div className="login-error" role="alert"><CircleAlert size={17} /><span>{problem}</span></div>}
          <button className="login-submit" type="submit" disabled={busy || checking}>
            {busy || checking ? <LoaderCircle className="login-spinner" size={18} /> : null}
            <span>{checking ? '正在检查登录状态' : busy ? '正在登录' : '登录'}</span>
            {!busy && !checking && <ArrowRight size={17} aria-hidden="true" />}
          </button>
        </form>
      </section>
    </main>
  </div>;
}

export function SessionGate({ children }) {
  const [session, setSession] = useState(null);
  const [connectionError, setConnectionError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    api('auth/session')
      .then((result) => { if (active) setSession(result); })
      .catch((err) => { if (active) setConnectionError(err.message); });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    const expired = () => {
      setNotice('登录已过期，请重新登录。');
      setSession({ authenticated: false, required: true, username: null });
    };
    window.addEventListener('masslink-auth-required', expired);
    return () => window.removeEventListener('masslink-auth-required', expired);
  }, []);

  const signIn = async (fields) => {
    setSession(await api('auth/login', fields));
    setConnectionError('');
    setNotice('');
  };
  const signOut = async () => {
    setSession(await api('auth/logout', {}));
    setNotice('');
  };

  if (session?.authenticated) return children(session, signOut);
  return <LoginPage onLogin={signIn} checking={!session && !connectionError} connectionError={connectionError}
    retry={() => { setConnectionError(''); setAttempt((value) => value + 1); }} notice={notice} />;
}
