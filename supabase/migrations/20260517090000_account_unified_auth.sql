-- 1037Solo Account unified authentication schema.
--
-- Status: prepared locally on 2026-05-17.
-- Do not apply to production until the live schema has been verified with
-- read-only access. This file is intentionally idempotent where practical.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------
-- Shared profile hardening for account-issued JWT claims.
-- ---------------------------------------------------------------------

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS account_role text NOT NULL DEFAULT 'user',
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_account_login_at timestamptz,
  ADD COLUMN IF NOT EXISTS legacy_provider text;

ALTER TABLE public.user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_registered_from_check;

ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_registered_from_check
  CHECK (
    registered_from = ANY (
      ARRAY[
        'account',
        'studysolo',
        'platform',
        'platform-home',
        'platform-chat',
        'landingpage',
        'introduce'
      ]
    )
  );

ALTER TABLE public.user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_account_role_check;

ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_account_role_check
  CHECK (account_role = ANY (ARRAY['user', 'student', 'creator', 'admin', 'super_admin']));

CREATE INDEX IF NOT EXISTS idx_user_profiles_legacy_provider
  ON public.user_profiles (legacy_provider, legacy_id)
  WHERE legacy_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_last_account_login_at
  ON public.user_profiles (last_account_login_at DESC);

-- ---------------------------------------------------------------------
-- Account OAuth/OIDC subset.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.ac_oauth_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL UNIQUE,
  client_secret_hash text,
  name text NOT NULL,
  app_origin text,
  redirect_uris text[] NOT NULL DEFAULT '{}',
  post_logout_redirect_uris text[] NOT NULL DEFAULT '{}',
  allowed_scopes text[] NOT NULL DEFAULT '{openid,profile,email}',
  allowed_audiences text[] NOT NULL DEFAULT '{}',
  pkce_required boolean NOT NULL DEFAULT true,
  is_confidential boolean NOT NULL DEFAULT false,
  is_first_party boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ac_jwk_keys (
  kid text PRIMARY KEY,
  alg text NOT NULL DEFAULT 'RS256',
  public_jwk jsonb NOT NULL,
  encrypted_private_key text,
  status text NOT NULL DEFAULT 'active',
  not_before timestamptz NOT NULL DEFAULT now(),
  not_after timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz,
  revoked_at timestamptz,
  CONSTRAINT ac_jwk_keys_alg_check CHECK (alg = 'RS256'),
  CONSTRAINT ac_jwk_keys_status_check CHECK (status = ANY (ARRAY['active', 'retiring', 'revoked']))
);

CREATE TABLE IF NOT EXISTS public.ac_user_sessions (
  sid uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id text REFERENCES public.ac_oauth_clients(client_id) ON DELETE SET NULL,
  refresh_token_hash text NOT NULL UNIQUE,
  current_access_jti text NOT NULL UNIQUE,
  scopes text[] NOT NULL DEFAULT '{openid,profile,email}',
  audience text[] NOT NULL DEFAULT '{}',
  ip_address inet,
  user_agent text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ac_authorization_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash text NOT NULL UNIQUE,
  client_id text NOT NULL REFERENCES public.ac_oauth_clients(client_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id uuid REFERENCES public.ac_user_sessions(sid) ON DELETE SET NULL,
  redirect_uri text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{openid,profile,email}',
  code_challenge text NOT NULL,
  code_challenge_method text NOT NULL DEFAULT 'S256',
  nonce text,
  state_hash text,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ac_authorization_codes_pkce_method_check CHECK (code_challenge_method = 'S256')
);

CREATE TABLE IF NOT EXISTS public.ac_legacy_account_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_provider text NOT NULL,
  legacy_user_id text NOT NULL,
  supabase_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  password_verified_at timestamptz,
  migrated_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ac_legacy_account_links_provider_check CHECK (legacy_provider = ANY (ARRAY['platform']))
);

CREATE UNIQUE INDEX IF NOT EXISTS ac_legacy_account_links_provider_legacy_uidx
  ON public.ac_legacy_account_links (legacy_provider, legacy_user_id);

CREATE UNIQUE INDEX IF NOT EXISTS ac_legacy_account_links_provider_user_uidx
  ON public.ac_legacy_account_links (legacy_provider, supabase_user_id);

CREATE INDEX IF NOT EXISTS idx_ac_legacy_account_links_email
  ON public.ac_legacy_account_links (lower(email));

CREATE INDEX IF NOT EXISTS idx_ac_oauth_clients_active
  ON public.ac_oauth_clients (client_id)
  WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_ac_authorization_codes_client_user
  ON public.ac_authorization_codes (client_id, user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_ac_authorization_codes_expires
  ON public.ac_authorization_codes (expires_at);

CREATE INDEX IF NOT EXISTS idx_ac_user_sessions_user_active
  ON public.ac_user_sessions (user_id, expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_ac_user_sessions_client
  ON public.ac_user_sessions (client_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_ac_jwk_keys_status
  ON public.ac_jwk_keys (status, not_before DESC);

ALTER TABLE public.ac_oauth_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ac_jwk_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ac_user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ac_authorization_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ac_legacy_account_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ac_oauth_clients_service_only ON public.ac_oauth_clients;
DROP POLICY IF EXISTS ac_jwk_keys_public_active_read ON public.ac_jwk_keys;
DROP POLICY IF EXISTS ac_jwk_keys_service_only ON public.ac_jwk_keys;
DROP POLICY IF EXISTS ac_user_sessions_service_only ON public.ac_user_sessions;
DROP POLICY IF EXISTS ac_authorization_codes_service_only ON public.ac_authorization_codes;
DROP POLICY IF EXISTS ac_legacy_account_links_service_only ON public.ac_legacy_account_links;

CREATE POLICY ac_oauth_clients_service_only
  ON public.ac_oauth_clients FOR ALL USING (false) WITH CHECK (false);

CREATE POLICY ac_jwk_keys_public_active_read
  ON public.ac_jwk_keys FOR SELECT
  USING (status IN ('active', 'retiring') AND not_before <= now() AND (not_after IS NULL OR not_after > now()));

CREATE POLICY ac_jwk_keys_service_only
  ON public.ac_jwk_keys FOR INSERT WITH CHECK (false);

CREATE POLICY ac_user_sessions_service_only
  ON public.ac_user_sessions FOR ALL USING (false) WITH CHECK (false);

CREATE POLICY ac_authorization_codes_service_only
  ON public.ac_authorization_codes FOR ALL USING (false) WITH CHECK (false);

CREATE POLICY ac_legacy_account_links_service_only
  ON public.ac_legacy_account_links FOR ALL USING (false) WITH CHECK (false);

-- ---------------------------------------------------------------------
-- Reused StudySolo auth protection tables.
-- ---------------------------------------------------------------------

ALTER TABLE public.verification_codes_v2
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz,
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS sent_ip inet,
  ADD COLUMN IF NOT EXISTS consumed_ip inet;

ALTER TABLE public.verification_codes_v2 ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS verification_codes_v2_service_only ON public.verification_codes_v2;
CREATE POLICY verification_codes_v2_service_only
  ON public.verification_codes_v2 FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_verification_codes_v2_email_type_active
  ON public.verification_codes_v2 (lower(email), type, expires_at DESC)
  WHERE is_used = false;

CREATE INDEX IF NOT EXISTS idx_verification_codes_v2_cleanup
  ON public.verification_codes_v2 (expires_at, is_used);

ALTER TABLE public.captcha_challenges
  ADD COLUMN IF NOT EXISTS client_ip inet,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS consumed_at timestamptz;

ALTER TABLE public.captcha_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS captcha_challenges_service_only ON public.captcha_challenges;
CREATE POLICY captcha_challenges_service_only
  ON public.captcha_challenges FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_captcha_challenges_token_open
  ON public.captcha_challenges (id, expires_at)
  WHERE consumed = false;

ALTER TABLE public.auth_rate_limit_events
  ADD COLUMN IF NOT EXISTS identifier text,
  ADD COLUMN IF NOT EXISTS ip_address inet,
  ADD COLUMN IF NOT EXISTS user_agent text;

ALTER TABLE public.auth_rate_limit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS auth_rate_limit_events_service_only ON public.auth_rate_limit_events;
CREATE POLICY auth_rate_limit_events_service_only
  ON public.auth_rate_limit_events FOR ALL USING (false) WITH CHECK (false);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limit_events_identifier
  ON public.auth_rate_limit_events (event_type, identifier, created_at DESC);

-- ---------------------------------------------------------------------
-- Platform / Forum UUID transition. Existing TEXT ids remain readable.
-- New writes should dual-write UUID columns during the migration window.
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.pt_user_identity_map (
  legacy_user_id text PRIMARY KEY REFERENCES public.pt_users_legacy(id) ON DELETE CASCADE,
  user_uuid uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  migration_status text NOT NULL DEFAULT 'linked',
  linked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pt_user_identity_map_status_check CHECK (migration_status = ANY (ARRAY['pending', 'linked', 'conflict', 'disabled']))
);

CREATE INDEX IF NOT EXISTS idx_pt_user_identity_map_uuid
  ON public.pt_user_identity_map (user_uuid);

CREATE INDEX IF NOT EXISTS idx_pt_user_identity_map_email
  ON public.pt_user_identity_map (lower(email));

ALTER TABLE public.pt_user_identity_map ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pt_user_identity_map_service_only ON public.pt_user_identity_map;
CREATE POLICY pt_user_identity_map_service_only
  ON public.pt_user_identity_map FOR ALL USING (false) WITH CHECK (false);

ALTER TABLE public.pt_sessions
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_conversation_folders
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_conversations
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_message_feedback
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_usage_daily
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_usage_stats
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_user_preferences
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_user_model_limits
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_user_login_logs
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_user_memories
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE public.pt_user_files
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_pt_sessions_user_uuid ON public.pt_sessions (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_conversation_folders_user_uuid ON public.pt_conversation_folders (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_conversations_user_uuid ON public.pt_conversations (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_message_feedback_user_uuid ON public.pt_message_feedback (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_usage_daily_user_uuid ON public.pt_usage_daily (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_usage_stats_user_uuid ON public.pt_usage_stats (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_user_preferences_user_uuid ON public.pt_user_preferences (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_user_model_limits_user_uuid ON public.pt_user_model_limits (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_user_login_logs_user_uuid ON public.pt_user_login_logs (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_user_memories_user_uuid ON public.pt_user_memories (user_uuid);
CREATE INDEX IF NOT EXISTS idx_pt_user_files_user_uuid ON public.pt_user_files (user_uuid);

ALTER TABLE public.fm_posts
  ADD COLUMN IF NOT EXISTS author_uuid uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.fm_comments
  ADD COLUMN IF NOT EXISTS author_uuid uuid REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.fm_interactions
  ADD COLUMN IF NOT EXISTS user_uuid uuid REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_fm_posts_author_uuid ON public.fm_posts (author_uuid);
CREATE INDEX IF NOT EXISTS idx_fm_comments_author_uuid ON public.fm_comments (author_uuid);
CREATE INDEX IF NOT EXISTS idx_fm_interactions_user_uuid ON public.fm_interactions (user_uuid);

-- ---------------------------------------------------------------------
-- Cleanup helpers. These are service-invoked and safe to schedule later.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ac_cleanup_auth_state()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.ac_authorization_codes
  WHERE expires_at < now() OR used_at IS NOT NULL;

  DELETE FROM public.ac_user_sessions
  WHERE expires_at < now() OR revoked_at IS NOT NULL;

  DELETE FROM public.verification_codes_v2
  WHERE expires_at < now() - interval '1 day' OR is_used = true;

  DELETE FROM public.captcha_challenges
  WHERE expires_at < now() OR consumed = true;

  DELETE FROM public.auth_rate_limit_events
  WHERE expires_at < now();
END;
$$;

CREATE OR REPLACE FUNCTION public.ac_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS ac_oauth_clients_updated_at ON public.ac_oauth_clients;
CREATE TRIGGER ac_oauth_clients_updated_at
  BEFORE UPDATE ON public.ac_oauth_clients
  FOR EACH ROW EXECUTE FUNCTION public.ac_touch_updated_at();

DROP TRIGGER IF EXISTS ac_legacy_account_links_updated_at ON public.ac_legacy_account_links;
CREATE TRIGGER ac_legacy_account_links_updated_at
  BEFORE UPDATE ON public.ac_legacy_account_links
  FOR EACH ROW EXECUTE FUNCTION public.ac_touch_updated_at();

DROP TRIGGER IF EXISTS pt_user_identity_map_updated_at ON public.pt_user_identity_map;
CREATE TRIGGER pt_user_identity_map_updated_at
  BEFORE UPDATE ON public.pt_user_identity_map
  FOR EACH ROW EXECUTE FUNCTION public.ac_touch_updated_at();

-- ---------------------------------------------------------------------
-- First-party OAuth client registry. Secrets are not stored here for
-- public PKCE clients; confidential clients must be rotated separately.
-- ---------------------------------------------------------------------

INSERT INTO public.ac_oauth_clients (
  client_id,
  name,
  app_origin,
  redirect_uris,
  post_logout_redirect_uris,
  allowed_scopes,
  allowed_audiences,
  pkce_required,
  is_confidential,
  is_first_party
)
VALUES
  (
    'account',
    '1037Solo Account Center',
    'https://account.1037solo.com',
    ARRAY['https://account.1037solo.com/auth/callback', 'http://localhost:3037/auth/callback'],
    ARRAY['https://account.1037solo.com', 'http://localhost:3037'],
    ARRAY['openid', 'profile', 'email'],
    ARRAY['account'],
    true,
    false,
    true
  ),
  (
    'platform-home',
    '1037Solo Platform Home',
    'https://platform.1037solo.com',
    ARRAY['https://platform.1037solo.com/auth/callback', 'http://localhost:3036/auth/callback'],
    ARRAY['https://platform.1037solo.com', 'http://localhost:3036'],
    ARRAY['openid', 'profile', 'email'],
    ARRAY['platform-home', 'platform-chat'],
    true,
    false,
    true
  ),
  (
    'platform-chat',
    '1037Solo Platform Chat',
    'https://platform.1037solo.com/chat',
    ARRAY['https://platform.1037solo.com/chat/auth/callback', 'http://localhost:3036/chat/auth/callback'],
    ARRAY['https://platform.1037solo.com/chat', 'http://localhost:3036/chat'],
    ARRAY['openid', 'profile', 'email'],
    ARRAY['platform-chat'],
    true,
    false,
    true
  ),
  (
    'studysolo-web',
    'StudySolo Web',
    'https://studysolo.1037solo.com',
    ARRAY['https://studysolo.1037solo.com/auth/callback', 'http://localhost:2037/auth/callback'],
    ARRAY['https://studysolo.1037solo.com', 'http://localhost:2037'],
    ARRAY['openid', 'profile', 'email'],
    ARRAY['studysolo-web', 'studysolo-backend'],
    true,
    false,
    true
  ),
  (
    'studysolo-backend',
    'StudySolo Backend',
    'https://api.studysolo.1037solo.com',
    ARRAY[]::text[],
    ARRAY[]::text[],
    ARRAY['openid', 'profile', 'email', 's2s'],
    ARRAY['studysolo-backend'],
    true,
    true,
    true
  ),
  (
    'studysolo-agent-code-review',
    'StudySolo Code Review Agent',
    NULL,
    ARRAY[]::text[],
    ARRAY[]::text[],
    ARRAY['s2s', 'agent:invoke'],
    ARRAY['studysolo-agent-code-review'],
    true,
    true,
    true
  ),
  (
    'studysolo-agent-deep-research',
    'StudySolo Deep Research Agent',
    NULL,
    ARRAY[]::text[],
    ARRAY[]::text[],
    ARRAY['s2s', 'agent:invoke'],
    ARRAY['studysolo-agent-deep-research'],
    true,
    true,
    true
  ),
  (
    'studysolo-agent-news',
    'StudySolo News Agent',
    NULL,
    ARRAY[]::text[],
    ARRAY[]::text[],
    ARRAY['s2s', 'agent:invoke'],
    ARRAY['studysolo-agent-news'],
    true,
    true,
    true
  ),
  (
    'studysolo-agent-study-tutor',
    'StudySolo Study Tutor Agent',
    NULL,
    ARRAY[]::text[],
    ARRAY[]::text[],
    ARRAY['s2s', 'agent:invoke'],
    ARRAY['studysolo-agent-study-tutor'],
    true,
    true,
    true
  ),
  (
    'studysolo-agent-visual-site',
    'StudySolo Visual Site Agent',
    NULL,
    ARRAY[]::text[],
    ARRAY[]::text[],
    ARRAY['s2s', 'agent:invoke'],
    ARRAY['studysolo-agent-visual-site'],
    true,
    true,
    true
  ),
  (
    'landingpage',
    '1037Solo Landing Page',
    'https://1037solo.com',
    ARRAY['https://1037solo.com/auth/callback', 'http://localhost:6676/auth/callback'],
    ARRAY['https://1037solo.com', 'http://localhost:6676'],
    ARRAY['openid', 'profile', 'email'],
    ARRAY['landingpage'],
    true,
    false,
    true
  ),
  (
    'introduce',
    'StudySolo Introduce',
    'https://introduce.1037solo.com',
    ARRAY['https://introduce.1037solo.com/auth/callback', 'http://localhost:5174/auth/callback'],
    ARRAY['https://introduce.1037solo.com', 'http://localhost:5174'],
    ARRAY['openid', 'profile', 'email'],
    ARRAY['introduce'],
    true,
    false,
    true
  )
ON CONFLICT (client_id) DO UPDATE SET
  name = EXCLUDED.name,
  app_origin = EXCLUDED.app_origin,
  redirect_uris = EXCLUDED.redirect_uris,
  post_logout_redirect_uris = EXCLUDED.post_logout_redirect_uris,
  allowed_scopes = EXCLUDED.allowed_scopes,
  allowed_audiences = EXCLUDED.allowed_audiences,
  pkce_required = EXCLUDED.pkce_required,
  is_confidential = EXCLUDED.is_confidential,
  is_first_party = EXCLUDED.is_first_party,
  updated_at = now();
