#!/bin/sh
# Install database-disk.sh: the plugins' local databases get a small file system of their own (titantf/titan#2834).
# setup.sh runs this. On a server that is set up already, run it alone. The game server is not touched: the databases
# move at its next start.
#
#   sudo sh database-disk-install.sh
#
# Check:   journalctl -t titan-database-disk -n 5; findmnt /srv/tf2/server/tf/addons/sourcemod/data/sqlite
# Remove:  sudo rm /etc/systemd/system/titan-tf2.service.d/save-database.conf && sudo systemctl daemon-reload
#          Then stop the game, run "/srv/titan/bin/database-disk.sh save", umount the databases' folder and
#          /srv/titan/database/on-disk, and delete /srv/titan/database/image before you start it.
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
bin=/srv/titan/bin

command -v rsync >/dev/null || { apt-get -qq update; apt-get -qq install -y rsync >/dev/null; }
install -d -m 755 "$bin" /etc/systemd/system/titan-tf2.service.d
install -m 755 "$here/database-disk.sh" "$bin/database-disk.sh.new"
mv -f "$bin/database-disk.sh.new" "$bin/database-disk.sh"
# "+" = as root, "-" = the game starts and stops also when this fails.
cat > /etc/systemd/system/titan-tf2.service.d/save-database.conf <<EOF
[Service]
ExecStartPre=+-$bin/database-disk.sh start
ExecStopPost=+-$bin/database-disk.sh save
EOF
systemctl daemon-reload
echo "own file system for the databases installed: from the next start of the game, journalctl -t titan-database-disk"
