#!/bin/bash
# First boot of a mission test machine (titantf/titan#708). launch.py fills in the @NAMES@.
# The machine deletes nothing itself: when this script ends, however it ends, the processor goes idle and Azure
# deletes the machine ten minutes later (azure.json). Until then two low-priority loops keep it from looking idle.
FILES='@FILES@' FILES_SAS='@FILES_SAS@' PART='@PART@'
export RESULTS_URL='@RESULTS_URL@' RESULTS_SAS='@RESULTS_SAS@'
ROOT=/srv/test LOG=/var/log/mission-test.log
exec > "$LOG" 2>&1
put() { curl -sS -m 120 --retry 5 -o /dev/null -X PUT -H 'x-ms-blob-type: BlockBlob' -H 'x-ms-version: 2021-12-02' --data-binary @"$1" "$RESULTS_URL/$2?$RESULTS_SAS"; }
for _ in 1 2; do timeout 8h nice -n 19 bash -c 'while :; do :; done' & done
BUSY=$(jobs -p)
(while sleep 60; do { date -u; uptime; free -m | sed -n 2p; df -h / | tail -1; tail -n 400 "$LOG"; } > /tmp/state; put /tmp/state "machine-$PART.txt"; done) &
BUSY="$BUSY $!"
finish() {
	code=$?
	set +e
	echo "script ended with $code"
	put "$LOG" "machine-$PART.log"
	echo "$code" > /tmp/done; put /tmp/done "machine-$PART.done"
	pkill srcds_linux
	kill $BUSY
}
trap finish EXIT
set -eo pipefail
get() { curl -sS --fail --retry 8 --retry-all-errors -H 'x-ms-version: 2021-12-02' "$FILES/$1?$FILES_SAS"; }

export DEBIAN_FRONTEND=noninteractive
systemctl stop unattended-upgrades || true
dpkg --add-architecture i386
for n in 1 2 3 4 5; do
	apt-get -o DPkg::Lock::Timeout=300 update -qq && apt-get -o DPkg::Lock::Timeout=300 install -y -qq zstd bzip2 python3 lib32gcc-s1 lib32stdc++6 \
		libcurl4-gnutls-dev:i386 libtinfo5:i386 libncurses5:i386 libsdl2-2.0-0:i386 > /dev/null && break
	[ $n = 5 ] && exit 1
	sleep 20
done
useradd -m tester
mkdir -p $ROOT/base $ROOT/maps/tf/maps $ROOT/w
get "@KIT@" | tar xz -C $ROOT
(get '@BASE@' | tar x --zstd -C $ROOT/base) & one=$!
get '@MAPS@' | tar x -C $ROOT/maps/tf/maps
wait $one
if [ -f $ROOT/repo.tar ]; then  # launch.py's commit: its missions over the copied server, as setup.sh step 4 puts them
	mkdir -p $ROOT/repo && tar xf $ROOT/repo.tar -C $ROOT/repo
	G=$ROOT/repo/game TF=$ROOT/base/tf P=$ROOT/repo/game/custom/mvm/potato-memes
	say() { echo "$*"; }
	as_tf2() { "$@"; }  # setup.sh's: here the files are root's until the chown below
	. $G/server/setup-mission-renames.sh  # #1151: old names on the copy take the new name first
	mkdir -p $TF/scripts/population $TF/scripts/ma_pu $TF/scripts/titan_upgrades $TF/addons/sourcemod/configs $TF/custom/potato-memes
	cp $G/custom/mvm/population/*.pop $G/custom/mvm/population-community/*.pop $TF/scripts/population/
	mkdir -p $TF/scripts/vscripts && cp $G/custom/mvm/mission-vscripts/*.nut $TF/scripts/vscripts/
	cp $G/custom/mvm/missions-pulled.txt $TF/addons/sourcemod/configs/
	cp $G/tf/addons/sourcemod/gamedata/tf2.titan.txt $TF/addons/sourcemod/gamedata/  # a newer titan-mvm.smx needs it to start
	rm -rf $TF/custom/potato-memes/scripts && cp -r $P/scripts $TF/custom/potato-memes/  # #962: a popfile that left the repo leaves too
	cp $G/custom/mvm/scripts/titan_upgrades/*.txt $TF/scripts/titan_upgrades/  # #1640
	cp $G/custom/mvm/scripts/ma_pu/*.txt $TF/scripts/ma_pu/ && cp $G/custom/mvm/scripts/soundscapes_*.txt $TF/scripts/
	# the missions' models, materials and sounds from the FastDL, as setup-potato-memes.sh gets them; a failed one is skipped
	{ grep -v '^#' $P/content.txt | awk -F'\t' 'NF == 5 && $4 != "titan" && $5 !~ /^maps\// { print $5 }' | sort -u \
		| grep -E '^(materials|models|sound|particles)/[A-Za-z0-9_./()-]+$' | grep -vF .. > /tmp/potato; } || true
	(cd $TF/custom/potato-memes && xargs -a /tmp/potato -P 16 -I{} sh -c '[ -f "$1" ] || { mkdir -p "$(dirname "$1")" && curl -fsSL --retry 3 -A "Half-Life 2" \
		"https://zeus.titan.tf/tf/$1.bz2" | bzip2 -dc > "$1.part" && mv "$1.part" "$1"; rm -f "$1.part"; }' _ {}) || true
	echo "repo missions in at $(date -u +%T): $(ls $TF/scripts/population | wc -l) popfiles, $(find $TF/custom/potato-memes -type f | wc -l) potato-memes files"
fi
chown -R tester:tester $ROOT/base $ROOT/maps $ROOT/w
echo "files are here at $(date -u +%T)"
python3 $ROOT/run.py $ROOT "$ROOT/part-$PART.json" @SERVERS@ @HOURS@ tester
