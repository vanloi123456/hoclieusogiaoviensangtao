-- =============================================================================
-- HỆ THỐNG MÃ KÍCH HOẠT & QUẢN LÝ THỜI HẠN SỬ DỤNG ("Ứng dụng Tiện ích")
-- Cơ sở dữ liệu: Supabase PostgreSQL
-- Lưu trữ thời gian chuẩn UTC (TIMESTAMPTZ), tính toán lịch & hiển thị theo Asia/Ho_Chi_Minh
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Danh mục ứng dụng thuộc khu vực "Ứng dụng Tiện ích" (zone = 'management')
CREATE TABLE IF NOT EXISTS public.protected_utility_apps (
  app_id TEXT PRIMARY KEY,
  app_name TEXT NOT NULL,
  zone TEXT NOT NULL DEFAULT 'management',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Bảng mã kích hoạt & bản quyền sử dụng ứng dụng
CREATE TABLE IF NOT EXISTS public.app_licenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activation_code TEXT NOT NULL UNIQUE,
  app_id TEXT NOT NULL,
  app_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unused'
    CHECK (status IN ('unused', 'active', 'expired', 'locked', 'revoked')),
  duration_months INTEGER NULL
    CHECK (duration_months IS NULL OR (duration_months >= 1 AND duration_months <= 120)),
  duration_days INTEGER NULL
    CHECK (duration_days IS NULL OR (duration_days >= 1 AND duration_days <= 36500)),
  teacher_uid TEXT NULL,
  teacher_email TEXT NULL,
  teacher_name TEXT NULL,
  activated_at TIMESTAMPTZ NULL,
  expires_at TIMESTAMPTZ NULL,
  bonus_days INTEGER NOT NULL DEFAULT 0 CHECK (bonus_days >= 0),
  locked_reason TEXT NULL,
  notes TEXT NULL,
  created_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_licenses_app_id ON public.app_licenses (app_id);
CREATE INDEX IF NOT EXISTS idx_app_licenses_status ON public.app_licenses (status);
CREATE INDEX IF NOT EXISTS idx_app_licenses_teacher_uid ON public.app_licenses (teacher_uid);
CREATE INDEX IF NOT EXISTS idx_app_licenses_teacher_email ON public.app_licenses (LOWER(teacher_email));
CREATE INDEX IF NOT EXISTS idx_app_licenses_expires_at ON public.app_licenses (expires_at);

-- 3. Lịch sử kích hoạt / cấp lại / chuyển quyền mã kích hoạt
CREATE TABLE IF NOT EXISTS public.license_activations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id UUID NOT NULL REFERENCES public.app_licenses(id) ON DELETE CASCADE,
  activation_code TEXT NOT NULL,
  app_id TEXT NOT NULL,
  teacher_uid TEXT NOT NULL,
  teacher_email TEXT NOT NULL,
  teacher_name TEXT NOT NULL,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'activated'
    CHECK (event_type IN ('activated', 'reissued', 'transferred'))
);

CREATE INDEX IF NOT EXISTS idx_license_activations_license_id ON public.license_activations (license_id);
CREATE INDEX IF NOT EXISTS idx_license_activations_teacher_uid ON public.license_activations (teacher_uid);

-- 4. Nhật ký kiểm toán bất biến (Audit Logs — không cho phép sửa/xóa từ client)
CREATE TABLE IF NOT EXISTS public.license_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  license_id UUID NULL REFERENCES public.app_licenses(id) ON DELETE SET NULL,
  activation_code TEXT NULL,
  app_id TEXT NULL,
  app_name TEXT NULL,
  teacher_uid TEXT NULL,
  teacher_email TEXT NULL,
  action TEXT NOT NULL CHECK (
    action IN (
      'create_code',
      'activate_code',
      'extend_days',
      'lock_code',
      'unlock_code',
      'revoke_code',
      'reissue_code',
      'transfer_code',
      'auto_expire'
    )
  ),
  days_delta INTEGER NULL,
  previous_expires_at TIMESTAMPTZ NULL,
  new_expires_at TIMESTAMPTZ NULL,
  previous_status TEXT NULL,
  new_status TEXT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('admin', 'teacher', 'system')),
  actor_email TEXT NOT NULL,
  idempotency_key TEXT NULL UNIQUE,
  reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_license_audit_logs_created_at ON public.license_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_license_audit_logs_license_id ON public.license_audit_logs (license_id);

-- 5. Kênh tín hiệu đồng bộ thời gian thực không chứa dữ liệu nhạy cảm / PII
-- Chỉ chứa hash của teacher_uid & app_id để trình duyệt giáo viên tự gọi API máy chủ kiểm tra lại ngay lập tức.
CREATE TABLE IF NOT EXISTS public.license_sync_signals (
  signal_key TEXT PRIMARY KEY,
  app_id TEXT NULL,
  event_type TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bật Supabase Realtime cho bảng tín hiệu đồng bộ
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'license_sync_signals'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.license_sync_signals;
    END IF;
  END IF;
END $$;

-- 6. Hàm tính số ngày còn lại theo ngày lịch tại múi giờ Asia/Ho_Chi_Minh
-- Ví dụ:
--   activated_at = 01/12/2026 (+12 tháng) -> expires_at = 01/12/2027 (00:00 Asia/Ho_Chi_Minh)
--   Ngày 01/12/2026 -> 365 ngày; 02/12/2026 -> 364 ngày; ...; 30/11/2027 -> 1 ngày; 01/12/2027 -> 0 ngày (Hết hạn)
CREATE OR REPLACE FUNCTION public.calc_vn_remaining_days(
  p_expires_at TIMESTAMPTZ,
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS INTEGER
LANGUAGE SQL
STABLE
AS $$
  SELECT CASE
    WHEN p_expires_at IS NULL THEN 0
    ELSE GREATEST(
      0,
      ((p_expires_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - (p_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
    )::INTEGER
  END;
$$;

-- 7. Hàm lấy thời gian máy chủ hiện tại (UTC)
CREATE OR REPLACE FUNCTION public.get_license_server_now()
RETURNS TIMESTAMPTZ
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOW();
$$;

-- 8. Hàm RPC kích hoạt mã nguyên tử (Atomic Activation with Row Lock)
CREATE OR REPLACE FUNCTION public.activate_license_code(
  p_code TEXT,
  p_app_id TEXT,
  p_app_name TEXT,
  p_teacher_uid TEXT,
  p_teacher_email TEXT,
  p_teacher_name TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_clean_code TEXT := UPPER(TRIM(COALESCE(p_code, '')));
  v_clean_email TEXT := LOWER(TRIM(COALESCE(p_teacher_email, '')));
  v_clean_name TEXT := COALESCE(NULLIF(TRIM(p_teacher_name), ''), SPLIT_PART(v_clean_email, '@', 1), 'Giáo viên');
  v_lic public.app_licenses%ROWTYPE;
  v_existing_active public.app_licenses%ROWTYPE;
  v_activated_vn_date DATE;
  v_expiry_vn_date DATE;
  v_expires_at TIMESTAMPTZ;
  v_remaining INTEGER;
  v_months INTEGER;
BEGIN
  IF v_clean_code = '' OR p_app_id IS NULL OR TRIM(p_app_id) = '' OR p_teacher_uid IS NULL OR TRIM(p_teacher_uid) = '' OR v_clean_email = '' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INVALID_INPUT',
      'message', 'Thiếu thông tin kích hoạt bắt buộc.',
      'server_now_utc', v_now
    );
  END IF;

  SELECT * INTO v_lic
  FROM public.app_licenses
  WHERE activation_code = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INVALID_CODE',
      'message', 'Mã kích hoạt không tồn tại hoặc không chính xác.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.app_id <> p_app_id THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'APP_MISMATCH',
      'message', FORMAT('Mã kích hoạt này chỉ dành riêng cho ứng dụng "%s", không thể dùng để mở ứng dụng hiện tại.', v_lic.app_name),
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.status = 'locked' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'CODE_LOCKED',
      'message', 'Mã kích hoạt này hiện đang bị Quản trị viên khóa. Vui lòng liên hệ quản trị viên để được hỗ trợ.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.status = 'revoked' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'CODE_REVOKED',
      'message', 'Mã kích hoạt này đã bị thu hồi và không còn hiệu lực.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.teacher_uid IS NOT NULL AND v_lic.teacher_uid <> p_teacher_uid THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'ALREADY_CLAIMED_BY_OTHER',
      'message', 'Mã kích hoạt này đã được sử dụng và gắn với một tài khoản giáo viên khác.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.status = 'expired' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'CODE_EXPIRED',
      'message', 'Mã kích hoạt này đã hết thời hạn sử dụng. Vui lòng liên hệ quản trị viên để được gia hạn.',
      'server_now_utc', v_now
    );
  END IF;

  -- Nếu mã đang gắn với chính giáo viên này và trạng thái active
  IF v_lic.status = 'active' AND v_lic.teacher_uid = p_teacher_uid THEN
    v_remaining := public.calc_vn_remaining_days(v_lic.expires_at, v_now);
    IF v_remaining <= 0 THEN
      UPDATE public.app_licenses
      SET status = 'expired', updated_at = v_now
      WHERE id = v_lic.id;

      INSERT INTO public.license_audit_logs (
        license_id, activation_code, app_id, app_name, teacher_uid, teacher_email,
        action, previous_expires_at, new_expires_at, previous_status, new_status,
        actor_role, actor_email, reason
      ) VALUES (
        v_lic.id, v_lic.activation_code, v_lic.app_id, v_lic.app_name, v_lic.teacher_uid, v_lic.teacher_email,
        'auto_expire', v_lic.expires_at, v_lic.expires_at, 'active', 'expired',
        'system', v_clean_email, 'Tự động đánh dấu hết hạn khi kiểm tra kích hoạt'
      );

      RETURN jsonb_build_object(
        'ok', FALSE,
        'code', 'CODE_EXPIRED',
        'message', 'Ứng dụng đã hết thời hạn sử dụng. Vui lòng liên hệ quản trị viên để được gia hạn và tiếp tục sử dụng.',
        'server_now_utc', v_now
      );
    END IF;

    RETURN jsonb_build_object(
      'ok', TRUE,
      'already_active', TRUE,
      'message', 'Ứng dụng đã được kích hoạt trên tài khoản của bạn.',
      'server_now_utc', v_now,
      'remaining_days', v_remaining,
      'license', to_jsonb(v_lic)
    );
  END IF;

  -- Kiểm tra giáo viên đã có mã còn hạn cho ứng dụng này chưa (tránh lãng phí mã mới)
  SELECT * INTO v_existing_active
  FROM public.app_licenses
  WHERE app_id = p_app_id
    AND teacher_uid = p_teacher_uid
    AND status = 'active'
    AND id <> v_lic.id
  ORDER BY expires_at DESC NULLS LAST
  LIMIT 1;

  IF FOUND AND public.calc_vn_remaining_days(v_existing_active.expires_at, v_now) > 0 THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'ALREADY_HAS_ACTIVE_LICENSE',
      'message', FORMAT(
        'Tài khoản của bạn đã có bản quyền đang hoạt động cho ứng dụng này (còn %s ngày). Bạn không cần nhập thêm mã mới.',
        public.calc_vn_remaining_days(v_existing_active.expires_at, v_now)
      ),
      'server_now_utc', v_now
    );
  END IF;

  -- Tính ngày kích hoạt & ngày hết hạn chuẩn lịch theo Asia/Ho_Chi_Minh
  v_activated_vn_date := (v_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  IF v_lic.duration_days IS NOT NULL AND v_lic.duration_days > 0 THEN
    v_expiry_vn_date := v_activated_vn_date + v_lic.duration_days;
  ELSE
    v_months := COALESCE(v_lic.duration_months, 12);
    v_expiry_vn_date := (v_activated_vn_date + make_interval(months => v_months))::date;
  END IF;
  v_expires_at := (v_expiry_vn_date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
  v_remaining := public.calc_vn_remaining_days(v_expires_at, v_now);

  UPDATE public.app_licenses
  SET
    app_name = COALESCE(NULLIF(TRIM(p_app_name), ''), app_name),
    status = 'active',
    teacher_uid = p_teacher_uid,
    teacher_email = v_clean_email,
    teacher_name = v_clean_name,
    activated_at = v_now,
    expires_at = v_expires_at,
    updated_at = v_now
  WHERE id = v_lic.id
  RETURNING * INTO v_lic;

  INSERT INTO public.license_activations (
    license_id, activation_code, app_id, teacher_uid, teacher_email, teacher_name,
    activated_at, expires_at, event_type
  ) VALUES (
    v_lic.id, v_lic.activation_code, v_lic.app_id, p_teacher_uid, v_clean_email, v_clean_name,
    v_now, v_expires_at, 'activated'
  );

  INSERT INTO public.license_audit_logs (
    license_id, activation_code, app_id, app_name, teacher_uid, teacher_email,
    action, previous_expires_at, new_expires_at, previous_status, new_status,
    actor_role, actor_email, reason
  ) VALUES (
    v_lic.id, v_lic.activation_code, v_lic.app_id, v_lic.app_name, p_teacher_uid, v_clean_email,
    'activate_code', NULL, v_expires_at, 'unused', 'active',
    'teacher', v_clean_email, 'Giáo viên nhập mã kích hoạt thành công'
  );

  INSERT INTO public.license_sync_signals (signal_key, app_id, event_type, updated_at)
  VALUES (
    ENCODE(DIGEST(p_teacher_uid || ':' || v_lic.app_id, 'sha256'), 'hex'),
    v_lic.app_id,
    'activated',
    v_now
  )
  ON CONFLICT (signal_key) DO UPDATE SET
    event_type = EXCLUDED.event_type,
    updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'already_active', FALSE,
    'message', FORMAT('Kích hoạt thành công! Thời hạn sử dụng còn %s ngày.', v_remaining),
    'server_now_utc', v_now,
    'remaining_days', v_remaining,
    'license', to_jsonb(v_lic)
  );
END;
$$;

-- 9. Hàm RPC "CỘNG THÊM NGÀY" nguyên tử & chống trùng thao tác (Idempotent)
CREATE OR REPLACE FUNCTION public.extend_license_days(
  p_license_id UUID,
  p_days INTEGER,
  p_actor_email TEXT,
  p_idempotency_key TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_lic public.app_licenses%ROWTYPE;
  v_existing_log public.license_audit_logs%ROWTYPE;
  v_current_remaining INTEGER;
  v_base_vn_date DATE;
  v_new_expiry_vn_date DATE;
  v_new_expires_at TIMESTAMPTZ;
  v_prev_expires_at TIMESTAMPTZ;
  v_prev_status TEXT;
  v_new_remaining INTEGER;
BEGIN
  IF p_days IS NULL OR p_days <= 0 OR p_days > 36500 THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'INVALID_DAYS',
      'message', 'Số ngày cộng thêm phải là số nguyên dương từ 1 đến 36.500 ngày.',
      'server_now_utc', v_now
    );
  END IF;

  -- Chống bấm đúp / gửi lặp yêu cầu
  IF p_idempotency_key IS NOT NULL AND TRIM(p_idempotency_key) <> '' THEN
    SELECT * INTO v_existing_log
    FROM public.license_audit_logs
    WHERE idempotency_key = TRIM(p_idempotency_key)
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_lic FROM public.app_licenses WHERE id = p_license_id;
      RETURN jsonb_build_object(
        'ok', TRUE,
        'idempotent_replay', TRUE,
        'message', 'Yêu cầu gia hạn đã được xử lý trước đó.',
        'server_now_utc', v_now,
        'remaining_days', CASE WHEN v_lic.id IS NOT NULL THEN public.calc_vn_remaining_days(v_lic.expires_at, v_now) ELSE 0 END,
        'license', CASE WHEN v_lic.id IS NOT NULL THEN to_jsonb(v_lic) ELSE NULL END
      );
    END IF;
  END IF;

  SELECT * INTO v_lic
  FROM public.app_licenses
  WHERE id = p_license_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'NOT_FOUND',
      'message', 'Không tìm thấy mã kích hoạt cần gia hạn.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.status = 'revoked' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'CANNOT_EXTEND_REVOKED',
      'message', 'Mã kích hoạt đã bị thu hồi nên không thể cộng thêm ngày.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.status = 'locked' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'CODE_LOCKED',
      'message', 'Mã kích hoạt đang bị khóa thủ công. Vui lòng mở khóa trước khi cộng thêm ngày.',
      'server_now_utc', v_now
    );
  END IF;

  IF v_lic.status = 'unused' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'code', 'CODE_UNUSED',
      'message', 'Mã chưa được giáo viên kích hoạt nên chưa có ngày hết hạn để cộng nối tiếp.',
      'server_now_utc', v_now
    );
  END IF;

  v_prev_expires_at := v_lic.expires_at;
  v_prev_status := v_lic.status;
  v_current_remaining := public.calc_vn_remaining_days(v_lic.expires_at, v_now);

  -- Nếu còn hạn -> cộng nối tiếp vào ngày hết hạn hiện tại
  -- Nếu đã hết hạn (remaining <= 0) -> cộng từ ngày hiện tại theo múi giờ Asia/Ho_Chi_Minh & mở khóa lại
  IF v_lic.status = 'active' AND v_current_remaining > 0 AND v_lic.expires_at IS NOT NULL THEN
    v_base_vn_date := (v_lic.expires_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  ELSE
    v_base_vn_date := (v_now AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  END IF;

  v_new_expiry_vn_date := v_base_vn_date + p_days;
  v_new_expires_at := (v_new_expiry_vn_date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
  v_new_remaining := public.calc_vn_remaining_days(v_new_expires_at, v_now);

  UPDATE public.app_licenses
  SET
    expires_at = v_new_expires_at,
    status = 'active',
    bonus_days = COALESCE(bonus_days, 0) + p_days,
    updated_at = v_now
  WHERE id = v_lic.id
  RETURNING * INTO v_lic;

  INSERT INTO public.license_audit_logs (
    license_id, activation_code, app_id, app_name, teacher_uid, teacher_email,
    action, days_delta, previous_expires_at, new_expires_at, previous_status, new_status,
    actor_role, actor_email, idempotency_key, reason
  ) VALUES (
    v_lic.id, v_lic.activation_code, v_lic.app_id, v_lic.app_name, v_lic.teacher_uid, v_lic.teacher_email,
    'extend_days', p_days, v_prev_expires_at, v_new_expires_at, v_prev_status, 'active',
    'admin', LOWER(TRIM(COALESCE(p_actor_email, 'admin'))),
    NULLIF(TRIM(COALESCE(p_idempotency_key, '')), ''),
    COALESCE(NULLIF(TRIM(p_reason), ''), FORMAT('Quản trị viên cộng thêm %s ngày sử dụng', p_days))
  );

  IF v_lic.teacher_uid IS NOT NULL THEN
    INSERT INTO public.license_sync_signals (signal_key, app_id, event_type, updated_at)
    VALUES (
      ENCODE(DIGEST(v_lic.teacher_uid || ':' || v_lic.app_id, 'sha256'), 'hex'),
      v_lic.app_id,
      'extended',
      v_now
    )
    ON CONFLICT (signal_key) DO UPDATE SET
      event_type = EXCLUDED.event_type,
      updated_at = EXCLUDED.updated_at;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'idempotent_replay', FALSE,
    'message', FORMAT('Đã cộng thêm %s ngày sử dụng thành công (còn %s ngày).', p_days, v_new_remaining),
    'server_now_utc', v_now,
    'remaining_days', v_new_remaining,
    'license', to_jsonb(v_lic)
  );
END;
$$;

-- 10. Row Level Security (RLS) — Bảo mật tuyệt đối, không cho client tự sửa bản quyền
ALTER TABLE public.protected_utility_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.license_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.license_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.license_sync_signals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read protected utility apps" ON public.protected_utility_apps;
CREATE POLICY "Public read protected utility apps"
  ON public.protected_utility_apps
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Public read sync signals" ON public.license_sync_signals;
CREATE POLICY "Public read sync signals"
  ON public.license_sync_signals
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

-- Chỉ service_role (Backend Vercel / Express API) có toàn quyền đọc/ghi bảng nhạy cảm
DROP POLICY IF EXISTS "Service role only app_licenses" ON public.app_licenses;
CREATE POLICY "Service role only app_licenses"
  ON public.app_licenses
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Service role only license_activations" ON public.license_activations;
CREATE POLICY "Service role only license_activations"
  ON public.license_activations
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

DROP POLICY IF EXISTS "Service role only license_audit_logs" ON public.license_audit_logs;
CREATE POLICY "Service role only license_audit_logs"
  ON public.license_audit_logs
  FOR ALL
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);

-- 11. Cấp quyền truy cập Schema, Bảng & Sequence (bắt buộc cho service_role / sb_secret_ và RLS)
GRANT USAGE ON SCHEMA public TO service_role, anon, authenticated;

GRANT ALL PRIVILEGES ON TABLE
  public.protected_utility_apps,
  public.app_licenses,
  public.license_activations,
  public.license_audit_logs,
  public.license_sync_signals
TO service_role;

GRANT SELECT ON TABLE
  public.protected_utility_apps,
  public.license_sync_signals
TO anon, authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Thu hồi quyền thực thi RPC trực tiếp từ anon/authenticated để mọi kiểm tra đi qua API Backend đã xác thực Firebase ID Token
REVOKE ALL ON FUNCTION public.activate_license_code(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_license_code(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.extend_license_days(UUID, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.extend_license_days(UUID, INTEGER, TEXT, TEXT, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.get_license_server_now() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_license_server_now() TO service_role;

