'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRightLeft } from 'lucide-react';
import { AuthShell, SliderCaptcha } from '@/features/auth/components';
import {
  buildAccountAuthUrl,
  ENABLE_LOCAL_AUTH_FALLBACK,
  redirectToAccountAuth,
} from '@/features/auth/account-sso';
import { register, login, sendVerificationCode } from '@/services/auth.service';
import { useVerificationCountdown } from '@/hooks/use-verification-countdown';

export function RegisterForm() {
  const router = useRouter();
  const countdown = useVerificationCountdown(60);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [captchaToken, setCaptchaToken] = useState('');
  const [showCaptcha, setShowCaptcha] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);

  useEffect(() => {
    if (!ENABLE_LOCAL_AUTH_FALLBACK) {
      redirectToAccountAuth('register', '/workspace');
    }
  }, []);

  const requestCode = useCallback(async (token: string) => {
    setError('');
    setSendingCode(true);
    try {
      await sendVerificationCode(email, token, 'register');
      setCodeSent(true);
      countdown.start();
    } catch (err) {
      setError(err instanceof Error ? err.message : '验证码发送失败，请稍后重试');
    } finally {
      setSendingCode(false);
    }
  }, [countdown, email]);

  async function handleCaptchaVerified(token: string) {
    setCaptchaToken(token);
    setShowCaptcha(false);
    await requestCode(token);
  }

  function handleRequestCode() {
    if (!name.trim()) {
      setError('请输入昵称');
      return;
    }
    if (!email) {
      setError('请输入邮箱');
      return;
    }
    if (captchaToken) {
      void requestCode(captchaToken);
      return;
    }
    setShowCaptcha(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');

    if (!agreedToTerms || !agreedToPrivacy) {
      setError('请先同意服务条款和隐私政策');
      return;
    }
    if (!code || code.length < 6) {
      setError('请输入 6 位邮箱验证码');
      return;
    }
    if (password.length < 8) {
      setError('密码至少需要 8 个字符');
      return;
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致');
      return;
    }

    setLoading(true);
    try {
      await register(email, password, code, name, {
        agreedToTerms,
        agreedToPrivacy,
      });
      await login(email, password, true);
      router.push('/workspace');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败，请检查填写内容');
    } finally {
      setLoading(false);
    }
  }

  if (!ENABLE_LOCAL_AUTH_FALLBACK) {
    return (
      <AuthShell
        title="统一账号注册"
        description="StudySolo 注册入口已迁移到 1037Solo Account Center。"
        footer={<Link href="/login" className="font-medium text-blue-600 hover:underline dark:text-blue-400">返回登录</Link>}
        showSocial={false}
      >
        <a
          href={buildAccountAuthUrl('register', '/workspace')}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-medium text-white shadow-sm transition-colors hover:bg-emerald-700"
        >
          <ArrowRightLeft className="h-4 w-4" />
          前往 1037Solo Account 注册
        </a>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="本地开发注册"
      description="仅用于 local auth fallback；生产账号统一由 account.1037solo.com 创建。"
      footer={<Link href="/login" className="font-medium text-blue-600 hover:underline dark:text-blue-400">已有账号？登录</Link>}
      showSocial={false}
    >
      {showCaptcha ? (
        <SliderCaptcha modal onVerified={handleCaptchaVerified} onClose={() => setShowCaptcha(false)} />
      ) : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="昵称"
          className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
        />
        <div className="flex gap-2">
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="邮箱"
            required
            className="h-11 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleRequestCode}
            disabled={sendingCode || countdown.isActive}
            className="h-11 shrink-0 rounded-lg bg-slate-900 px-3 text-sm font-medium text-white disabled:opacity-60 dark:bg-white dark:text-slate-900"
          >
            {countdown.isActive ? `${countdown.secondsLeft}s` : codeSent ? '重发' : '验证码'}
          </button>
        </div>
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="6 位验证码"
          inputMode="numeric"
          required
          className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
        />
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="密码，至少 8 位"
          minLength={8}
          required
          className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
        />
        <input
          type="password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          placeholder="再次输入密码"
          minLength={8}
          required
          className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
        />
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <input type="checkbox" checked={agreedToTerms} onChange={(event) => setAgreedToTerms(event.target.checked)} />
          我已阅读并同意服务条款
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <input type="checkbox" checked={agreedToPrivacy} onChange={(event) => setAgreedToPrivacy(event.target.checked)} />
          我已阅读并同意隐私政策
        </label>
        {error ? <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-500">{error}</p> : null}
        <button
          type="submit"
          disabled={loading}
          className="h-11 rounded-lg bg-blue-600 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
        >
          {loading ? '注册中...' : '本地注册'}
        </button>
      </form>
    </AuthShell>
  );
}
