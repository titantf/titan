#!/bin/bash
# Keep the game's two log folders in memory, and copy them to the disk every 5 minutes (titantf/titan#2834).
#
# The game writes its log lines in its main loop. While the kernel saves other files, one line of 150 bytes can wait
# 100 ms or longer for the disk, and the game stands still for every player. In memory a line never waits.
#
#   log-memory.sh start   before the game starts (drop-in of titan-tf2.service): folders into memory, with their files
#   log-memory.sh save    every 5 minutes (titan-log-memory.timer) and after the game stops: copy to the disk
#
# The paths stay the same. The folders on the disk are in /srv/titan/logs-on-disk. When anything fails, the logs go
# to the disk as before. A game server crash loses no line; a crash of the whole machine loses up to 5 minutes.
set -u
R=${TITAN_ROOT:-/srv/titan}
TF=${TITAN_TF:-/srv/tf2/server/tf}
DISK=$R/logs-on-disk
MAX_MB=1024          # both folders have this limit; a week of logs is 100 to 300 MB in total
FREE_MB=${TITAN_FREE_MB:-$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)}
NAMES=(game sourcemod)
declare -A DIR=([game]=$TF/logs [sourcemod]=$TF/addons/sourcemod/logs)

say() { echo "$*"; logger -t titan-log-memory -- "$*"; }
in_memory() { [ "$(findmnt -nro FSTYPE --mountpoint "$1" 2>/dev/null | tail -n 1)" = tmpfs ]; }

to_memory() { # $1 = name; returns 1 with everything put back when a step fails
	local dir=${DIR[$1]} disk=$DISK/$1 new=$DISK/$1.new
	mkdir -p "$disk" "$new" || return 1
	# The bind mount shows the folder on the disk after memory covers it. Private, or it would be covered too.
	mountpoint -q "$disk" || { mount --bind "$dir" "$disk" && mount --make-private "$disk"; } || return 1
	mount -t tmpfs -o "size=${MAX_MB}m,nosuid,nodev,noexec" titan-logs "$new" || return 1
	if chown --reference="$dir" "$new" && chmod --reference="$dir" "$new" && rsync -a "$disk/" "$new/" && mount --bind "$new" "$dir"; then
		umount "$new"
		return 0
	fi
	umount "$new"
	return 1
}

start() {
	# A running game keeps files open on the disk, and their lines would be missing in memory.
	local pid; pid=$(systemctl show -p MainPID --value titan-tf2.service 2>/dev/null)
	[ "${pid:-0}" = 0 ] || { say "the game is running: the logs go to memory at its next start"; return 0; }
	for n in "${NAMES[@]}"; do
		[ -d "${DIR[$n]}" ] || continue
		in_memory "${DIR[$n]}" && continue
		[ "$FREE_MB" -ge $((3 * MAX_MB)) ] || { say "only $FREE_MB MB memory free: ${DIR[$n]} stays on the disk"; continue; }
		if to_memory "$n"; then say "${DIR[$n]} is in memory"; else say "FAILED: ${DIR[$n]} stays on the disk"; fi
	done
}

save() {
	local bad=0
	for n in "${NAMES[@]}"; do
		in_memory "${DIR[$n]}" && mountpoint -q "$DISK/$n" || continue
		# The same 7 days as the clean-up in setup-systemd.sh, in both places, or a deleted file comes back.
		find "${DIR[$n]}" "$DISK/$n" -type f -mtime +7 -delete
		rsync -a --inplace --no-whole-file "${DIR[$n]}/" "$DISK/$n/" || { say "FAILED: no copy of ${DIR[$n]} on the disk"; bad=1; }
	done
	return $bad
}

case "${1:-}" in
	start) start ;;
	save) save ;;
	*) echo "usage: $0 start|save" >&2; exit 2 ;;
esac
