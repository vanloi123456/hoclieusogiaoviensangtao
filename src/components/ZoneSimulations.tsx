import React, { useRef, useState } from 'react';
import {
  FlaskConical,
  Play,
  Trash2,
  Edit3,
  Camera,
  RotateCcw,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  ContentItem,
  UserRole,
  UserAccount,
} from '../types';
import { processImageFile } from '../utils/image';
import { isItemLatestNew } from '../utils/latestContent';
import { NewContentBadge } from './NewContentBadge';

interface ZoneSimulationsProps {
  items: ContentItem[];
  role: UserRole;
  currentUser?: UserAccount | null;
  latestNewContentId?: string | null;
  latestNewContentIds?: ReadonlySet<string> | string[] | string | null;
  avatarUrl?: string;
  onUploadAvatar?: (dataUrl: string) => void;
  onRemoveAvatar?: () => void;
  onSelectZone?: () => void;
  onAddSimulation?: () => void;
  onEditItem: (item: ContentItem) => void;
  onDeleteItem: (item: ContentItem) => void;
  onViewSimulation: (item: ContentItem) => void;
  onLaunchSimulation: (item: ContentItem) => void;
}

export const ZoneSimulations: React.FC<ZoneSimulationsProps> = ({
  items,
  role,
  latestNewContentId,
  latestNewContentIds,
  avatarUrl,
  onUploadAvatar,
  onRemoveAvatar,
  onSelectZone,
  onAddSimulation,
  onEditItem,
  onDeleteItem,
  onLaunchSimulation,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const canManage = role === 'admin';
  const isAdmin = role === 'admin';

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onUploadAvatar) return;
    setUploadError(null);
    try {
      const dataUrl = await processImageFile(file, 600);
      onUploadAvatar(dataUrl);
    } catch (err: any) {
      setUploadError(err.message || 'Lỗi khi xử lý hình ảnh');
    }
    e.target.value = '';
  };

  return (
    <section id="thi-nghiem-mo-phong" className="scroll-mt-36 space-y-4">
      {/* Hidden file input for Admin */}
      {isAdmin && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
        />
      )}

      {/* Zone Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-teal-200/70">
        <div className="flex items-center gap-3">
          <div
            className={`relative ${isAdmin ? 'cursor-pointer group' : ''}`}
            onClick={() => isAdmin && fileInputRef.current?.click()}
            title={isAdmin ? 'Quản trị viên nhấn để thêm / thay đổi hình đại diện' : undefined}
          >
            {avatarUrl ? (
              <div className="w-13 h-13 rounded-2xl overflow-hidden border-2 border-teal-400 shadow-md bg-slate-100 relative">
                <img src={avatarUrl} alt="Thí Nghiệm Mô Phỏng" className="w-full h-full object-cover" />
                {isAdmin && (
                  <div className="absolute inset-0 bg-teal-950/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                    <Camera className="w-4 h-4" />
                  </div>
                )}
              </div>
            ) : (
              <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-md shadow-teal-500/20">
                <FlaskConical className="w-6 h-6" />
              </div>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="absolute -bottom-1 -right-1 p-1 bg-teal-600 hover:bg-teal-700 text-white rounded-full shadow-xs cursor-pointer"
                title="Đổi hình đại diện Thí Nghiệm Mô Phỏng"
              >
                <Camera className="w-3 h-3" />
              </button>
            )}
          </div>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={onSelectZone}
                className="text-xl font-bold text-slate-900 hover:text-teal-700 font-display transition-colors cursor-pointer text-left"
              >
                Thí Nghiệm Mô Phỏng
              </button>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                {items.length} thí nghiệm
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Thí nghiệm mô phỏng trực quan sinh động dành cho giáo viên &amp; học sinh
            </p>

            {/* Admin dedicated quick add & avatar action toolbar */}
            {isAdmin && (
              <div className="flex items-center gap-2 flex-wrap mt-2">
                {onAddSimulation && (
                  <button
                    type="button"
                    onClick={onAddSimulation}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                    title="Thêm thí nghiệm mô phỏng mới bằng mã nhúng HTML hoặc link Gemini, AI Studio, Vercel"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm thí nghiệm</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-bold border border-teal-200 shadow-2xs transition-colors cursor-pointer"
                  title="Tải lên hoặc thay đổi hình đại diện Thí Nghiệm Mô Phỏng"
                >
                  <Camera className="w-3.5 h-3.5 text-teal-600" />
                  <span>{avatarUrl ? 'Thay đổi hình đại diện' : 'Thêm hình đại diện'}</span>
                </button>
                {avatarUrl && onRemoveAvatar && (
                  <button
                    type="button"
                    onClick={onRemoveAvatar}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold border border-rose-200 transition-colors cursor-pointer"
                    title="Xóa hình đại diện và khôi phục biểu tượng mặc định"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Xóa hình</span>
                  </button>
                )}
              </div>
            )}
            {uploadError && (
              <p className="text-xs text-rose-600 mt-1 font-medium">{uploadError}</p>
            )}
          </div>
        </div>
      </div>

      {/* Content Grid or Empty State */}
      {items.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-teal-200 bg-white/80 backdrop-blur-md p-10 text-center flex flex-col items-center justify-center transition-all hover:bg-white/90 shadow-xs">
          <div className="w-16 h-16 rounded-3xl bg-white shadow-xs border border-teal-100 text-teal-500 flex items-center justify-center mb-3">
            <FlaskConical className="w-8 h-8 stroke-[1.5]" />
          </div>
          <h3 className="text-base font-semibold text-slate-800 mb-1">
            Khu vực thí nghiệm mô phỏng đang trống
          </h3>
          <p className="text-xs text-slate-600 max-w-md mb-4 leading-relaxed">
            {onAddSimulation
              ? 'Chưa có thí nghiệm mô phỏng nào được tải lên. Quản trị viên có thể thêm thí nghiệm mới bằng mã nhúng HTML hoặc đường dẫn Google Gemini, Google AI Studio, Vercel.'
              : 'Chưa có thí nghiệm mô phỏng nào được tải lên. Chức năng thêm mới thí nghiệm hiện đang tạm tắt.'}
          </p>
          {isAdmin && onAddSimulation && (
            <button
              type="button"
              onClick={onAddSimulation}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Thêm thí nghiệm ngay</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => {
            const showNewBadge = isItemLatestNew(
              item.id,
              latestNewContentIds ?? latestNewContentId
            );
            return (
            <div
              key={item.id}
              className="relative group bg-white/95 backdrop-blur-sm rounded-2xl border border-teal-100/90 hover:border-teal-300 shadow-sm hover:shadow-xl hover:-translate-y-0.5 transition-all overflow-hidden flex flex-col"
            >
              {/* Hình nền trang trí thẻ Thí nghiệm mô phỏng (không hiển thị màn hình chính) */}
              <div
                onClick={() => onLaunchSimulation(item)}
                className="relative h-36 bg-gradient-to-br from-teal-600 via-emerald-600 to-cyan-500 overflow-hidden cursor-pointer flex items-center justify-center p-4"
              >
                {showNewBadge && <NewContentBadge variant="inset" />}
                {/* Họa tiết nền trang trí */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 opacity-20"
                  style={{
                    backgroundImage:
                      'radial-gradient(circle at 20% 25%, #ffffff 2px, transparent 2px), radial-gradient(circle at 80% 75%, #ffffff 2px, transparent 2px)',
                    backgroundSize: '28px 28px',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="absolute -right-8 -top-8 w-32 h-32 rounded-full bg-white/15 blur-xl"
                />
                <div
                  aria-hidden="true"
                  className="absolute -left-8 -bottom-8 w-28 h-28 rounded-full bg-amber-300/20 blur-xl"
                />

                {avatarUrl && (
                  <img
                    src={avatarUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover opacity-30 mix-blend-overlay group-hover:scale-105 transition-transform duration-500"
                  />
                )}

                {/* Biểu tượng Thí nghiệm mô phỏng */}
                <div className="relative z-10 flex flex-col items-center gap-2 text-white">
                  <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md border border-white/30 shadow-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                    <FlaskConical className="w-7 h-7 text-white" />
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold tracking-wide uppercase px-2.5 py-0.5 rounded-full bg-slate-950/25 border border-white/25 text-white/95">
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    <span>Thí nghiệm mô phỏng</span>
                  </span>
                </div>
              </div>

              {/* Tên & Nút Bắt đầu */}
              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <h3
                    onClick={() => onLaunchSimulation(item)}
                    className="text-[15px] font-bold text-slate-900 hover:text-teal-600 cursor-pointer font-display leading-snug"
                    title={item.title}
                  >
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="text-xs font-semibold text-teal-700 leading-snug">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLaunchSimulation(item)}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 active:scale-98 text-white font-bold text-xs shadow-sm shadow-teal-600/20 transition-all cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Bắt đầu</span>
                  </button>

                  {canManage && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditItem(item)}
                        className="p-2 text-slate-500 hover:text-teal-600 hover:bg-teal-50 rounded-xl transition-colors cursor-pointer"
                        title="Sửa mã nhúng thí nghiệm"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item)}
                        className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                        title="Xóa thí nghiệm này"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
