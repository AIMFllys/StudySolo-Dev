'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/utils/supabase/client';
import {
  clearRememberedCredentials,
  loadRememberedCredentials,
  saveRememberedCredentials,
} from '@/services/auth-credentials.service';
import { login } from '@/services/auth.service';
import { AuthShell } from '@/features/auth/components';
import { LogIn, ArrowRightLeft } from 'lucide-react';

const ACCOUNT_URL = process.env.NEXT_PUBLIC_ACCOUNT_URL || 'https://account.1037solo.com';

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next') || '/workspace';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const justRegistered = searchParams.get('registered') === 'true';
  const resetSuccess = searchParams.get('reset') === 'success';

  useEffect(() => {
    const savedCredentials = loadRememberedCredentials();
    if (!savedCredentials) {
      return;
    }

    setEmail(savedCredentials.email);
    setRemember(savedCredentials.remember);
  }, []);

  useEffect(() => {
    if (!remember) {
      clearRememberedCredentials();
    }
  }, [remember]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const result = await login(email, password, remember);
      const supabase = createClient();
      if (!supabase) throw new Error('系统初始化失败，请刷新页面重试');
      await supabase.auth.setSession({
        access_token: result.access_token,
        refresh_token: result.refresh_token,
      });

      if (remember) {
        saveRememberedCredentials(email);
      } else {
        clearRememberedCredentials();
      }

      toast.success('登录成功', {
        description: '欢迎回来，正在进入学习空间...',
        duration: 2500,
      });

      router.push(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查账号密码后重试');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="登录"
      description="欢迎回到 StudySolo 智能体编排平台"
      footer={
        <>
          还没有账号？{' '}
          <Link href="/register" className="text-blue-600 dark:text-blue-400 hover:text-blue-700 font-medium hover:underline underline-offset-4 transition-all">
            注册新账号
          </Link>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={() => {
            const redirect = encodeURIComponent(window.location.origin + next);
            window.location.href = `${ACCOUNT_URL}/login?redirect=${redirect}`;
          }}
          className="group relative h-11 w-full bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 transition-all shadow-sm flex items-center justify-center gap-2"
        >
          <ArrowRightLeft className="w-4 h-4" />
          使用 1037Solo 统一账号登录
        </button>

        <div className="relative flex items-center gap-3">
          <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
          <span className="text-xs text-slate-400 dark:text-slate-500">或使用本站账号</span>
          <div className="flex-1 h-px bg-slate-200 dark:bg-white/10" />
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor="login-email" className="text-sm font-medium text-slate-700 dark:text-slate-300">
            绑定邮箱
          </label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            className="w-full h-11 px-4 bg-white dark:bg-white/5 border border-slate-300 dark:border-white/10 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shadow-sm"
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="login-password" className="text-sm font-medium text-slate-700 dark:text-slate-300">
            访问密码
          </label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            className="w-full h-11 px-4 bg-white dark:bg-white/5 border border-slate-300 dark:border-white/10 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shadow-sm"
          />
        </div>

        <div className="flex items-center justify-between mt-1">
          <label className="flex items-center gap-2 cursor-pointer group">
            <div className="relative flex items-center justify-center">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
                className="peer w-4 h-4 border-slate-300 dark:border-white/10 rounded text-blue-600 dark:text-blue-400 focus:ring-blue-500/20 cursor-pointer accent-blue-600"
              />
            </div>
            <span className="text-sm text-slate-600 dark:text-slate-400 select-none">记住我</span>
          </label>
          <Link href="/forgot-password" className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-700 hover:underline underline-offset-4 font-medium transition-colors">
            忘记密码？
          </Link>
        </div>

        {justRegistered ? (
          <div className="text-sm text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 p-3 rounded-lg flex items-center gap-2">
            注册成功，请登录你的账号。
          </div>
        ) : null}

        {resetSuccess ? (
          <div className="text-sm text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 p-3 rounded-lg flex items-center gap-2">
            密码重置成功，请使用新密码登录。
          </div>
        ) : null}

        {error ? (
          <div className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 p-3 rounded-lg break-all">
            {error}
          </div>
        ) : null}

        <div className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400 font-medium">
          登录视为您已阅读并同意{' '}
          <a
            href="https://docs.1037solo.com/#/docs/studysolo-terms"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-500 hover:text-blue-600 dark:text-blue-400 hover:underline transition-colors"
          >
            服务条款
          </a>
          {' '}和{' '}
          <a
            href="https://docs.1037solo.com/#/docs/studysolo-privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-500 hover:text-blue-600 dark:text-blue-400 hover:underline transition-colors"
          >
            隐私政策
          </a>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="group relative mt-2 h-11 w-full bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 disabled:opacity-70 disabled:cursor-not-allowed transition-all shadow-sm flex items-center justify-center gap-2"
        >
          {loading ? '登录中...' : '登录'}
          {!loading && <LogIn className="w-4 h-4 group-hover:translate-x-1 transition-transform" />}
        </button>
      </form>
    </AuthShell>
  );
}
