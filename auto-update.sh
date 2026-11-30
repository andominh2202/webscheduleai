#!/data/data/com.termux/files/usr/bin/bash
cd ~/webscheduleai || exit 1
while true; do
  git fetch origin >/dev/null 2>&1
  LOCAL=$(git rev-parse HEAD)
  REMOTE=$(git rev-parse @{u} 2>/dev/null)
  if [ -n "$REMOTE" ] && [ "$LOCAL" != "$REMOTE" ]; then
    echo "[Auto-Update] Phát hiện code mới, đang cập nhật..."
    git pull && npm run build && pm2 restart webscheduleai
  fi
  sleep 120
done
