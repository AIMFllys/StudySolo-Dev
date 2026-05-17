'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRightLeft, LogIn } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { AuthShell } from '@/features/auth/components';
import {
  clearRememberedCredentials,
  loadRememberedCredentials,
  saveRememberedCredentials,
} from '@/services/auth-credentials.service';
import { login } from '@/services/auth.service';
import {
  buildAccountAuthUrl,
  ENABLE_LOCAL_AUTH_FALLBACK,
  redirectToAccountAuth,
  sanitizeLocalRedirect,
} from '@/features/auth/account-sso';

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = sanitizeLocalRedirect(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!ENABLE_LOCAL_AUTH_FALLBACK) {
      redirectToAccountAuth('login', next);
      return;
    }

    const savedCredentials = loadRememberedCredentials();
    if (savedCredentials) {
      setEmail(savedCredentials.email);
      setRemember(savedCredentials.remember);
    }
  }, [next]);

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
      if (!supabase) throw new Error('本地认证客户端初始化失败，请刷新页面后重试');

      await supabase.auth.setSession({
        access_token: result.access_token,
        refresh_token: result.refresh_token,
      });

      if (remember) {
        saveRememberedCredentials(email);
      } else {
        clearRememberedCredentials();
      }

      toast.success('登录成功', { description: '正在进入 StudySolo 工作区' });
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请检查邮箱和密码');
    } finally {
      setLoading(false);
    }
  }

  if (!ENABLE_LOCAL_AUTH_FALLBACK) {
    return (
      <AuthShell
        title="统一账号登录"
        description="StudySolo 正在跳转到 1037Solo Account Center。"
        footer={<span>开发环境如需本地表单，请显式启用 local auth fallback。</span>}
        showSocial={false}
      >
        <a
          href={buildAccountAuthUrl('login', next)}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-medium text-white shadow-sm transition-colors hover:bg-emerald-700"
        >
          <ArrowRightLeft className="h-4 w-4" />
          前往 1037Solo Account 登录
        </a>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="本地开发登录"
      description="仅在显式开启 local auth fallback 时使用。生产环境请使用统一账号。"
      footer={
        <>
          没有账号？{' '}
          <Link href="/register" className="font-medium text-blue-600 hover:underline dark:text-blue-400">
            本地注册
          </Link>
        </>
      }
      showSocial={false}
    >
      <div className="mb-4">
        <a
          href={buildAccountAuthUrl('login', next)}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-medium text-white shadow-sm transition-colors hover:bg-emerald-700"
        >
          <ArrowRightLeft className="h-4 w-4" />
          使用 1037Solo 统一账号登录
        </a>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <label className="flex flex-col gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          邮箱
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
          />
        </label>

        <label className="flex flex-col gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          密码
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-white/10 dark:bg-white/5 dark:text-slate-100"
          />
        </label>

        <div className="flex items-center justify-between">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-blue-600"
            />
            记住我
          </label>
          <Link href="/forgot-password" className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
            忘记密码？
          </Link>
        </div>

        {searchParams.get('registered') === 'true' ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400">
            注册成功，请登录你的账号。
          </p>
        ) : null}

        {searchParams.get('reset') === 'success' ? (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400">
            密码已重置，请使用新密码登录。
          </p>
        ) : null}

        {error ? (
          <p className="break-all rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {loading ? '登录中...' : '本地登录'}
          {!loading && <LogIn className="h-4 w-4" />}
        </button>
      </form>
    </AuthShell>
  );
}
