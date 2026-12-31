#!/bin/sh
# Install mission-pull.sh and its timer: the missions of titan.tf reach this server by themselves (titantf/titan#5310).
# setup.sh runs this. On a server that is set up already, run it alone; the game server is not touched or restarted:
#
#   sudo sh mission-pull-install.sh
#
# Run it again when one of the scripts below changes on main: the server never takes scripts by itself.
# Check:   journalctl -u titan-mission-pull -n 20; cat /srv/titan/missions/commit
# Remove:  sudo systemctl disable --now titan-mission-pull.timer
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
bin=/srv/titan/bin
work=/srv/titan/missions
tf=/srv/tf2/server/tf

install -d -m 755 "$bin" "$bin/missions" "$bin/missions/server"
install -d -m 755 -o tf2 -g tf2 "$work"
# A new file, then a rename: a run that is busy right now keeps reading the old one.
put() { install -m "$1" "$here/$2" "$3/$2.new"; mv -f "$3/$2.new" "$3/$2"; }
put 755 mission-pull.sh "$bin"
for f in setup-missions.sh setup-mission-renames.sh setup-potato-memes.sh setup-mvm-additions.sh mission_archive.py \
	plugin_load.py; do
	put 644 "$f" "$bin/missions/server"
done
ln -sfn "$work/src/game/custom" "$bin/missions/custom"
rm -f "$work/commit" "$work/tree"   # setup.sh may have put files of another commit in: the next run looks again
cat > /etc/systemd/system/titan-mission-pull.service <<EOF
[Unit]
Description=titan: the missions of the live site, while nobody plays (game/server/mission-pull.sh, titantf/titan#5310)
Wants=network-online.target
After=network-online.target
[Service]
Type=oneshot
User=tf2
ExecStart=$bin/mission-pull.sh
ExecStartPost=+-$bin/mission-pull.sh load
SuccessExitStatus=75
# The game runs on the same processors and disk and must never wait for this (#2506).
Nice=15
CPUWeight=20
IOWeight=20
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$work /srv/titan/state $tf
TimeoutStartSec=20min
EOF
cat > /etc/systemd/system/titan-mission-pull.timer <<EOF
[Unit]
Description=titan: the missions of the live site, every 5 min
[Timer]
OnBootSec=5min
OnUnitInactiveSec=5min
RandomizedDelaySec=30
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable -q titan-mission-pull.timer
systemctl restart titan-mission-pull.timer
# Older setups made some folders as root: tf2 cannot put a new file in those. Root never changes owners in the game's tree.
other=$(find "$tf/scripts" "$tf"/custom/*/scripts "$tf/custom/potato-memes" "$tf/custom/titan-mvm-additions" -type d ! -user tf2 -print 2>/dev/null | head -n 5 || true)
[ -z "$other" ] || printf 'NOT OWNED BY tf2, new files cannot go in there. Check them, then chown -h tf2:tf2:\n%s\n' "$other"
echo "missions follow the live site: journalctl -u titan-mission-pull"
