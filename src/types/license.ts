export type LicenseStatus = 'unused' | 'active' | 'expired' | 'locked' | 'revoked';

export interface AppLicenseRecord {
  id: string;
  activationCode: string;
  appId: string;
  appName: string;
  status: LicenseStatus;
  effectiveStatus: LicenseStatus;
  durationMonths: number | null;
  durationDays: number | null;
  teacherUid: string | null;
  teacherEmail: string | null;
  teacherName: string | null;
  activatedAt: string | null; // UTC ISO
  expiresAt: string | null;   // UTC ISO
  bonusDays: number;
  remainingDays: number;
  lockedReason: string | null;
  notes: string | null;
  createdByEmail: string;
  createdAt: string; // UTC ISO
  updatedAt: string; // UTC ISO
}

export interface LicenseCheckResult {
  success: boolean;
  dbConfigured: boolean;
  code?: string | null;
  allowed: boolean;
  reason:
    | 'ADMIN_BYPASS'
    | 'ACTIVE'
    | 'UNAUTHENTICATED'
    | 'NEEDS_ACTIVATION'
    | 'EXPIRED'
    | 'LOCKED'
    | 'REVOKED'
    | 'NOT_PROTECTED_ZONE'
    | 'DB_NOT_CONFIGURED'
    | 'ERROR';
  message?: string;
  serverNowUtc?: string;
  remainingDays: number;
  license?: AppLicenseRecord | null;
}

export interface LicenseAuditLogRecord {
  id: string;
  licenseId: string | null;
  activationCode: string | null;
  appId: string | null;
  appName: string | null;
  teacherUid: string | null;
  teacherEmail: string | null;
  action:
    | 'create_code'
    | 'activate_code'
    | 'extend_days'
    | 'lock_code'
    | 'unlock_code'
    | 'revoke_code'
    | 'reissue_code'
    | 'transfer_code'
    | 'auto_expire';
  daysDelta: number | null;
  previousExpiresAt: string | null;
  newExpiresAt: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  actorRole: 'admin' | 'teacher' | 'system';
  actorEmail: string;
  reason: string | null;
  createdAt: string;
}

export interface LicenseStatsSummary {
  total: number;
  unused: number;
  active: number;
  expired: number;
  locked: number;
  revoked: number;
  expiringSoon: number;
}

export const EXPIRED_APP_LOCK_MESSAGE =
  'Ứng dụng đã hết thời hạn sử dụng. Vui lòng liên hệ quản trị viên để được gia hạn và tiếp tục sử dụng.';

export const SUPABASE_GRANT_PRIVILEGES_SQL = `GRANT USAGE ON SCHEMA public TO service_role, anon, authenticated;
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
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;`;

export function formatVnDate(isoUtc?: string | null): string {
  if (!isoUtc) return '—';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d);
  } catch {
    return '—';
  }
}

export function formatVnDateTime(isoUtc?: string | null): string {
  if (!isoUtc) return '—';
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return '—';
  }
}

export function getLicenseStatusLabel(status: LicenseStatus): string {
  switch (status) {
    case 'unused':
      return 'Chưa sử dụng';
    case 'active':
      return 'Đã kích hoạt';
    case 'expired':
      return 'Đã hết hạn';
    case 'locked':
      return 'Đã khóa';
    case 'revoked':
      return 'Đã thu hồi';
    default:
      return status;
  }
}

export function getAuditActionLabel(action: LicenseAuditLogRecord['action']): string {
  switch (action) {
    case 'create_code':
      return 'Tạo mã';
    case 'activate_code':
      return 'Kích hoạt mã';
    case 'extend_days':
      return 'Cộng thêm ngày';
    case 'lock_code':
      return 'Khóa mã';
    case 'unlock_code':
      return 'Mở khóa mã';
    case 'revoke_code':
      return 'Thu hồi mã';
    case 'reissue_code':
      return 'Cấp lại mã';
    case 'transfer_code':
      return 'Chuyển quyền';
    case 'auto_expire':
      return 'Tự động hết hạn';
    default:
      return action;
  }
}
