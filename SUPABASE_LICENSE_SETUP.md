# Hướng dẫn Kết nối Supabase PostgreSQL & Triển khai trên Vercel

Hệ thống **Mã kích hoạt, Thời hạn sử dụng 12 tháng theo lịch và Gia hạn** cho khu vực **“Ứng dụng Tiện ích”** lưu trữ toàn bộ dữ liệu trên cơ sở dữ liệu máy chủ **Supabase PostgreSQL** (tuyệt đối không lưu cục bộ vào `localStorage`, `sessionStorage` hay cookie và không giả lập khi chưa kết nối).

---

## 1. Tạo dự án Supabase và chạy Migration SQL

1. Truy cập [https://supabase.com](https://supabase.com) và tạo một Project mới (chọn Region gần Việt Nam như `Singapore - ap-southeast-1`).
2. Vào **SQL Editor → New Query** trong Supabase Dashboard.
3. Mở file `supabase/migrations/001_license_system.sql` trong dự án này, sao chép toàn bộ nội dung và bấm **Run** để khởi tạo:
   - Các bảng: `protected_utility_apps`, `app_licenses`, `license_activations`, `license_audit_logs`, `license_sync_signals`.
   - Các hàm máy chủ nguyên tử (`SECURITY DEFINER`):
     - `calc_vn_remaining_days` (tính số ngày còn lại theo múi giờ `Asia/Ho_Chi_Minh`).
     - `get_license_server_now` (lấy thời gian chuẩn từ máy chủ PostgreSQL).
     - `activate_license_code` (kiểm tra mã, khóa hàng `FOR UPDATE`, tính hạn 12 tháng theo lịch và gắn tài khoản giáo viên).
     - `extend_license_days` (chức năng **CỘNG THÊM NGÀY**, chống bấm đúp nhờ `idempotency_key`, tự động mở khóa khi mã đã hết hạn).
   - Chính sách **Row Level Security (RLS)** chặt chẽ: dữ liệu bản quyền chỉ được truy cập qua `service_role` từ Backend API (`/api/licenses/*`).

---

## 2. Lấy các khóa kết nối (API Keys) từ Supabase

Trong Supabase Dashboard, vào **Project Settings → API** và sao chép:
- **Project URL** (`SUPABASE_URL` và `VITE_SUPABASE_URL`)
- **anon / public key** (`VITE_SUPABASE_ANON_KEY`)
- **service_role key (bí mật)** (`SUPABASE_SERVICE_ROLE_KEY`) — **TUYỆT ĐỐI KHÔNG** gán vào biến `VITE_*` hoặc để lộ ở frontend.

---

## 3. Cấu hình Biến Môi Trường trên Vercel

Vào **Vercel Dashboard → Project → Settings → Environment Variables**, thêm đầy đủ 4 biến cho các môi trường `Production`, `Preview`, `Development`:

| Tên biến | Bắt buộc | Phía sử dụng | Mô tả |
|---|---:|---|---|
| `SUPABASE_URL` | Có | Server / Vercel API | URL dự án Supabase (`https://xxxx.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Có | Server / Vercel API | Khóa bí mật `service_role` để API xác thực & ghi DB |
| `VITE_SUPABASE_URL` | Khuyến nghị | Client (Realtime) | Cùng URL dự án Supabase |
| `VITE_SUPABASE_ANON_KEY` | Khuyến nghị | Client (Realtime) | Khóa `anon` công khai để nhận tín hiệu cập nhật tức thời |

Sau khi lưu biến môi trường trên Vercel, bấm **Redeploy** để cập nhật phiên bản mới.

---

## 4. Quyền Quản trị viên & Đồng bộ API

- API quản trị (`/api/licenses/admin/*`) xác thực token Firebase Auth phía máy chủ (`accounts:lookup`) và chỉ chấp nhận tài khoản Google Quản trị đã xác minh (`vanloiphuhiep.09@gmail.com`).
- Khi mở **Bảng Điều Khiển Quản Trị Viên → Quản lý mã kích hoạt**, nếu chưa kết nối phiên Google Quản trị, hãy bấm nút **“Kết nối Google Quản trị”**.
- Mọi ứng dụng thuộc khu vực **Ứng dụng Tiện ích** (`zone === 'management'`) đều tự động được bảo vệ bởi hệ thống mã kích hoạt. Khi thêm ứng dụng mới vào **Ứng dụng Tiện ích**, ứng dụng đó tự động xuất hiện trong danh sách tạo mã mà không cần sửa code.

---

## 5. Kiểm tra nhanh sau khi triển khai

1. Mở `/api/licenses/health`: phải trả về `{"success":true,"dbConfigured":true,"missingVars":[]}`.
2. Thử mở ứng dụng trong **Ứng dụng Tiện ích** bằng tài khoản giáo viên chưa kích hoạt: hệ thống yêu cầu nhập mã kích hoạt trước khi mở hoặc trừ tín dụng.
3. Tạo mã ở tab **Quản lý mã kích hoạt** (mặc định 12 tháng), kích hoạt trên tài khoản giáo viên:
   - Ví dụ kích hoạt ngày `01/12/2026` → hạn đến `01/12/2027` (`365 ngày` còn lại).
   - Dùng mã của ứng dụng A cho ứng dụng B → máy chủ từ chối.
   - Dùng mã đã kích hoạt sang tài khoản giáo viên khác → máy chủ từ chối.
4. Thử chức năng **Cộng thêm ngày** từ Quản trị viên:
   - Mã đang còn hạn: cộng nối tiếp vào ngày hết hạn hiện tại.
   - Mã đã hết hạn: cộng từ ngày hiện tại theo giờ Việt Nam (`Asia/Ho_Chi_Minh`) và tự động mở khóa.

---

## 6. Sao lưu & Khôi phục dữ liệu

- Quản trị viên có thể nhấn nút **Xuất CSV** ngay trong tab **Quản lý mã kích hoạt** để tải bản sao lưu danh sách mã bất cứ lúc nào.
- Supabase tự động sao lưu cơ sở dữ liệu theo gói dự án; có thể xuất thêm bằng `pg_dump` đối với các bảng `protected_utility_apps`, `app_licenses`, `license_activations`, `license_audit_logs`.

---

## 7. Khắc phục lỗi `42501: permission denied for table`

Nếu bạn gặp thông báo lỗi `42501` (`permission denied for table app_licenses` / `license_audit_logs` / `protected_utility_apps`) dù đã cấu hình `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` và đã chạy migration trước đó, hãy vào **Supabase Dashboard → SQL Editor → New Query** và chạy đoạn lệnh sau (đã được bổ sung sẵn vào cuối file `supabase/migrations/001_license_system.sql`):

```sql
GRANT USAGE ON SCHEMA public TO service_role, anon, authenticated;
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
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
```
