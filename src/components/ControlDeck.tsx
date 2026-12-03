import React from 'react';
import {
  Home,
  GraduationCap,
  ShieldCheck,
  Maximize,
  Minimize,
  Edit3,
  Trash2,
  LogIn,
  Image as ImageIcon,
  Coins,
  Phone,
  Menu,
  BookOpen,
  Cloud,
  CloudOff,
} from 'lucide-react';
import { UserRole, ContentItem, UserAccount, MIN_CREDIT_COST } from '../types';
import { authService } from '../services/auth';

interface ControlDeckProps {
  role: UserRole;
  currentUser: UserAccount | null;
  isAboutPage?: boolean;
  isCloudConnected?: boolean;
  pendingSyncCount?: number;
  isSyncingCloud?: boolean;
  onConnectCloud?: () => void;
  onSyncPendingNow?: () => void;
  onOpenAbout?: () => void;
  onOpenMobileMenu?: () => void;
  onOpenAuth: () => void;
  onOpenAdminPanel: () => void;
  onOpenAdminPanelTab?: (tab: 'teachers' | 'licenses' | 'pricing' | 'branding') => void;
  onOpenContactAdmin: () => void;
  onLogout: () => void;
  selectedItem: ContentItem | null;
  onEditSelected: () => void;
  onDeleteSelected: () => void;
  onResetView: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const ControlDeck: React.FC<ControlDeckProps> = ({
  role,
  currentUser,
  isAboutPage = false,
  isCloudConnected = false,
  pendingSyncCount = 0,
  isSyncingCloud = false,
  onConnectCloud,
  onSyncPendingNow,
  onOpenAbout,
  onOpenMobileMenu,
  onOpenAuth,
  onOpenAdminPanel,
  onOpenAdminPanelTab,
  onOpenContactAdmin,
  onLogout,
  selectedItem,
  onEditSelected,
  onDeleteSelected,
  onResetView,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const canManage = role === 'admin';
  const totalCredits = authService.getTotalCredits(currentUser);
  const isLowCredits = role === 'teacher' && totalCredits < MIN_CREDIT_COST;

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        {/* Left Side: Mobile Menu Toggle + Giới thiệu + Current Role Indicator & Credits */}
        <div className="flex items-center flex-wrap gap-2">
          {onOpenMobileMenu && (
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="md:hidden p-1.5 text-slate-700 hover:text-sky-700 bg-slate-100 hover:bg-sky-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
              title="Mở thanh điều hướng"
              aria-label="Mở thanh điều hướng"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
          {onOpenAbout && (
            <button
              type="button"
              onClick={onOpenAbout}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                isAboutPage
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
              }`}
              title="Xem trang Giới thiệu"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Giới thiệu</span>
            </button>
          )}
          {role === 'admin' ? (
            <div className="flex items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-xl border border-slate-700 shadow-xs flex-wrap">
              <ShieldCheck className="w-4 h-4 text-sky-400" />
              <span className="text-xs font-bold">Quản trị viên</span>
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="ml-1 px-2.5 py-0.5 bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-bold rounded-md transition-colors cursor-pointer"
              >
                Quản lý Tài khoản
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenAdminPanelTab ? onOpenAdminPanelTab('licenses') : onOpenAdminPanel()
                }
                className="px-2.5 py-0.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold rounded-md transition-colors cursor-pointer"
                title="Quản lý mã kích hoạt và gia hạn Ứng dụng Tiện ích"
              >
                Mã kích hoạt
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenAdminPanelTab ? onOpenAdminPanelTab('branding') : onOpenAdminPanel()
                }
                className="px-2.5 py-0.5 bg-slate-800 hover:bg-slate-700 text-sky-200 text-[11px] font-semibold rounded-md border border-slate-700 transition-colors cursor-pointer flex items-center gap-1"
                title="Thay đổi hình đại diện Kho ứng dụng, Học liệu số và Thí nghiệm"
              >
                <ImageIcon className="w-3 h-3 text-sky-400" />
                <span>Đổi hình đại diện</span>
              </button>
              {isCloudConnected ? (
                pendingSyncCount > 0 && onSyncPendingNow ? (
                  <button
                    type="button"
                    onClick={onSyncPendingNow}
                    disabled={isSyncingCloud}
                    className="px-2.5 py-0.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold rounded-md transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-60"
                    title="Đồng bộ các thay đổi đang chờ lên Cloud Firestore"
                  >
                    <Cloud className="w-3 h-3" />
                    <span>{isSyncingCloud ? 'Đang đồng bộ...' : `Đồng bộ Đám mây (${pendingSyncCount})`}</span>
                  </button>
                ) : (
                  <span
                    className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold rounded-md flex items-center gap-1"
                    title="Dữ liệu đang được lưu vĩnh viễn trên Cloud Firestore cho mọi máy tính & trình duyệt"
                  >
                    <Cloud className="w-3 h-3" />
                    <span>Cloud Vĩnh viễn</span>
                  </span>
                )
              ) : (
                onConnectCloud && (
                  <button
                    type="button"
                    onClick={onConnectCloud}
                    disabled={isSyncingCloud}
                    className="px-2.5 py-0.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold rounded-md transition-colors cursor-pointer flex items-center gap-1 disabled:opacity-60"
                    title="Kết nối tài khoản Google Quản trị để lưu vĩnh viễn lên Đám mây trên mọi thiết bị"
                  >
                    <CloudOff className="w-3 h-3" />
                    <span>{isSyncingCloud ? 'Đang kết nối...' : 'Kết nối Đám mây'}</span>
                  </button>
                )
              )}
            </div>
          ) : role === 'teacher' ? (
            <div className="flex items-center flex-wrap gap-2">
              <div className="flex items-center gap-2 bg-sky-50 text-sky-900 px-3 py-1.5 rounded-xl border border-sky-200 shadow-xs">
                {currentUser?.photoURL ? (
                  <img
                    src={currentUser.photoURL}
                    alt=""
                    className="w-5 h-5 rounded-full object-cover border border-sky-300"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <GraduationCap className="w-4 h-4 text-sky-600" />
                )}
                <span className="text-xs font-bold truncate max-w-[140px]">
                  {currentUser?.fullName}
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  className="ml-1 text-[11px] text-rose-600 hover:underline cursor-pointer"
                >
                  Đăng xuất
                </button>
              </div>

              {/* AI Credit & Contact Admin Button */}
              <button
                type="button"
                onClick={onOpenContactAdmin}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                  isLowCredits
                    ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                    : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                }`}
                title="Liên hệ Quản trị viên khi hết tín dụng AI"
              >
                <Coins
                  className={`w-4 h-4 ${isLowCredits ? 'text-rose-600' : 'text-amber-600'}`}
                />
                <span className="tabular-nums">{totalCredits} tín dụng AI</span>
                <span
                  className={`ml-1 inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md ${
                    isLowCredits ? 'bg-rose-600 text-white' : 'bg-sky-600 text-white'
                  }`}
                >
                  <Phone className="w-2.5 h-2.5" />
                  <span>Liên hệ Quản trị viên</span>
                </span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Đăng nhập</span>
            </button>
          )}
        </div>

        {/* Center: Selected Item Context Controls */}
        {selectedItem && canManage && (
          <div className="flex items-center gap-2 bg-sky-50 px-3 py-1.5 rounded-xl border border-sky-200">
            <span className="text-xs text-sky-900 font-semibold truncate max-w-[150px]">
              Đang chọn: {selectedItem.title}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onEditSelected}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-sky-700 bg-white hover:bg-sky-100 rounded-lg border border-sky-200 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Sửa</span>
              </button>
              <button
                type="button"
                onClick={onDeleteSelected}
                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-600 bg-white hover:bg-rose-50 rounded-lg border border-rose-200 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Xóa</span>
              </button>
            </div>
          </div>
        )}

        {/* Right Side: Primary Utilities */}
        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={onResetView}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition-colors cursor-pointer"
            title="Về Trang chủ / Đầu trang"
          >
            <Home className="w-3.5 h-3.5 text-sky-600" />
            <span>Trang chủ</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors cursor-pointer"
            title="Toàn màn hình"
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Toàn màn hình</span>
          </button>
        </div>
      </div>
    </div>
  );
};
