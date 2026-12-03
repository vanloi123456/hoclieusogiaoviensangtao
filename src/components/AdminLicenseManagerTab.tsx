import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyRound,
  Plus,
  Search,
  Copy,
  Check,
  RefreshCw,
  CalendarPlus,
  Lock,
  Unlock,
  Ban,
  Repeat,
  History,
  Download,
  AlertCircle,
  CheckCircle2,
  Database,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  X,
  CalendarClock,
  Save,
} from 'lucide-react';
import {
  ContentItem,
  MIN_CUSTOM_LICENSE_MONTHS,
  MAX_CUSTOM_LICENSE_MONTHS,
  getItemLicenseMonths,
  normalizeLicenseMonths,
} from '../types';
import {
  AppLicenseRecord,
  LicenseAuditLogRecord,
  LicenseStatsSummary,
  LicenseStatus,
  SUPABASE_GRANT_PRIVILEGES_SQL,
  formatVnDate,
  formatVnDateTime,
  getAuditActionLabel,
  getLicenseStatusLabel,
} from '../types/license';
import { licenseService } from '../services/licenseService';

interface AdminLicenseManagerTabProps {
  managementItems: ContentItem[];
  isFirebaseConnected: boolean;
  onConnectGoogleAdmin: () => Promise<void> | void;
  isConnectingGoogle: boolean;
  onUpdateItemLicenseMonths?: (item: ContentItem, nextMonths?: number) => Promise<void>;
}

const DEFAULT_STATS: LicenseStatsSummary = {
  total: 0,
  unused: 0,
  active: 0,
  expired: 0,
  locked: 0,
  revoked: 0,
  expiringSoon: 0,
};

function getStatusBadgeClasses(status: LicenseStatus): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'unused':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'expired':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'locked':
      return 'bg-amber-50 text-amber-900 border-amber-300';
    case 'revoked':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
}

export const AdminLicenseManagerTab: React.FC<AdminLicenseManagerTabProps> = ({
  managementItems,
  isFirebaseConnected,
  onConnectGoogleAdmin,
  isConnectingGoogle,
  onUpdateItemLicenseMonths,
}) => {
  const [licenses, setLicenses] = useState<AppLicenseRecord[]>([]);
  const [stats, setStats] = useState<LicenseStatsSummary>(DEFAULT_STATS);
  const [dbConfigured, setDbConfigured] = useState<boolean>(true);
  const [setupCode, setSetupCode] = useState<string | null>(null);
  const [missingVars, setMissingVars] = useState<string[]>([]);
  const [serverNowUtc, setServerNowUtc] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [appFilter, setAppFilter] = useState<string>('all');

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState<boolean>(true);
  const [showAppDurationsPanel, setShowAppDurationsPanel] = useState<boolean>(false);
  const [selectedAppId, setSelectedAppId] = useState<string>(
    () => managementItems[0]?.id || ''
  );
  const [durationMode, setDurationMode] = useState<'months' | 'days'>('months');
  const [durationMonthsInput, setDurationMonthsInput] = useState<string>(() => {
    const m = getItemLicenseMonths(managementItems[0]);
    return m !== undefined ? String(m) : '';
  });
  const [durationDays, setDurationDays] = useState<number>(30);
  const [initialStatus, setInitialStatus] = useState<'unused' | 'active' | 'expired' | 'locked'>(
    'unused'
  );
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [notes, setNotes] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newlyCreatedCodes, setNewlyCreatedCodes] = useState<AppLicenseRecord[]>([]);

  // Per-utility-app monthly duration draft state
  const [appMonthsDrafts, setAppMonthsDrafts] = useState<Record<string, string>>({});
  const [savingAppMonthsId, setSavingAppMonthsId] = useState<string | null>(null);

  // Copy feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // "CỘNG THÊM NGÀY" modal state
  const [extendTarget, setExtendTarget] = useState<AppLicenseRecord | null>(null);
  const [extendDays, setExtendDays] = useState<number>(30);
  const [extendReason, setExtendReason] = useState<string>('');
  const [extendIdempotencyKey, setExtendIdempotencyKey] = useState<string>('');
  const [isExtending, setIsExtending] = useState<boolean>(false);

  // Reissue / Transfer modal state
  const [reissueTarget, setReissueTarget] = useState<AppLicenseRecord | null>(null);
  const [reissueMode, setReissueMode] = useState<'rotate_code' | 'transfer_teacher'>('rotate_code');
  const [transferEmail, setTransferEmail] = useState('');
  const [transferName, setTransferName] = useState('');
  const [reissueReason, setReissueReason] = useState('');
  const [isReissuing, setIsReissuing] = useState(false);

  // Status update lock
  const [busyLicenseId, setBusyLicenseId] = useState<string | null>(null);

  // Audit logs
  const [showLogs, setShowLogs] = useState<boolean>(false);
  const [auditLogs, setAuditLogs] = useState<LicenseAuditLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState<boolean>(false);

  const syncedAppKeyRef = React.useRef<string>('');

  useEffect(() => {
    if (!selectedAppId && managementItems.length > 0) {
      setSelectedAppId(managementItems[0].id);
    } else if (
      selectedAppId &&
      managementItems.length > 0 &&
      !managementItems.some((m) => m.id === selectedAppId)
    ) {
      setSelectedAppId(managementItems[0].id);
    }
  }, [managementItems, selectedAppId]);

  const selectedAppItem = useMemo(
    () => managementItems.find((m) => m.id === selectedAppId) || null,
    [managementItems, selectedAppId]
  );

  useEffect(() => {
    if (!selectedAppItem) return;
    const savedMonths = getItemLicenseMonths(selectedAppItem);
    const nextSyncKey = `${selectedAppItem.id}:${savedMonths ?? ''}`;
    if (syncedAppKeyRef.current !== nextSyncKey) {
      syncedAppKeyRef.current = nextSyncKey;
      setDurationMonthsInput(savedMonths !== undefined ? String(savedMonths) : '');
    }
  }, [selectedAppItem]);

  useEffect(() => {
    const nextDrafts: Record<string, string> = {};
    for (const item of managementItems) {
      const m = getItemLicenseMonths(item);
      nextDrafts[item.id] = m !== undefined ? String(m) : '';
    }
    setAppMonthsDrafts(nextDrafts);
  }, [managementItems]);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5500);
  };

  const fetchLicenses = useCallback(
    async (forceRefresh = false) => {
      setLoadingList(true);
      try {
        const health = await licenseService.checkHealth(forceRefresh);
        setDbConfigured(health.dbConfigured);
        setSetupCode(health.code);
        setMissingVars(health.missingVars);
        if (health.serverNowUtc) setServerNowUtc(health.serverNowUtc);

        if (!health.dbConfigured) {
          setLicenses([]);
          setStats(DEFAULT_STATS);
          if (forceRefresh) {
            showToast(
              'Chưa thể kết nối hoàn chỉnh Supabase PostgreSQL. Vui lòng xem chi tiết bên dưới.',
              'error'
            );
          }
          return;
        }

        if (!isFirebaseConnected) {
          setLicenses([]);
          setStats(DEFAULT_STATS);
          if (forceRefresh) {
            showToast(
              'Đã kết nối Supabase PostgreSQL thành công! Vui lòng kết nối Google Quản trị để tải dữ liệu.',
              'success'
            );
          }
          return;
        }

        const res = await licenseService.adminListLicenses();
        setDbConfigured(res.dbConfigured);
        if (res.code !== undefined) setSetupCode(res.code ?? null);
        if (res.missingVars) setMissingVars(res.missingVars);
        if (res.serverNowUtc) setServerNowUtc(res.serverNowUtc);

        if (res.success) {
          setLicenses(res.licenses);
          setStats(res.stats || DEFAULT_STATS);
          if (forceRefresh) {
            showToast('Đã kiểm tra và đồng bộ kết nối Supabase PostgreSQL thành công!', 'success');
          }
        } else if (res.message && res.dbConfigured !== false) {
          showToast(res.message, 'error');
        }
      } finally {
        setLoadingList(false);
      }
    },
    [isFirebaseConnected]
  );

  const fetchAuditLogs = useCallback(async () => {
    if (!dbConfigured || !isFirebaseConnected) return;
    setLoadingLogs(true);
    try {
      const res = await licenseService.adminGetAuditLogs(undefined, 120);
      if (res.success) {
        setAuditLogs(res.logs);
      }
    } finally {
      setLoadingLogs(false);
    }
  }, [dbConfigured, isFirebaseConnected]);

  useEffect(() => {
    fetchLicenses();
  }, [fetchLicenses]);

  useEffect(() => {
    if (isFirebaseConnected && dbConfigured && managementItems.length > 0) {
      licenseService.adminSyncProtectedApps(
        managementItems.map((i) => ({ id: i.id, title: i.title }))
      );
    }
  }, [isFirebaseConnected, dbConfigured, managementItems]);

  useEffect(() => {
    if (showLogs) {
      fetchAuditLogs();
    }
  }, [showLogs, fetchAuditLogs]);

  const filteredLicenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return licenses.filter((item) => {
      if (statusFilter !== 'all' && item.effectiveStatus !== statusFilter) return false;
      if (appFilter !== 'all' && item.appId !== appFilter) return false;
      if (q) {
        const hay = [
          item.activationCode,
          item.appName,
          item.appId,
          item.teacherName || '',
          item.teacherEmail || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [licenses, searchQuery, statusFilter, appFilter]);

  const appOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of managementItems) {
      map.set(item.id, item.title);
    }
    for (const lic of licenses) {
      if (!map.has(lic.appId)) {
        map.set(lic.appId, lic.appName || lic.appId);
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [managementItems, licenses]);

  const handleCopyCode = async (code: string, id: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
    } catch {}
  };

  const handleCreateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbConfigured || !isFirebaseConnected) return;

    const chosenApp = managementItems.find((m) => m.id === selectedAppId);
    if (!chosenApp) {
      showToast(
        'Vui lòng chọn một ứng dụng trong khu vực "Ứng dụng Tiện ích" trước khi tạo mã.',
        'error'
      );
      return;
    }

    let parsedMonths: number | undefined;
    if (durationMode === 'months') {
      const trimmed = durationMonthsInput.trim();
      if (!trimmed) {
        showToast(
          'Vui lòng nhập hoặc chọn số tháng sử dụng cho mã kích hoạt (từ 1 đến 120 tháng).',
          'error'
        );
        return;
      }
      const n = Number(trimmed);
      if (!Number.isInteger(n) || n < MIN_CUSTOM_LICENSE_MONTHS || n > MAX_CUSTOM_LICENSE_MONTHS) {
        showToast(
          `Số tháng sử dụng phải là số nguyên từ ${MIN_CUSTOM_LICENSE_MONTHS} đến ${MAX_CUSTOM_LICENSE_MONTHS} tháng.`,
          'error'
        );
        return;
      }
      parsedMonths = n;
    }

    setIsCreating(true);
    setNewlyCreatedCodes([]);
    try {
      const res = await licenseService.adminCreateLicenses({
        appId: chosenApp.id,
        appName: chosenApp.title,
        durationMode,
        durationMonths: durationMode === 'months' ? parsedMonths : undefined,
        durationDays: durationMode === 'days' ? durationDays : undefined,
        initialStatus,
        teacherEmail: teacherEmail.trim() || undefined,
        teacherName: teacherName.trim() || undefined,
        quantity: initialStatus === 'unused' || initialStatus === 'locked' ? quantity : 1,
        notes: notes.trim() || undefined,
      });

      if (res.success) {
        showToast(res.message, 'success');
        if (res.created) setNewlyCreatedCodes(res.created);
        setTeacherEmail('');
        setTeacherName('');
        setNotes('');
        await fetchLicenses();
        if (showLogs) await fetchAuditLogs();
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setIsCreating(false);
    }
  };

  const openExtendDialog = (lic: AppLicenseRecord) => {
    const key =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ext_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    setExtendTarget(lic);
    setExtendDays(30);
    setExtendReason('');
    setExtendIdempotencyKey(key);
  };

  const handleConfirmExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget || isExtending) return;
    if (!Number.isFinite(extendDays) || Math.floor(extendDays) <= 0) {
      showToast('Số ngày cộng thêm phải lớn hơn 0.', 'error');
      return;
    }

    setIsExtending(true);
    try {
      const res = await licenseService.adminExtendDays(
        extendTarget.id,
        Math.floor(extendDays),
        extendIdempotencyKey,
        extendReason.trim() || undefined
      );
      if (res.success) {
        showToast(res.message, 'success');
        setExtendTarget(null);
        await fetchLicenses();
        if (showLogs) await fetchAuditLogs();
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setIsExtending(false);
    }
  };

  const handleStatusChange = async (
    lic: AppLicenseRecord,
    action: 'lock' | 'unlock' | 'revoke'
  ) => {
    if (busyLicenseId) return;
    setBusyLicenseId(lic.id);
    try {
      const res = await licenseService.adminUpdateStatus(lic.id, action);
      if (res.success) {
        showToast(res.message, 'success');
        await fetchLicenses();
        if (showLogs) await fetchAuditLogs();
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setBusyLicenseId(null);
    }
  };

  const openReissueDialog = (lic: AppLicenseRecord) => {
    setReissueTarget(lic);
    setReissueMode('rotate_code');
    setTransferEmail(lic.teacherEmail || '');
    setTransferName(lic.teacherName || '');
    setReissueReason('');
  };

  const handleConfirmReissue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reissueTarget || isReissuing) return;
    setIsReissuing(true);
    try {
      const res = await licenseService.adminReissueOrTransfer({
        licenseId: reissueTarget.id,
        mode: reissueMode,
        newTeacherEmail: reissueMode === 'transfer_teacher' ? transferEmail.trim() : undefined,
        newTeacherName: reissueMode === 'transfer_teacher' ? transferName.trim() : undefined,
        reason: reissueReason.trim() || undefined,
      });
      if (res.success) {
        showToast(res.message, 'success');
        setReissueTarget(null);
        await fetchLicenses();
        if (showLogs) await fetchAuditLogs();
      } else {
        showToast(res.message, 'error');
      }
    } finally {
      setIsReissuing(false);
    }
  };

  const handleExportCsv = () => {
    if (licenses.length === 0) return;
    const headers = [
      'STT',
      'Ma kich hoat',
      'ID ung dung',
      'Ten ung dung',
      'Giao vien',
      'Email',
      'Ngay tao (VN)',
      'Ngay kich hoat (VN)',
      'Ngay het han (VN)',
      'Con lai (ngay)',
      'Trang thai',
    ];
    const escapeCsv = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredLicenses.map((l, idx) =>
      [
        idx + 1,
        l.activationCode,
        l.appId,
        l.appName,
        l.teacherName || '',
        l.teacherEmail || '',
        formatVnDateTime(l.createdAt),
        formatVnDateTime(l.activatedAt),
        formatVnDateTime(l.expiresAt),
        l.remainingDays,
        getLicenseStatusLabel(l.effectiveStatus),
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ma-kich-hoat-tien-ich-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const isReady = dbConfigured && isFirebaseConnected;

  return (
    <div className="flex-1 overflow-y-auto p-6 space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900 font-display uppercase tracking-wide">
              QUẢN LÝ MÃ KÍCH HOẠT
            </h3>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            Cấp mã kích hoạt ngẫu nhiên bảo mật, tùy chỉnh thời hạn theo tháng cho từng ứng dụng và gia hạn cho khu vực <strong>Ứng dụng Tiện ích</strong> (giờ máy chủ Asia/Ho_Chi_Minh).
            {serverNowUtc && (
              <span className="ml-2 text-slate-500 font-mono">
                Giờ máy chủ: {formatVnDateTime(serverNowUtc)}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredLicenses.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV</span>
          </button>
          <button
            type="button"
            onClick={() => fetchLicenses(true)}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Kiểm tra &amp; Tải lại</span>
          </button>
        </div>
      </div>

      {/* Supabase PostgreSQL Connection Status Banner */}
      {dbConfigured ? (
        <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              <strong>Supabase PostgreSQL: Đã kết nối &amp; sẵn sàng</strong> (lưu trữ máy chủ an toàn, giờ hệ thống:{' '}
              <span className="font-mono font-semibold">
                {serverNowUtc ? formatVnDateTime(serverNowUtc) : 'đã đồng bộ'}
              </span>
              )
            </span>
          </div>
          <button
            type="button"
            onClick={() => fetchLicenses(true)}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-[11px] cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Kiểm tra / Phục hồi kết nối</span>
          </button>
        </div>
      ) : (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-950 text-xs space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-rose-900">
              <Database className="w-4 h-4 text-rose-600 shrink-0" />
              <span>
                {setupCode === 'SUPABASE_TABLE_PERMISSION_DENIED'
                  ? 'Thiếu quyền truy cập bảng trên Supabase PostgreSQL (Lỗi 42501)'
                  : setupCode === 'SUPABASE_SCHEMA_MISSING'
                  ? 'Chưa khởi tạo bảng dữ liệu bản quyền trên Supabase'
                  : setupCode === 'SUPABASE_KEY_INVALID'
                  ? 'Khóa SUPABASE_SERVICE_ROLE_KEY không hợp lệ hoặc sai quyền'
                  : 'Chưa kết nối Supabase PostgreSQL — Chưa thể lưu mã kích hoạt'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => fetchLicenses(true)}
              disabled={loadingList}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
              <span>Phục hồi / Kiểm tra lại kết nối Supabase</span>
            </button>
          </div>

          {setupCode === 'SUPABASE_TABLE_PERMISSION_DENIED' ? (
            <div className="space-y-2">
              <p className="leading-relaxed">
                Biến môi trường <strong>SUPABASE_URL</strong> &amp;{' '}
                <strong>SUPABASE_SERVICE_ROLE_KEY</strong> đã kết nối và hàm máy chủ đã tồn tại, nhưng vai trò{' '}
                <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-rose-200">
                  service_role
                </code>{' '}
                chưa được cấp quyền <strong>GRANT</strong> đọc/ghi trên các bảng bản quyền. Hãy mở{' '}
                <strong>Supabase Dashboard → SQL Editor</strong> và chạy đoạn lệnh sau (1 lần duy nhất):
              </p>
              <div className="relative">
                <pre className="p-3 pr-28 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] overflow-x-auto leading-relaxed">
                  {SUPABASE_GRANT_PRIVILEGES_SQL}
                </pre>
                <button
                  type="button"
                  onClick={() => handleCopyCode(SUPABASE_GRANT_PRIVILEGES_SQL, 'grant_sql')}
                  className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer shadow-xs"
                >
                  {copiedId === 'grant_sql' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Đã sao chép SQL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Sao chép lệnh SQL</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-rose-800">
                Sau khi bấm <strong>Run</strong> trong Supabase SQL Editor, nhấn nút{' '}
                <strong>“Kiểm tra lại kết nối”</strong> ở góc phải phía trên để kích hoạt ngay.
              </p>
            </div>
          ) : setupCode === 'SUPABASE_SCHEMA_MISSING' ? (
            <ol className="list-decimal list-inside space-y-1 text-rose-900 leading-relaxed">
              <li>
                Biến môi trường Supabase đã sẵn sàng nhưng các bảng bản quyền chưa được tạo trong schema{' '}
                <code className="font-mono">public</code>.
              </li>
              <li>
                Mở <strong>Supabase Dashboard → SQL Editor</strong>, dán và chạy toàn bộ file{' '}
                <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-rose-200">
                  supabase/migrations/001_license_system.sql
                </code>
                .
              </li>
              <li>Sau khi chạy xong, bấm nút <strong>“Kiểm tra lại kết nối”</strong>.</li>
            </ol>
          ) : setupCode === 'SUPABASE_KEY_INVALID' ? (
            <p className="leading-relaxed">
              Vui lòng kiểm tra lại giá trị biến{' '}
              <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-rose-200">
                SUPABASE_SERVICE_ROLE_KEY
              </code>{' '}
              trong phần cài đặt môi trường (phải là khóa bí mật <strong>service_role / sb_secret_...</strong>, không dùng khóa công khai <strong>anon / sb_publishable_...</strong>).
            </p>
          ) : (
            <>
              <p className="leading-relaxed">
                Hệ thống tuân thủ lưu trữ thực trên cơ sở dữ liệu máy chủ (không giả lập dữ liệu cục bộ). Để kích hoạt chức năng này trên máy chủ &amp; Vercel:
              </p>
              <ol className="list-decimal list-inside space-y-1 text-rose-900 leading-relaxed">
                <li>
                  Mở SQL Editor trong Supabase và chạy toàn bộ file{' '}
                  <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-rose-200">
                    supabase/migrations/001_license_system.sql
                  </code>
                  .
                </li>
                <li>
                  Thêm các biến môi trường sau vào Vercel Environment Variables (và môi trường server):{' '}
                  <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-rose-200">
                    {missingVars.length > 0
                      ? missingVars.join(', ')
                      : 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY'}
                  </code>
                  , kèm{' '}
                  <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-rose-200">
                    VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
                  </code>{' '}
                  nếu bật đồng bộ Realtime trực tiếp.
                </li>
                <li>
                  Xem hướng dẫn chi tiết từng bước trong file{' '}
                  <code className="font-mono">SUPABASE_LICENSE_SETUP.md</code>.
                </li>
              </ol>
            </>
          )}
        </div>
      )}

      {!isFirebaseConnected && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Để xác thực quyền Quản trị viên trên máy chủ API bản quyền, vui lòng kết nối tài khoản Google Quản trị (<strong>vanloiphuhiep.09@gmail.com</strong>).
            </span>
          </div>
          <button
            type="button"
            onClick={onConnectGoogleAdmin}
            disabled={isConnectingGoogle}
            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer shrink-0 disabled:opacity-60"
          >
            {isConnectingGoogle ? 'Đang kết nối...' : 'Kết nối Google Quản trị'}
          </button>
        </div>
      )}

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 6 KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="text-slate-500 block text-[11px]">Tổng số mã</span>
          <span className="text-lg font-bold font-mono tabular-nums text-slate-900">{stats.total}</span>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
          <span className="text-emerald-700 block text-[11px]">Đã kích hoạt</span>
          <span className="text-lg font-bold font-mono tabular-nums text-emerald-800">
            {stats.active}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
          <span className="text-sky-700 block text-[11px]">Chưa sử dụng</span>
          <span className="text-lg font-bold font-mono tabular-nums text-sky-800">{stats.unused}</span>
        </div>
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
          <span className="text-amber-800 block text-[11px]">Sắp hết hạn (≤7n)</span>
          <span className="text-lg font-bold font-mono tabular-nums text-amber-900">
            {stats.expiringSoon}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
          <span className="text-rose-700 block text-[11px]">Đã hết hạn</span>
          <span className="text-lg font-bold font-mono tabular-nums text-rose-800">
            {stats.expired}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-slate-100 border border-slate-300">
          <span className="text-slate-600 block text-[11px]">Đã khóa / Thu hồi</span>
          <span className="text-lg font-bold font-mono tabular-nums text-slate-800">
            {stats.locked + stats.revoked}
          </span>
        </div>
      </div>

      {/* Per-app Custom Monthly Duration Configurator */}
      {managementItems.length > 0 && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAppDurationsPanel((v) => !v)}
            className="w-full px-4 py-3 bg-sky-50 border-b border-sky-200/80 flex items-center justify-between text-xs font-bold text-sky-950 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-sky-600" />
              <span>
                Cấu hình thời hạn theo tháng cho từng Ứng dụng Tiện ích ({managementItems.length})
              </span>
            </span>
            {showAppDurationsPanel ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          {showAppDurationsPanel && (
            <div className="p-4 space-y-2.5 text-xs">
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Tùy chỉnh số tháng áp dụng riêng cho từng ứng dụng khi thêm hoặc quản lý trong <strong>Ứng dụng Tiện ích</strong> (từ 1 đến 120 tháng, hoặc để <strong>Tùy chọn</strong> để không cố định 12 tháng).
              </p>
              <div className="space-y-2">
                {managementItems.map((item) => {
                  const savedMonths = getItemLicenseMonths(item);
                  const draftStr =
                    appMonthsDrafts[item.id] !== undefined
                      ? appMonthsDrafts[item.id]
                      : savedMonths !== undefined
                      ? String(savedMonths)
                      : '';
                  const savedStr = savedMonths !== undefined ? String(savedMonths) : '';
                  const isDirty = draftStr.trim() !== savedStr;
                  const isSavingApp = savingAppMonthsId === item.id;

                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-white border border-sky-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 truncate">{item.title}</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200">
                          {savedMonths !== undefined
                            ? `Đang đặt: ${savedMonths} tháng`
                            : 'Đang đặt: Tùy chọn (không cố định)'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setAppMonthsDrafts((prev) => ({ ...prev, [item.id]: '' }))
                          }
                          className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            draftStr.trim() === ''
                              ? 'bg-amber-600 text-white border-amber-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-amber-50'
                          }`}
                        >
                          Tùy chọn
                        </button>
                        {[1, 3, 6, 12, 24].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              setAppMonthsDrafts((prev) => ({ ...prev, [item.id]: String(m) }))
                            }
                            className={`px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                              draftStr.trim() === String(m)
                                ? 'bg-sky-600 text-white border-sky-700'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-sky-50'
                            }`}
                          >
                            {m}t
                          </button>
                        ))}
                        <input
                          type="number"
                          min={MIN_CUSTOM_LICENSE_MONTHS}
                          max={MAX_CUSTOM_LICENSE_MONTHS}
                          step={1}
                          placeholder="Tháng"
                          value={draftStr}
                          onChange={(e) =>
                            setAppMonthsDrafts((prev) => ({
                              ...prev,
                              [item.id]: e.target.value,
                            }))
                          }
                          className="w-20 px-2.5 py-1 rounded-lg border border-sky-300 bg-white font-mono font-bold text-xs focus:outline-hidden focus:ring-2 focus:ring-sky-500"
                          aria-label={`Số tháng cho ${item.title}`}
                        />
                        <button
                          type="button"
                          disabled={!onUpdateItemLicenseMonths || isSavingApp || !isDirty}
                          onClick={async () => {
                            if (!onUpdateItemLicenseMonths) return;
                            const trimmed = draftStr.trim();
                            let nextMonths: number | undefined;
                            if (trimmed !== '') {
                              const parsed = Number(trimmed);
                              if (
                                !Number.isInteger(parsed) ||
                                parsed < MIN_CUSTOM_LICENSE_MONTHS ||
                                parsed > MAX_CUSTOM_LICENSE_MONTHS
                              ) {
                                showToast(
                                  `Số tháng phải là số nguyên từ ${MIN_CUSTOM_LICENSE_MONTHS} đến ${MAX_CUSTOM_LICENSE_MONTHS} tháng.`,
                                  'error'
                                );
                                return;
                              }
                              nextMonths = normalizeLicenseMonths(parsed);
                            }
                            setSavingAppMonthsId(item.id);
                            try {
                              await onUpdateItemLicenseMonths(item, nextMonths);
                              showToast(
                                nextMonths !== undefined
                                  ? `Đã lưu thời hạn cho "${item.title}": ${nextMonths} tháng.`
                                  : `Đã đặt thời hạn cho "${item.title}": Tùy chọn theo từng mã.`
                              );
                            } catch (err: any) {
                              showToast(
                                err?.message || 'Không thể lưu thời hạn ứng dụng.',
                                'error'
                              );
                            } finally {
                              setSavingAppMonthsId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-45 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Save className="w-3 h-3" />
                          <span>{isSavingApp ? 'Đang lưu...' : 'Lưu'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Activation Code Card */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50/40 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="w-full px-4 py-3 bg-amber-50 border-b border-amber-200/80 flex items-center justify-between text-xs font-bold text-amber-950 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4 text-amber-600" />
            <span>Tạo mã kích hoạt mới cho Ứng dụng Tiện ích</span>
          </span>
          {showCreateForm ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showCreateForm && (
          <form onSubmit={handleCreateCodes} className="p-4 space-y-4 text-xs">
            {managementItems.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-white border border-amber-200 text-amber-900 leading-relaxed">
                Hiện khu vực <strong>Ứng dụng Tiện ích</strong> chưa có ứng dụng nào. Khi bạn thêm ứng dụng vào <strong>Ứng dụng Tiện ích</strong>, ứng dụng đó sẽ tự động hiển thị tại đây để tạo mã kích hoạt và bảo vệ bản quyền.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="lg:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Ứng dụng Tiện ích áp dụng *
                  </label>
                  <select
                    value={selectedAppId}
                    onChange={(e) => setSelectedAppId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                    required
                  >
                    {managementItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                        {item.defaultLicenseMonths ? ` (${item.defaultLicenseMonths} tháng)` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Trạng thái khởi tạo
                  </label>
                  <select
                    value={initialStatus}
                    onChange={(e) => setInitialStatus(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="unused">Chưa sử dụng (Mặc định)</option>
                    <option value="active">Đã kích hoạt (Gán email GV)</option>
                    <option value="expired">Đã hết hạn</option>
                    <option value="locked">Đã khóa</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Số lượng mã tạo
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={initialStatus === 'unused' || initialStatus === 'locked' ? 20 : 1}
                    value={initialStatus === 'unused' || initialStatus === 'locked' ? quantity : 1}
                    disabled={initialStatus !== 'unused' && initialStatus !== 'locked'}
                    onChange={(e) => setQuantity(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono disabled:bg-slate-100 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="lg:col-span-2 space-y-1.5">
                <label className="block font-bold text-slate-700">
                  Thời hạn sử dụng (Tùy chỉnh theo tháng hoặc theo ngày cho từng ứng dụng)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDurationMode('months')}
                    className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                      durationMode === 'months'
                        ? 'bg-amber-600 text-white border-amber-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Theo tháng
                  </button>
                  <button
                    type="button"
                    onClick={() => setDurationMode('days')}
                    className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                      durationMode === 'days'
                        ? 'bg-amber-600 text-white border-amber-700'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    Theo ngày
                  </button>

                  {durationMode === 'months' ? (
                    <>
                      {[1, 2, 3, 6, 9, 12, 24].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDurationMonthsInput(String(m))}
                          className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                            durationMonthsInput.trim() === String(m)
                              ? 'bg-sky-600 text-white border-sky-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'
                          }`}
                        >
                          {m} tháng
                        </button>
                      ))}
                      <input
                        type="number"
                        min={MIN_CUSTOM_LICENSE_MONTHS}
                        max={MAX_CUSTOM_LICENSE_MONTHS}
                        step={1}
                        placeholder="Nhập tháng (1–120)"
                        value={durationMonthsInput}
                        onChange={(e) => setDurationMonthsInput(e.target.value)}
                        className="w-28 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold"
                        aria-label="Số tháng tùy chỉnh"
                      />
                    </>
                  ) : (
                    <>
                      {[7, 30, 90, 180, 365].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDurationDays(d)}
                          className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer ${
                            durationDays === d
                              ? 'bg-sky-600 text-white border-sky-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-sky-50'
                          }`}
                        >
                          {d} ngày
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={36500}
                        value={durationDays}
                        onChange={(e) =>
                          setDurationDays(Math.max(1, Math.min(36500, Number(e.target.value) || 30)))
                        }
                        className="w-24 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold"
                        aria-label="Số ngày tùy chỉnh"
                      />
                    </>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Email giáo viên {initialStatus === 'active' ? '*' : '(tùy chọn)'}
                </label>
                <input
                  type="email"
                  value={teacherEmail}
                  onChange={(e) => setTeacherEmail(e.target.value)}
                  placeholder="giaovien@gmail.com"
                  required={initialStatus === 'active'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Tên giáo viên (tùy chọn)
                </label>
                <input
                  type="text"
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                  placeholder="Họ tên giáo viên"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="flex-1">
                <label className="block font-bold text-slate-700 mb-1">Ghi chú (tùy chọn)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ví dụ: Cấp cho trường THCS..., năm học 2026-2027"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <button
                type="submit"
                disabled={!isReady || managementItems.length === 0 || isCreating}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white font-bold shadow-xs cursor-pointer shrink-0"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isCreating ? 'Đang tạo mã...' : 'Tạo mã kích hoạt'}</span>
              </button>
            </div>

            {newlyCreatedCodes.length > 0 && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <p className="font-bold text-emerald-900">
                  Mã vừa tạo thành công — Nhấn sao chép để gửi cho giáo viên:
                </p>
                <div className="flex flex-wrap gap-2">
                  {newlyCreatedCodes.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-emerald-200"
                    >
                      <code className="font-mono font-bold text-emerald-950">{c.activationCode}</code>
                      <button
                        type="button"
                        onClick={() => handleCopyCode(c.activationCode, `new_${c.id}`)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold cursor-pointer"
                      >
                        {copiedId === `new_${c.id}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedId === `new_${c.id}` ? 'Đã chép' : 'Sao chép'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 text-xs">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên giáo viên, email, tên ứng dụng hoặc mã kích hoạt..."
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white focus:outline-hidden focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="unused">Chưa sử dụng</option>
            <option value="active">Đã kích hoạt</option>
            <option value="expired">Đã hết hạn</option>
            <option value="locked">Đã khóa</option>
            <option value="revoked">Đã thu hồi</option>
          </select>

          <select
            value={appFilter}
            onChange={(e) => setAppFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 max-w-[220px] focus:outline-hidden focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">Tất cả ứng dụng</option>
            {appOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Licenses Table */}
      {filteredLicenses.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 p-10 text-center bg-slate-50/50 space-y-1.5">
          <KeyRound className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-700">
            {!dbConfigured
              ? 'Chưa kết nối cơ sở dữ liệu Supabase PostgreSQL'
              : !isFirebaseConnected
              ? 'Vui lòng kết nối Google Quản trị ở khung phía trên để tải danh sách mã kích hoạt từ Supabase'
              : 'Chưa có mã kích hoạt nào phù hợp bộ lọc'}
          </p>
          <p className="text-xs text-slate-500">
            Tạo mã mới ở khung phía trên để cấp quyền sử dụng cho giáo viên.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 shadow-xs bg-white">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                <th className="py-3 px-3">STT</th>
                <th className="py-3 px-3">Mã kích hoạt</th>
                <th className="py-3 px-3">Tên ứng dụng</th>
                <th className="py-3 px-3">Giáo viên</th>
                <th className="py-3 px-3">Email</th>
                <th className="py-3 px-3 whitespace-nowrap">Ngày kích hoạt</th>
                <th className="py-3 px-3 whitespace-nowrap">Ngày hết hạn</th>
                <th className="py-3 px-3 whitespace-nowrap">Còn lại</th>
                <th className="py-3 px-3 whitespace-nowrap">Trạng thái</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLicenses.map((lic, idx) => {
                const isBusy = busyLicenseId === lic.id;
                const isExpired = lic.effectiveStatus === 'expired';
                const isLocked = lic.effectiveStatus === 'locked';
                const isRevoked = lic.effectiveStatus === 'revoked';

                return (
                  <tr key={lic.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-3 font-mono text-slate-500">{idx + 1}</td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <code
                          className="font-mono font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200"
                          title={`Ngày tạo: ${formatVnDateTime(lic.createdAt)}`}
                        >
                          {lic.activationCode}
                        </code>
                        <button
                          type="button"
                          onClick={() => handleCopyCode(lic.activationCode, lic.id)}
                          className="p-1 rounded hover:bg-sky-100 text-slate-500 hover:text-sky-700 cursor-pointer"
                          title="Sao chép mã kích hoạt"
                        >
                          {copiedId === lic.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <span className="block text-[10px] text-slate-400 mt-0.5">
                        Tạo: {formatVnDate(lic.createdAt)} ·{' '}
                        {lic.durationDays
                          ? `${lic.durationDays} ngày`
                          : lic.durationMonths
                          ? `${lic.durationMonths} tháng`
                          : 'Theo tháng'}
                        {lic.bonusDays > 0 ? ` (+${lic.bonusDays}n)` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-3 max-w-[180px]">
                      <div className="font-bold text-slate-900 line-clamp-2" title={lic.appName}>
                        {lic.appName}
                      </div>
                    </td>
                    <td className="py-3 px-3">{lic.teacherName || '—'}</td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-600">
                      {lic.teacherEmail || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums text-slate-600">
                      {formatVnDate(lic.activatedAt)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums font-semibold text-slate-800">
                      {formatVnDate(lic.expiresAt)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {lic.effectiveStatus === 'active' ? (
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-lg border font-mono font-bold tabular-nums ${
                            lic.remainingDays <= 7
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {lic.remainingDays} ngày
                        </span>
                      ) : lic.effectiveStatus === 'expired' ? (
                        <span className="inline-flex px-2 py-0.5 rounded-lg border bg-rose-50 text-rose-800 border-rose-200 font-mono font-bold">
                          0 ngày
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${getStatusBadgeClasses(
                          lic.effectiveStatus
                        )}`}
                      >
                        {getLicenseStatusLabel(lic.effectiveStatus)}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {!isRevoked && (
                          <button
                            type="button"
                            onClick={() => openExtendDialog(lic)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                            title="Cộng thêm ngày sử dụng"
                          >
                            <CalendarPlus className="w-3.5 h-3.5" />
                            <span>Cộng thêm ngày</span>
                          </button>
                        )}

                        {!isRevoked && (
                          <button
                            type="button"
                            onClick={() =>
                              handleStatusChange(lic, isLocked ? 'unlock' : 'lock')
                            }
                            disabled={isBusy}
                            className={`p-1.5 rounded-lg border cursor-pointer ${
                              isLocked
                                ? 'bg-sky-50 hover:bg-sky-100 text-sky-700 border-sky-200'
                                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                            }`}
                            title={isLocked ? 'Mở khóa mã' : 'Khóa mã tạm thời'}
                          >
                            {isLocked ? (
                              <Unlock className="w-3.5 h-3.5" />
                            ) : (
                              <Lock className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openReissueDialog(lic)}
                          disabled={isBusy}
                          className="p-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer"
                          title="Cấp lại mã mới hoặc Chuyển quyền giáo viên"
                        >
                          <Repeat className="w-3.5 h-3.5" />
                        </button>

                        {!isRevoked && (
                          <button
                            type="button"
                            onClick={() => handleStatusChange(lic, 'revoke')}
                            disabled={isBusy}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                            title="Thu hồi mã kích hoạt"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {isExpired && (
                          <span className="sr-only">Đã hết hạn</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Audit Log Collapsible Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLogs((v) => !v)}
          className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <History className="w-4 h-4 text-sky-600" />
            <span>Lịch sử thao tác &amp; gia hạn (Audit Log)</span>
          </span>
          {showLogs ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showLogs && (
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Ghi nhận bất biến mọi thao tác tạo mã, kích hoạt, cộng ngày, khóa/mở khóa, chuyển quyền và tự động hết hạn.
              </span>
              <button
                type="button"
                onClick={fetchAuditLogs}
                disabled={loadingLogs}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-700 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                <span>Làm mới</span>
              </button>
            </div>

            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">Chưa có bản ghi nhật ký nào.</p>
            ) : (
              <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead className="bg-slate-100 text-slate-700 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Thời gian (VN)</th>
                      <th className="py-2 px-3">Hành động</th>
                      <th className="py-2 px-3">Mã / Ứng dụng</th>
                      <th className="py-2 px-3">Giáo viên</th>
                      <th className="py-2 px-3">Thay đổi</th>
                      <th className="py-2 px-3">Người thực hiện</th>
                      <th className="py-2 px-3">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 whitespace-nowrap tabular-nums text-slate-600">
                          {formatVnDateTime(log.createdAt)}
                        </td>
                        <td className="py-2 px-3 font-bold text-slate-800 whitespace-nowrap">
                          {getAuditActionLabel(log.action)}
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-mono text-slate-700">{log.activationCode || '—'}</div>
                          <div className="text-slate-500">{log.appName || log.appId || ''}</div>
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600">
                          {log.teacherEmail || '—'}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {log.daysDelta ? (
                            <span className="font-bold text-emerald-700">+{log.daysDelta} ngày</span>
                          ) : null}{' '}
                          {log.newExpiresAt ? (
                            <span className="text-slate-600">
                              → HSD {formatVnDate(log.newExpiresAt)}
                            </span>
                          ) : (
                            log.newStatus || '—'
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-600">{log.actorEmail}</td>
                        <td className="py-2 px-3 text-slate-600 max-w-xs">{log.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: CỘNG THÊM NGÀY */}
      {extendTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/65"
          onClick={() => !isExtending && setExtendTarget(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-emerald-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
          >
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarPlus className="w-5 h-5" />
                <h4 className="font-bold text-sm uppercase tracking-wide">Cộng thêm ngày sử dụng</h4>
              </div>
              <button
                type="button"
                onClick={() => !isExtending && setExtendTarget(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmExtend} className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p>
                  Ứng dụng: <strong>{extendTarget.appName}</strong>
                </p>
                <p>
                  Mã: <code className="font-mono font-bold">{extendTarget.activationCode}</code>
                </p>
                <p>
                  Giáo viên:{' '}
                  <strong>{extendTarget.teacherEmail || 'Chưa gắn tài khoản'}</strong>
                </p>
                <p>
                  Trạng thái hiện tại:{' '}
                  <strong>{getLicenseStatusLabel(extendTarget.effectiveStatus)}</strong>
                  {extendTarget.expiresAt && ` (HSD: ${formatVnDate(extendTarget.expiresAt)})`}
                </p>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 leading-relaxed">
                {extendTarget.effectiveStatus === 'active'
                  ? `Mã đang còn hạn: máy chủ sẽ cộng nối tiếp +${extendDays || 0} ngày tính từ ngày hết hạn hiện tại (${formatVnDate(
                      extendTarget.expiresAt
                    )}).`
                  : extendTarget.effectiveStatus === 'unused'
                  ? `Mã chưa sử dụng: máy chủ sẽ cộng thêm +${extendDays || 0} ngày vào quỹ thời hạn để cộng thêm khi giáo viên kích hoạt.`
                  : `Mã đang hết hạn/khóa: máy chủ sẽ cộng +${extendDays || 0} ngày tính từ hôm nay (giờ Việt Nam) và tự động mở khóa ứng dụng cho giáo viên.`}
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Chọn nhanh hoặc nhập số ngày cộng thêm
                </label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[1, 7, 30, 90, 180, 365].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setExtendDays(d)}
                      className={`px-2.5 py-1 rounded-lg border font-bold cursor-pointer ${
                        extendDays === d
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
                      }`}
                    >
                      +{d} ngày
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={1}
                  max={36500}
                  value={extendDays}
                  onChange={(e) => setExtendDays(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  required
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Lý do gia hạn (tùy chọn)
                </label>
                <input
                  type="text"
                  value={extendReason}
                  onChange={(e) => setExtendReason(e.target.value)}
                  placeholder="Ví dụ: Gia hạn học kỳ II"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setExtendTarget(null)}
                  disabled={isExtending}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isExtending}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isExtending ? 'Đang xử lý...' : `Xác nhận +${extendDays} ngày`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: CẤP LẠI MÃ / CHUYỂN QUYỀN */}
      {reissueTarget && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/65"
          onClick={() => !isReissuing && setReissueTarget(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-indigo-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
          >
            <div className="px-5 py-4 bg-indigo-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Repeat className="w-5 h-5" />
                <h4 className="font-bold text-sm uppercase tracking-wide">
                  Cấp lại mã / Chuyển quyền sử dụng
                </h4>
              </div>
              <button
                type="button"
                onClick={() => !isReissuing && setReissueTarget(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmReissue} className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <p>
                  Ứng dụng: <strong>{reissueTarget.appName}</strong>
                </p>
                <p>
                  Mã hiện tại: <code className="font-mono font-bold">{reissueTarget.activationCode}</code>
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setReissueMode('rotate_code')}
                  className={`p-2.5 rounded-xl border font-bold text-center cursor-pointer ${
                    reissueMode === 'rotate_code'
                      ? 'bg-indigo-600 text-white border-indigo-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Đổi mã CSPRNG mới
                </button>
                <button
                  type="button"
                  onClick={() => setReissueMode('transfer_teacher')}
                  className={`p-2.5 rounded-xl border font-bold text-center cursor-pointer ${
                    reissueMode === 'transfer_teacher'
                      ? 'bg-indigo-600 text-white border-indigo-700'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  Chuyển sang giáo viên khác
                </button>
              </div>

              {reissueMode === 'transfer_teacher' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Email giáo viên nhận quyền *
                    </label>
                    <input
                      type="email"
                      value={transferEmail}
                      onChange={(e) => setTransferEmail(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-800 mb-1">
                      Tên giáo viên (tùy chọn)
                    </label>
                    <input
                      type="text"
                      value={transferName}
                      onChange={(e) => setTransferName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">Lý do (tùy chọn)</label>
                <input
                  type="text"
                  value={reissueReason}
                  onChange={(e) => setReissueReason(e.target.value)}
                  placeholder="Ví dụ: Đổi tài khoản công tác mới"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReissueTarget(null)}
                  disabled={isReissuing}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isReissuing}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {isReissuing ? 'Đang xử lý...' : 'Xác nhận thực hiện'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
