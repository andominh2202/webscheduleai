#!/data/data/com.termux/files/usr/bin/bash
cd ~/webscheduleai || exit 1

TRIGGER_FILE=".rebuild-trigger"
SCRIPT_HASH=$(sha256sum "$0" 2>/dev/null | awk '{print $1}')

rebuild_and_restart() {
  echo "[Auto-Update] Đang build và restart webscheduleai..."
  if npm run build && pm2 restart webscheduleai; then
    echo "[Auto-Update] Hoàn tất cập nhật & restart webscheduleai ($(date '+%H:%M:%S %d/%m/%Y'))."
  else
    echo "[Auto-Update] Build hoặc restart thất bại! Kiểm tra log." >&2
  fi
}

while true; do
  # 1. Trigger thủ công / từ agent sau khi sửa trực tiếp code trên server
  if [ -f "$TRIGGER_FILE" ]; then
    rm -f "$TRIGGER_FILE"
    echo "[Auto-Update] Phát hiện yêu cầu rebuild trực tiếp trên server..."
    rebuild_and_restart
  fi

  # 2. Kiểm tra commit mới từ Git remote mỗi 10 giây
  if git fetch origin >/dev/null 2>&1; then
    LOCAL=$(git rev-parse HEAD)
    REMOTE=$(git rev-parse @{u} 2>/dev/null)
    if [ -n "$REMOTE" ] && [ "$LOCAL" != "$REMOTE" ]; then
      if [ -n "$(git status --porcelain)" ]; then
        echo "[Auto-Update] Có commit mới nhưng thư mục đang có chỉnh sửa local chưa commit, bỏ qua git pull."
      else
        echo "[Auto-Update] Phát hiện commit mới ($LOCAL -> $REMOTE), đang pull..."
        if git pull --ff-only; then
          rebuild_and_restart
          NEW_HASH=$(sha256sum "$0" 2>/dev/null | awk '{print $1}')
          if [ -n "$NEW_HASH" ] && [ "$NEW_HASH" != "$SCRIPT_HASH" ]; then
            echo "[Auto-Update] auto-update.sh đã thay đổi, tự nạp lại script mới..."
            exec /data/data/com.termux/files/usr/bin/bash "$0"
          fi
        fi
      fi
    fi
  fi

  sleep 10
done
