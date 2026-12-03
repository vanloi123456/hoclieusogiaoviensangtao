import React, { useEffect, useState, useCallback } from 'react';
import {
  KeyRound,
  Lock,
  Phone,
  Mail,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X,
  ShieldAlert,
  CalendarClock,
  Copy,
  Check,
  Database,
} from 'lucide-react';
import { ContentItem, UserAccount, UserRole } from '../types';
import { ADMIN_CREDENTIALS, ADMIN_PHONE } from '../services/auth';
import {
  EXPIRED_APP_LOCK_MESSAGE,
  LicenseCheckResult,
  formatVnDate,
} from '../types/license';
import { isProtectedUtilityZone, useAppLicense } from '../contexts/AppLicenseContext';

function AdminContactCard() {
  const [copiedField, setCopiedField] = useState<'phone' | 'email' | null>(null);

  const copyValue = async (val: string, field: 'phone' | 'email') => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {}
  };

  return (
    <div className="rounded-2xl bg-sky-50/90 border border-sky-200 p-4 space-y-2.5 text-xs">
      <p className="font-bold text-sky-950">Thông tin liên hệ Quản trị viên</p>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-sky-100">
        <div className="flex items-center gap-2 text-slate-800">
          <Phone className="w-4 h-4 text-sky-600 shrink-0" />
          <span>
            Điện thoại / Zalo:{' '}
            <a
              href={`tel:${ADMIN_PHONE}`}
              className="font-bold font-mono text-sky-800 hover:underline"
            >
              {ADMIN_PHONE}
            </a>
          </span>
        </div>
        <button
          type="button"
          onClick={() => copyValue(ADMIN_PHONE, 'phone')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 font-semibold cursor-pointer self-start sm:self-auto"
        >
          {copiedField === 'phone' ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span>Đã sao chép</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Sao chép SĐT</span>
            </>
          )}
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-sky-100">
        <div className="flex items-center gap-2 text-slate-800 min-w-0">
          <Mail className="w-4 h-4 text-sky-600 shrink-0" />
          <span className="truncate">
            Email: <strong className="font-mono text-sky-800">{ADMIN_CREDENTIALS.email}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => copyValue(ADMIN_CREDENTIALS.email, 'email')}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 font-semibold cursor-pointer self-start sm:self-auto shrink-0"
        >
          {copiedField === 'email' ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span>Đã sao chép</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Sao chép Email</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

interface ActivationCodeModalProps {
  isOpen: boolean;
  item: ContentItem | null;
  currentUser: UserAccount | null;
  dbConfigured?: boolean;
  setupCode?: string | null;
  missingVars?: string[];
  onActivated: (result: {
    remainingDays?: number;
    expiresAt?: string | null;
  }) => void;
  onClose: () => void;
}

export const ActivationCodeModal: React.FC<ActivationCodeModalProps> = ({
  isOpen,
  item,
  currentUser,
  dbConfigured = true,
  setupCode = null,
  missingVars = [],
  onActivated,
  onClose,
}) => {
  const { activateAppCode } = useAppLicense();
  const [code, setCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showContact, setShowContact] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setCode('');
      setErrorMsg(null);
      setSuccessMsg(null);
      setIsSubmitting(false);
    }
  }, [isOpen, item?.id]);

  if (!isOpen || !item) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) {
      setErrorMsg('Vui lòng nhập mã kích hoạt do quản trị viên cung cấp.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await activateAppCode(item, cleaned);
      if (res.success) {
        const expText = res.license?.expiresAt
          ? ` (hạn đến ${formatVnDate(res.license.expiresAt)}, còn ${res.remainingDays ?? res.license.remainingDays} ngày)`
          : '';
        setSuccessMsg(`${res.message}${expText}`);
        window.setTimeout(() => {
          onActivated({
            remainingDays: res.remainingDays ?? res.license?.remainingDays,
            expiresAt: res.license?.expiresAt,
          });
        }, 700);
      } else {
        setErrorMsg(res.message || 'Mã kích hoạt không hợp lệ hoặc không thuộc ứng dụng này.');
      }
    } catch {
      setErrorMsg('Không thể kết nối máy chủ để xác thực mã kích hoạt. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-amber-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-orange-600 text-white px-6 py-5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-100">
                Ứng dụng Tiện ích · Yêu cầu kích hoạt
              </span>
              <h2 className="text-lg font-bold font-display leading-snug mt-0.5">
                Nhập mã kích hoạt ứng dụng
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/15 text-amber-50 hover:text-white cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4 space-y-1.5 text-xs">
            <p className="text-slate-600">Ứng dụng đang mở:</p>
            <p className="text-sm font-bold text-slate-900">{item.title}</p>
            {currentUser && (
              <p className="text-slate-700 pt-1">
                Tài khoản kích hoạt:{' '}
                <strong className="text-amber-900">
                  {currentUser.fullName} ({currentUser.email})
                </strong>
              </p>
            )}
            <p className="text-[11px] text-amber-800 pt-0.5 leading-relaxed">
              {item.defaultLicenseMonths
                ? `Mỗi mã chỉ dùng cho đúng ứng dụng này và gắn với tài khoản Google đang đăng nhập (thời hạn tham chiếu ${item.defaultLicenseMonths} tháng theo lịch hoặc theo cấu hình mã).`
                : 'Mỗi mã chỉ dùng cho đúng ứng dụng này và gắn với tài khoản Google đang đăng nhập (thời hạn theo số tháng hoặc ngày ghi trên mã kích hoạt).'}
            </p>
          </div>

          {!dbConfigured && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <Database className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {setupCode === 'SUPABASE_TABLE_PERMISSION_DENIED'
                    ? 'Cơ sở dữ liệu Supabase chưa được cấp quyền truy cập bảng (42501)'
                    : setupCode === 'SUPABASE_SCHEMA_MISSING'
                    ? 'Cơ sở dữ liệu Supabase chưa khởi tạo bảng bản quyền'
                    : 'Chưa kết nối cơ sở dữ liệu Supabase PostgreSQL'}
                </span>
              </div>
              <p className="leading-relaxed">
                {setupCode === 'SUPABASE_TABLE_PERMISSION_DENIED' ? (
                  <>
                    Quản trị viên cần vào tab <strong>Quản lý mã kích hoạt</strong> để sao chép và chạy lệnh SQL cấp quyền <code className="font-mono font-semibold">GRANT</code> trong Supabase SQL Editor.
                  </>
                ) : setupCode === 'SUPABASE_SCHEMA_MISSING' ? (
                  <>
                    Quản trị viên cần chạy file <code className="font-mono">supabase/migrations/001_license_system.sql</code> trong Supabase SQL Editor.
                  </>
                ) : (
                  <>
                    Hệ thống không giả lập lưu mã. Cần cấu hình biến môi trường{' '}
                    <code className="font-mono font-semibold">
                      {missingVars.length > 0 ? missingVars.join(', ') : 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY'}
                    </code>{' '}
                    trên máy chủ và chạy file <code className="font-mono">supabase/migrations/001_license_system.sql</code>.
                  </>
                )}
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-start gap-2 leading-relaxed font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Mã kích hoạt (do Quản trị viên cấp)
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ví dụ: HLSV-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
              className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white font-mono text-sm tracking-wider text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-amber-500 uppercase"
              autoFocus
              disabled={isSubmitting || Boolean(successMsg)}
            />
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowContact((v) => !v)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5 text-sky-600" />
              <span>Liên hệ quản trị viên</span>
            </button>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !dbConfigured || Boolean(successMsg)}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isSubmitting ? 'Đang kiểm tra...' : 'Kích hoạt ứng dụng'}</span>
              </button>
            </div>
          </div>

          {showContact && <AdminContactCard />}
        </form>
      </div>
    </div>
  );
};

interface LicenseExpiredModalProps {
  isOpen: boolean;
  item: ContentItem | null;
  checkResult: LicenseCheckResult | null;
  isRechecking?: boolean;
  onRecheck: () => Promise<void> | void;
  onEnterDifferentCode?: () => void;
  onClose: () => void;
}

export const LicenseExpiredModal: React.FC<LicenseExpiredModalProps> = ({
  isOpen,
  item,
  checkResult,
  isRechecking = false,
  onRecheck,
  onEnterDifferentCode,
  onClose,
}) => {
  const [showContact, setShowContact] = useState(true);

  if (!isOpen || !item) return null;

  const reason = checkResult?.reason || 'EXPIRED';
  const isExpired = reason === 'EXPIRED';
  const isDbMissing = reason === 'DB_NOT_CONFIGURED' || checkResult?.dbConfigured === false;
  const license = checkResult?.license;

  const heading = isDbMissing
    ? 'Chưa kết nối cơ sở dữ liệu bản quyền'
    : reason === 'LOCKED'
    ? 'Ứng dụng đang tạm khóa'
    : reason === 'REVOKED'
    ? 'Mã kích hoạt đã bị thu hồi'
    : 'Ứng dụng đã hết thời hạn sử dụng';

  const bodyMessage = isExpired
    ? EXPIRED_APP_LOCK_MESSAGE
    : checkResult?.message || EXPIRED_APP_LOCK_MESSAGE;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-rose-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="bg-gradient-to-r from-rose-700 via-rose-600 to-amber-700 text-white px-6 py-5 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
              {isExpired ? <CalendarClock className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-rose-100">
                Ứng dụng Tiện ích · Bảo vệ bản quyền
              </span>
              <h2 className="text-lg font-bold font-display leading-snug mt-0.5">{heading}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/15 text-rose-50 hover:text-white cursor-pointer"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-2">
            <p className="text-xs text-slate-600 font-medium">
              Ứng dụng: <strong className="text-slate-900">{item.title}</strong>
            </p>
            <p className="text-sm font-semibold text-rose-900 leading-relaxed">{bodyMessage}</p>
          </div>

          {license && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[11px]">Ngày kích hoạt</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {formatVnDate(license.activatedAt)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block text-[11px]">Ngày hết hạn</span>
                <span className="font-bold text-rose-700 tabular-nums">
                  {formatVnDate(license.expiresAt)}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 col-span-2 sm:col-span-1">
                <span className="text-rose-700 block text-[11px]">Thời hạn còn lại</span>
                <span className="font-bold font-mono text-rose-800 tabular-nums">0 ngày</span>
              </div>
            </div>
          )}

          {showContact && !isDbMissing && <AdminContactCard />}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {!isDbMissing && (
                <button
                  type="button"
                  onClick={() => setShowContact((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Liên hệ quản trị viên</span>
                </button>
              )}

              {onEnterDifferentCode && !isDbMissing && reason === 'REVOKED' && (
                <button
                  type="button"
                  onClick={onEnterDifferentCode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Nhập mã mới</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onRecheck}
                disabled={isRechecking}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRechecking ? 'animate-spin' : ''}`} />
                <span>{isRechecking ? 'Đang kiểm tra...' : 'Kiểm tra lại'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface ProtectedAppGateProps {
  item: ContentItem | null;
  userRole: UserRole;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Enforces real-time server license verification inside AppPlayerModal & ContentViewModal
 * for any item belonging to "Ứng dụng Tiện ích" (zone === 'management').
 * Prevents bypassing via page reload, deep links, or staying open across expiration midnight.
 */
export const ProtectedAppGate: React.FC<ProtectedAppGateProps> = ({
  item,
  userRole,
  onClose,
  children,
}) => {
  const { verifyAppAccess, activateAppCode, licensesByAppId } = useAppLicense();
  const isProtected = Boolean(item && isProtectedUtilityZone(item) && userRole !== 'admin');

  const [checking, setChecking] = useState<boolean>(isProtected);
  const [result, setResult] = useState<LicenseCheckResult | null>(null);
  const [codeInput, setCodeInput] = useState('');
  const [activateErr, setActivateErr] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  const runServerCheck = useCallback(async () => {
    if (!item || !isProtected) return;
    const res = await verifyAppAccess(item);
    setResult(res);
    setChecking(false);
  }, [item, isProtected, verifyAppAccess]);

  useEffect(() => {
    if (!item || !isProtected) {
      setChecking(false);
      setResult(null);
      return;
    }
    setChecking(true);
    setActivateErr(null);
    runServerCheck();

    const intervalId = window.setInterval(runServerCheck, 60_000);
    return () => window.clearInterval(intervalId);
  }, [item?.id, isProtected, runServerCheck]);

  // Also re-check immediately when realtime license context updates for this app
  const liveLicense = item ? licensesByAppId[item.id] : undefined;
  useEffect(() => {
    if (!item || !isProtected || !liveLicense) return;
    runServerCheck();
  }, [
    item?.id,
    isProtected,
    liveLicense?.effectiveStatus,
    liveLicense?.expiresAt,
    liveLicense?.updatedAt,
    runServerCheck,
  ]);

  if (!item || !isProtected) {
    return <>{children}</>;
  }

  if (checking && !result) {
    return (
      <div className="w-full h-full flex items-center justify-center p-8 text-center">
        <div className="bg-white rounded-3xl border border-amber-200 p-8 max-w-md w-full space-y-3 shadow-xl">
          <RefreshCw className="w-8 h-8 text-amber-600 animate-spin mx-auto" />
          <h3 className="text-base font-bold text-slate-900">
            Đang xác thực bản quyền ứng dụng...
          </h3>
          <p className="text-xs text-slate-600">
            Hệ thống đang kiểm tra thời hạn sử dụng trên máy chủ theo múi giờ Việt Nam.
          </p>
        </div>
      </div>
    );
  }

  if (result?.allowed) {
    return <>{children}</>;
  }

  const reason = result?.reason || 'NEEDS_ACTIVATION';
  const needsCode = reason === 'NEEDS_ACTIVATION';

  const handleInlineActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeInput.trim()) {
      setActivateErr('Vui lòng nhập mã kích hoạt.');
      return;
    }
    setActivating(true);
    setActivateErr(null);
    try {
      const res = await activateAppCode(item, codeInput.trim().toUpperCase());
      if (res.success) {
        await runServerCheck();
      } else {
        setActivateErr(res.message);
      }
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="w-full h-full flex items-center justify-center p-4 sm:p-8 overflow-y-auto">
      <div className="bg-white rounded-3xl border border-rose-200 p-6 sm:p-8 max-w-lg w-full space-y-4 shadow-2xl text-slate-900">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
              Ứng dụng Tiện ích đang khóa
            </span>
            <h3 className="text-lg font-bold font-display text-slate-900">{item.title}</h3>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm font-semibold text-rose-900 leading-relaxed">
          {reason === 'EXPIRED'
            ? EXPIRED_APP_LOCK_MESSAGE
            : result?.message || 'Bạn chưa có quyền truy cập hoặc mã kích hoạt đã hết hạn.'}
        </div>

        {needsCode && result?.dbConfigured !== false && (
          <form onSubmit={handleInlineActivate} className="space-y-3">
            {activateErr && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {activateErr}
              </p>
            )}
            <div className="flex gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="Nhập mã kích hoạt (HLSV-...)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 font-mono text-xs uppercase focus:outline-hidden focus:ring-2 focus:ring-amber-500"
              />
              <button
                type="submit"
                disabled={activating}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {activating ? 'Đang kích hoạt...' : 'Kích hoạt'}
              </button>
            </div>
          </form>
        )}

        <AdminContactCard />

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={runServerCheck}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Kiểm tra lại</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            Đóng ứng dụng
          </button>
        </div>
      </div>
    </div>
  );
};
