import React, { useState } from 'react';
import { Bell, Check, LoaderCircle } from 'lucide-react';
import { GoogleLogin } from '@react-oauth/google';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { GOOGLE_CLIENT_ID, request } from '../lib/api.js';
import { useAuth } from '../context/AppContext.jsx';
import { Brand } from '../components/common.jsx';

export function AuthPage({ mode }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitGoogleCredential(credential) {
    if (!credential) {
      setError('Google did not return a sign-in credential. Please try again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await login('/auth/google', { credential });
      navigate('/');
    } catch (googleError) {
      setError(googleError.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(mode === 'register' ? '/auth/register' : '/auth/login',
        mode === 'register' ? { name, username, email, password } : { email, password });
      navigate('/');
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <div className="auth-brand-panel"><Brand className="auth-brand" /></div>
    <main className="auth-form-side">
      <Brand className="mobile-auth-brand" />
      <form className="auth-form" onSubmit={submit}>
        <h2>{mode === 'register' ? 'Create an account' : 'Welcome back'}</h2>
        <div className="auth-google">
          {GOOGLE_CLIENT_ID
            ? <GoogleLogin
              onSuccess={response => submitGoogleCredential(response.credential)}
              onError={() => setError('Google sign-in could not be completed. Please try again.')}
              theme="outline"
              shape="rect"
              size="large"
              text="continue_with"
              width={Math.min(390, window.innerWidth - 44)}
            />
            : <button type="button" className="google-sign-in" disabled title="Configure Google OAuth to enable this option">
              <span className="google-mark">G</span>Continue with Google
            </button>}
        </div>
        {!GOOGLE_CLIENT_ID && <p className="google-setup-note">Google sign-in is not configured.</p>}
        <div className="auth-divider"><span>or continue with email</span></div>
        {mode === 'register' && <>
          <label className="field-label">Your name<input value={name} onChange={event => setName(event.target.value)} required autoComplete="name" placeholder="How should we call you?" /></label>
          <label className="field-label">Username<input value={username} onChange={event => setUsername(event.target.value.toLowerCase())} required autoComplete="username" minLength={3} maxLength={24} pattern="[a-z0-9_]+" placeholder="Choose a username" /><small>3–24 lowercase letters, numbers, or underscores</small></label>
        </>}
        <label className="field-label">Email address<input type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="email" placeholder="you@example.com" /></label>
        <label className="field-label">Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={8} placeholder="At least 8 characters" /></label>
        {mode === 'login' && <div className="auth-forgot"><Link to="/forgot-password">Forgot password?</Link></div>}
        {error && <p className="form-error">{error}</p>}
        <button className="primary-button auth-submit" disabled={busy}>{busy ? <><LoaderCircle size={17} className="spin" /> Please wait…</> : mode === 'register' ? 'Create account' : 'Log in'}</button>
        <p className="auth-switch">{mode === 'register' ? 'Already part of the community?' : 'New to Common Ground?'} <Link to={mode === 'register' ? '/login' : '/register'}>{mode === 'register' ? 'Log in' : 'Create an account'}</Link></p>
      </form>
    </main>
  </div>;
}

export function AccountRecoveryPage({ mode }) {
  const [searchParams] = useSearchParams();
  const resetToken = searchParams.get('token') || '';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isReset = mode === 'reset';

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (isReset) {
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        await request('/auth/reset-password', {
          method: 'POST',
          body: { token: resetToken, password }
        });
      } else {
        await request('/auth/forgot-password', {
          method: 'POST',
          body: { email }
        });
      }
      setComplete(true);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="auth-page">
    <div className="auth-brand-panel"><Brand className="auth-brand" /></div>
    <main className="auth-form-side">
      <Brand className="mobile-auth-brand" />
      {complete
        ? <section className="auth-form recovery-result">
          <h2>{isReset ? 'Password updated' : 'Check your email'}</h2>
          <p>{isReset ? 'You can now sign in with your new password.' : 'If an account matches that email, a reset link is on its way.'}</p>
          <Link className="primary-button auth-submit" to="/login">Back to login</Link>
        </section>
        : <form className="auth-form" onSubmit={submit}>
          <h2>{isReset ? 'Set a new password' : 'Reset your password'}</h2>
          {isReset
            ? !/^[a-f0-9]{64}$/i.test(resetToken)
              ? <div className="recovery-result"><p className="form-error">This reset link is invalid or expired.</p><Link to="/forgot-password">Request another link</Link></div>
              : <>
                <label className="field-label">New password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" /></label>
                <label className="field-label">Confirm password<input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required minLength={8} autoComplete="new-password" placeholder="Enter your new password again" /></label>
                {error && <p className="form-error">{error}</p>}
                <button className="primary-button auth-submit" disabled={busy}>{busy ? 'Saving…' : 'Update password'}</button>
              </>
            : <>
              <label className="field-label">Email address<input type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="email" placeholder="you@example.com" /></label>
              {error && <p className="form-error">{error}</p>}
              <button className="primary-button auth-submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
            </>}
          <p className="auth-switch"><Link to="/login">Back to login</Link></p>
        </form>}
    </main>
  </div>;
}
