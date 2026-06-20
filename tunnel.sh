#!/bin/bash
# Auto-restarting serveo tunnel
while true; do
  echo "[tunnel] Starting serveo..."
  ssh -o ServerAliveInterval=15 \
      -o ServerAliveCountMax=3 \
      -o StrictHostKeyChecking=no \
      -o ExitOnForwardFailure=yes \
      -R 80:localhost:3000 serveo.net 2>&1
  echo "[tunnel] Serveo died. Restarting in 3 seconds..."
  sleep 3
done
