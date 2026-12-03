import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Cpu,
  CloudCheck,
  ChevronRight,
  Home,
  ExternalLink,
  Box,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { ContentItem, UserRole } from '../types';
import { classifyAppSource, generateSandboxHtml, parseYouTubeUrl } from '../utils/embed';
import { ZONE_ROUTES } from '../utils/routing';
import { ProtectedAppGate } from './LicenseGuardModals';

interface AppPlayerModalProps {
  item: ContentItem | null;
  teacherId?: string | null;
  userRole?: UserRole;
  initialAppData?: Record<string, string>;
  externalSyncEvent?: { itemId: string; data: Record<string, string>; ts: number } | null;
  onStorageMutation?: (
    itemId: string,
    payload: { op: 'set' | 'remove' | 'clear'; key?: string; value?: string }
  ) => void;
  onNavigateHome?: () => void;
  onNavigateZone?: () => void;
  onClose: () => void;
}

export const AppPlayerModal: React.FC<AppPlayerModalProps> = ({
  item,
  teacherId,
  userRole = 'guest',
  initialAppData,
  externalSyncEvent,
  onStorageMutation,
  onNavigateHome,
  onNavigateZone,
  onClose,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const initialDataRef = useRef<Record<string, string>>({});
  const selfMutatedRef = useRef(false);

  // Capture latest initialAppData whenever item opens, user changes, or Restart is triggered
  initialDataRef.current = initialAppData || {};

  const pushLatestDataToIframe = (data?: Record<string, string>) => {
    if (!item || !teacherId || !data) return;
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'TEACHER_APP_STORAGE_EXTERNAL_SYNC',
        teacherId,
        itemId: item.id,
        data,
      },
      '*'
    );
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    selfMutatedRef.current = false;
  }, [item?.id, teacherId, refreshKey]);

  useEffect(() => {
    if (!item || !teacherId || !onStorageMutation) return;

    const handleMessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || msg.type !== 'TEACHER_APP_STORAGE_MUTATION') return;
      if (msg.itemId !== item.id || msg.teacherId !== teacherId) return;

      selfMutatedRef.current = true;
      setSyncStatus('saving');
      onStorageMutation(item.id, {
        op: msg.op,
        key: msg.key,
        value: msg.value,
      });
      setTimeout(() => setSyncStatus('saved'), 250);
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [item?.id, teacherId, onStorageMutation]);

  useEffect(() => {
    if (!externalSyncEvent || !item || !teacherId) return;
    if (externalSyncEvent.itemId !== item.id) return;
    pushLatestDataToIframe(externalSyncEvent.data);
    setSyncStatus('saved');
  }, [externalSyncEvent, item?.id, teacherId]);

  useEffect(() => {
    if (!item || !teacherId || !initialAppData) return;
    if (selfMutatedRef.current) {
      selfMutatedRef.current = false;
      return;
    }
    pushLatestDataToIframe(initialAppData);
  }, [initialAppData, item?.id, teacherId]);

  const sourceInfo = useMemo(() => classifyAppSource(item?.embedCode), [item?.embedCode]);
  const disableNewTab = useMemo(() => {
    if (!item) return false;
    const titleLower = (item.title || '').trim().toLowerCase();
    const urlLower = (sourceInfo.url || '').toLowerCase();
    return (
      item.id === 'item_lophocaophienban2_3d' ||
      item.id === 'item_ngontay_vercel' ||
      item.id === 'item_nghiengdau_vercel' ||
      item.id === 'item_vongquaygoiten_vercel' ||
      item.id === 'item_trochoilatmanhghep_vercel' ||
      item.id === 'item_vonghoakienthuc_vercel' ||
      item.id === 'item_trochoikeotha_zeta_vercel' ||
      item.id === 'item_vongquaykydieu_psi_vercel' ||
      item.id === 'item_thadieutritue_vercel' ||
      item.id === 'item_taosachlattrangdientu_vercel' ||
      item.id === 'item_trochoicauca_vercel' ||
      item.id === 'item_duavitgoiten_vercel' ||
      item.id === 'item_vongxoaytritue_vercel' ||
      item.id === 'item_vuotchuongngaivattimkhobau_vercel' ||
      (titleLower.includes('lớp học ảo 3d') && titleLower.includes('phiên bản 2')) ||
      titleLower.includes('giơ ngón tay') ||
      titleLower.includes('trả lời bằng ngón tay') ||
      titleLower.includes('nghiêng đầu chọn đáp án') ||
      titleLower.includes('vòng quay gọi tên') ||
      titleLower.includes('trò chơi lật mảnh ghép') ||
      titleLower.includes('vòng hoa kiến thức') ||
      titleLower.includes('vòng quay kiến thức') ||
      titleLower.startsWith('trò chơi kéo thả') ||
      titleLower.includes('vòng quay kì diệu') ||
      titleLower.includes('vòng quay kỳ diệu') ||
      titleLower.includes('thả diều trí tuệ') ||
      titleLower.includes('trò chơi câu cá') ||
      titleLower.includes('tạo sách lật trang') ||
      titleLower.includes('đua vịt gọi tên') ||
      titleLower.includes('vòng xoay trí tuệ') ||
      titleLower.includes('tìm kho báu tri thức') ||
      titleLower.includes('vượt chướng ngại vật') ||
      urlLower.includes('lophocaophienban2.vercel.app') ||
      urlLower.includes('thuthachtraloibangngontay.vercel.app') ||
      urlLower.includes('nghiengdauchondapan.vercel.app') ||
      urlLower.includes('vongquaygoiten-liard.vercel.app') ||
      urlLower.includes('trochoilatmanhghep.vercel.app') ||
      urlLower.includes('vonghoakienthuc.vercel.app') ||
      urlLower.includes('trochoikeotha-zeta.vercel.app') ||
      urlLower.includes('vongquaykydieu-psi.vercel.app') ||
      urlLower.includes('thadieutritue.vercel.app') ||
      urlLower.includes('taosachlattrangdientu.vercel.app') ||
      urlLower.includes('trochoicauca.vercel.app') ||
      urlLower.includes('duavitgoiten-black.vercel.app') ||
      urlLower.includes('vongxoaytritue.vercel.app') ||
      urlLower.includes('vuotchuongngaivattimkhobau.vercel.app')
    );
  }, [item, sourceInfo.url]);

  const youtubeEmbedUrl = useMemo(() => {
    if (sourceInfo.kind !== 'youtube' || !item?.embedCode) return null;
    return parseYouTubeUrl(item.embedCode);
  }, [sourceInfo.kind, item?.embedCode]);

  const sandboxContent = useMemo(() => {
    if (!item?.embedCode || sourceInfo.iframeBlockedLikely || youtubeEmbedUrl) return '';
    return generateSandboxHtml(
      item.embedCode,
      teacherId
        ? {
            teacherId,
            itemId: item.id,
            initialData: initialDataRef.current,
            role: userRole,
          }
        : undefined
    );
  }, [
    item?.id,
    item?.embedCode,
    refreshKey,
    teacherId,
    userRole,
    sourceInfo.iframeBlockedLikely,
    youtubeEmbedUrl,
  ]);

  if (!item || !item.embedCode) return null;

  const handleCelebrate = () => {
    confetti({
      particleCount: 120,
      spread: 80,
      origin: { y: 0.6 },
      colors: ['#0284c7', '#38bdf8', '#34d399', '#f472b6', '#fbbf24'],
    });
  };

  const handleRestart = () => {
    setRefreshKey((k) => k + 1);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/95 backdrop-blur-md animate-in fade-in duration-200"
    >
      {/* App Stage Topbar */}
      <div className="flex items-center justify-between px-6 py-3.5 bg-slate-900/90 border-b border-sky-950/60 text-white gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
              item.zone === 'virtual_spaces'
                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                : 'bg-sky-500/20 text-sky-400 border-sky-500/30'
            }`}
          >
            {item.zone === 'virtual_spaces' ? (
              <Box className="w-5 h-5" />
            ) : (
              <Cpu className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1 text-[11px] text-sky-300/90 font-medium flex-wrap mb-0.5"
            >
              <button
                type="button"
                onClick={onNavigateHome || onClose}
                className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
              >
                <Home className="w-3 h-3" />
                <span>Trang chủ</span>
              </button>
              <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
              <button
                type="button"
                onClick={onNavigateZone || onClose}
                className="hover:text-white transition-colors cursor-pointer"
              >
                {ZONE_ROUTES[item.zone]?.label || 'Kho Ứng Dụng'}
              </button>
              <ChevronRight className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="text-sky-200 font-semibold truncate max-w-[200px]">
                {item.title}
              </span>
              {teacherId && !sourceInfo.iframeBlockedLikely && (
                <span className="ml-1 inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <CloudCheck className="w-3 h-3" />
                  <span>
                    {syncStatus === 'saving'
                      ? 'Đang đồng bộ...'
                      : 'Tự động lưu theo tài khoản'}
                  </span>
                </span>
              )}
            </nav>
            <h2 className="text-base font-bold text-white font-display truncate max-w-lg">
              {item.title}
            </h2>
          </div>
        </div>

        {/* Action controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          {sourceInfo.url && !disableNewTab && (
            <a
              href={sourceInfo.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-200 bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 rounded-xl transition-colors"
              title="Mở liên kết ứng dụng trong tab mới"
            >
              <ExternalLink className="w-4 h-4" />
              <span className="hidden sm:inline">Mở tab mới</span>
            </a>
          )}

          <button
            type="button"
            onClick={handleCelebrate}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 rounded-xl transition-all cursor-pointer hover:scale-105 active:scale-95"
            title="Tung pháo hoa khen ngợi học sinh"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Khen ngợi học sinh 🎉</span>
          </button>

          {!sourceInfo.iframeBlockedLikely && (
            <button
              type="button"
              onClick={handleRestart}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
              title="Khởi động lại ứng dụng"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">Chạy lại</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>

          <div className="w-px h-6 bg-slate-800 mx-1" />

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white transition-colors cursor-pointer"
            title="Đóng ứng dụng (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Embedded Safe Application Canvas or External Link Launcher */}
      <div className="flex-1 w-full h-full relative bg-slate-900 overflow-hidden flex items-center justify-center p-2 sm:p-4">
        <ProtectedAppGate item={item} userRole={userRole} onClose={onClose}>
          {sourceInfo.iframeBlockedLikely && sourceInfo.url ? (
            <div className="w-full max-w-xl bg-slate-950/90 border border-sky-500/30 rounded-3xl p-8 text-center text-white shadow-2xl space-y-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-sky-500/20 border border-sky-400/40 text-sky-300 flex items-center justify-center">
                <ExternalLink className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-sky-500/20 text-sky-300 border border-sky-400/30">
                  {sourceInfo.label}
                </span>
                <h3 className="text-xl font-bold font-display text-white">
                  {item.title}
                </h3>
                {item.description && (
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {item.description}
                  </p>
                )}
                <p className="text-xs text-slate-400 leading-relaxed pt-1">
                  Nền tảng {sourceInfo.label} không cho phép nhúng trực tiếp vào khung trình duyệt bên ngoài vì lý do bảo mật tài khoản Google. Vui lòng nhấn nút bên dưới để mở và trải nghiệm ứng dụng đầy đủ trong tab mới.
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <a
                  href={sourceInfo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-sky-500/25 transition-all"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Mở ứng dụng trên {sourceInfo.label}</span>
                </a>
              </div>
            </div>
          ) : youtubeEmbedUrl ? (
            <div className="w-full h-full max-w-7xl bg-black rounded-2xl overflow-hidden shadow-2xl border border-sky-900/40 relative">
              <iframe
                key={`${item.id}_yt_${refreshKey}`}
                src={youtubeEmbedUrl}
                title={item.title}
                referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                allowFullScreen
                className="w-full h-full border-0 block"
              />
            </div>
          ) : (
            <div className="w-full h-full max-w-7xl bg-white rounded-2xl overflow-hidden shadow-2xl border border-sky-900/40 relative">
              <iframe
                ref={iframeRef}
                key={`${item.id}_${refreshKey}_${teacherId || 'guest'}`}
                srcDoc={sandboxContent}
                onLoad={() => pushLatestDataToIframe(initialDataRef.current)}
                title={item.title}
                referrerPolicy="strict-origin-when-cross-origin"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation allow-autoplay allow-downloads allow-modals"
                allow="accelerometer; autoplay; camera; clipboard-write; encrypted-media; gyroscope; microphone; picture-in-picture; fullscreen"
                className="w-full h-full border-0 block"
              />
            </div>
          )}
        </ProtectedAppGate>
      </div>
    </div>
  );
};
