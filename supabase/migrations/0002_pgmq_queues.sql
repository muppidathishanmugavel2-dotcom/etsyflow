-- EtsyFlow PGMQ Background Queues & Storage Buckets Migration

-- Enable PGMQ extension
CREATE EXTENSION IF NOT EXISTS pgmq;

-- Create the 10 independent queues
SELECT pgmq.create('drive_scan');
SELECT pgmq.create('file_download');
SELECT pgmq.create('file_analysis');
SELECT pgmq.create('duplicate_detection');
SELECT pgmq.create('bundle_generation');
SELECT pgmq.create('ai_generation');
SELECT pgmq.create('preview_generation');
SELECT pgmq.create('package_generation');
SELECT pgmq.create('etsy_publishing');
SELECT pgmq.create('order_sync');

-- Safe RPC wrappers (restricted to service_role only)
CREATE OR REPLACE FUNCTION public.pgmq_send_job(
  p_queue_name TEXT,
  p_message JSONB,
  p_delay INTEGER DEFAULT 0
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_msg_id BIGINT;
BEGIN
  SELECT pgmq.send(p_queue_name, p_message, p_delay) INTO v_msg_id;
  RETURN v_msg_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.pgmq_read_jobs(
  p_queue_name TEXT,
  p_vt INTEGER DEFAULT 60,
  p_qty INTEGER DEFAULT 10
)
RETURNS TABLE (
  msg_id BIGINT,
  read_ct INTEGER,
  enqueued_at TIMESTAMPTZ,
  vt TIMESTAMPTZ,
  message JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN QUERY SELECT r.msg_id, r.read_ct, r.enqueued_at, r.vt, r.message
  FROM pgmq.read(p_queue_name, p_vt, p_qty) AS r;
END;
$$;

CREATE OR REPLACE FUNCTION public.pgmq_archive_job(
  p_queue_name TEXT,
  p_msg_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN pgmq.archive(p_queue_name, p_msg_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.pgmq_delete_job(
  p_queue_name TEXT,
  p_msg_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  RETURN pgmq.delete(p_queue_name, p_msg_id);
END;
$$;

REVOKE ALL ON FUNCTION public.pgmq_send_job(TEXT, JSONB, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pgmq_read_jobs(TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pgmq_archive_job(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pgmq_delete_job(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pgmq_send_job(TEXT, JSONB, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.pgmq_read_jobs(TEXT, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.pgmq_archive_job(TEXT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.pgmq_delete_job(TEXT, BIGINT) TO service_role;

-- Private Supabase Storage Buckets
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('drive-imports', 'drive-imports', false),
  ('product-packages', 'product-packages', false),
  ('product-previews', 'product-previews', false)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS: users can only access objects under their own user_id/ prefix
DROP POLICY IF EXISTS "Users read own drive-imports" ON storage.objects;
CREATE POLICY "Users read own drive-imports" ON storage.objects
  FOR SELECT USING (bucket_id = 'drive-imports' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Users write own drive-imports" ON storage.objects;
CREATE POLICY "Users write own drive-imports" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'drive-imports' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Users delete own drive-imports" ON storage.objects;
CREATE POLICY "Users delete own drive-imports" ON storage.objects
  FOR DELETE USING (bucket_id = 'drive-imports' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own product-packages" ON storage.objects;
CREATE POLICY "Users read own product-packages" ON storage.objects
  FOR SELECT USING (bucket_id = 'product-packages' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Users write own product-packages" ON storage.objects;
CREATE POLICY "Users write own product-packages" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'product-packages' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "Users read own product-previews" ON storage.objects;
CREATE POLICY "Users read own product-previews" ON storage.objects
  FOR SELECT USING (bucket_id = 'product-previews' AND (storage.foldername(name))[1] = auth.uid()::text);
DROP POLICY IF EXISTS "Users write own product-previews" ON storage.objects;
CREATE POLICY "Users write own product-previews" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'product-previews' AND (storage.foldername(name))[1] = auth.uid()::text);
