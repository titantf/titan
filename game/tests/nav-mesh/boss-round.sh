#!/bin/bash
# Sourced by game/tests/nav-mesh.sh, never run alone. After a VS Saxton Hale map (vsh_*) got its mesh, a bot boss and one
# lone bot player walk on it with vshbots_move, as on the live server, and must meet (titantf/titan#3707).
ROUND=/tmp/round

round_plugins() { # once: SourceMod with our plugins, kept outside the game so that the meshes are made without it
	[[ ! -d $ROUND/addons ]] || return 0
	say "the plugins of the boss round"
	export VENDOR_CACHE=/var/cache/titan-vendor
	mkdir -p $ROUND /tmp/sm
	local a p s=/tmp/sm/addons/sourcemod/scripting
	for a in metamod sourcemod; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $ROUND; done
	bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
	rm -f $ROUND/addons/sourcemod/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
	# vshbots_move only runs next to a plugin with this name; the real one makes the bots fight, not walk
	printf '#include <sourcemod>\npublic void OnPluginStart() {}\n' >/tmp/vshbots_logic.sp
	for p in /tmp/vshbots_logic "$ROOT/game/server/plugins/vshbots_move" "$ROOT/game/tests/nav-mesh/boss-round"; do
		(cd /tmp && $s/spcomp64 "$p.sp" -i"$s/include" -i"$ROOT/game/tf/addons/sourcemod/scripting/include" -v0 -o"$ROUND/addons/sourcemod/plugins/$(basename "$p").smx") || die "$p does not compile"
	done
}

boss_round() { # $MAP with its mesh; the answer goes in rounds.txt
	say "a bot boss and a lone player on $MAP"
	round_plugins
	rm -rf "$TF/addons"; cp -r $ROUND/addons "$TF/"; mkdir -p "$SM/logs"; chown -R tf2:tf2 "$TF/addons"
	printf 'tf_bot_quota 0\ntf_arena_use_queue 0\nmp_waitingforplayers_time 10\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_idledealmethod 0\ntf_bot_difficulty 3\n' | start
	until_log 330 'BR (ok|FAILED): ' || die "the round on $MAP gives no answer"
	smlog | grep -aoE '(BR (ok|look|FAILED): |The bot boss ).*' | tr -d '\r' | tee "$OUT/$MAP-round.txt"
	! grep -q 'BR FAILED' "$OUT/$MAP-round.txt" || die "$MAP: the boss and the lone player do not meet"
}
