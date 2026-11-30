import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Gamepad2,
  CloudCheck,
  ChevronRight,
  Home,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { ContentItem, UserRole } from '../types';
import { classifyAppSource, generateSandboxHtml, parseYouTubeUrl } from '../utils/embed';

interface GamePlayerModalProps {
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

export const GamePlayerModal: React.FC<GamePlayerModalProps> = ({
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
  const bridgeAudioRef = useRef<HTMLAudioElement | null>(null);
  const bridgeAudioCtxRef = useRef<AudioContext | null>(null);
  const bridgeAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const bridgePlayGenRef = useRef<number>(0);

  initialDataRef.current = initialAppData || {};

  const stopBridgeAudio = () => {
    bridgePlayGenRef.current += 1;
    if (bridgeAudioSourceRef.current) {
      try {
        bridgeAudioSourceRef.current.stop(0);
      } catch {}
      bridgeAudioSourceRef.current = null;
    }
    if (bridgeAudioRef.current) {
      try {
        bridgeAudioRef.current.pause();
        bridgeAudioRef.current.currentTime = 0;
      } catch {}
    }
  };

  const unlockBridgeAudio = () => {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        if (!bridgeAudioCtxRef.current || bridgeAudioCtxRef.current.state === 'closed') {
          bridgeAudioCtxRef.current = new Ctx();
        }
        const ctx = bridgeAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {}
  };

  useEffect(() => {
    unlockBridgeAudio();

    const decodeDataUrl = (dataUrl: string): ArrayBuffer | null => {
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return null;
      const b64 = dataUrl.slice(commaIdx + 1);
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes.buffer;
    };

    const replyBridgeResult = (sourceWin: MessageEventSource | null, gen: unknown, ok: boolean) => {
      try {
        const targetWin =
          (sourceWin as Window | null) || iframeRef.current?.contentWindow || null;
        if (targetWin && typeof targetWin.postMessage === 'function') {
          targetWin.postMessage({ type: 'HLS_TTS_PLAY_RESULT', gen, ok }, '*');
        }
      } catch {}
    };

    const handleTtsBridgeMessage = async (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (iframeRef.current?.contentWindow && ev.source !== iframeRef.current.contentWindow) {
        return;
      }

      if (msg.type === 'HLS_STOP_TTS_AUDIO') {
        stopBridgeAudio();
        return;
      }

      if (msg.type === 'HLS_PLAY_TTS_AUDIO' && typeof msg.audioDataUrl === 'string') {
        stopBridgeAudio();
        const myGen = bridgePlayGenRef.current;

        try {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (Ctx) {
            if (!bridgeAudioCtxRef.current || bridgeAudioCtxRef.current.state === 'closed') {
              bridgeAudioCtxRef.current = new Ctx();
            }
            const ctx = bridgeAudioCtxRef.current;
            if (ctx.state !== 'running') {
              await Promise.race([
                ctx.resume().catch(() => {}),
                new Promise((r) => setTimeout(r, 120)),
              ]);
            }
            if (myGen !== bridgePlayGenRef.current) {
              replyBridgeResult(ev.source, msg.gen, true);
              return;
            }
            if (ctx.state === 'running') {
              const ab = decodeDataUrl(msg.audioDataUrl);
              if (ab) {
                const decoded = await ctx.decodeAudioData(ab.slice(0));
                if (myGen !== bridgePlayGenRef.current) {
                  replyBridgeResult(ev.source, msg.gen, true);
                  return;
                }
                const src = ctx.createBufferSource();
                src.buffer = decoded;
                src.connect(ctx.destination);
                bridgeAudioSourceRef.current = src;
                src.onended = () => {
                  if (bridgeAudioSourceRef.current === src) {
                    bridgeAudioSourceRef.current = null;
                  }
                };
                src.start(0);
                replyBridgeResult(ev.source, msg.gen, true);
                return;
              }
            }
          }
        } catch {}

        if (myGen !== bridgePlayGenRef.current) {
          replyBridgeResult(ev.source, msg.gen, true);
          return;
        }

        try {
          if (!bridgeAudioRef.current) {
            const el = new Audio();
            el.preload = 'auto';
            bridgeAudioRef.current = el;
          }
          const el = bridgeAudioRef.current;
          el.muted = false;
          el.volume = 1.0;
          el.src = msg.audioDataUrl;
          await el.play();
          replyBridgeResult(ev.source, msg.gen, true);
          return;
        } catch {}

        replyBridgeResult(ev.source, msg.gen, false);
      }
    };

    window.addEventListener('message', handleTtsBridgeMessage);
    window.addEventListener('pointerdown', unlockBridgeAudio, { capture: true, passive: true });
    window.addEventListener('click', unlockBridgeAudio, { capture: true, passive: true });
    return () => {
      window.removeEventListener('message', handleTtsBridgeMessage);
      window.removeEventListener('pointerdown', unlockBridgeAudio, { capture: true });
      window.removeEventListener('click', unlockBridgeAudio, { capture: true });
      stopBridgeAudio();
    };
  }, []);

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
        stopBridgeAudio();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    selfMutatedRef.current = false;
    stopBridgeAudio();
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

  const youtubeEmbedUrl = useMemo(() => {
    if (sourceInfo.kind !== 'youtube' || !item?.embedCode) return null;
    return parseYouTubeUrl(item.embedCode);
  }, [sourceInfo.kind, item?.embedCode]);

  const directLocalIframeUrl = useMemo(() => {
    if (sourceInfo.kind !== 'iframe' || sourceInfo.iframeBlockedLikely || !sourceInfo.url) {
      return null;
    }
    const trimmed = (item?.embedCode || '').trim();
    const iframeCount = (trimmed.match(/<iframe\b/gi) || []).length;
    if (iframeCount === 1 && /^\/assets\/[a-zA-Z0-9_/?=&.-]+$/i.test(sourceInfo.url)) {
      return sourceInfo.url;
    }
    return null;
  }, [sourceInfo.kind, sourceInfo.iframeBlockedLikely, sourceInfo.url, item?.embedCode]);

  const sandboxContent = useMemo(() => {
    if (!item?.embedCode || sourceInfo.iframeBlockedLikely || youtubeEmbedUrl || directLocalIframeUrl) {
      return '';
    }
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
    directLocalIframeUrl,
  ]);

  if (!item || !item.embedCode) return null;

  const handleCelebrate = () => {
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#38bdf8', '#34d399', '#f472b6', '#fbbf24', '#818cf8'],
    });
  };

  const handleRestart = () => {
    stopBridgeAudio();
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
      {/* Game Stage Topbar */}
      <div className="flex items-center justify-between px-6 py-3.5 bg-slate-900/90 border-b border-sky-950/60 text-white gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center border border-sky-500/30 shrink-0">
            <Gamepad2 className="w-5 h-5" />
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
                Học Liệu Số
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
            <div className="flex flex-col">
              <h2 className="text-base font-bold text-white font-display truncate max-w-xl">
                {item.title}
              </h2>
              {item.description && (
                <p className="text-xs text-sky-300 truncate max-w-xl">
                  {item.description}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Action controls */}
        <div className="flex items-center gap-2.5 shrink-0">

          <button
            type="button"
            onClick={handleCelebrate}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-200 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 rounded-xl transition-all cursor-pointer hover:scale-105 active:scale-95"
            title="Tung hoa chúc mừng học sinh trả lời đúng hoặc hoàn thành"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span className="hidden sm:inline">Khen ngợi học sinh 🎉</span>
          </button>

          {!sourceInfo.iframeBlockedLikely && (
            <button
              type="button"
              onClick={handleRestart}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
              title="Chơi lại từ đầu"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">Chơi lại</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
            title="Bật / Tắt toàn màn hình"
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>

          <div className="w-px h-6 bg-slate-800 mx-1" />

          <button
            type="button"
            onClick={() => {
              stopBridgeAudio();
              onClose();
            }}
            className="p-2 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white transition-colors cursor-pointer"
            title="Thoát trò chơi (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Embedded Safe Game Frame */}
      <div className="flex-1 w-full h-full relative bg-slate-900 overflow-hidden flex items-center justify-center p-2 sm:p-4">
        {sourceInfo.iframeBlockedLikely ? (
          <div className="w-full max-w-xl bg-slate-950/90 border border-indigo-500/30 rounded-3xl p-8 text-center text-white shadow-2xl space-y-5">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 flex items-center justify-center">
              <Gamepad2 className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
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
                Nền tảng {sourceInfo.label} không cho phép nhúng trực tiếp vào khung trình duyệt. Chức năng mở tab mới đã được tắt đối với trò chơi tương tác trong Học Liệu Số.
              </p>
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
        ) : directLocalIframeUrl ? (
          <div className="w-full h-full max-w-7xl bg-black rounded-2xl overflow-hidden shadow-2xl border border-sky-900/40 relative">
            <iframe
              ref={iframeRef}
              key={`${item.id}_direct_${refreshKey}_${teacherId || 'guest'}`}
              src={directLocalIframeUrl}
              onLoad={() => pushLatestDataToIframe(initialDataRef.current)}
              title={item.title}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; camera; clipboard-write; encrypted-media; gyroscope; microphone; picture-in-picture; fullscreen"
              allowFullScreen
              className="w-full h-full border-0 block"
            />
          </div>
        ) : (
          <div className="w-full h-full max-w-7xl bg-black rounded-2xl overflow-hidden shadow-2xl border border-sky-900/40 relative">
            <iframe
              ref={iframeRef}
              key={`${item.id}_${refreshKey}_${teacherId || 'guest'}`}
              srcDoc={sandboxContent}
              onLoad={() => pushLatestDataToIframe(initialDataRef.current)}
              title={item.title}
              referrerPolicy="strict-origin-when-cross-origin"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation allow-downloads allow-modals"
              allow="accelerometer; autoplay; camera; clipboard-write; encrypted-media; gyroscope; microphone; picture-in-picture; fullscreen"
              className="w-full h-full border-0 block"
            />
          </div>
        )}
      </div>
    </div>
  );
};
