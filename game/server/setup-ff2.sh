#!/usr/bin/env bash
# Part of addons_install in setup-addons.sh (x1000 with TITAN_GAMEMODES=1): Freak Fortress 2, the plugins built here that
# go with it, and Deathrun's !freerun. addons_fetch downloads the release (F_NEW) and its three boss packs. Sourced
# there (it uses the variables and helpers that setup.sh defines), never run alone.
#
# Freak Fortress 2 (F_NEW and the boss packs): map-cfg/freakfortress/vsh_.cfg loads it from
# plugins/disabled/freakfortress. data/freak_fortress_2 gets the release's maps.cfg and this repo's
# characters.cfg (the boss list), modifiers.cfg (difficulties, #4296) and empty loadout.cfg (FF2 reads it on every
# map, #1122); never the release's loadout.cfg or weapons_*.cfg: their rebalance would stack on tf2x10's x10 one.
# Boss configs: the release's, then this repo's over them (titan's balance). Models,
# materials and sounds go into tf/ (FastDL has the same files). gamedata/ff2.txt is this repo's (setup.sh).
f=$BUILD/ff2; rm -rf "$f"; mkdir -p "$f"
for a in "$F_NEW" "$F_BLITZ" "$F_SCOUT" "$F_GRAY"; do unzip -qo "$a" -d "$f"; done; chmod -R a+rX "$f"
p=$f/New-Install-Package/addons/sourcemod; d=$SM/plugins/disabled
as_tf2 mkdir -p "$d/freakfortress" "$d/deathrun" "$SM/configs/freak_fortress_2" "$SM/data/freak_fortress_2" "$SM/translations/ru"
tf2_install "$p"/plugins/*.smx "$d/freakfortress/"
# The main plugin is our build of the release's source: a round start respawns nobody twice (plugins/freakfortress, #5209).
bash "$G/scripts/compile-ff2.sh" "$BUILD/sm/addons/sourcemod/scripting/spcomp64" "$f/freak_fortress_2.smx" >>"$LOG" 2>&1 \
	|| { say "Freak Fortress 2 compile FAILED (see $LOG)"; exit 1; }
chmod a+r "$f/freak_fortress_2.smx"
tf2_install "$f/freak_fortress_2.smx" "$d/freakfortress/"
tf2_install "$p/data/freak_fortress_2/maps.cfg" "$G"/tf/addons/sourcemod/data/freak_fortress_2/{characters,loadout,modifiers}.cfg "$SM/data/freak_fortress_2/"
tf2_install "$f"/*/addons/sourcemod/configs/freak_fortress_2/*.cfg "$SM/configs/freak_fortress_2/"
tf2_install "$G"/tf/addons/sourcemod/configs/freak_fortress_2/*.cfg "$SM/configs/freak_fortress_2/"
tf2_install "$p/translations/ff2_rewrite.phrases.txt" "$G/tf/addons/sourcemod/translations/goomba.phrases.txt" "$SM/translations/"
tf2_install "$p/translations/ru/ff2_rewrite.phrases.txt" "$SM/translations/ru/"
for a in "$f"/*/; do for x in models materials sound scripts; do [[ -d $a$x ]] && as_tf2 cp -r "$a$x" "$TF/"; done; done
# Ninja Spy's model names two eye materials that its pack lacks: they point at the eyes of TF2's Spy (#3720).
for x in l r; do
	printf 'patch\n{\n\tinclude "materials/models/player/spy/eyeball_%s.vmt"\n}\n' "$x" >"$f/eyeball_$x.vmt"
	tf2_install -D "$f/eyeball_$x.vmt" "$TF/materials/freak_fortress_2/ninjaspy/eyeball_$x.vmt"
done
# x10's own configs (titantf/Freak-Fortress-x10): vsh_.cfg sets sm_tf2x10_setmod vshff2.
tf2_install "$G"/tf/addons/sourcemod/configs/x10.{default,vshff2}.txt "$SM/configs/"
# Built here: the bots' walking (plugins/vshbots_move.sp, deathrun's copy has the same bug) and the boss
# abilities without slow motion (plugins/titan-ff2-abilities.sp, #3580).
s=$BUILD/sm/addons/sourcemod/scripting
for x in vshbots_move titan-ff2-abilities; do
	"$s/spcomp64" "$G/server/plugins/$x.sp" -i"$s/include" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 -o"$f/$x.smx" >>"$LOG" 2>&1 \
		|| { say "$x compile FAILED (see $LOG)"; exit 1; }
	tf2_install "$f/$x.smx" "$d/freakfortress/"
done
tf2_install "$f/vshbots_move.smx" "$d/deathrun/"
# Deathrun's !freerun (plugins/freerun.sp, #4070): the archive's build left the traps on.
"$s/spcomp64" "$G/server/plugins/freerun.sp" -i"$s/include" -i"$G/tf/addons/sourcemod/scripting/include" -E -O2 -v0 -o"$f/freerun.smx" >>"$LOG" 2>&1 \
	|| { say "freerun compile FAILED (see $LOG)"; exit 1; }
tf2_install "$f/freerun.smx" "$d/deathrun/"
