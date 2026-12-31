#!/bin/bash
# Sourced by the tests that play the real Freak Fortress 2 on a throwaway GitHub-hosted runner (ff2-boss-afk.sh,
# ff2-climb.sh), after tf2-server.sh; never run alone and never on a live server. FF2 is the build of
# game/server/setup-addons.sh without the boss packs. The caller has ROOT, MAP, PORT, FIFO, LOG, SM, say and die.
FF2=/tmp/ff2/zip/New-Install-Package

pinned() { # url, sha256, file: the pins of game/server/setup-addons.sh
	grep -qF "$2" "$ROOT/game/server/setup-addons.sh" || die "setup-addons.sh has another build of $3 now: take its address and sum over"
	curl -fsSL --retry 3 --max-time 300 -o "/tmp/ff2/$3" "$1" && echo "$2  /tmp/ff2/$3" | sha256sum -c --quiet - || die "$3 did not download"
}

ff2_plugins() { # plugin sources without .sp, compiled into /tmp/plugins: first, as TF2 takes minutes to download
	say "the plugins"
	export VENDOR_CACHE=/var/cache/titan-vendor
	mkdir -p /tmp/sm /tmp/plugins /tmp/ff2
	bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
	local p s=/tmp/sm/addons/sourcemod/scripting own=$ROOT/game/tf/addons/sourcemod/scripting
	for p in "$@"; do
		(cd /tmp && $s/spcomp64 "$ROOT/$p.sp" -i"$own" -i"$s/include" -i"$own/include" -i"$ROOT/game/server/plugins/include" -v0 -o"/tmp/plugins/$(basename "$p").smx") || die "$p does not compile"
	done
	local utils=https://github.com/nosoop/SM-TFUtils/releases/download/1.5.1.2 econ=https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10
	pinned https://github.com/Batfoxkid/Freak-Fortress-2-Rewrite/releases/download/1.3.319/New-Install-Package-1.3.319.zip \
		08ce8ab9d53809f1f5d7b8fb899d73ee1e481973f690bf03bdfbe5eeeccc48a4 ff2.zip
	bash "$ROOT/game/scripts/compile-ff2.sh" $s/spcomp64 /tmp/ff2/freak_fortress_2.smx || die "our build of FF2 does not compile"
	pinned $utils/tf2utils.smx 5e5245674c987ba4493bf0b56b8a5cf857671c70431d6368152e8c5a0fd9c0e8 tf2utils.smx
	pinned $utils/tf2.utils.nosoop.txt 2b25355214dde7aec76d349e65daf6feb14ab165ba3855f4fa8f5b720d796ebb tf2.utils.nosoop.txt
	pinned $econ/tf_econ_data.smx 80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67 tf_econ_data.smx
	pinned $econ/tf2.econ_data.txt cdeb0421fa235e208d9df394f147e559a32e684345e9b0a70a8f71906eec7abe tf2.econ_data.txt
}

ff2_install() { # the only boss, a file of configs/freak_fortress_2: all of it into the server, as setup-addons.sh does it
	local a d x own=$ROOT/game/tf/addons/sourcemod
	for a in metamod sourcemod tf2items; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
	rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
	unzip -qo /tmp/ff2/ff2.zip -d /tmp/ff2/zip
	mkdir -p $SM/logs $SM/{configs,data}/freak_fortress_2 $TF/cfg/sourcemod
	cp $FF2/addons/sourcemod/plugins/*.smx /tmp/ff2/{tf2utils,tf_econ_data}.smx /tmp/plugins/*.smx $SM/plugins/
	cp /tmp/ff2/freak_fortress_2.smx $SM/plugins/ # ours over the release's (#5209)
	for x in ff2r_gray_abilities ff2r_danmaku_abilities; do # corrected as on our servers (#4540, #4750)
		python3 -I "$ROOT/game/server/dodgeball_maps.py" "$FF2/addons/sourcemod/plugins/$x.smx" "$SM/plugins/$x.smx" || die "$x is not the file dodgeball_maps.py corrects"
	done
	cp $FF2/addons/sourcemod/data/freak_fortress_2/maps.cfg "$own"/data/freak_fortress_2/{loadout,modifiers}.cfg $SM/data/freak_fortress_2/
	cp $FF2/addons/sourcemod/configs/freak_fortress_2/*.cfg $SM/configs/freak_fortress_2/
	cp "$own"/configs/freak_fortress_2/*.cfg $SM/configs/freak_fortress_2/
	cp $FF2/addons/sourcemod/translations/ff2_rewrite.phrases.txt $SM/translations/
	cp "$own"/gamedata/{ff2,tf2.attributes}.txt /tmp/ff2/{tf2.utils.nosoop,tf2.econ_data}.txt $SM/gamedata/
	for d in models materials sound scripts; do [[ ! -d $FF2/$d ]] || cp -r "$FF2/$d" $TF/; done
	[[ -f $SM/configs/freak_fortress_2/$1.cfg ]] || die "this FF2 has no $1"
	printf '"1"\n{\n\t"name"\t"Test"\n\t"hidden"\t"false"\n\t"bosses"\n\t{\n\t\t"%s"\t""\n\t}\n}\n' "$1" >$SM/data/freak_fortress_2/characters.cfg
}

alive() { pgrep -x srcds_linux >/dev/null; }

ff2_start() { # a server on $MAP; its console reads $FIFO, open as 9
	chown -R tf2:tf2 $TF/addons $TF/cfg $TF/scripts
	[[ -p $FIFO ]] || { mkfifo $FIFO; exec 9<>$FIFO; }
	cd $SRV
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port $PORT +ip 0.0.0.0 +sv_lan 1 +maxplayers 24 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
	for _ in {1..30}; do alive && break; sleep 1; done # it takes a moment to start
}
