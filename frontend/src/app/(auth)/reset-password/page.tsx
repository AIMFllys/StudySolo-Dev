'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import {
  buildAccountAuthUrl,
  ENABLE_LOCAL_AUTH_FALLBACK,
  redirectToAccountAuth,
} from '@/features/auth/account-sso';

export default function ResetPasswordPage() {
  useEffect(() => {
    if (!ENABLE_LOCAL_AUTH_FALLBACK) {
      redirectToAccountAuth('forgot-password', '/workspace');
    }
  }, []);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold">密码重置已迁移</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          StudySolo 生产环境统一通过 1037Solo Account Center 找回密码。
        </p>
        <a
          href={buildAccountAuthUrl('forgot-password', '/workspace')}
          className="mt-6 flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
        >
          前往统一账号找回密码
        </a>
        {ENABLE_LOCAL_AUTH_FALLBACK ? (
          <Link
            href="/forgot-password"
            className="mt-3 flex h-10 items-center justify-center rounded-lg border border-border px-4 text-sm font-medium"
          >
            使用本地 fallback 找回密码
          </Link>
        ) : null}
      </div>
    </main>
  );
}
