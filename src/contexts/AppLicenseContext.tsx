import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import { storageService } from '../services/storage';
import { licenseService } from '../services/licenseService';
import { ContentItem, UserAccount, UserRole } from '../types';
import { AppLicenseRecord, LicenseCheckResult } from '../types/license';

export function isProtectedUtilityZone(item?: Pick<ContentItem, 'zone'> | null): boolean {
  return Boolean(item && item.zone === 'management');
}

interface AppLicenseContextValue {
  licensesByAppId: Record<string, AppLicenseRecord>;
  allMyLicenses: AppLicenseRecord[];
  dbConfigured: boolean;
  setupCode: string | null;
  missingVars: string[];
  serverNowUtc: string | null;
  isLoading: boolean;
  lastError: string | null;
  refreshMyLicenses: () => Promise<void>;
  verifyAppAccess: (item: ContentItem) => Promise<LicenseCheckResult>;
  activateAppCode: (
    item: ContentItem,
    code: string
  ) => Promise<{
    success: boolean;
    dbConfigured: boolean;
    code?: string | null;
    message: string;
    remainingDays?: number;
    license?: AppLicenseRecord | null;
  }>;
  getCachedLicenseForApp: (appId: string) => AppLicenseRecord | null;
}

const AppLicenseContext = createContext<AppLicenseContextValue | null>(null);

function pickBestLicenseForApp(records: AppLicenseRecord[]): AppLicenseRecord | null {
  if (records.length === 0) return null;
  const sorted = [...records].sort((a, b) => {
    const pDiff =
      licenseService.getStatusSortPriority(a.effectiveStatus) -
      licenseService.getStatusSortPriority(b.effectiveStatus);
    if (pDiff !== 0) return pDiff;
    return Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || '');
  });
  return sorted[0];
}

export const AppLicenseProvider: React.FC<{
  currentUser: UserAccount | null;
  role: UserRole;
  children: React.ReactNode;
}> = ({ currentUser, role, children }) => {
  const [allMyLicenses, setAllMyLicenses] = useState<AppLicenseRecord[]>([]);
  const [dbConfigured, setDbConfigured] = useState<boolean>(true);
  const [setupCode, setSetupCode] = useState<string | null>(null);
  const [missingVars, setMissingVars] = useState<string[]>([]);
  const [serverNowUtc, setServerNowUtc] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(
    () => auth.currentUser?.uid || null
  );
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUid(fbUser?.uid || null);
    });
    return () => unsub();
  }, []);

  const refreshMyLicenses = useCallback(async () => {
    if (!auth.currentUser) {
      const health = await licenseService.checkHealth();
      if (!isMountedRef.current) return;
      setDbConfigured(health.dbConfigured);
      setSetupCode(health.code);
      setMissingVars(health.missingVars);
      setAllMyLicenses([]);
      setLastError(null);
      return;
    }

    setIsLoading(true);
    try {
      const res = await licenseService.getMyLicenses();
      if (!isMountedRef.current) return;
      setDbConfigured(res.dbConfigured);
      setSetupCode(res.code ?? null);
      if (res.missingVars) setMissingVars(res.missingVars);
      if (res.serverNowUtc) setServerNowUtc(res.serverNowUtc);

      if (res.success) {
        setAllMyLicenses(res.licenses);
        setLastError(null);
      } else {
        setAllMyLicenses([]);
        setLastError(res.message || null);
      }
    } finally {
      if (isMountedRef.current) setIsLoading(false);
    }
  }, []);

  // Load whenever auth user/role changes
  useEffect(() => {
    refreshMyLicenses();
  }, [refreshMyLicenses, firebaseUid, currentUser?.id, role]);

  // Live sync across browsers/devices + midnight rollover via focus/visibility/realtime
  useEffect(() => {
    const unsubSupabase = licenseService.subscribeRealtimeSignals(() => {
      refreshMyLicenses();
    });
    const unsubSse = storageService.subscribeRealtime((ev) => {
      if (ev?.type === 'licenses_updated') {
        refreshMyLicenses();
      }
    });

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshMyLicenses();
      }
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    // Periodic server-time check every 3 minutes when signed in as teacher
    const intervalId =
      role === 'teacher' && firebaseUid
        ? window.setInterval(() => {
            refreshMyLicenses();
          }, 180_000)
        : undefined;

    return () => {
      unsubSupabase();
      unsubSse();
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [refreshMyLicenses, role, firebaseUid]);

  const licensesByAppId = useMemo(() => {
    const grouped: Record<string, AppLicenseRecord[]> = {};
    for (const lic of allMyLicenses) {
      if (!grouped[lic.appId]) grouped[lic.appId] = [];
      grouped[lic.appId].push(lic);
    }
    const map: Record<string, AppLicenseRecord> = {};
    for (const [appId, records] of Object.entries(grouped)) {
      const best = pickBestLicenseForApp(records);
      if (best) map[appId] = best;
    }
    return map;
  }, [allMyLicenses]);

  const verifyAppAccess = useCallback(async (item: ContentItem): Promise<LicenseCheckResult> => {
    if (!isProtectedUtilityZone(item)) {
      return {
        success: true,
        dbConfigured: true,
        allowed: true,
        reason: 'NOT_PROTECTED_ZONE',
        remainingDays: 0,
      };
    }

    const result = await licenseService.checkAppAccess(item.id);
    if (isMountedRef.current) {
      setDbConfigured(result.dbConfigured);
      if (result.code !== undefined) setSetupCode(result.code ?? null);
      if (result.serverNowUtc) setServerNowUtc(result.serverNowUtc);
      if (result.license) {
        setAllMyLicenses((prev) => {
          const filtered = prev.filter((l) => l.id !== result.license!.id);
          return [result.license!, ...filtered];
        });
      }
    }
    return result;
  }, []);

  const activateAppCode = useCallback(
    async (item: ContentItem, code: string) => {
      const res = await licenseService.activateCode(code, item.id, item.title);
      if (isMountedRef.current) {
        setDbConfigured(res.dbConfigured);
        if (res.code !== undefined) setSetupCode(res.code ?? null);
        if (res.serverNowUtc) setServerNowUtc(res.serverNowUtc);
      }
      if (res.success) {
        await refreshMyLicenses();
      }
      return res;
    },
    [refreshMyLicenses]
  );

  const getCachedLicenseForApp = useCallback(
    (appId: string): AppLicenseRecord | null => {
      return licensesByAppId[appId] || null;
    },
    [licensesByAppId]
  );

  const value: AppLicenseContextValue = useMemo(
    () => ({
      licensesByAppId,
      allMyLicenses,
      dbConfigured,
      setupCode,
      missingVars,
      serverNowUtc,
      isLoading,
      lastError,
      refreshMyLicenses,
      verifyAppAccess,
      activateAppCode,
      getCachedLicenseForApp,
    }),
    [
      licensesByAppId,
      allMyLicenses,
      dbConfigured,
      setupCode,
      missingVars,
      serverNowUtc,
      isLoading,
      lastError,
      refreshMyLicenses,
      verifyAppAccess,
      activateAppCode,
      getCachedLicenseForApp,
    ]
  );

  return <AppLicenseContext.Provider value={value}>{children}</AppLicenseContext.Provider>;
};

export function useAppLicense(): AppLicenseContextValue {
  const ctx = useContext(AppLicenseContext);
  if (!ctx) {
    throw new Error('useAppLicense must be used inside <AppLicenseProvider>');
  }
  return ctx;
}
