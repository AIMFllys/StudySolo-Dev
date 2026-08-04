-- ============================================================
-- LandingPage 福利领取支持迁移
-- 1. landingpage OAuth client redirect_uris 更新（本地端口 6676 -> 1037）
-- 2. subscriptions 防重复领取部分唯一索引
-- 幂等：可重复执行；不新建表、不改表结构
-- ============================================================

-- -----------------------------------------------------------------
-- 1. landingpage OAuth client：追加本地 1037 端口回调地址
--    （保留 20260517090000_account_unified_auth.sql 注册的既有地址）
-- -----------------------------------------------------------------
UPDATE public.ac_oauth_clients
SET
  redirect_uris = ARRAY[
    'https://1037solo.com/auth/callback',
    'http://localhost:6676/auth/callback',
    'http://localhost:1037/auth/callback'
  ]::text[],
  post_logout_redirect_uris = ARRAY[
    'https://1037solo.com',
    'http://localhost:6676',
    'http://localhost:1037'
  ]::text[]
WHERE client_id = 'landingpage';

-- -----------------------------------------------------------------
-- 2. 防重复领取：每个用户仅允许一条 landingpage_plus_gift 订阅记录
--    部分唯一索引在约束层兜底并发竞态（check-then-insert 窗口）
-- -----------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_landing_gift
  ON public.subscriptions (user_id)
  WHERE payment_provider = 'landingpage_plus_gift';
