import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { auth } from '../firebase';
import {
  AppLicenseRecord,
  LicenseAuditLogRecord,
  LicenseCheckResult,
  LicenseStatsSummary,
  LicenseStatus,
} from '../types/license';

const env = typeof import.meta !== 'undefined' ? (import.meta as any).env || {} : {};
const VITE_SUPABASE_URL = String(env.VITE_SUPABASE_URL || '').trim();
const VITE_SUPABASE_ANON_KEY = String(env.VITE_SUPABASE_ANON_KEY || '').trim();

let realtimeClient: SupabaseClient | null = null;

function getRealtimeSupabaseClient(): SupabaseClient | null {
  if (
    !VITE_SUPABASE_URL ||
    !VITE_SUPABASE_ANON_KEY ||
    VITE_SUPABASE_URL.includes('YOUR_PROJECT_REF') ||
    VITE_SUPABASE_ANON_KEY.includes('MY_SUPABASE')
  ) {
    return null;
  }
  if (!realtimeClient) {
    realtimeClient = createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return realtimeClient;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    await auth.authStateReady?.();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
  } catch {}
  return headers;
}

async function parseJsonSafe(res: Response): Promise<any | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.toLowerCase().includes('application/json')) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export interface CreateLicensePayload {
  appId: string;
  appName: string;
  durationMode: 'months' | 'days';
  durationMonths?: number;
  durationDays?: number;
  initialStatus: 'unused' | 'active' | 'expired' | 'locked';
  teacherEmail?: string;
  teacherName?: string;
  quantity?: number;
  notes?: string;
}

class LicenseService {
  async checkHealth(forceRefresh = false): Promise<{
    dbConfigured: boolean;
    schemaReady: boolean;
    code: string | null;
    diagnostic: string | null;
    serverNowUtc: string | null;
    missingVars: string[];
  }> {
    try {
      const url = `/api/licenses/health${forceRefresh ? '?refresh=1' : ''}`;
      const res = await fetch(url, { cache: 'no-store' });
      const data = await parseJsonSafe(res);
      if (res.ok && data) {
        return {
          dbConfigured: Boolean(data.dbConfigured),
          schemaReady: Boolean(data.schemaReady ?? data.dbConfigured),
          code: data.code ?? null,
          diagnostic: typeof data.diagnostic === 'string' ? data.diagnostic : null,
          serverNowUtc: typeof data.serverNowUtc === 'string' ? data.serverNowUtc : null,
          missingVars: Array.isArray(data.missingVars) ? data.missingVars : [],
        };
      }
    } catch {}
    return {
      dbConfigured: false,
      schemaReady: false,
      code: 'SUPABASE_NOT_CONFIGURED',
      diagnostic: null,
      serverNowUtc: null,
      missingVars: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    };
  }

  async checkAppAccess(appId: string): Promise<LicenseCheckResult> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/licenses/check?appId=${encodeURIComponent(appId)}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await parseJsonSafe(res);
      if (res.status === 503 || data?.dbConfigured === false) {
        return {
          success: false,
          dbConfigured: false,
          code: data?.code ?? 'SUPABASE_NOT_CONFIGURED',
          allowed: false,
          reason: 'DB_NOT_CONFIGURED',
          remainingDays: 0,
          serverNowUtc: data?.serverNowUtc,
          message:
            data?.message ||
            'Hệ thống bản quyền chưa sẵn sàng trên cơ sở dữ liệu Supabase PostgreSQL.',
        };
      }
      if (res.status === 401) {
        return {
          success: false,
          dbConfigured: data?.dbConfigured ?? true,
          code: data?.code ?? null,
          allowed: false,
          reason: 'UNAUTHENTICATED',
          remainingDays: 0,
          serverNowUtc: data?.serverNowUtc,
          message: data?.message || 'Vui lòng đăng nhập tài khoản Google.',
        };
      }
      if (data) {
        return {
          success: Boolean(data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          allowed: Boolean(data.allowed),
          reason: data.reason || (data.allowed ? 'ACTIVE' : 'ERROR'),
          message: data.message,
          serverNowUtc: data.serverNowUtc,
          remainingDays: Number(data.remainingDays ?? 0),
          license: data.license ?? null,
        };
      }
    } catch (err) {
      console.error('License checkAppAccess error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      allowed: false,
      reason: 'ERROR',
      remainingDays: 0,
      message: 'Không thể kết nối máy chủ kiểm tra bản quyền ứng dụng. Vui lòng thử lại.',
    };
  }

  async getMyLicenses(): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    missingVars?: string[];
    serverNowUtc?: string;
    licenses: AppLicenseRecord[];
    message?: string;
  }> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/licenses/my', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await parseJsonSafe(res);
      if (res.status === 503 || data?.dbConfigured === false) {
        return {
          success: false,
          dbConfigured: false,
          code: data?.code ?? 'SUPABASE_NOT_CONFIGURED',
          missingVars: Array.isArray(data?.missingVars) ? data.missingVars : undefined,
          serverNowUtc: data?.serverNowUtc,
          licenses: [],
          message: data?.message,
        };
      }
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          serverNowUtc: data.serverNowUtc,
          licenses: Array.isArray(data.licenses) ? data.licenses : [],
          message: data.message,
        };
      }
    } catch (err) {
      console.error('License getMyLicenses error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      licenses: [],
      message: 'Không thể tải danh sách bản quyền ứng dụng.',
    };
  }

  async activateCode(
    code: string,
    appId: string,
    appName: string
  ): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    message: string;
    serverNowUtc?: string;
    remainingDays?: number;
    license?: AppLicenseRecord | null;
  }> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/licenses/activate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code, appId, appName }),
      });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          message:
            data.message ||
            (res.ok ? 'Kích hoạt ứng dụng thành công!' : 'Không thể kích hoạt mã.'),
          serverNowUtc: data.serverNowUtc,
          remainingDays: Number(data.remainingDays ?? 0),
          license: data.license ?? null,
        };
      }
    } catch (err) {
      console.error('License activateCode error:', err);
    }
    return {
      success: false,
      dbConfigured: true,
      message: 'Lỗi kết nối máy chủ khi kích hoạt mã.',
    };
  }

  async adminSyncProtectedApps(apps: Array<{ id: string; title: string }>): Promise<void> {
    try {
      const headers = await getAuthHeaders();
      await fetch('/api/licenses/admin/sync-apps', {
        method: 'POST',
        headers,
        body: JSON.stringify({ apps }),
      });
    } catch {}
  }

  async adminListLicenses(params?: {
    search?: string;
    status?: string;
    appId?: string;
  }): Promise<{
    success: boolean;
    dbConfigured: boolean;
    missingVars?: string[];
    code?: string | null;
    message?: string;
    serverNowUtc?: string;
    stats?: LicenseStatsSummary;
    licenses: AppLicenseRecord[];
  }> {
    try {
      const headers = await getAuthHeaders();
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.status) qs.set('status', params.status);
      if (params?.appId) qs.set('appId', params.appId);
      const url = `/api/licenses/admin/list${qs.toString() ? `?${qs.toString()}` : ''}`;

      const res = await fetch(url, { method: 'GET', headers, cache: 'no-store' });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          missingVars: Array.isArray(data.missingVars) ? data.missingVars : undefined,
          code: data.code ?? null,
          message: data.message,
          serverNowUtc: data.serverNowUtc,
          stats: data.stats,
          licenses: Array.isArray(data.licenses) ? data.licenses : [],
        };
      }
    } catch (err) {
      console.error('Admin list licenses error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      licenses: [],
      message: 'Không thể kết nối máy chủ quản lý mã kích hoạt.',
    };
  }

  async adminCreateLicenses(payload: CreateLicensePayload): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    message: string;
    created?: AppLicenseRecord[];
  }> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/licenses/admin/create', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          message: data.message || 'Không thể tạo mã kích hoạt.',
          created: Array.isArray(data.created) ? data.created : undefined,
        };
      }
    } catch (err) {
      console.error('Admin create license error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      message: 'Lỗi kết nối máy chủ khi tạo mã kích hoạt.',
    };
  }

  async adminExtendDays(
    licenseId: string,
    days: number,
    idempotencyKey: string,
    reason?: string
  ): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    message: string;
    license?: AppLicenseRecord | null;
  }> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/licenses/admin/extend', {
        method: 'POST',
        headers,
        body: JSON.stringify({ licenseId, days, idempotencyKey, reason }),
      });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          message: data.message || 'Không thể gia hạn.',
          license: data.license ?? null,
        };
      }
    } catch (err) {
      console.error('Admin extend days error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      message: 'Lỗi kết nối máy chủ khi cộng thêm ngày.',
    };
  }

  async adminUpdateStatus(
    licenseId: string,
    action: 'lock' | 'unlock' | 'revoke',
    reason?: string
  ): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    message: string;
    license?: AppLicenseRecord | null;
  }> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/licenses/admin/status', {
        method: 'POST',
        headers,
        body: JSON.stringify({ licenseId, action, reason }),
      });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          message: data.message || 'Không thể cập nhật trạng thái.',
          license: data.license ?? null,
        };
      }
    } catch (err) {
      console.error('Admin update status error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      message: 'Lỗi kết nối máy chủ khi cập nhật trạng thái.',
    };
  }

  async adminReissueOrTransfer(payload: {
    licenseId: string;
    mode: 'rotate_code' | 'transfer_teacher';
    newTeacherEmail?: string;
    newTeacherName?: string;
    reason?: string;
  }): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    message: string;
    license?: AppLicenseRecord | null;
  }> {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/licenses/admin/reissue', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          message: data.message || 'Không thể cấp lại / chuyển quyền.',
          license: data.license ?? null,
        };
      }
    } catch (err) {
      console.error('Admin reissue/transfer error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      message: 'Lỗi kết nối máy chủ khi cấp lại / chuyển quyền.',
    };
  }

  async adminGetAuditLogs(
    licenseId?: string,
    limit = 100
  ): Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    logs: LicenseAuditLogRecord[];
    message?: string;
  }> {
    try {
      const headers = await getAuthHeaders();
      const qs = new URLSearchParams();
      if (licenseId) qs.set('licenseId', licenseId);
      qs.set('limit', String(limit));
      const res = await fetch(`/api/licenses/admin/logs?${qs.toString()}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const data = await parseJsonSafe(res);
      if (data) {
        return {
          success: Boolean(res.ok && data.success),
          dbConfigured: data.dbConfigured !== false,
          code: data.code ?? null,
          logs: Array.isArray(data.logs) ? data.logs : [],
          message: data.message,
        };
      }
    } catch (err) {
      console.error('Admin audit logs error:', err);
    }

    return {
      success: false,
      dbConfigured: true,
      logs: [],
      message: 'Không thể tải lịch sử thao tác.',
    };
  }

  subscribeRealtimeSignals(onSignal: () => void): () => void {
    const client = getRealtimeSupabaseClient();
    if (!client) return () => {};

    try {
      const channel = client
        .channel('license-sync-signals')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'license_sync_signals',
          },
          () => {
            onSignal();
          }
        )
        .subscribe();

      return () => {
        client.removeChannel(channel).catch(() => {});
      };
    } catch {
      return () => {};
    }
  }

  getStatusSortPriority(status: LicenseStatus): number {
    switch (status) {
      case 'active':
        return 0;
      case 'expired':
        return 1;
      case 'locked':
        return 2;
      case 'unused':
        return 3;
      case 'revoked':
        return 4;
      default:
        return 5;
    }
  }
}

export const licenseService = new LicenseService();
