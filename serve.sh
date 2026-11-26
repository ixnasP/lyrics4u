#!/bin/sh
# 歌词卡片服务启停脚本
#
#   ./serve.sh start     后台启动（关掉终端也会继续跑）
#   ./serve.sh stop      停止
#   ./serve.sh restart   重启
#   ./serve.sh status    看是否在运行
#
# 默认 8080 端口。换端口：PORT=8081 ./serve.sh start
set -u

cd "$(dirname "$0")" || exit 1

PORT="${PORT:-8080}"
PIDFILE="${PIDFILE:-/tmp/lyrics4u-${PORT}.pid}"
LOG="${LOG:-/tmp/lyrics4u-${PORT}.log}"
URL="http://127.0.0.1:${PORT}/"

# 命令行正好是 "node server.mjs" 的进程（不会误伤别处跑的 node）
find_pid() {
  pgrep -f '^node server\.mjs$' 2>/dev/null | head -n 1
}

pid() {
  if [ -f "$PIDFILE" ]; then
    p=$(cat "$PIDFILE" 2>/dev/null)
    if [ -n "${p:-}" ] && kill -0 "$p" 2>/dev/null; then echo "$p"; return 0; fi
  fi
  p=$(find_pid)
  if [ -n "${p:-}" ]; then echo "$p"; return 0; fi
  return 1
}

status() {
  if p=$(pid); then
    echo "运行中（PID $p）：$URL"
    return 0
  fi
  echo "未运行（端口 $PORT）"
  return 1
}

start() {
  if p=$(pid); then
    echo "已经在运行（PID $p）：$URL"
    return 0
  fi
  PORT="$PORT" nohup node server.mjs >"$LOG" 2>&1 &
  echo $! > "$PIDFILE"
  sleep 1.2
  if p=$(pid); then
    echo "已启动（PID $p）：$URL"
    echo "日志：$LOG"
  else
    echo "启动失败，日志 $LOG 最后几行："
    tail -n 20 "$LOG" 2>/dev/null
    rm -f "$PIDFILE"
    return 1
  fi
}

stop() {
  if p=$(pid); then
    kill "$p" 2>/dev/null
    i=0
    while kill -0 "$p" 2>/dev/null && [ "$i" -lt 30 ]; do sleep 0.1; i=$((i + 1)); done
    if kill -0 "$p" 2>/dev/null; then kill -9 "$p" 2>/dev/null; fi
    echo "已停止（PID $p）"
  else
    echo "本来就没在运行"
  fi
  rm -f "$PIDFILE"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  *)
    echo "用法：./serve.sh start|stop|restart|status"
    exit 2
    ;;
esac