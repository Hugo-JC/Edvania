-- 0002_identity_stores_audit.sql
-- Identidade, sessões, lojas, memberships, convites e auditoria

CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL CHECK (char_length(trim(email)) > 3 AND email = lower(trim(email))),
  display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) >= 2),
  password_hash TEXT NOT NULL CHECK (char_length(password_hash) >= 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique
  ON public.users (lower(email));

CREATE TABLE IF NOT EXISTS public.stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  currency CHAR(3) NOT NULL DEFAULT 'AOA' CHECK (currency = upper(currency)),
  timezone TEXT NOT NULL DEFAULT 'Africa/Luanda',
  status public.store_status NOT NULL DEFAULT 'active',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stores_status
  ON public.stores (status);

CREATE TABLE IF NOT EXISTS public.sessions (
  id TEXT PRIMARY KEY CHECK (char_length(id) >= 32),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL CHECK (char_length(csrf_token) >= 32),
  active_store_id UUID NULL REFERENCES public.stores(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
  ON public.sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
  ON public.sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.password_resets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_password_resets_user_id
  ON public.password_resets (user_id);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.store_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role public.store_role NOT NULL,
  status public.membership_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_store_memberships_store_user UNIQUE (store_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user_active
  ON public.store_memberships (user_id, status);

CREATE INDEX IF NOT EXISTS idx_memberships_store_active
  ON public.store_memberships (store_id, status);

CREATE TABLE IF NOT EXISTS public.store_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email = lower(trim(email))),
  role public.store_role NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  invited_by_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  status public.invitation_status NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invitations_store_status
  ON public.store_invitations (store_id, status);

CREATE INDEX IF NOT EXISTS idx_invitations_email_status
  ON public.store_invitations (lower(email), status);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NULL REFERENCES public.stores(id) ON DELETE SET NULL,
  actor_user_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (char_length(trim(action)) >= 3),
  target_type TEXT NOT NULL CHECK (char_length(trim(target_type)) >= 2),
  target_id TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_store_created
  ON public.audit_logs (store_id, created_at DESC);
