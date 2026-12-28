#!/bin/bash
# Sourced by the tests that run a real TF2 server on a throwaway GitHub-hosted runner, as root; never run alone and never
# on a live server. tf2_server puts the packages, the user tf2 and TF2's own server (app 232250) on the runner, and
# tf2_sourcemod adds Metamod and SourceMod and compiles a test plugin. The caller has say and die.
T=/srv/tf2 SRV=/srv/tf2/server TF=/srv/tf2/server/tf
as_tf2() { runuser -u tf2 -- env HOME=$T "$@"; }

# Installs packages. The mirror of GitHub's runners is slow at times and now and then stands still (#3631), so the download
# has three short tries: what one try got stays for the next, and from the second try on the packages come from Ubuntu's
# own server. The install starts when all is there, so no time limit cuts it off half way.
tf2_apt() { # packages
	local try limits=(150 240) apt=(apt-get -o DPkg::Lock::Timeout=120 -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -q)
	export DEBIAN_FRONTEND=noninteractive
	for try in 1 2 3; do
		if timeout -k 15 ${limits[0]} "${apt[@]}" update >/tmp/apt.log 2>&1 &&
			timeout -k 15 ${limits[1]} "${apt[@]}" install -y --download-only "$@" >>/tmp/apt.log 2>&1; then
			timeout -k 15 600 "${apt[@]}" install -y "$@" >/tmp/apt.log 2>&1 && return 0
			tail -n 30 /tmp/apt.log; die "the packages do not install"
		fi
		echo "try $try of the package download did not finish: $(tail -n 3 /tmp/apt.log)"
		sed -i 's#http://azure\.archive\.ubuntu\.com#http://archive.ubuntu.com#' $(ls /etc/apt/apt-mirrors.txt /etc/apt/sources.list /etc/apt/sources.list.d/* 2>/dev/null)
		limits=(240 420)
	done
	tail -n 30 /tmp/apt.log; die "no packages"
}

tf2_server() { # more packages
	say "packages"
	rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /opt/hostedtoolcache/CodeQL  # room for the game
	dpkg --add-architecture i386
	tf2_apt lib32gcc-s1 lib32stdc++6 libcurl4-gnutls-dev:i386 libtinfo5:i386 libncurses5:i386 libsdl2-2.0-0:i386 jq unzip "$@"
	useradd -m -d $T -s /bin/bash tf2
	as_tf2 mkdir -p $T/steamcmd $T/.steam/sdk32
	say "TF2 (app 232250)"
	curl -fsSL --retry 3 --max-time 120 https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | as_tf2 tar -xz -C $T/steamcmd
	# It takes 7 to 11 minutes. A download that stands still is stopped, and the next try goes on from there.
	for try in 1 2 3; do
		as_tf2 timeout -k 15 900 $T/steamcmd/steamcmd.sh +force_install_dir $SRV +login anonymous +app_update 232250 +quit >/tmp/steamcmd.log 2>&1 && [[ -f $TF/steam.inf ]] && break
		echo "try $try of the TF2 download did not finish: $(tail -n 1 /tmp/steamcmd.log)"
		sleep 15
	done
	[[ -f $TF/steam.inf ]] || { tail -n 30 /tmp/steamcmd.log; die "no TF2"; }
	as_tf2 ln -sf $T/steamcmd/linux32/steamclient.so $T/.steam/sdk32/steamclient.so
	grep PatchVersion $TF/steam.inf
}

tf2_sourcemod() { # repo root, plugin source, compiled plugin
	say "Metamod, SourceMod and $(basename "$2")"
	export VENDOR_CACHE=/var/cache/titan-vendor
	for a in metamod sourcemod; do bash "$1/game/scripts/vendor.sh" fetch $a $TF; done
	rm -f $TF/addons/sourcemod/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
	(cd "$(dirname "$2")" && $TF/addons/sourcemod/scripting/spcomp64 "$(basename "$2")" -o"$3") || die "$(basename "$2") does not compile"
}
