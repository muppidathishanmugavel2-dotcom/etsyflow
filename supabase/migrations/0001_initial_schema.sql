-- EtsyFlow Initial Schema Migration
-- Creates all 19 core tables with UUID PKs, FKs, indexes, unique constraints,
-- timestamps, processing status, error tracking, idempotency, and strict RLS.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Updated-at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT,
  avatar_url TEXT,
  seller_rights_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  seller_rights_confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. integrations (encrypted OAuth tokens & API credentials)
CREATE TABLE IF NOT EXISTS public.integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google_drive', 'etsy', 'ai')),
  status TEXT NOT NULL DEFAULT 'disconnected' CHECK (status IN ('disconnected', 'connected', 'error', 'expired')),
  account_identifier TEXT,
  account_label TEXT,
  scopes TEXT[] DEFAULT '{}',
  encrypted_access_token TEXT,
  encrypted_refresh_token TEXT,
  encrypted_config TEXT,
  token_expires_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  last_error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

-- 3. drive_sources (selected Google Drive folders & incremental sync cursors)
CREATE TABLE IF NOT EXISTS public.drive_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  integration_id UUID REFERENCES public.integrations(id) ON DELETE SET NULL,
  drive_folder_id TEXT NOT NULL,
  folder_name TEXT NOT NULL,
  folder_path TEXT NOT NULL DEFAULT '/',
  include_subfolders BOOLEAN NOT NULL DEFAULT TRUE,
  excluded_folder_ids TEXT[] NOT NULL DEFAULT '{}',
  excluded_folder_names TEXT[] NOT NULL DEFAULT '{}',
  sync_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  changes_page_token TEXT,
  scan_page_token TEXT,
  processing_status TEXT NOT NULL DEFAULT 'idle' CHECK (processing_status IN ('idle', 'scanning', 'syncing', 'paused', 'completed', 'failed')),
  total_files_discovered INTEGER NOT NULL DEFAULT 0,
  total_files_imported INTEGER NOT NULL DEFAULT 0,
  last_synced_at TIMESTAMPTZ,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, drive_folder_id)
);

-- 4. categories
CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  etsy_taxonomy_id INTEGER,
  etsy_taxonomy_path TEXT,
  default_price_cents INTEGER,
  is_allowed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, slug)
);

-- 5. files
CREATE TABLE IF NOT EXISTS public.files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  drive_source_id UUID REFERENCES public.drive_sources(id) ON DELETE SET NULL,
  drive_file_id TEXT NOT NULL,
  original_name TEXT NOT NULL,
  original_folder TEXT NOT NULL DEFAULT '/',
  mime_type TEXT NOT NULL,
  extension TEXT,
  file_size BIGINT NOT NULL DEFAULT 0,
  drive_modified_at TIMESTAMPTZ,
  md5_checksum TEXT,
  sha256_fingerprint TEXT,
  storage_bucket TEXT NOT NULL DEFAULT 'drive-imports',
  storage_path TEXT,
  file_kind TEXT NOT NULL DEFAULT 'unknown' CHECK (file_kind IN ('image', 'document', 'spreadsheet', 'archive', 'design_asset', 'unsupported', 'unknown')),
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'downloading', 'downloaded', 'analyzing', 'analyzed', 'duplicate', 'unsupported', 'quarantined', 'failed', 'deleted')),
  suggested_category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  suggested_category_name TEXT,
  suitability_score NUMERIC(4,3),
  ownership_status TEXT NOT NULL DEFAULT 'unverified' CHECK (ownership_status IN ('unverified', 'verified_owned', 'licensed_commercial', 'uncertain', 'restricted')),
  is_duplicate BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_of_file_id UUID REFERENCES public.files(id) ON DELETE SET NULL,
  extracted_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, drive_file_id)
);

-- 6. file_hashes (fast deduplication index)
CREATE TABLE IF NOT EXISTS public.file_hashes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES public.files(id) ON DELETE CASCADE,
  md5_hash TEXT,
  sha256_hash TEXT,
  perceptual_hash TEXT,
  file_size BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (file_id)
);

-- 7. bundles
CREATE TABLE IF NOT EXISTS public.bundles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  bundle_theme TEXT,
  file_count INTEGER NOT NULL DEFAULT 0,
  total_size_bytes BIGINT NOT NULL DEFAULT 0,
  package_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
  processing_status TEXT NOT NULL DEFAULT 'draft' CHECK (processing_status IN ('draft', 'generating', 'ready', 'packaged', 'failed')),
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. products
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  bundle_id UUID REFERENCES public.bundles(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  whats_included JSONB NOT NULL DEFAULT '[]'::jsonb,
  buyer_instructions TEXT,
  target_audience TEXT,
  seo_title TEXT,
  seo_keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
  etsy_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  etsy_taxonomy_id INTEGER,
  etsy_attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  price_cents INTEGER NOT NULL DEFAULT 499,
  min_price_cents INTEGER,
  max_price_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'USD',
  ai_confidence NUMERIC(4,3),
  ownership_verified BOOLEAN NOT NULL DEFAULT FALSE,
  validation_status TEXT NOT NULL DEFAULT 'pending' CHECK (validation_status IN ('pending', 'valid', 'quarantined', 'failed')),
  validation_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  processing_status TEXT NOT NULL DEFAULT 'draft' CHECK (processing_status IN ('draft', 'generating', 'ready', 'queued', 'publishing', 'published', 'failed', 'quarantined')),
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. product_files (join + prepared download packages)
CREATE TABLE IF NOT EXISTS public.product_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  source_file_id UUID REFERENCES public.files(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT 'source' CHECK (role IN ('source', 'package_zip', 'instructions_pdf', 'preview_pdf')),
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  storage_bucket TEXT NOT NULL DEFAULT 'product-packages',
  storage_path TEXT,
  part_number INTEGER NOT NULL DEFAULT 1,
  total_parts INTEGER NOT NULL DEFAULT 1,
  checksum_sha256 TEXT,
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'packaging', 'ready', 'uploaded', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. product_images
CREATE TABLE IF NOT EXISTS public.product_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_role TEXT NOT NULL DEFAULT 'cover' CHECK (image_role IN ('cover', 'overview', 'whats_included', 'features', 'usage', 'bundle_preview', 'sample')),
  rank INTEGER NOT NULL DEFAULT 1,
  storage_bucket TEXT NOT NULL DEFAULT 'product-previews',
  storage_path TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  mime_type TEXT NOT NULL DEFAULT 'image/png',
  file_size BIGINT NOT NULL DEFAULT 0,
  provider TEXT NOT NULL DEFAULT 'local-sharp',
  prompt_used TEXT,
  etsy_image_id BIGINT,
  processing_status TEXT NOT NULL DEFAULT 'ready' CHECK (processing_status IN ('pending', 'generating', 'ready', 'uploaded', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. ai_generations
CREATE TABLE IF NOT EXISTS public.ai_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  bundle_id UUID REFERENCES public.bundles(id) ON DELETE SET NULL,
  generation_type TEXT NOT NULL CHECK (generation_type IN ('categorize', 'product', 'bundle', 'seo', 'pricing', 'image_concept')),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt TEXT NOT NULL,
  response_json JSONB,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  processing_status TEXT NOT NULL DEFAULT 'completed' CHECK (processing_status IN ('pending', 'completed', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. publishing_queue
CREATE TABLE IF NOT EXISTS public.publishing_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'generate_and_queue' CHECK (mode IN ('scan_only', 'generate_and_queue', 'auto_publish')),
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processing', 'completed', 'failed', 'retry_scheduled', 'dead_letter', 'paused')),
  current_step TEXT NOT NULL DEFAULT 'queued',
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  error_message TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, product_id)
);

-- 13. etsy_listings
CREATE TABLE IF NOT EXISTS public.etsy_listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  etsy_listing_id BIGINT NOT NULL,
  etsy_shop_id BIGINT NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'active', 'inactive', 'expired', 'sold_out', 'removed')),
  listing_type TEXT NOT NULL DEFAULT 'download',
  price_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  url TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  num_favorers INTEGER NOT NULL DEFAULT 0,
  last_synced_at TIMESTAMPTZ,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, etsy_listing_id)
);

-- 14. orders
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  etsy_receipt_id BIGINT NOT NULL,
  etsy_shop_id BIGINT NOT NULL,
  order_status TEXT NOT NULL DEFAULT 'paid',
  purchased_at TIMESTAMPTZ NOT NULL,
  gross_amount_cents INTEGER NOT NULL DEFAULT 0,
  refund_amount_cents INTEGER NOT NULL DEFAULT 0,
  estimated_fees_cents INTEGER NOT NULL DEFAULT 0,
  net_revenue_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  raw_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, etsy_receipt_id)
);

-- 15. order_items
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  etsy_transaction_id BIGINT NOT NULL,
  etsy_listing_id BIGINT,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  price_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, etsy_transaction_id)
);

-- 16. sync_jobs (background job state + PGMQ tracking)
CREATE TABLE IF NOT EXISTS public.sync_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  queue_name TEXT NOT NULL,
  pgmq_msg_id BIGINT,
  job_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processing', 'completed', 'failed', 'retry_scheduled', 'dead_letter')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 5,
  next_retry_at TIMESTAMPTZ,
  locked_until TIMESTAMPTZ,
  heartbeat_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_message TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. automation_rules
CREATE TABLE IF NOT EXISTS public.automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  rule_type TEXT NOT NULL CHECK (rule_type IN ('categorization', 'bundling', 'pricing', 'seo', 'publishing', 'quarantine')),
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  actions JSONB NOT NULL DEFAULT '{}'::jsonb,
  priority INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. activity_logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error', 'success')),
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  message TEXT NOT NULL,
  resource_type TEXT,
  resource_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. app_settings (per-user automation & system configuration)
CREATE TABLE IF NOT EXISTS public.app_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  automation_paused BOOLEAN NOT NULL DEFAULT FALSE,
  publishing_paused BOOLEAN NOT NULL DEFAULT FALSE,
  publishing_mode TEXT NOT NULL DEFAULT 'generate_and_queue' CHECK (publishing_mode IN ('scan_only', 'generate_and_queue', 'auto_publish')),
  test_publication_completed BOOLEAN NOT NULL DEFAULT FALSE,
  sandbox_mode BOOLEAN NOT NULL DEFAULT TRUE,
  drive_sync_frequency_minutes INTEGER NOT NULL DEFAULT 60,
  auto_process_new_files BOOLEAN NOT NULL DEFAULT TRUE,
  auto_generate_bundles BOOLEAN NOT NULL DEFAULT TRUE,
  auto_generate_previews BOOLEAN NOT NULL DEFAULT TRUE,
  auto_generate_seo BOOLEAN NOT NULL DEFAULT TRUE,
  auto_recommend_prices BOOLEAN NOT NULL DEFAULT TRUE,
  auto_publish_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  auto_sync_orders BOOLEAN NOT NULL DEFAULT TRUE,
  daily_publishing_limit INTEGER NOT NULL DEFAULT 10,
  max_concurrent_jobs INTEGER NOT NULL DEFAULT 3,
  min_ai_confidence NUMERIC(4,3) NOT NULL DEFAULT 0.750,
  default_price_cents INTEGER NOT NULL DEFAULT 499,
  min_price_cents INTEGER NOT NULL DEFAULT 199,
  max_price_cents INTEGER NOT NULL DEFAULT 9900,
  default_currency TEXT NOT NULL DEFAULT 'USD',
  duplicate_sensitivity TEXT NOT NULL DEFAULT 'strict' CHECK (duplicate_sensitivity IN ('strict', 'balanced', 'relaxed')),
  allowed_file_types TEXT[] NOT NULL DEFAULT ARRAY['jpg','jpeg','png','webp','gif','svg','pdf','doc','docx','txt','rtf','xls','xlsx','csv','ods','zip'],
  excluded_folders TEXT[] NOT NULL DEFAULT '{}',
  excluded_categories TEXT[] NOT NULL DEFAULT '{}',
  ai_provider TEXT NOT NULL DEFAULT 'openai',
  ai_model TEXT NOT NULL DEFAULT 'gpt-4o-mini',
  ai_temperature NUMERIC(3,2) NOT NULL DEFAULT 0.30,
  ai_max_tokens INTEGER NOT NULL DEFAULT 2000,
  ai_daily_limit INTEGER NOT NULL DEFAULT 200,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id)
);

-- Indexes for performance on 1,000-5,000+ files
CREATE INDEX IF NOT EXISTS idx_files_user_status ON public.files(user_id, processing_status);
CREATE INDEX IF NOT EXISTS idx_files_user_kind ON public.files(user_id, file_kind);
CREATE INDEX IF NOT EXISTS idx_files_drive_source ON public.files(drive_source_id);
CREATE INDEX IF NOT EXISTS idx_files_sha256 ON public.files(sha256_fingerprint);
CREATE INDEX IF NOT EXISTS idx_file_hashes_sha256 ON public.file_hashes(user_id, sha256_hash);
CREATE INDEX IF NOT EXISTS idx_file_hashes_md5 ON public.file_hashes(user_id, md5_hash);
CREATE INDEX IF NOT EXISTS idx_products_user_status ON public.products(user_id, processing_status);
CREATE INDEX IF NOT EXISTS idx_publishing_queue_status ON public.publishing_queue(user_id, processing_status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_etsy_listings_user_state ON public.etsy_listings(user_id, state);
CREATE INDEX IF NOT EXISTS idx_orders_user_purchased ON public.orders(user_id, purchased_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_jobs_user_status ON public.sync_jobs(user_id, queue_name, processing_status);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_created ON public.activity_logs(user_id, created_at DESC);

-- Attach updated_at triggers to all tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'profiles','integrations','drive_sources','categories','files','file_hashes',
    'bundles','products','product_files','product_images','ai_generations',
    'publishing_queue','etsy_listings','orders','order_items','sync_jobs',
    'automation_rules','activity_logs','app_settings'
  ])
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I;', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', t, t);
  END LOOP;
END $$;

-- Enable Row Level Security on EVERY exposed table
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'profiles','integrations','drive_sources','categories','files','file_hashes',
    'bundles','products','product_files','product_images','ai_generations',
    'publishing_queue','etsy_listings','orders','order_items','sync_jobs',
    'automation_rules','activity_logs','app_settings'
  ])
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
  END LOOP;
END $$;

-- Owner-based RLS policies
DROP POLICY IF EXISTS "Users manage own profile" ON public.profiles;
CREATE POLICY "Users manage own profile" ON public.profiles
  FOR ALL USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'integrations','drive_sources','categories','files','file_hashes',
    'bundles','products','product_files','product_images','ai_generations',
    'publishing_queue','etsy_listings','orders','order_items','sync_jobs',
    'automation_rules','activity_logs','app_settings'
  ])
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Owner full access" ON public.%I;', t);
    EXECUTE format('CREATE POLICY "Owner full access" ON public.%I FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);', t);
  END LOOP;
END $$;

-- Auto-create profile and app_settings on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, COALESCE(NEW.email, ''), COALESCE(NEW.raw_user_meta_data->>'full_name', ''))
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.app_settings (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
