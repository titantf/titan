#!/usr/bin/env bash
# Step 7 of setup.sh: the systemd units (titan-tf2, titan-mapfetch, TF2 update check every 5 min) and the log cleanup cron.
# Sourced by setup.sh, never run alone: it uses the variables and the say, as_tf2 helpers that setup.sh defines.

# Always the 32-bit server. The anti-cheat's connect extension, sigsegv, accelerator (crash dumps) and
# tf2attributes have no working 64-bit build: srcds_run_64 crashed the idle server twice in two minutes (#1530).
BIN=srcds_run
unit() { local f=/etc/systemd/system/$1; local new; new=$(cat); if [[ ! -f $f ]] || [[ "$(cat "$f")" != "$new" ]]; then echo "$new" > "$f"; CHANGED=1; fi; }
CHANGED=0
# ExecStart: boot-map.sh prints the map to start on. Without it, or when it fails, hangs or prints
# anything else than a map on disk, the server starts on TITAN_MAP as before.
unit titan-tf2.service <<UNIT
[Unit]
Description=titan TF2 server (game/server/setup.sh)
After=network-online.target titan-mapfetch.service
Wants=network-online.target titan-mapfetch.service

[Service]
Type=simple
User=tf2
Group=tf2
WorkingDirectory=$SRV
ExecStartPre=+$R/bin/tf2-update.sh --boot
ExecStart=/bin/bash -c 'm=\$\$(timeout 700 $R/bin/boot-map.sh $TITAN_MAP $TF); [[ -s $TF/maps/\$\$m.bsp ]] || m=$TITAN_MAP; exec "\$\$@" +map "\$\$m"' titan-tf2 $SRV/$BIN -game tf -console -norestart -port $TITAN_PORT +clientport $((TITAN_PORT - 10)) +tv_port $((TITAN_PORT + 5)) +tv_enable 0 +maxplayers $TITAN_MAXPLAYERS +ip 0.0.0.0 +servercfgfile server.cfg +mapcyclefile mapcycle.txt
Restart=always
RestartSec=10
TimeoutStartSec=1800
StandardInput=null
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
UNIT
unit titan-mapfetch.service <<UNIT
[Unit]
Description=titan map helper: maps on demand from FastDL, 127.0.0.1:$TITAN_MAPFETCH_PORT (game/server/mapfetch.py)
After=network-online.target
Wants=network-online.target

[Service]
User=tf2
Group=tf2
ExecStart=/usr/bin/python3 $R/bin/mapfetch.py serve
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$TF/maps $R/state
PrivateTmp=true
MemoryMax=300M

[Install]
WantedBy=multi-user.target
UNIT
unit titan-tf2-update.service <<UNIT
[Unit]
Description=titan TF2 server: update TF2 when Steam has a new build (warned restart with players on, titantf/titan#940)
[Service]
Type=oneshot
ExecStart=$R/bin/tf2-update.sh
UNIT
unit titan-tf2-update.timer <<'UNIT'
[Unit]
Description=TF2 build check for the titan server, every 5 min
[Timer]
OnBootSec=10min
OnUnitActiveSec=5min
AccuracySec=30s
[Install]
WantedBy=timers.target
UNIT
cat > /etc/cron.d/titan-tf2-clean <<'CRON'
30 4 * * * tf2 find /srv/tf2/server/tf/demos /srv/tf2/server/tf/logs /srv/tf2/server/tf/addons/sourcemod/logs -type f -mtime +7 -delete 2>/dev/null; /usr/bin/python3 /srv/titan/bin/mapfetch.py evict >/dev/null 2>&1
CRON
# Map guard (#724): every 6 h, at low priority, maps players cannot download (or whose FastDL copy is
# not the server's map) leave mapcycle.txt and umc_mapcycle.txt. Lines in the journal: titan-map-guard.
cat > /etc/cron.d/titan-map-guard <<'CRON'
17 */6 * * * tf2 nice -n 19 ionice -c3 /usr/bin/python3 /srv/titan/bin/mapguard.py --apply 2>&1 >/dev/null | logger -t titan-map-guard
CRON
# Crash capture (#1093): after a crash, keep the dumps and console tail in /srv/titan/crashes and upload them.
# Replaces the hand-made drop-in of 13 Dec on the HK x1000 (same script, so it must not run twice).
mkdir -p /etc/systemd/system/titan-tf2.service.d
unit titan-tf2.service.d/crash-capture.conf <<UNIT
[Service]
ExecStopPost=+$R/bin/crash-capture.sh
UNIT
[[ -f /etc/systemd/system/titan-tf2.service.d/infra3-crashcapture.conf ]] && rm -f /etc/systemd/system/titan-tf2.service.d/infra3-crashcapture.conf && CHANGED=1
# Planned restarts (#1287): titan-server writes $R/state/restart.request (daily restart, TF2 update) instead of
# a console quit, which crashes srcds on the way out. Root restarts the unit: a SIGTERM stop, clean exit.
unit titan-tf2-restart.service <<UNIT
[Unit]
Description=titan: planned restart of titan-tf2 asked by titan-server (titantf/titan#1287)
[Service]
Type=oneshot
ExecStart=/bin/systemctl --no-block restart titan-tf2.service
UNIT
unit titan-tf2-restart.path <<UNIT
[Unit]
Description=titan: watch for a planned restart request from titan-server (titantf/titan#1287)
[Path]
PathModified=$R/state/restart.request
Unit=titan-tf2-restart.service
[Install]
WantedBy=multi-user.target
UNIT
# StAC watch (#995): staff Discord alert when the anti-cheat unloads and stays off while the server runs,
# and when it detects a player (#2911).
unit titan-stac-watch.service <<UNIT
[Unit]
Description=titan: tell staff when StAC is off or detects a player (game/server/stac-watch.py, titantf/titan#995)
After=titan-tf2.service
[Service]
ExecStart=/usr/bin/python3 -I $R/bin/stac-watch.py
# What staff could not be told yet when it stops
StateDirectory=titan-stac-watch
StateDirectoryMode=0700
Restart=always
RestartSec=10
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
MemoryMax=100M
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable -q titan-mapfetch.service titan-tf2.service titan-tf2-update.timer titan-tf2-restart.path titan-stac-watch.service
systemctl restart titan-mapfetch.service titan-stac-watch.service
systemctl start titan-tf2-update.timer titan-tf2-restart.path
sh "$G/server/console-feed-install.sh" >/dev/null   # live console on titan.tf (#1748)
sh "$G/server/health-check-install.sh" >/dev/null   # start it when down, restart it when it hangs (#1803)
sh "$G/server/mission-pull-install.sh"   # the missions follow the live site (#5310)
sh "$G/server/log-memory-install.sh" >/dev/null   # its logs in memory, a copy on the disk every 5 min (#2834)
sh "$G/server/database-disk-install.sh" >/dev/null   # the plugins' databases on a file system of their own (#2834)
# Console log (#1580): the default keeps 15% of the disk free, so on a full disk the log went back only hours.
# One journal for all users, 2 GB of disk left free, and 2 GB at most: the system's own limit is 10% of the disk,
# which maps need more (#2441). A server that has its own file keeps it, except the short one an older setup wrote.
jc=/etc/systemd/journald.conf.d/titan.conf
if [[ ! -e $jc || $(<"$jc") == $'[Journal]\nSystemMaxUse=2000M' ]]; then
	install -d -m 755 /etc/systemd/journald.conf.d
	printf '[Journal]\nSplitMode=none\nSystemMaxUse=2000M\nSystemKeepFree=2G\n' > "$jc"
	systemctl restart systemd-journald.service
fi
