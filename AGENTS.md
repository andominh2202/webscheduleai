# WebScheduleAI — Server & Auto-Restart Workflow

- Ổ `Z:\` là thư mục home của server **Samsung-Termux** (`Z:\webscheduleai` chạy Next.js qua PM2 `webscheduleai`, `auto-update.sh`, Adminer cổng `5555`, PostgreSQL local cổng `5432` trên chính máy Termux).
- **Sửa code trực tiếp trên server (`Z:\webscheduleai`):** sau khi hoàn tất chỉnh sửa, **luôn tạo/cập nhật file `Z:\webscheduleai\.rebuild-trigger`** (đã có trong `.gitignore`) để `auto-update.sh` (poll mỗi 10 giây) tự động xóa trigger rồi chạy `npm run build && pm2 restart webscheduleai`.
- **Sửa code trên bản local Windows (`c:\Users\AnNe\Documents\GitHub\webscheduleai`):** sau khi chạy typecheck/test và `git push origin main`, `auto-update.sh` trên Termux sẽ tự `git pull --ff-only && npm run build && pm2 restart webscheduleai` trong ≤ 10 giây (tự `exec` nạp lại nếu chính `auto-update.sh` thay đổi; bỏ qua `git pull` nếu server đang có file sửa local chưa commit).
- **Database trên Termux:** `npx prisma db push` không chạy được schema engine trên Android/Termux; dùng `psql "${DIRECT_URL%%\?*}" -f prisma/init.sql` (cắt `?schema=...` khỏi URI trước khi truyền cho `psql`).
- **Quy ước UI responsive (1920×1080 @ 100% & 150%):**
  - Bảng TKB mặc định tự căn vừa khung nhìn (`height="100%"` + `expandRows`), chỉ mở rộng khung giờ tối khi tuần có lịch ca tối.
  - Không gộp nhãn ngắn quan trọng (như `Ca 1`–`Ca 5`) chung vào thẻ `truncate` cạnh chuỗi dài trong cột hẹp; luôn tách thành badge `shrink-0` + `flex-wrap` để không bị cắt thành `...`.
- **Quy ước kỹ thuật:** giữ chuẩn xuống dòng `LF` cho `auto-update.sh` (`*.sh text eol=lf`); ca tối là **Ca 5 (`18:15–21:00`, tiết 13–16)**; tên đăng nhập chỉ gồm chữ cái hoa/thường và số (`[a-zA-Z0-9]{3,30}`).
