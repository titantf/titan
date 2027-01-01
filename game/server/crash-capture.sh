#!/bin/bash
# titan-tf2 ExecStopPost (installed by game/server/setup.sh, drop-in written by setup-systemd.sh).
# On any non-clean exit (crash, kill, error): keep every Accelerator minidump plus the last 500 console
# lines in /srv/titan/crashes/<UTC time>/ (newest 30 kept), then upload the dumps to the Accelerator
# crash site with crash-upload.py and log the crash link (titantf/titan#1093). Clean stops are skipped.
#
# The dumps are moved, not copied, out of sourcemod/data/dumps: on 13 Dec 2026 Accelerator 2.6.0 crashed
# the server on every boot while a dump was pending there. So Accelerator itself never sees a dump and
# always says "0 uploaded"; crash-upload.py does its upload instead, outside the game process.
#
#   crash-capture.sh                  ExecStopPost mode (reads SERVICE_RESULT, EXIT_CODE, EXIT_STATUS)
#   crash-capture.sh --upload <dir>   upload the dumps of an earlier capture folder by hand
set -u
R=${TITAN_ROOT:-/srv/titan}
S=/srv/tf2/server/tf/addons/sourcemod
LOGTAG=titan-crash-capture

# How the server process ended, for the next one's heartbeat (titan-server, titantf/titan#412): staff are told of a
# restart only when this says crash. In $R, where the game user cannot write.
last_exit() { # $1 = clean | crash
  echo "$(date +%s) $1" > "$R/last-exit.new" && chmod 644 "$R/last-exit.new" && mv -f "$R/last-exit.new" "$R/last-exit"
}

upload_dir() { # $1 = capture folder; each dump is sent once (upload.txt lists the ones done)
  local D=$1 n=0 f r ver
  [ -x $R/bin/minidump-stackwalk ] && [ -f $R/bin/crash-upload.py ] || { logger -t $LOGTAG "no uploader installed, $D kept local only"; return 0; }
  ver=$(strings "$S/extensions/accelerator.ext.so" 2>/dev/null | grep -m1 -xE '[0-9]+\.[0-9]+\.[0-9]+(-[a-z]+)?')
  for f in "$D"/*.dmp; do
    [ -f "$f" ] || continue
    grep -qF "$(basename "$f")" "$D/upload.txt" 2>/dev/null && continue
    n=$((n+1)); [ $n -gt 3 ] && break   # keep the restart quick after a crash loop
    r=$(nice -n 10 timeout 180 python3 -I $R/bin/crash-upload.py "$f" ${ver:+--version "$ver"} 2>&1 | tail -n 1)
    case "$r" in
      uploaded:*|skipped:*) echo "$(basename "$f") $r" >> "$D/upload.txt" ;;
      *) echo "$(basename "$f") $r" >> "$D/upload-failed.txt" ;;
    esac
    logger -t $LOGTAG "$D/$(basename "$f") $r"
  done
}

if [ "${1:-}" = --upload ]; then
  [ -d "${2:-}" ] || { echo "usage: $0 --upload $R/crashes/<time>" >&2; exit 2; }
  upload_dir "$2"; cat "$2/upload.txt" "$2/upload-failed.txt" 2>/dev/null; exit 0
fi

# health-check.sh reports a hang here first and then restarts the unit: that stop is clean, but the hang is the reason.
hung=$(find "$R/last-exit.hang" -mmin -10 2>/dev/null); rm -f "$R/last-exit.hang"
# success covers `systemctl stop/restart` (SIGTERM, code=killed status=TERM): a planned stop, not a crash (#1287).
if [ "${SERVICE_RESULT:-success}" = success ]; then
  if [ -n "$hung" ]; then last_exit crash; else last_exit clean; fi
  exit 0
fi
sleep 2   # let journald catch the last console lines
# A SEGV after a console `quit` or `_restart` is the exit-time crash (#1287: in sigsegv.ext.2.tf2.so on MvM,
# in the engine on x1000; 0 players), not a gameplay crash. Planned restarts go through titan-tf2-restart.path
# (systemctl restart, clean); this only happens on a hand-typed quit or the plugin's fallback. No folder, one line.
# Only this run's lines: after a quit, a server that crashes as it starts again still has the old quit close by (#6851).
run=$(systemctl show -p InvocationID --value titan-tf2 2>/dev/null)
if journalctl -u titan-tf2 ${run:+_SYSTEMD_INVOCATION_ID="$run"} -n 200 --no-pager -o cat 2>/dev/null | grep -qE 'server_message: "(quit|restart)"'; then
  last_exit clean
  rm -f "$S"/data/dumps/*.dmp "$S"/data/dumps/*.dmp.txt
  logger -t $LOGTAG "exit-time crash after a console quit, not saved (result=${SERVICE_RESULT:-} code=${EXIT_CODE:-} status=${EXIT_STATUS:-} when=shutdown)"
  exit 0
fi
last_exit crash
[ "${SERVICE_RESULT:-}" = hang ] && : > "$R/last-exit.hang"
when=play
ts=$(date -u +%Y%m%dT%H%M%SZ); D=$R/crashes/$ts; mkdir -p "$D"
journalctl -u titan-tf2 -n 500 --no-pager -o short-iso > "$D/console-last500.log" 2>&1
echo "result=${SERVICE_RESULT:-} code=${EXIT_CODE:-} status=${EXIT_STATUS:-} when=$when at=$ts" > "$D/info.txt"
mv "$S"/data/dumps/*.dmp "$S"/data/dumps/*.dmp.txt "$D/" 2>/dev/null
ls -la "$S"/data/dumps/ >> "$D/info.txt" 2>&1
for f in "$S"/logs/errors_$(date -u +%Y%m%d).log "$S"/logs/errors_$(date -u -d yesterday +%Y%m%d).log; do
  [ -f "$f" ] && tail -n 200 "$f" > "$D/$(basename "$f" .log)-tail.log"
done
cp -p "$S"/logs/accelerator.log "$D/" 2>/dev/null
logger -t $LOGTAG "saved $D ($(ls "$D"/*.dmp 2>/dev/null | wc -l) dumps) result=${SERVICE_RESULT:-} code=${EXIT_CODE:-} status=${EXIT_STATUS:-} when=$when"
upload_dir "$D"
ls -1dt $R/crashes/*/ 2>/dev/null | tail -n +31 | xargs -r rm -rf
exit 0
