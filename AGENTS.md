# Workspace Z:\ (Samsung-Termux) & Project Rules

## 1. Môi trường & Quy trình sửa trực tiếp trên Server
- `Z:\` là thư mục home của server **Samsung-Termux** (mount sang Windows qua `rclone`). Thư mục dự án chính là `Z:\webscheduleai`.
- **Môi trường chạy lệnh:** Terminal trên Windows là shell của Windows (`localhost` không phải Termux). Khi cần chạy lệnh Linux/PostgreSQL/PM2 của Termux, phải chạy qua SSH (`ssh samsung-a7`) hoặc dùng đường dẫn `Z:\webscheduleai` cho thao tác đọc/sửa file.
- **Database trên Termux:** PostgreSQL (`webschedule`) chạy trực tiếp trên Termux. Khi cần kiểm tra/nạp bảng, dùng `psql "${DIRECT_URL%%\?*}"` (cắt `?schema=...`) và `prisma/init.sql` thay cho `prisma db push`.
- **Bắt buộc sau khi sửa code trên `Z:\webscheduleai`:**
  1. **Tạo ngay file `Z:\webscheduleai\.rebuild-trigger`** để `auto-update.sh` trên Termux tự động chạy `npm run build && pm2 restart webscheduleai` trong vòng ≤ 10 giây.
  2. **Không tự ý chạy `npm run build` hoặc `npm install` trên Windows** (tránh tạo artifact `.next` hoặc ghi đè binary Prisma `x86_64` làm xung đột với kiến trúc `ARM64` của Termux).
  3. **Đồng bộ Git:** Sau khi sửa và test xong trên `Z:\webscheduleai`, commit và push lên `origin/main` để giữ repo sạch và đồng bộ với GitHub.

## 2. Token-Saving & Context Rules (TokenScope)
1. **No Full Re-reads:** NEVER re-read a file already read in the current session unless it was modified since the last read.
2. **Targeted Line Reads:** Always locate symbols/lines first using `rg -n` / `grep`, then call `read_file` ONLY with a narrow `StartLine`..`EndLine` range (`< 120` lines). Never read files over 400 lines in full.
3. **Excluded Paths & Heavy Files:** NEVER read, search, or scan:
   - Directories: `node_modules/`, `.next/`, `dist/`, `build/`, `android/`, `ios/`, `mobile-www/`, `.git/`
   - Lock/build files: `package-lock.json`, `tsconfig.tsbuildinfo`, `*.tsbuildinfo`
4. **High-Traffic & Large Files (Avoid Full Reads — Use Line Ranges Only):**
   - `src/app/(app)/schedule/page.tsx`
   - `src/components/schedule/week-view.tsx` (~1,523 lines)
   - `src/components/sessions/session-detail-panel.tsx` (~1,647 lines)
   - `src/components/schedule/schedule-import-dialog.tsx` (~1,278 lines)
   - `src/components/courses/course-form-dialog.tsx` (~1,265 lines)
   - `src/app/(app)/dashboard/page.tsx` (~1,148 lines)
   - `src/app/(app)/settings/page.tsx` (~1,176 lines)
   - `src/app/(app)/gpa/page.tsx` (~955 lines)
   - `src/app/(app)/exams/page.tsx`
   - `src/components/layout/topbar.tsx`
   - `src/components/layout/sidebar.tsx`
   - `src/lib/api-helpers.ts`
   - `src/app/globals.css`
5. **Minimal Diffs:** Use surgical `edit_file` patches instead of rewriting whole files.

## 3. Quy ước UI & Kỹ thuật dự án
- **UI responsive (`1920×1080` @ `100%` & `150%`):** Bảng TKB mặc định tự căn vừa khung nhìn (`height="100%"` + `expandRows`), chỉ mở rộng khung giờ tối khi tuần có lịch ca tối. Không gộp nhãn ngắn quan trọng (như `Ca 1`–`Ca 5`) chung vào thẻ `truncate` cạnh chuỗi dài trong cột hẹp; luôn tách thành badge `shrink-0` + `flex-wrap`.
- **Quy ước kỹ thuật:** Giữ chuẩn xuống dòng `LF` cho `auto-update.sh` (`*.sh text eol=lf`); ca tối là **Ca 5 (`18:15–21:00`, tiết 13–16)**; tên đăng nhập chỉ gồm chữ cái hoa/thường và số (`[a-zA-Z0-9]{3,30}`).
