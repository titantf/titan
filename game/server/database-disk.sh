#!/bin/bash
# Keep the plugins' local databases (addons/sourcemod/data/sqlite) on a small file system of their own (titantf/titan#2834).
#
# titan-api saves in the game's main loop. Every save writes to a file, and that waits while the file system writes its
# journal: 50 to 300 ms when other programs save files at the same time, and the game stands still for every player.
# The journal belongs to a whole file system, so on one of their own the databases do not wait for the others.
#
#   database-disk.sh start   before the game starts (drop-in of titan-tf2.service)
#   database-disk.sh save    after the game stops: copy to the folder on the big disk
#
# The path stays the same. The file system is in /srv/titan/database/image, and the folder below it on the big disk
# shows at /srv/titan/database/on-disk; only root can open /srv/titan/database. When anything fails, the game uses that folder, as it did before, with the
# files from its last stop. A crash of the whole machine loses as much as before: the image has a journal too.
set -u
R=${TITAN_ROOT:-/srv/titan}/database
DIR=${TITAN_TF:-/srv/tf2/server/tf}/addons/sourcemod/data/sqlite
IMG=$R/image
DISK=$R/on-disk
MIN_MB=${TITAN_DATABASE_MB:-1024}   # and at least 4 times the files: 25 to 110 MB each, and a log of up to 64 MB
SPARE_MB=2048                       # stays free on the big disk

say() { echo "$*"; logger -t titan-database-disk -- "$*"; }

make() { # a new image with the files of $DIR; returns 1 and leaves none when a step fails
	local mb free new=$IMG.new at=$R/new ok=
	mb=$(($(du -sm "$DIR" | cut -f1) * 4)); [ "$mb" -ge "$MIN_MB" ] || mb=$MIN_MB
	free=$(df --output=avail -BM "$R" | tail -n 1 | tr -dc 0-9)
	[ "${free:-0}" -ge $((mb + SPARE_MB)) ] || { say "only ${free:-0} MB free"; return 1; }
	rm -f "$new"
	mkdir -p "$at"
	# nodiscard: the space stays taken, so a full disk cannot stop a save. lazy_itable_init=0: or the kernel clears
	# the inode tables after the mount, and on a loop device that gives their space back.
	if fallocate -l "${mb}M" "$new" && mkfs.ext4 -q -F -m 0 -E nodiscard,lazy_itable_init=0 "$new" && mount -o loop "$new" "$at"; then
		rmdir "$at/lost+found"
		chown --reference="$DIR" "$at" && chmod --reference="$DIR" "$at" && rsync -a "$DIR/" "$at/" && diff -r "$DIR" "$at" && ok=1
		umount "$at" || ok=
	fi
	rmdir "$at"
	[ "$ok" ] && sync "$new" && mv "$new" "$IMG" && sync -f "$R" && return 0
	rm -f "$new"
	return 1
}

start() {
	# A running game keeps its files open in the folder on the big disk, and would go on writing there.
	local pid; pid=$(systemctl show -p MainPID --value titan-tf2.service 2>/dev/null)
	[ "${pid:-0}" = 0 ] || { say "the game is running: its databases move at its next start"; return 0; }
	[ -d "$DIR" ] || return 0
	mountpoint -q "$DIR" && return 0
	install -d -m 700 "$R"
	[ -e "$IMG" ] || make || { say "FAILED: the databases stay on the big disk"; return 0; }
	mkdir -p "$DISK"
	# The bind mount shows the folder on the big disk after the image covers it. Private, or it would be covered too.
	if mountpoint -q "$DISK" || { mount --bind "$DIR" "$DISK" && mount --make-private "$DISK"; }; then
		# Images made without that option have holes. This takes their space again and changes no content.
		fallocate -l "$(stat -c %s "$IMG")" "$IMG" || say "a part of the image's space is not taken: is the disk full?"
		e2fsck -p "$IMG" > /dev/null 2>&1   # after a power cut; what it cannot repair does not mount
		mount -o loop,noatime,nosuid,nodev,noexec "$IMG" "$DIR" && { say "the databases are on their own file system"; return 0; }
	fi
	# From here on the folder is the newer one: the next start makes a new image of it.
	mv "$IMG" "$IMG.bad"
	say "FAILED: the databases are on the big disk, with the files from the last stop; the image is $IMG.bad"
}

save() {
	mountpoint -q "$DIR" && mountpoint -q "$DISK" || return 0
	rsync -a --delete "$DIR/" "$DISK/" || { say "FAILED: no copy of the databases on the big disk"; return 1; }
	# More than half full: the next start makes a larger one.
	[ "$(df --output=pcent "$DIR" | tail -n 1 | tr -dc 0-9)" -le 50 ] && return 0
	sync -f "$DISK" && umount "$DIR" && umount "$DISK" && rm "$IMG" && say "the image was more than half full: a larger one at the next start"
}

case "${1:-}" in
	start) start ;;
	save) save ;;
	*) echo "usage: $0 start|save" >&2; exit 2 ;;
esac
