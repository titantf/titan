#!/bin/sh
# Install log-memory.sh: the game's log folders stay in memory, with a copy on the disk every 5 minutes (titantf/titan#2834).
# setup.sh runs this. On a server that is set up already, run it alone. The game server is not touched: the folders
# go to memory at its next start.
#
#   sudo sh log-memory-install.sh
#
# Check:   journalctl -t titan-log-memory -n 5; findmnt -t tmpfs | grep logs
# Remove:  sudo systemctl disable --now titan-log-memory.timer
#          sudo rm /etc/systemd/system/titan-tf2.service.d/log-memory.conf && sudo systemctl daemon-reload
#          Then stop the game, run "log-memory.sh save", and umount both log folders before you start it.
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
bin=/srv/titan/bin

command -v rsync >/dev/null || { apt-get -qq update; apt-get -qq install -y rsync >/dev/null; }
install -d -m 755 "$bin" /etc/systemd/system/titan-tf2.service.d
install -m 755 "$here/log-memory.sh" "$bin/log-memory.sh.new"
mv -f "$bin/log-memory.sh.new" "$bin/log-memory.sh"
# "+" = as root, "-" = the game starts and stops also when this fails.
cat > /etc/systemd/system/titan-tf2.service.d/log-memory.conf <<EOF
[Service]
ExecStartPre=+-$bin/log-memory.sh start
ExecStopPost=+-$bin/log-memory.sh save
EOF
cat > /etc/systemd/system/titan-log-memory.service <<EOF
[Unit]
Description=titan: copy the game's logs from memory to the disk (game/server/log-memory.sh, titantf/titan#2834)
[Service]
Type=oneshot
ExecStart=$bin/log-memory.sh save
Nice=19
IOSchedulingClass=idle
TimeoutStartSec=4min
EOF
cat > /etc/systemd/system/titan-log-memory.timer <<EOF
[Unit]
Description=titan: copy the game's logs from memory to the disk, every 5 min
[Timer]
OnBootSec=10min
OnUnitActiveSec=5min
AccuracySec=30s
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable -q titan-log-memory.timer
systemctl restart titan-log-memory.timer
echo "logs in memory installed: from the next start of the game, journalctl -t titan-log-memory"
