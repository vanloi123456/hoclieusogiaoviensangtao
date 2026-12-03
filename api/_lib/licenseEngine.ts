import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const ADMIN_EMAIL = 'vanloiphuhiep.09@gmail.com';
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // 30 chars (no 0/O, 1/I/L, U)
const EXPIRED_LOCK_MESSAGE =
  'Ứng dụng đã hết thời hạn sử dụng. Vui lòng liên hệ quản trị viên để được gia hạn và tiếp tục sử dụng.';

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

type RealtimeBroadcaster = (payload: Record<string, any>) => void;

// Lightweight in-memory sliding window rate limit for code activation attempts
const activationAttemptMap = new Map<string, number[]>();

function checkActivationRateLimit(key: string): boolean {
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxAttempts = 12;
  const arr = (activationAttemptMap.get(key) || []).filter((ts) => now - ts < windowMs);
  if (arr.length >= maxAttempts) {
    activationAttemptMap.set(key, arr);
    return false;
  }
  arr.push(now);
  activationAttemptMap.set(key, arr);
  return true;
}

function getFirebaseWebApiKey(): string | null {
  const fromEnv =
    process.env.FIREBASE_API_KEY ||
    process.env.VITE_FIREBASE_API_KEY ||
    process.env.GOOGLE_API_KEY;
  if (fromEnv && !fromEnv.startsWith('MY_')) {
    return fromEnv.trim();
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (raw?.apiKey) return String(raw.apiKey).trim();
    }
  } catch {}
  return null;
}

function isMissingSchemaError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

function isInvalidKeyOrAuthError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.status || 0);
  return (
    status === 401 ||
    status === 403 ||
    code === '42501' ||
    code === 'PGRST301' ||
    msg.includes('invalid api key') ||
    msg.includes('jwt') ||
    msg.includes('permission denied')
  );
}

function formatSupabaseErrorSummary(err: any): string {
  if (!err) return 'Unknown error';
  const code = err?.code ? `[${err.code}] ` : '';
  const msg = err?.message || err?.details || err?.hint || String(err);
  return `${code}${msg}`;
}

function escapePostgrestValue(val: string): string {
  return `"${String(val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function classifySupabaseFailure(err: any): {
  status: number;
  dbConfigured: boolean;
  schemaReady: boolean;
  code: string;
  message: string;
} {
  const errCode = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();

  if (isMissingSchemaError(err)) {
    return {
      status: 503,
      dbConfigured: false,
      schemaReady: false,
      code: 'SUPABASE_SCHEMA_MISSING',
      message:
        'Chưa khởi tạo bảng dữ liệu bản quyền trên Supabase PostgreSQL. Vui lòng chạy file supabase/migrations/001_license_system.sql trong Supabase SQL Editor.',
    };
  }

  if (errCode === '42501' || msg.includes('permission denied')) {
    return {
      status: 503,
      dbConfigured: false,
      schemaReady: false,
      code: 'SUPABASE_TABLE_PERMISSION_DENIED',
      message:
        'Cơ sở dữ liệu Supabase từ chối quyền truy cập bảng bản quyền (mã lỗi 42501). Vui lòng chạy lệnh GRANT quyền cho service_role trong Supabase SQL Editor (hoặc chạy lại file supabase/migrations/001_license_system.sql mới nhất).',
    };
  }

  if (isInvalidKeyOrAuthError(err)) {
    return {
      status: 503,
      dbConfigured: false,
      schemaReady: false,
      code: 'SUPABASE_KEY_INVALID',
      message:
        'Khóa SUPABASE_SERVICE_ROLE_KEY không hợp lệ hoặc sai quyền. Vui lòng kiểm tra lại Service Role / Secret Key trong Supabase Project Settings -> API.',
    };
  }

  return {
    status: 500,
    dbConfigured: true,
    schemaReady: true,
    code: 'SUPABASE_QUERY_ERROR',
    message: 'Không thể truy vấn cơ sở dữ liệu bản quyền từ Supabase PostgreSQL.',
  };
}

function respondSupabaseError(
  res: any,
  err: any,
  contextLabel: string,
  extra?: Record<string, any>
) {
  const info = classifySupabaseFailure(err);
  const summary = formatSupabaseErrorSummary(err);
  if (info.status === 503) {
    console.warn(`${contextLabel} (${info.code}): ${summary}`);
  } else {
    console.error(`${contextLabel}: ${summary}`);
  }
  return res.status(info.status).json({
    success: false,
    dbConfigured: info.dbConfigured,
    schemaReady: info.schemaReady,
    code: info.code,
    diagnostic: summary,
    message: info.message,
    ...(extra || {}),
  });
}

function getSupabaseEnv(): {
  url: string;
  serviceRoleKey: string;
  configured: boolean;
  missingVars: string[];
  wrongKeyRole: boolean;
  keyMeta: string;
} {
  const url = String(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      ''
  ).trim();
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const missingVars: string[] = [];
  if (!url || !/^https:\/\/.+/i.test(url) || url.includes('your-project')) {
    missingVars.push('SUPABASE_URL');
  }
  if (!serviceRoleKey || serviceRoleKey.includes('MY_SUPABASE') || serviceRoleKey.length < 20) {
    missingVars.push('SUPABASE_SERVICE_ROLE_KEY');
  }

  let wrongKeyRole = false;
  let keyMeta = 'unknown';
  if (serviceRoleKey.startsWith('sb_publishable_')) {
    wrongKeyRole = true;
    keyMeta = 'sb_publishable';
  } else if (serviceRoleKey.startsWith('sb_secret_')) {
    keyMeta = 'sb_secret';
  } else if (serviceRoleKey.split('.').length === 3) {
    try {
      const payloadJson = Buffer.from(serviceRoleKey.split('.')[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson);
      keyMeta = `jwt:${payload?.role || 'no_role'}`;
      if (payload?.role && payload.role !== 'service_role') {
        wrongKeyRole = true;
      }
    } catch {
      keyMeta = 'jwt_unparsed';
    }
  } else if (serviceRoleKey) {
    keyMeta = `other_len_${serviceRoleKey.length}`;
  }

  return {
    url,
    serviceRoleKey,
    configured: missingVars.length === 0,
    missingVars,
    wrongKeyRole,
    keyMeta,
  };
}

let cachedSupabaseClient: { url: string; key: string; client: SupabaseClient } | null = null;

function getSupabaseAdminClient(forceRefresh = false): SupabaseClient | null {
  if (forceRefresh) {
    cachedSupabaseClient = null;
  }
  const env = getSupabaseEnv();
  if (!env.configured) return null;
  if (
    cachedSupabaseClient &&
    cachedSupabaseClient.url === env.url &&
    cachedSupabaseClient.key === env.serviceRoleKey
  ) {
    return cachedSupabaseClient.client;
  }
  const client = createClient(env.url, env.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  cachedSupabaseClient = { url: env.url, key: env.serviceRoleKey, client };
  return client;
}

async function inspectSupabaseSchema(supabase: SupabaseClient): Promise<{
  schemaReady: boolean;
  code: string | null;
  diagnostic: string | null;
  serverNowUtc: string | null;
}> {
  try {
    const [
      { error: licErr },
      { error: logErr },
      { error: appErr },
      { error: actErr },
      { error: sigErr },
      { data: rpcNow, error: rpcErr },
    ] = await Promise.all([
      supabase.from('app_licenses').select('id').limit(1),
      supabase.from('license_audit_logs').select('id').limit(1),
      supabase.from('protected_utility_apps').select('app_id').limit(1),
      supabase.from('license_activations').select('id').limit(1),
      supabase.from('license_sync_signals').select('signal_key').limit(1),
      supabase.rpc('get_license_server_now'),
    ]);

    const firstErr = licErr || logErr || appErr || actErr || sigErr;
    if (!firstErr && !rpcErr) {
      const serverNowUtc =
        typeof rpcNow === 'string' && Number.isFinite(Date.parse(rpcNow))
          ? new Date(rpcNow).toISOString()
          : new Date().toISOString();
      return { schemaReady: true, code: null, diagnostic: null, serverNowUtc };
    }
    const diagParts = [
      licErr ? `app_licenses=${formatSupabaseErrorSummary(licErr)}` : 'app_licenses=ok',
      logErr ? `audit_logs=${formatSupabaseErrorSummary(logErr)}` : 'audit_logs=ok',
      appErr ? `protected_apps=${formatSupabaseErrorSummary(appErr)}` : 'protected_apps=ok',
      actErr ? `activations=${formatSupabaseErrorSummary(actErr)}` : 'activations=ok',
      sigErr ? `sync_signals=${formatSupabaseErrorSummary(sigErr)}` : 'sync_signals=ok',
      rpcErr ? `rpc_now=${formatSupabaseErrorSummary(rpcErr)}` : 'rpc_now=ok',
    ].join('; ');

    const primaryErr = firstErr || rpcErr;
    const classified = classifySupabaseFailure(primaryErr);
    return {
      schemaReady: false,
      code: classified.code,
      diagnostic: diagParts,
      serverNowUtc: null,
    };
  } catch (err: any) {
    return {
      schemaReady: false,
      code: 'SUPABASE_CONNECTION_ERROR',
      diagnostic: formatSupabaseErrorSummary(err),
      serverNowUtc: null,
    };
  }
}

function extractBearerToken(authHeader?: string | string[]): string | null {
  if (!authHeader || Array.isArray(authHeader)) return null;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function verifyFirebaseUserFromRequest(req: any): Promise<VerifiedUser | null> {
  const idToken = extractBearerToken(req?.headers?.authorization);
  const apiKey = getFirebaseWebApiKey();
  if (!idToken || !apiKey) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const u = data?.users?.[0];
    if (!u?.localId || !u?.email) return null;
    return {
      uid: String(u.localId),
      email: String(u.email).trim().toLowerCase(),
      emailVerified: Boolean(u.emailVerified),
      displayName: u.displayName ? String(u.displayName).trim() : undefined,
    };
  } catch (err) {
    console.warn('License Firebase token verification warning:', err);
    return null;
  }
}

function isVerifiedAdmin(user: VerifiedUser | null): boolean {
  return Boolean(
    user &&
      user.emailVerified === true &&
      user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
}

// CSPRNG code generator: HLSV-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX (25 chars from 30-char alphabet => ~122 bits entropy)
export function generateSecureActivationCode(): string {
  const chars: string[] = [];
  const limit = 240; // multiple of 30 (30 * 8 = 240) for rejection sampling with 0 bias
  while (chars.length < 25) {
    const buf = crypto.randomBytes(32);
    for (let i = 0; i < buf.length && chars.length < 25; i++) {
      const byte = buf[i];
      if (byte < limit) {
        chars.push(CODE_ALPHABET[byte % CODE_ALPHABET.length]);
      }
    }
  }
  const raw = chars.join('');
  return `HLSV-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}-${raw.slice(20, 25)}`;
}

function getVnYmd(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function vnYmdToUtcStartIso(ymd: string): string {
  return new Date(`${ymd}T00:00:00+07:00`).toISOString();
}

function addDaysToVnYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function addCalendarMonthsToVnYmd(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInTargetMonth);
  const mm = String(targetMonthIndex + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function calcVnRemainingDays(expiresAtIso: string | null | undefined, serverNowIso: string): number {
  if (!expiresAtIso) return 0;
  const expMs = Date.parse(expiresAtIso);
  const nowMs = Date.parse(serverNowIso);
  if (!Number.isFinite(expMs) || !Number.isFinite(nowMs)) return 0;
  const expYmd = getVnYmd(new Date(expMs));
  const nowYmd = getVnYmd(new Date(nowMs));
  const [ey, em, ed] = expYmd.split('-').map(Number);
  const [ny, nm, nd] = nowYmd.split('-').map(Number);
  const diffDays = Math.round(
    (Date.UTC(ey, em - 1, ed) - Date.UTC(ny, nm - 1, nd)) / 86400000
  );
  return Math.max(0, diffDays);
}

async function getAuthoritativeServerNow(supabase: SupabaseClient): Promise<string> {
  try {
    const { data, error } = await supabase.rpc('get_license_server_now');
    if (!error && typeof data === 'string' && Number.isFinite(Date.parse(data))) {
      return new Date(data).toISOString();
    }
  } catch {}
  return new Date().toISOString();
}

function computeSyncSignalKey(teacherUid: string, appId: string): string {
  return crypto.createHash('sha256').update(`${teacherUid}:${appId}`).digest('hex');
}

async function emitSyncSignal(
  supabase: SupabaseClient,
  teacherUid: string | null | undefined,
  appId: string,
  eventType: string,
  nowIso: string,
  broadcastRealtime?: RealtimeBroadcaster
) {
  if (teacherUid) {
    try {
      await supabase.from('license_sync_signals').upsert(
        {
          signal_key: computeSyncSignalKey(teacherUid, appId),
          app_id: appId,
          event_type: eventType,
          updated_at: nowIso,
        },
        { onConflict: 'signal_key' }
      );
    } catch {}
  }
  broadcastRealtime?.({
    type: 'licenses_updated',
    appId,
    teacherUid: teacherUid || null,
    eventType,
    ts: Date.now(),
  });
}

function mapRowToLicenseRecord(row: any, serverNowUtc: string) {
  const rawStatus = String(row.status || 'unused');
  const remainingDays =
    rawStatus === 'active' || rawStatus === 'expired'
      ? calcVnRemainingDays(row.expires_at, serverNowUtc)
      : 0;
  const effectiveStatus =
    rawStatus === 'active' && remainingDays <= 0 ? 'expired' : rawStatus;

  return {
    id: String(row.id),
    activationCode: String(row.activation_code),
    appId: String(row.app_id),
    appName: String(row.app_name || ''),
    status: rawStatus,
    effectiveStatus,
    durationMonths: row.duration_months ?? null,
    durationDays: row.duration_days ?? null,
    teacherUid: row.teacher_uid ?? null,
    teacherEmail: row.teacher_email ?? null,
    teacherName: row.teacher_name ?? null,
    activatedAt: row.activated_at ?? null,
    expiresAt: row.expires_at ?? null,
    bonusDays: Number(row.bonus_days ?? 0),
    remainingDays: effectiveStatus === 'active' ? remainingDays : 0,
    lockedReason: row.locked_reason ?? null,
    notes: row.notes ?? null,
    createdByEmail: String(row.created_by_email || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function autoExpireDueRows(
  supabase: SupabaseClient,
  rows: any[],
  serverNowUtc: string,
  actorEmail = 'system'
): Promise<void> {
  const dueRows = rows.filter(
    (r) => r.status === 'active' && calcVnRemainingDays(r.expires_at, serverNowUtc) <= 0
  );
  if (dueRows.length === 0) return;

  const ids = dueRows.map((r) => r.id);
  await supabase
    .from('app_licenses')
    .update({ status: 'expired', updated_at: serverNowUtc })
    .in('id', ids)
    .eq('status', 'active');

  const auditEntries = dueRows.map((r) => ({
    license_id: r.id,
    activation_code: r.activation_code,
    app_id: r.app_id,
    app_name: r.app_name,
    teacher_uid: r.teacher_uid,
    teacher_email: r.teacher_email,
    action: 'auto_expire',
    previous_expires_at: r.expires_at,
    new_expires_at: r.expires_at,
    previous_status: 'active',
    new_status: 'expired',
    actor_role: 'system',
    actor_email: actorEmail,
    reason: 'Tự động khóa khi hết thời hạn sử dụng theo múi giờ Asia/Ho_Chi_Minh',
  }));
  await supabase.from('license_audit_logs').insert(auditEntries);

  for (const r of dueRows) {
    r.status = 'expired';
    r.updated_at = serverNowUtc;
    if (r.teacher_uid) {
      await emitSyncSignal(supabase, r.teacher_uid, r.app_id, 'auto_expired', serverNowUtc);
    }
  }
}

export async function parseLicenseJsonBody(req: any): Promise<any> {
  if (req?.body && typeof req.body === 'object') return req.body;
  if (typeof req?.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on?.('data', (chunk: Buffer | string) => {
      raw += chunk.toString();
      if (raw.length > 1024 * 1024) {
        resolve({});
      }
    });
    req.on?.('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on?.('error', () => resolve({}));
  });
}

function getQueryParam(req: any, name: string): string {
  if (req?.query && req.query[name] !== undefined) {
    const val = req.query[name];
    return Array.isArray(val) ? String(val[0] || '') : String(val || '');
  }
  try {
    const u = new URL(req?.url || '/', 'http://localhost');
    return u.searchParams.get(name) || '';
  } catch {
    return '';
  }
}

function resolveLicenseRoutePath(req: any): string {
  const queryRoute = getQueryParam(req, 'route');
  if (queryRoute) {
    return '/' + queryRoute.replace(/^\/+/, '');
  }
  // In Express app.use('/api/licenses', ...), req.path is already stripped (e.g. '/check', '/admin/list')
  if (typeof req?.baseUrl === 'string' && req.baseUrl.includes('/api/licenses')) {
    return (req.path || '/').replace(/\/+$/, '') || '/';
  }
  try {
    const u = new URL(req?.url || '/', 'http://localhost');
    const stripped = u.pathname.replace(/^\/api\/licenses\/?/, '');
    return '/' + stripped.replace(/\/+$/, '');
  } catch {
    return '/';
  }
}

export async function handleLicenseApiRequest(
  req: any,
  res: any,
  broadcastRealtime?: RealtimeBroadcaster
) {
  const method = String(req?.method || 'GET').toUpperCase();
  const routePath = resolveLicenseRoutePath(req);
  const env = getSupabaseEnv();

  // 1. Health / Config Status
  if (method === 'GET' && routePath === '/health') {
    const refreshParam = getQueryParam(req, 'refresh').trim().toLowerCase();
    const forceRefresh = refreshParam === '1' || refreshParam === 'true';
    const supabaseClient = getSupabaseAdminClient(forceRefresh);
    if (!supabaseClient) {
      return res.status(200).json({
        success: true,
        dbConfigured: false,
        schemaReady: false,
        wrongKeyRole: env.wrongKeyRole,
        missingVars: env.missingVars,
        serverNowUtc: null,
      });
    }
    if (env.wrongKeyRole) {
      return res.status(200).json({
        success: true,
        dbConfigured: false,
        schemaReady: false,
        wrongKeyRole: true,
        code: 'SUPABASE_KEY_INVALID',
        missingVars: ['SUPABASE_SERVICE_ROLE_KEY (đang dùng nhầm anon/publishable key)'],
        serverNowUtc: null,
      });
    }
    const check = await inspectSupabaseSchema(supabaseClient);
    return res.status(200).json({
      success: true,
      dbConfigured: check.schemaReady,
      schemaReady: check.schemaReady,
      wrongKeyRole: false,
      keyMeta: env.keyMeta,
      code: check.code,
      diagnostic: check.diagnostic,
      serverNowUtc: check.serverNowUtc,
      missingVars: check.schemaReady ? [] : env.missingVars,
    });
  }

  // Require real Supabase PostgreSQL connection for all license operations
  const supabase = getSupabaseAdminClient();
  if (!supabase || env.wrongKeyRole) {
    const msg = env.wrongKeyRole
      ? 'Biến SUPABASE_SERVICE_ROLE_KEY đang dùng nhầm khóa công khai (anon/publishable key). Vui lòng thay bằng khóa bí mật service_role trong Supabase Project Settings -> API.'
      : `Chưa kết nối cơ sở dữ liệu Supabase PostgreSQL (thiếu biến môi trường: ${env.missingVars.join(
          ', '
        )}). Vui lòng cấu hình biến môi trường và chạy file migration SQL để kích hoạt hệ thống bản quyền.`;
    return res.status(503).json({
      success: false,
      dbConfigured: false,
      schemaReady: false,
      code: env.wrongKeyRole ? 'SUPABASE_KEY_INVALID' : 'SUPABASE_NOT_CONFIGURED',
      missingVars: env.wrongKeyRole ? ['SUPABASE_SERVICE_ROLE_KEY'] : env.missingVars,
      message: msg,
    });
  }

  // 2. Check teacher access for one specific utility app: GET /api/licenses/check?appId=...
  if (method === 'GET' && routePath === '/check') {
    const verified = await verifyFirebaseUserFromRequest(req);
    const serverNowUtc = await getAuthoritativeServerNow(supabase);

    if (!verified || !verified.emailVerified) {
      return res.status(401).json({
        success: false,
        dbConfigured: true,
        allowed: false,
        reason: 'UNAUTHENTICATED',
        remainingDays: 0,
        serverNowUtc,
        message: 'Vui lòng đăng nhập tài khoản Google để kiểm tra quyền sử dụng ứng dụng.',
      });
    }

    if (isVerifiedAdmin(verified)) {
      return res.status(200).json({
        success: true,
        dbConfigured: true,
        allowed: true,
        reason: 'ADMIN_BYPASS',
        remainingDays: 999999,
        serverNowUtc,
        license: null,
      });
    }

    const appId = getQueryParam(req, 'appId').trim();
    if (!appId) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        allowed: false,
        reason: 'ERROR',
        remainingDays: 0,
        serverNowUtc,
        message: 'Thiếu mã định danh ứng dụng (appId).',
      });
    }

    const { data: rows, error } = await supabase
      .from('app_licenses')
      .select('*')
      .eq('app_id', appId)
      .or(
        `teacher_uid.eq.${escapePostgrestValue(verified.uid)},teacher_email.ilike.${escapePostgrestValue(
          verified.email
        )}`
      )
      .order('updated_at', { ascending: false });

    if (error) {
      return respondSupabaseError(res, error, 'License check query error', {
        allowed: false,
        reason: classifySupabaseFailure(error).dbConfigured ? 'ERROR' : 'DB_NOT_CONFIGURED',
        remainingDays: 0,
        serverNowUtc,
      });
    }

    const list = Array.isArray(rows) ? rows : [];

    // Backfill teacher_uid if Admin pre-created an active/assigned record by email
    for (const r of list) {
      if (!r.teacher_uid && r.teacher_email?.toLowerCase() === verified.email) {
        await supabase
          .from('app_licenses')
          .update({
            teacher_uid: verified.uid,
            teacher_name: r.teacher_name || verified.displayName || verified.email.split('@')[0],
            updated_at: serverNowUtc,
          })
          .eq('id', r.id);
        r.teacher_uid = verified.uid;
      }
    }

    await autoExpireDueRows(supabase, list, serverNowUtc, verified.email);

    const mapped = list.map((r) => mapRowToLicenseRecord(r, serverNowUtc));
    const activeMatch = mapped.find((l) => l.effectiveStatus === 'active' && l.remainingDays > 0);
    if (activeMatch) {
      return res.status(200).json({
        success: true,
        dbConfigured: true,
        allowed: true,
        reason: 'ACTIVE',
        remainingDays: activeMatch.remainingDays,
        serverNowUtc,
        license: activeMatch,
      });
    }

    const expiredMatch = mapped.find((l) => l.effectiveStatus === 'expired');
    if (expiredMatch) {
      return res.status(200).json({
        success: true,
        dbConfigured: true,
        allowed: false,
        reason: 'EXPIRED',
        remainingDays: 0,
        serverNowUtc,
        license: expiredMatch,
        message: EXPIRED_LOCK_MESSAGE,
      });
    }

    const lockedMatch = mapped.find((l) => l.effectiveStatus === 'locked');
    if (lockedMatch) {
      return res.status(200).json({
        success: true,
        dbConfigured: true,
        allowed: false,
        reason: 'LOCKED',
        remainingDays: 0,
        serverNowUtc,
        license: lockedMatch,
        message:
          lockedMatch.lockedReason ||
          'Quyền truy cập ứng dụng này đang tạm khóa bởi Quản trị viên. Vui lòng liên hệ quản trị viên để được hỗ trợ.',
      });
    }

    const revokedMatch = mapped.find((l) => l.effectiveStatus === 'revoked');
    if (revokedMatch) {
      return res.status(200).json({
        success: true,
        dbConfigured: true,
        allowed: false,
        reason: 'REVOKED',
        remainingDays: 0,
        serverNowUtc,
        license: revokedMatch,
        message: 'Mã kích hoạt của ứng dụng này đã bị thu hồi. Vui lòng liên hệ quản trị viên để cấp mã mới.',
      });
    }

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      allowed: false,
      reason: 'NEEDS_ACTIVATION',
      remainingDays: 0,
      serverNowUtc,
      license: null,
      message: 'Ứng dụng này yêu cầu nhập mã kích hoạt để sử dụng.',
    });
  }

  // 3. Get all licenses belonging to logged-in teacher: GET /api/licenses/my
  if (method === 'GET' && routePath === '/my') {
    const verified = await verifyFirebaseUserFromRequest(req);
    const serverNowUtc = await getAuthoritativeServerNow(supabase);

    if (!verified || !verified.emailVerified) {
      return res.status(401).json({
        success: false,
        dbConfigured: true,
        message: 'Vui lòng đăng nhập tài khoản Google.',
        serverNowUtc,
      });
    }

    const { data: rows, error } = await supabase
      .from('app_licenses')
      .select('*')
      .or(
        `teacher_uid.eq.${escapePostgrestValue(verified.uid)},teacher_email.ilike.${escapePostgrestValue(
          verified.email
        )}`
      )
      .order('updated_at', { ascending: false });

    if (error) {
      return respondSupabaseError(res, error, 'Fetch my licenses error', {
        licenses: [],
        serverNowUtc,
      });
    }

    const list = Array.isArray(rows) ? rows : [];
    for (const r of list) {
      if (!r.teacher_uid && r.teacher_email?.toLowerCase() === verified.email) {
        await supabase
          .from('app_licenses')
          .update({
            teacher_uid: verified.uid,
            teacher_name: r.teacher_name || verified.displayName || verified.email.split('@')[0],
            updated_at: serverNowUtc,
          })
          .eq('id', r.id);
        r.teacher_uid = verified.uid;
      }
    }

    await autoExpireDueRows(supabase, list, serverNowUtc, verified.email);
    const licenses = list.map((r) => mapRowToLicenseRecord(r, serverNowUtc));

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      licenses,
    });
  }

  // 4. Teacher activates an app using a CSPRNG code: POST /api/licenses/activate
  if (method === 'POST' && routePath === '/activate') {
    const verified = await verifyFirebaseUserFromRequest(req);
    if (!verified || !verified.emailVerified) {
      return res.status(401).json({
        success: false,
        dbConfigured: true,
        message: 'Vui lòng đăng nhập tài khoản giáo viên trước khi nhập mã kích hoạt.',
      });
    }

    const rateKey = verified.uid;
    if (!checkActivationRateLimit(rateKey)) {
      return res.status(429).json({
        success: false,
        dbConfigured: true,
        message: 'Bạn đã thử nhập mã quá nhiều lần liên tiếp. Vui lòng đợi 1 phút rồi thử lại.',
      });
    }

    const body = await parseLicenseJsonBody(req);
    const code = String(body?.code || '').trim().toUpperCase();
    const appId = String(body?.appId || '').trim();
    const appName = String(body?.appName || '').trim().slice(0, 300);

    if (!code || !appId) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        message: 'Vui lòng nhập đầy đủ mã kích hoạt và chọn đúng ứng dụng.',
      });
    }

    if (appName) {
      await supabase
        .from('protected_utility_apps')
        .upsert(
          {
            app_id: appId,
            app_name: appName,
            zone: 'management',
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'app_id' }
        );
    }

    const { data, error } = await supabase.rpc('activate_license_code', {
      p_code: code,
      p_app_id: appId,
      p_app_name: appName || appId,
      p_teacher_uid: verified.uid,
      p_teacher_email: verified.email,
      p_teacher_name: verified.displayName || verified.email.split('@')[0],
    });

    if (error || !data) {
      if (error) {
        return respondSupabaseError(res, error, 'RPC activate_license_code error');
      }
      return res.status(500).json({
        success: false,
        dbConfigured: true,
        message: 'Lỗi máy chủ khi kích hoạt mã trên cơ sở dữ liệu.',
      });
    }

    if (!data.ok) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        code: data.code || 'ACTIVATION_FAILED',
        message: data.message || 'Không thể kích hoạt mã.',
        serverNowUtc: data.server_now_utc,
      });
    }

    const serverNowUtc = String(data.server_now_utc || (await getAuthoritativeServerNow(supabase)));
    const license = data.license ? mapRowToLicenseRecord(data.license, serverNowUtc) : null;

    await emitSyncSignal(supabase, verified.uid, appId, 'activated', serverNowUtc, broadcastRealtime);

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      message: data.message || 'Kích hoạt ứng dụng thành công!',
      serverNowUtc,
      remainingDays: Number(data.remaining_days ?? license?.remainingDays ?? 0),
      license,
    });
  }

  // ==================== ADMIN-ONLY ENDPOINTS ====================
  const verifiedAdmin = await verifyFirebaseUserFromRequest(req);
  if (!isVerifiedAdmin(verifiedAdmin)) {
    return res.status(403).json({
      success: false,
      dbConfigured: true,
      code: 'ADMIN_AUTH_REQUIRED',
      message:
        'Chỉ Quản trị viên đã xác thực Google Quản trị (vanloiphuhiep.09@gmail.com) mới có quyền thực hiện thao tác này.',
    });
  }

  // 5. Sync current management apps catalog into protected_utility_apps (never deletes historical license records!)
  if (method === 'POST' && routePath === '/admin/sync-apps') {
    const body = await parseLicenseJsonBody(req);
    const apps: Array<{ id: string; title: string }> = Array.isArray(body?.apps) ? body.apps : [];
    const nowIso = await getAuthoritativeServerNow(supabase);

    const { data: existingApps, error: fetchAppsErr } = await supabase
      .from('protected_utility_apps')
      .select('app_id');
    if (fetchAppsErr) {
      return respondSupabaseError(res, fetchAppsErr, 'Admin sync apps fetch error');
    }

    const incomingIds = new Set(apps.map((a) => String(a?.id || '').trim()).filter(Boolean));

    for (const appItem of apps) {
      const appId = String(appItem?.id || '').trim();
      const appName = String(appItem?.title || '').trim().slice(0, 300);
      if (!appId || !appName) continue;
      const { error: upsertErr } = await supabase.from('protected_utility_apps').upsert(
        {
          app_id: appId,
          app_name: appName,
          zone: 'management',
          is_active: true,
          updated_at: nowIso,
        },
        { onConflict: 'app_id' }
      );
      if (upsertErr) {
        return respondSupabaseError(res, upsertErr, 'Admin sync apps upsert error');
      }
    }

    // Soft-mark moved/removed apps as is_active=false, keeping all app_licenses untouched
    const toDeactivate = (existingApps || [])
      .map((r: any) => String(r.app_id))
      .filter((id: string) => id && !incomingIds.has(id));
    if (toDeactivate.length > 0) {
      const { error: deactErr } = await supabase
        .from('protected_utility_apps')
        .update({ is_active: false, updated_at: nowIso })
        .in('app_id', toDeactivate);
      if (deactErr) {
        return respondSupabaseError(res, deactErr, 'Admin sync apps deactivate error');
      }
    }

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      syncedCount: incomingIds.size,
      serverNowUtc: nowIso,
    });
  }

  // 6. List & Filter Licenses for Admin Panel: GET /api/licenses/admin/list
  if (method === 'GET' && routePath === '/admin/list') {
    const serverNowUtc = await getAuthoritativeServerNow(supabase);
    const search = getQueryParam(req, 'search').trim().toLowerCase();
    const statusFilter = getQueryParam(req, 'status').trim().toLowerCase();
    const appIdFilter = getQueryParam(req, 'appId').trim();

    const [{ data: rawRows, error }, { data: protectedApps }] = await Promise.all([
      supabase.from('app_licenses').select('*').order('created_at', { ascending: false }),
      supabase.from('protected_utility_apps').select('*').order('app_name', { ascending: true }),
    ]);

    if (error) {
      return respondSupabaseError(res, error, 'Admin license list error', {
        licenses: [],
        serverNowUtc,
      });
    }

    const rows = Array.isArray(rawRows) ? rawRows : [];
    await autoExpireDueRows(supabase, rows, serverNowUtc, verifiedAdmin!.email);

    const allMapped = rows.map((r) => mapRowToLicenseRecord(r, serverNowUtc));

    const stats = {
      total: allMapped.length,
      unused: allMapped.filter((l) => l.effectiveStatus === 'unused').length,
      active: allMapped.filter((l) => l.effectiveStatus === 'active').length,
      expired: allMapped.filter((l) => l.effectiveStatus === 'expired').length,
      locked: allMapped.filter((l) => l.effectiveStatus === 'locked').length,
      revoked: allMapped.filter((l) => l.effectiveStatus === 'revoked').length,
      expiringSoon: allMapped.filter(
        (l) => l.effectiveStatus === 'active' && l.remainingDays > 0 && l.remainingDays <= 7
      ).length,
    };

    const filtered = allMapped.filter((l) => {
      if (statusFilter && statusFilter !== 'all' && l.effectiveStatus !== statusFilter) {
        return false;
      }
      if (appIdFilter && appIdFilter !== 'all' && l.appId !== appIdFilter) {
        return false;
      }
      if (search) {
        const haystack = [
          l.activationCode,
          l.appName,
          l.appId,
          l.teacherName || '',
          l.teacherEmail || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      stats,
      licenses: filtered,
      protectedApps: protectedApps || [],
    });
  }

  // 7. Create Activation Code(s): POST /api/licenses/admin/create
  if (method === 'POST' && routePath === '/admin/create') {
    const body = await parseLicenseJsonBody(req);
    const appId = String(body?.appId || '').trim();
    const appName = String(body?.appName || '').trim().slice(0, 300);
    const durationMode = body?.durationMode === 'days' ? 'days' : 'months';
    const rawDurationMonths =
      body?.durationMonths === undefined ||
      body?.durationMonths === null ||
      body?.durationMonths === ''
        ? NaN
        : Number(body.durationMonths);
    const rawDurationDays =
      body?.durationDays === undefined || body?.durationDays === null || body?.durationDays === ''
        ? NaN
        : Number(body.durationDays);
    const initialStatus = ['unused', 'active', 'expired', 'locked'].includes(body?.initialStatus)
      ? (body.initialStatus as 'unused' | 'active' | 'expired' | 'locked')
      : 'unused';
    const teacherEmail = String(body?.teacherEmail || '').trim().toLowerCase().slice(0, 200);
    const teacherName = String(body?.teacherName || '').trim().slice(0, 150);
    const notes = String(body?.notes || '').trim().slice(0, 500) || null;
    const requestedQty = Number(body?.quantity ?? 1);
    const quantity =
      initialStatus === 'unused' || initialStatus === 'locked'
        ? Math.max(1, Math.min(20, Number.isFinite(requestedQty) ? Math.floor(requestedQty) : 1))
        : 1;

    if (!appId || !appName) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        message: 'Vui lòng chọn một ứng dụng cụ thể trong khu vực "Ứng dụng Tiện ích".',
      });
    }

    let durationMonths: number | null = null;
    let durationDays: number | null = null;
    if (durationMode === 'days') {
      if (!Number.isFinite(rawDurationDays) || rawDurationDays < 1 || rawDurationDays > 36500) {
        return res.status(400).json({
          success: false,
          dbConfigured: true,
          message: 'Thời hạn theo ngày phải nằm trong khoảng 1 đến 36.500 ngày.',
        });
      }
      durationDays = Math.floor(rawDurationDays);
    } else {
      if (!Number.isFinite(rawDurationMonths) || rawDurationMonths < 1 || rawDurationMonths > 120) {
        return res.status(400).json({
          success: false,
          dbConfigured: true,
          message: 'Vui lòng nhập số tháng sử dụng hợp lệ (từ 1 đến 120 tháng).',
        });
      }
      durationMonths = Math.floor(rawDurationMonths);
    }

    if (initialStatus === 'active' && !teacherEmail) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        message: 'Khi tạo mã ở trạng thái "Đã kích hoạt", vui lòng nhập Email giáo viên sử dụng.',
      });
    }

    const serverNowUtc = await getAuthoritativeServerNow(supabase);

    await supabase.from('protected_utility_apps').upsert(
      {
        app_id: appId,
        app_name: appName,
        zone: 'management',
        is_active: true,
        updated_at: serverNowUtc,
      },
      { onConflict: 'app_id' }
    );

    let activatedAt: string | null = null;
    let expiresAt: string | null = null;
    if (initialStatus === 'active') {
      activatedAt = serverNowUtc;
      const vnToday = getVnYmd(serverNowUtc);
      const expiryVnYmd = durationDays
        ? addDaysToVnYmd(vnToday, durationDays)
        : addCalendarMonthsToVnYmd(vnToday, durationMonths!);
      expiresAt = vnYmdToUtcStartIso(expiryVnYmd);
    } else if (initialStatus === 'expired') {
      activatedAt = serverNowUtc;
      expiresAt = serverNowUtc;
    }

    const insertRows = Array.from({ length: quantity }, () => ({
      activation_code: generateSecureActivationCode(),
      app_id: appId,
      app_name: appName,
      status: initialStatus,
      duration_months: durationMonths,
      duration_days: durationDays,
      teacher_uid: null,
      teacher_email: teacherEmail || null,
      teacher_name: teacherName || (teacherEmail ? teacherEmail.split('@')[0] : null),
      activated_at: activatedAt,
      expires_at: expiresAt,
      bonus_days: 0,
      locked_reason: initialStatus === 'locked' ? 'Tạo ở trạng thái khóa tạm thời' : null,
      notes,
      created_by_email: verifiedAdmin!.email,
      created_at: serverNowUtc,
      updated_at: serverNowUtc,
    }));

    const { data: createdRows, error } = await supabase
      .from('app_licenses')
      .insert(insertRows)
      .select('*');

    if (error || !createdRows) {
      if (error) {
        return respondSupabaseError(res, error, 'Admin create license error');
      }
      return res.status(500).json({
        success: false,
        dbConfigured: true,
        message: 'Không thể tạo mã kích hoạt trong cơ sở dữ liệu.',
      });
    }

    const auditLogs = createdRows.map((r: any) => ({
      license_id: r.id,
      activation_code: r.activation_code,
      app_id: r.app_id,
      app_name: r.app_name,
      teacher_email: r.teacher_email,
      action: 'create_code',
      new_expires_at: r.expires_at,
      new_status: r.status,
      actor_role: 'admin',
      actor_email: verifiedAdmin!.email,
      reason: `Tạo mã mới (${
        durationDays ? `${durationDays} ngày` : `${durationMonths} tháng`
      }) cho ứng dụng "${appName}"`,
    }));
    await supabase.from('license_audit_logs').insert(auditLogs);

    const created = createdRows.map((r: any) => mapRowToLicenseRecord(r, serverNowUtc));
    broadcastRealtime?.({ type: 'licenses_updated', appId, ts: Date.now() });

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      created,
      message:
        quantity > 1
          ? `Đã tạo thành công ${quantity} mã kích hoạt cho "${appName}".`
          : `Đã tạo mã kích hoạt cho "${appName}" thành công.`,
    });
  }

  // 8. Admin "CỘNG THÊM NGÀY": POST /api/licenses/admin/extend
  if (method === 'POST' && routePath === '/admin/extend') {
    const body = await parseLicenseJsonBody(req);
    const licenseId = String(body?.licenseId || '').trim();
    const days = Number(body?.days);
    const idempotencyKey = String(body?.idempotencyKey || '').trim() || null;
    const reason = String(body?.reason || '').trim().slice(0, 300) || null;

    if (!licenseId || !Number.isFinite(days) || Math.floor(days) <= 0) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        message: 'Vui lòng chọn mã kích hoạt và nhập số ngày cộng thêm hợp lệ (> 0).',
      });
    }

    const { data, error } = await supabase.rpc('extend_license_days', {
      p_license_id: licenseId,
      p_days: Math.floor(days),
      p_actor_email: verifiedAdmin!.email,
      p_idempotency_key: idempotencyKey,
      p_reason: reason,
    });

    if (error || !data) {
      if (error) {
        return respondSupabaseError(res, error, 'RPC extend_license_days error');
      }
      return res.status(500).json({
        success: false,
        dbConfigured: true,
        message: 'Lỗi máy chủ khi cộng thêm ngày sử dụng.',
      });
    }

    if (!data.ok) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        code: data.code || 'EXTEND_FAILED',
        message: data.message || 'Không thể cộng thêm ngày cho mã này.',
      });
    }

    const serverNowUtc = String(data.server_now_utc || (await getAuthoritativeServerNow(supabase)));
    const license = data.license ? mapRowToLicenseRecord(data.license, serverNowUtc) : null;

    if (license) {
      await emitSyncSignal(
        supabase,
        license.teacherUid,
        license.appId,
        'extended',
        serverNowUtc,
        broadcastRealtime
      );
    }

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      idempotentReplay: Boolean(data.idempotent_replay),
      message: data.message,
      license,
    });
  }

  // 9. Admin Lock / Unlock / Revoke License: POST /api/licenses/admin/status
  if (method === 'POST' && routePath === '/admin/status') {
    const body = await parseLicenseJsonBody(req);
    const licenseId = String(body?.licenseId || '').trim();
    const action = String(body?.action || '').trim();
    const reason = String(body?.reason || '').trim().slice(0, 300) || null;

    if (!licenseId || !['lock', 'unlock', 'revoke'].includes(action)) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        message: 'Yêu cầu cập nhật trạng thái không hợp lệ.',
      });
    }

    const serverNowUtc = await getAuthoritativeServerNow(supabase);
    const { data: existing, error: fetchErr } = await supabase
      .from('app_licenses')
      .select('*')
      .eq('id', licenseId)
      .single();

    if (fetchErr && fetchErr.code !== 'PGRST116') {
      return respondSupabaseError(res, fetchErr, 'Admin status fetch error');
    }
    if (!existing) {
      return res.status(404).json({
        success: false,
        dbConfigured: true,
        message: 'Không tìm thấy mã kích hoạt.',
      });
    }

    let nextStatus = existing.status;
    let auditAction: 'lock_code' | 'unlock_code' | 'revoke_code' = 'lock_code';
    let lockedReason = existing.locked_reason;

    if (action === 'lock') {
      if (existing.status === 'revoked') {
        return res.status(400).json({
          success: false,
          dbConfigured: true,
          message: 'Mã đã bị thu hồi.',
        });
      }
      nextStatus = 'locked';
      auditAction = 'lock_code';
      lockedReason = reason || 'Quản trị viên tạm khóa quyền sử dụng';
    } else if (action === 'unlock') {
      if (existing.status === 'revoked') {
        return res.status(400).json({
          success: false,
          dbConfigured: true,
          message: 'Mã đã bị thu hồi vĩnh viễn, hãy dùng chức năng Cấp lại mã nếu cần.',
        });
      }
      auditAction = 'unlock_code';
      lockedReason = null;
      if (!existing.activated_at) {
        nextStatus = 'unused';
      } else {
        const rem = calcVnRemainingDays(existing.expires_at, serverNowUtc);
        nextStatus = rem > 0 ? 'active' : 'expired';
      }
    } else if (action === 'revoke') {
      nextStatus = 'revoked';
      auditAction = 'revoke_code';
      lockedReason = reason || 'Quản trị viên thu hồi mã kích hoạt';
    }

    const { data: updated, error: updErr } = await supabase
      .from('app_licenses')
      .update({
        status: nextStatus,
        locked_reason: lockedReason,
        updated_at: serverNowUtc,
      })
      .eq('id', licenseId)
      .select('*')
      .single();

    if (updErr || !updated) {
      if (updErr) {
        return respondSupabaseError(res, updErr, 'Admin status update error');
      }
      return res.status(500).json({
        success: false,
        dbConfigured: true,
        message: 'Không thể cập nhật trạng thái mã kích hoạt.',
      });
    }

    await supabase.from('license_audit_logs').insert({
      license_id: existing.id,
      activation_code: existing.activation_code,
      app_id: existing.app_id,
      app_name: existing.app_name,
      teacher_uid: existing.teacher_uid,
      teacher_email: existing.teacher_email,
      action: auditAction,
      previous_expires_at: existing.expires_at,
      new_expires_at: existing.expires_at,
      previous_status: existing.status,
      new_status: nextStatus,
      actor_role: 'admin',
      actor_email: verifiedAdmin!.email,
      reason: lockedReason || reason || `Quản trị viên thực hiện ${auditAction}`,
    });

    await emitSyncSignal(
      supabase,
      existing.teacher_uid,
      existing.app_id,
      auditAction,
      serverNowUtc,
      broadcastRealtime
    );

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      license: mapRowToLicenseRecord(updated, serverNowUtc),
      message:
        action === 'lock'
          ? 'Đã khóa mã kích hoạt.'
          : action === 'unlock'
          ? 'Đã mở khóa mã kích hoạt.'
          : 'Đã thu hồi mã kích hoạt.',
    });
  }

  // 10. Admin Reissue / Transfer License: POST /api/licenses/admin/reissue
  if (method === 'POST' && routePath === '/admin/reissue') {
    const body = await parseLicenseJsonBody(req);
    const licenseId = String(body?.licenseId || '').trim();
    const mode = body?.mode === 'transfer_teacher' ? 'transfer_teacher' : 'rotate_code';
    const newTeacherEmail = String(body?.newTeacherEmail || '').trim().toLowerCase().slice(0, 200);
    const newTeacherName = String(body?.newTeacherName || '').trim().slice(0, 150);
    const reason = String(body?.reason || '').trim().slice(0, 300) || null;

    if (!licenseId) {
      return res.status(400).json({
        success: false,
        dbConfigured: true,
        message: 'Thiếu ID bản quyền.',
      });
    }

    const serverNowUtc = await getAuthoritativeServerNow(supabase);
    const { data: existing, error: fetchErr } = await supabase
      .from('app_licenses')
      .select('*')
      .eq('id', licenseId)
      .single();

    if (fetchErr && fetchErr.code !== 'PGRST116') {
      return respondSupabaseError(res, fetchErr, 'Admin reissue fetch error');
    }
    if (!existing) {
      return res.status(404).json({
        success: false,
        dbConfigured: true,
        message: 'Không tìm thấy mã kích hoạt.',
      });
    }

    if (mode === 'transfer_teacher') {
      if (!newTeacherEmail || !newTeacherEmail.includes('@')) {
        return res.status(400).json({
          success: false,
          dbConfigured: true,
          message: 'Vui lòng nhập email hợp lệ của giáo viên nhận chuyển quyền.',
        });
      }

      const oldTeacherUid = existing.teacher_uid;
      const oldTeacherEmail = existing.teacher_email;
      const nextCode = generateSecureActivationCode();
      const nextName = newTeacherName || newTeacherEmail.split('@')[0];

      const { data: updated, error: updErr } = await supabase
        .from('app_licenses')
        .update({
          activation_code: nextCode,
          teacher_uid: null,
          teacher_email: newTeacherEmail,
          teacher_name: nextName,
          status: existing.status === 'revoked' ? 'active' : existing.status,
          updated_at: serverNowUtc,
        })
        .eq('id', licenseId)
        .select('*')
        .single();

      if (updErr || !updated) {
        if (updErr) {
          return respondSupabaseError(res, updErr, 'Admin transfer update error');
        }
        return res.status(500).json({
          success: false,
          dbConfigured: true,
          message: 'Không thể chuyển quyền sử dụng.',
        });
      }

      await supabase.from('license_audit_logs').insert({
        license_id: updated.id,
        activation_code: updated.activation_code,
        app_id: updated.app_id,
        app_name: updated.app_name,
        teacher_uid: null,
        teacher_email: newTeacherEmail,
        action: 'transfer_code',
        previous_expires_at: existing.expires_at,
        new_expires_at: updated.expires_at,
        previous_status: existing.status,
        new_status: updated.status,
        actor_role: 'admin',
        actor_email: verifiedAdmin!.email,
        reason:
          reason ||
          `Chuyển quyền từ ${oldTeacherEmail || 'chưa gán'} sang ${newTeacherEmail} (cấp mã mới)`,
      });

      await emitSyncSignal(
        supabase,
        oldTeacherUid,
        existing.app_id,
        'transferred',
        serverNowUtc,
        broadcastRealtime
      );

      return res.status(200).json({
        success: true,
        dbConfigured: true,
        serverNowUtc,
        license: mapRowToLicenseRecord(updated, serverNowUtc),
        message: `Đã chuyển quyền sử dụng sang ${newTeacherEmail} và cấp mã mới thành công.`,
      });
    }

    // Rotate code / reset for reissue
    const nextCode = generateSecureActivationCode();
    const { data: updated, error: updErr } = await supabase
      .from('app_licenses')
      .update({
        activation_code: nextCode,
        status: existing.status === 'revoked' ? 'unused' : existing.status,
        locked_reason: null,
        updated_at: serverNowUtc,
      })
      .eq('id', licenseId)
      .select('*')
      .single();

    if (updErr || !updated) {
      if (updErr) {
        return respondSupabaseError(res, updErr, 'Admin reissue update error');
      }
      return res.status(500).json({
        success: false,
        dbConfigured: true,
        message: 'Không thể cấp lại mã kích hoạt mới.',
      });
    }

    await supabase.from('license_audit_logs').insert({
      license_id: updated.id,
      activation_code: updated.activation_code,
      app_id: updated.app_id,
      app_name: updated.app_name,
      teacher_uid: updated.teacher_uid,
      teacher_email: updated.teacher_email,
      action: 'reissue_code',
      previous_expires_at: existing.expires_at,
      new_expires_at: updated.expires_at,
      previous_status: existing.status,
      new_status: updated.status,
      actor_role: 'admin',
      actor_email: verifiedAdmin!.email,
      reason: reason || `Cấp lại mã mới thay thế mã cũ (${existing.activation_code})`,
    });

    await emitSyncSignal(
      supabase,
      updated.teacher_uid,
      updated.app_id,
      'reissued',
      serverNowUtc,
      broadcastRealtime
    );

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      license: mapRowToLicenseRecord(updated, serverNowUtc),
      message: 'Đã cấp lại mã kích hoạt mới thành công.',
    });
  }

  // 11. Admin Audit Logs: GET /api/licenses/admin/logs
  if (method === 'GET' && routePath === '/admin/logs') {
    const serverNowUtc = await getAuthoritativeServerNow(supabase);
    const licenseId = getQueryParam(req, 'licenseId').trim();
    const rawLimit = Number(getQueryParam(req, 'limit') || 100);
    const limit = Math.max(1, Math.min(300, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 100));

    let query = supabase
      .from('license_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (licenseId) {
      query = query.eq('license_id', licenseId);
    }

    const { data, error } = await query;
    if (error) {
      return respondSupabaseError(res, error, 'Admin audit logs error', {
        logs: [],
        serverNowUtc,
      });
    }

    const logs = (data || []).map((row: any) => ({
      id: String(row.id),
      licenseId: row.license_id ?? null,
      activationCode: row.activation_code ?? null,
      appId: row.app_id ?? null,
      appName: row.app_name ?? null,
      teacherUid: row.teacher_uid ?? null,
      teacherEmail: row.teacher_email ?? null,
      action: row.action,
      daysDelta: row.days_delta ?? null,
      previousExpiresAt: row.previous_expires_at ?? null,
      newExpiresAt: row.new_expires_at ?? null,
      previousStatus: row.previous_status ?? null,
      newStatus: row.new_status ?? null,
      actorRole: row.actor_role,
      actorEmail: String(row.actor_email || ''),
      reason: row.reason ?? null,
      createdAt: String(row.created_at),
    }));

    return res.status(200).json({
      success: true,
      dbConfigured: true,
      serverNowUtc,
      logs,
    });
  }

  return res.status(404).json({
    success: false,
    message: 'API bản quyền không tồn tại.',
  });
}
