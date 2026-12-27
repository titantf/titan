#!/bin/bash
# A disguised Spy looks like the player they copy (titantf/titan#1841), with the real plugins on a real TF2 server.
# .github/workflows/spy-disguise.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   spy-disguise.sh <out dir>
#
# Four bots stand still: a Soldier with a title, effects, a skin, a pet, hats and a weapon; a Spy with other ones of
# their own; an enemy and a friend of the Spy. Copies of the plugins are built for this test: in them a bot is a player,
# and Test_Look gives a look that the website would give (spy-disguise/*.inc). What the engine sends to each of the
# bots is read on every tick (spy-disguise-test.sp). What a client draws of it is not tested here.
# Then come the dances on a player with a skin (titantf/titan#2075): nobody stays hidden with nothing over them.
# Then a skin whose files a player does not have (titantf/titan#2074): the class model is sent to them, not the skin.
# Then the Fox Tail (titantf/titan#368): made here by scripts/game/fox-tail, read by the game, worn by all nine classes.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/disguise-console LOG=/var/log/srcds.log MAP=koth_harvest_final
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() { smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"; }
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting PETS=$ROOT/game/server/plugins PARTS=$ROOT/game/tests/spy-disguise
bots_play() { # plugin file: from its first include on, a bot is a player
	python3 -c 'import sys; f = sys.argv[1]; t = open(f, encoding="utf-8").read(); a = "#include <sourcemod>\n"; assert a in t, f; open(f, "w", encoding="utf-8").write(t.replace(a, a + "#include <test-bots>\n", 1))' "$1"
}
cp "$PARTS/bots.inc" "$SCRIPTING/include/test-bots.inc"
for p in hud effects plus consumables cosmetics tf2loadout; do bots_play "$SCRIPTING/titan-$p.sp"; done
bots_play "$PETS/pets_tf2.sp"
add() { [[ -f $2 ]] || die "$2 is gone"; { echo; cat "$PARTS/$1.inc"; } >>"$2"; }
sed -i 's/\bGetClientTime(/Test_Time(/' "$SCRIPTING/titan-hud/level.sp"
# An emote that comes back reads its effect from the website again: a bot keeps the one that the test gave.
sed -i "/^void EmoteUnusual_Load/,/^}/{/g_sEmoteUnusual\[client\]\[0\] = /d}" "$SCRIPTING/titan-effects/emote_unusual.sp"
add hud "$SCRIPTING/titan-hud/unusual.sp"
add effects "$SCRIPTING/titan-effects/disguise.sp"
add plus "$SCRIPTING/titan-plus/disguise.sp"
add consumables "$SCRIPTING/titan-consumables/disguise.sp"
add cosmetics-respawn "$SCRIPTING/titan-cosmetics/disguise.sp"
add cosmetics-statue "$SCRIPTING/titan-cosmetics/disguise_skin.sp"
add cosmetics "$SCRIPTING/titan-cosmetics/disguise_model.sp"
add cosmetics-tail "$SCRIPTING/titan-cosmetics/skin_tail.sp"
add tf2loadout "$SCRIPTING/titan-tf2loadout/fetch.sp"
add pets "$PETS/pets_tf2/disguise.sp"
# Of the skins of ours only the statues are on this server, and a disguise wears those another way: here the Soldier robot is one too.
OURS='StrContains(model, "models/titan/", false) == 0'
grep -qF "$OURS" "$SCRIPTING/titan-cosmetics/skin_viewers.sp" || die "which files are ours is said in another way now"
sed -i "s#$OURS#(StrContains(model, \"models/bots/soldier/\", false) == 0 || $OURS)#" "$SCRIPTING/titan-cosmetics/skin_viewers.sp"
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
BAD=0
for p in titan-api titan-hud titan-effects titan-plus titan-consumables titan-cosmetics titan-tf2loadout; do
	SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins $p.sp >/tmp/compile.log 2>&1 \
		|| { grep -E 'error|warning' /tmp/compile.log | sort -u | head -n 20; BAD=1; }
done
build() { (cd /tmp && $SPCOMP "$1" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/plugins/$(basename "$1" .sp).smx") || BAD=1; }
build "$PETS/pets_tf2.sp"
build "$PETS/tf2attributes.sp"
sed -i -E 's|^(#define SMUG_MODEL +).*|\1"models/bots/scout/bot_scout.mdl"|' "$PETS/smugdance.sp" # its own model is not on this server
build "$PETS/smugdance.sp"
build "$PETS/default-dance.sp"; mv /tmp/plugins/default-dance.smx /tmp/ # it compiles
build "$ROOT/game/tests/spy-disguise-test.sp"
((BAD == 0)) || die "a plugin does not compile"

say "the Fox Tail's files"
TAIL=/tmp/fox-tail
python3 -m venv /tmp/py && /tmp/py/bin/pip -q install numpy==2.2.6 && /tmp/py/bin/python "$ROOT/scripts/game/fox-tail/make.py" $TAIL || die "no Fox Tail"
while IFS=$'\t' read -r sha _ p; do
	if [[ $(git hash-object --no-filters $TAIL/"$p") == "$sha" ]]; then echo "ok: made the same ${p##*/}"; else echo "FAIL: ${p##*/} is not the file that game/server/fox-tail-files.txt names"; fi
done < <(grep -v '^#' "$ROOT/game/server/fox-tail-files.txt") | tee -a "$OUT/lines.txt"

tf2_server
for a in metamod sourcemod ripext tf2items; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/*.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT/game/tf/addons/sourcemod/configs/pets.cfg" $SM/configs/
printf '"Games"\n{\n\t"tf"\n\t{\n\t\t"Signatures"\n\t\t{\n\t\t\t"CreateInterface"\n\t\t\t{\n\t\t\t\t"library"\t"server"\n\t\t\t\t"linux"\t"@CreateInterface"\n\t\t\t}\n\t\t}\n\t}\n}\n' >$SM/gamedata/spy-disguise-test.txt
# tf_econ_data, the release the servers have (game/server/setup-addons.sh); its gamedata is the repo's
curl -fsSL --retry 3 -o $SM/plugins/tf_econ_data.smx https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10/tf_econ_data.smx
sha256sum -c <<<"80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67  $SM/plugins/tf_econ_data.smx" || die "another tf_econ_data"
mkdir -p $SM/logs $SM/data $TF/custom
echo "$(date +%s) smug" >$SM/data/titan-used-smugdance.txt # danced here lately: else the dance waits for the next map
for name in skin_tail skin_0_{1..9} skin_1_{1..9} skin_3_{1..9}; do echo "$(date +%s) $name"; done >$SM/data/titan-used-taunts.txt # and worn here lately
(G=$ROOT/game; tf2_install() { install "$@"; }; . "$ROOT/game/server/setup-golden.sh") || die "no Golden skin"
cp -r $TAIL/models $TAIL/materials $TF/
chown -R tf2:tf2 $TF/addons $TF/custom $TF/models $TF/materials

say "the server"
printf 'hostname "disguises"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_bonusroundtime 4\ntf_bot_quota 0\ntitan_tf2loadout_enabled 2\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		new | grep -E "$2" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
check() { if wait_new 5 "$2"; then echo "ok: $1"; else echo "FAIL: $1"; fi | tee -a "$OUT/lines.txt"; } # what, regex since mark
looks() { send "dsg_look spy 2"; send "dsg_look target ${1:-1}"; }
fresh() { # the target's look: everyone new, on their places
	send "dsg_end off"; send "dsg_spawn spy"; send "dsg_spawn target"; send "dsg_spawn enemy"; send "dsg_spawn friend"
	sleep 2; looks "${1:-1}"; sleep 1
}
disguise() { mark; send "dsg_disguise ${1:-3}"; wait_new 10 'DSG disguised' || { echo "FAIL: no disguise" | tee -a "$OUT/lines.txt"; }; }
end() { # how, what it is called
	send "dsg_watch; dsg_end $1"; sleep "${3:-3}"; send "dsg_judge clean \"$2\""; send "dsg_left \"$2\""; sleep 1
}

cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_new 300 'DSG loaded' || die "the test plugin did not load"
sleep 10; send "dsg_bots"
wait_new 20 'DSG bots in' || die "the bots did not come in"
# A round start gives everyone a new life, so the first one must be over: 30 seconds after the bots came in.
for _ in {1..90}; do grep -q 'triggered "Round_Start"' $LOG && break; sleep 1; done
grep -q 'triggered "Round_Start"' $LOG || die "no round started"
sleep 5
files() { send "dsg_files $1 $2"; } # who, 0 or 1: a bot can't answer what its game has
for who in target spy enemy friend; do files $who 1; done
send 'sm plugins list'
if smlog | grep -q 'Fox Tail skin: ready\.'; then echo "ok: the Fox Tail is ready"; else echo "FAIL: the Fox Tail is not ready"; fi | tee -a "$OUT/lines.txt"

say "the Spy as they are"
send "dsg_look target 1 loadout"; send "dsg_look spy 2 loadout"
fresh
send "dsg_watch"; sleep 3; send 'dsg_judge own "no disguise" "statue lost-6 title-letter"'; sleep 1

say "disguised as the target"
mark; send "dsg_watch"; disguise; sleep 3
send 'dsg_judge copy "disguised" "statue lost-6"'; send 'dsg_items "disguised"'; send 'dsg_aim'; sleep 1
check "the log says which title" 'Disguise: Test Spy copies the title of Test Target .*"Proud Target".* with its gradient, size 150%, Unusual effect superrare_burning1'
check "the log says which items" 'Disguise: Test Spy copies the items of Test Target .*: 2 of 2 worn, weapon 205'
check "the log says which skin" 'Disguise: Test Spy copies the skin of Test Target .*bot_soldier.mdl'
check "the log says which pet" 'Disguise: Test Spy copies the pet of Test Target'

say "cloaked on top of it"
send "dsg_cloak 1"; sleep 0.5; send "dsg_watch hidden"; sleep 3; send 'dsg_judge nothing "cloaked"'
send "dsg_cloak 0"; sleep 0.5; send "dsg_watch"; sleep 3; send 'dsg_judge copy "after the cloak" "statue lost-6 respawn-effect"'; sleep 1

say "the target changes their look, and takes all off"
send "dsg_look target 3"; sleep 2; send "dsg_watch"; sleep 2; mark; send 'dsg_judge copy "changed" "statue lost-6 respawn-effect skin title-letter"'
check "the new title is there" 'the title over the Spy says "New Title"'
send "dsg_look target 0"; sleep 2; send "dsg_watch hidden"; sleep 2; send 'dsg_judge nothing "a target with nothing"'
send "dsg_look target 1"; sleep 2; send "dsg_watch"; sleep 2; send 'dsg_judge copy "dressed again" "statue lost-6 respawn-effect"'; sleep 1

say "the disguise ends"
end off "taken off"
send "dsg_watch"; sleep 2; send 'dsg_judge own "own look is back" "statue lost-6 title-letter respawn-effect"'; sleep 1
fresh; disguise; sleep 2; end death "Spy dies"
fresh; disguise; sleep 2; end class "Spy changes class"
fresh; disguise; sleep 2; end team "Spy changes team"
fresh; disguise; sleep 2; end round "round ends" 10

say "the target dies"
fresh; disguise; sleep 2; send "dsg_end target-death"; sleep 1; send "dsg_watch"; sleep 2
send 'dsg_judge copy "the target is dead" "statue lost-6 respawn-effect"'; sleep 1
end off "taken off after that"

say "a disguise of another class"
fresh; disguise 1; sleep 2; send "dsg_watch"; sleep 2; send 'dsg_judge copy "as a Scout" "statue lost-6 respawn-effect skin"'; sleep 1
end off "Scout taken off"

say "the Golden skin"
fresh 4; send "dsg_watch"; disguise; sleep 3; send 'dsg_judge copy "Golden" "skin lost-6"'; sleep 1
end off "Golden taken off"

say "a custom weapon"
fresh; send "dsg_custom"; sleep 1; disguise; sleep 2; send 'dsg_items "custom weapon"'; sleep 1
end off "custom weapon taken off"

say "ten disguises"
fresh; mark; send 'dsg_left "before ten"'; sleep 1
for _ in {1..10}; do send "dsg_disguise 3"; sleep 4; send "dsg_end off"; sleep 1; done
sleep 3; send 'dsg_left "after ten"'; sleep 1
entities() { new | sed -nE "s/.*DSG info $1 ten: ([0-9]+) entities.*/\1/p" | tail -n 1; }
B=$(entities before) A=$(entities after)
if [[ -n $A && -n $B ]] && ((A <= B + 10)); then echo "ok: $B entities before ten disguises, $A after"; else echo "FAIL: ${B:-?} entities before ten disguises, ${A:-?} after"; fi | tee -a "$OUT/lines.txt"

say "a dance on a skin"
NET="Skins: a player's body was hidden with nothing over it"
dance() { fresh; send 'dsg_body target skin "before the dance"'; send "dsg_dance target"; sleep 2; send 'dsg_body target dance "in the dance"'; sleep 1; }
mark
dance; send "dsg_dance_end target"; sleep 1; send 'dsg_body target skin "after the dance"'; sleep 1
dance; send "dsg_class target 1"; send 'dsg_body target plain "a new class in the dance, at once"'; sleep 2; send 'dsg_body target plain "a new class in the dance"'; sleep 1
dance; send "dsg_resupply target"; sleep 1; send "dsg_dance_end target"; sleep 1; send 'dsg_body target skin "a resupply in the dance"'; sleep 1
dance; send "dsg_look target 0"; sleep 1; send "dsg_dance_end target"; sleep 0.3; send 'dsg_body target plain "the skin taken off in the dance, at once"'; sleep 2; send 'dsg_body target plain "the skin taken off in the dance"'; sleep 1
if new | grep -qF "$NET"; then echo "FAIL: a dance left a body hidden, and the net had to show it"; else echo "ok: no dance left a body hidden"; fi | tee -a "$OUT/lines.txt"
mark; send "dsg_fade target"; sleep 2; send 'dsg_body target plain "hidden with nothing over it"'; check "the log says so" "$NET"
send "dsg_fade target tank"; sleep 2; send 'dsg_body target covered "a tank over it"'
send "dsg_fade target untank"; sleep 2; send 'dsg_body target plain "the tank is gone"'; sleep 1

say "a skin whose files a player does not have"
sees() { send "dsg_sees $1 $2 $3 \"$4\""; }
files enemy 0; fresh 4; sleep 1
sees target enemy stand "Golden without the files"; sees target friend skin "Golden with the files"
files enemy 1; sleep 1; sees target enemy skin "Golden, everyone has the files"; sees target friend skin "Golden, everyone has the files"
files enemy 0; sleep 1; sees target enemy stand "Golden, the files are gone"
send "dsg_look target 0"; sleep 1; sees target enemy plain "the skin is off"
fresh; sleep 1; sees target enemy stand "a skin on the bones"; sees target friend skin "a skin on the bones"
disguise; sleep 3; sees spy enemy stand "a disguise with that skin"; sees spy target skin "a disguise with that skin"; sees spy friend nostand "a disguise with that skin"
send "dsg_end off"; sleep 1; sees spy enemy nostand "that disguise is off"; sleep 1
send "dsg_end target-death"; sleep 1; sees target enemy nostand "the player is dead"; sleep 1
files enemy 1

say "the Fox Tail"
send "dsg_model models/titan/fox_tail/fox_tail.mdl"
class() { fresh 5; send "dsg_class target $1"; sleep 0.5; send "dsg_look target 5"; sleep 1; send "dsg_body target tail \"the tail on class $1\""; sleep 0.5; }
for c in {1..9}; do class "$c"; done
send "dsg_look target 0"; sleep 1; send 'dsg_body target plain "the tail is off"'; sleep 1
fresh 5; send "dsg_resupply target"; sleep 1; send 'dsg_body target tail "the tail after a resupply"'; sleep 1
send "dsg_dance target"; sleep 2; send 'dsg_body target dance "a dance with the tail"'; send "dsg_dance_end target"; sleep 1; send 'dsg_body target tail "the tail after a dance"'; sleep 1
sees target enemy skin "the tail"; sees target friend skin "the tail"
files enemy 0; sleep 1; sees target enemy bare "the tail without the files"; sees target friend skin "the tail with the files"
disguise; sleep 3; sees spy enemy bare "a disguise with the tail, without the files"; sees spy target skin "a disguise with the tail"; files enemy 1; sleep 1
end off "the tail's disguise taken off"
fresh 5; mark; send "dsg_watch"; disguise; sleep 3; send 'dsg_judge copy "with the tail" "statue lost-6"'; send 'dsg_items "with the tail"'; sleep 1
check "the log says the tail" 'Disguise: Test Spy copies the Fox Tail of Test Target for the enemy team, on'
send "dsg_cloak 1"; sleep 0.5; send "dsg_watch hidden"; sleep 3; send 'dsg_judge nothing "cloaked with the tail"'
send "dsg_cloak 0"; sleep 0.5; send "dsg_watch"; sleep 3; send 'dsg_judge copy "the tail after the cloak" "statue lost-6 respawn-effect"'; sleep 1
send "dsg_end target-death"; sleep 1; send 'dsg_body target gone "the tail is off a dead player"'; send "dsg_watch"; sleep 2
send 'dsg_judge copy "the target with the tail is dead" "statue lost-6 respawn-effect"'; sleep 1
end off "the tail's disguise taken off after that"
fresh; send "dsg_look spy 5"; sleep 1; send "dsg_watch"; sleep 3; send 'dsg_judge own "the Spy has the tail" "statue lost-6 title-letter respawn-effect"'; sleep 1
send "dsg_watch"; disguise; sleep 3; send 'dsg_judge copy "the Spy with the tail, disguised" "statue lost-6 respawn-effect"'; sleep 1
send "dsg_end off"; sleep 2; send 'dsg_body spy tail "the Spy has the tail back"'; sleep 1
if grep -i 'fox_tail' "$LOG" | grep -iE 'error|missing|bad |wrong|mismatch|invalid|fail|cannot|can.t|unable|old' | head -n 5; then echo "FAIL: the server says something is wrong with the tail"; else echo "ok: the server says nothing bad of the tail"; fi | tee -a "$OUT/lines.txt"

say "the target leaves"
fresh; disguise; sleep 2; mark; send "dsg_end target-leaves"; sleep 1; send "dsg_watch"; sleep 2
# TF2 puts another player of that team in the disguise then, here the enemy, who wears nothing.
send 'dsg_judge clean "the target is gone"'; check "the disguise is of the next player" 'Disguise: Test Spy copies Test Enemy, who wears no title'; sleep 1
end off "taken off after they left"

if cat $SM/logs/errors_*.log 2>/dev/null | grep -E 'Exception reported|Blaming' | cut -c1-200; then echo "FAIL: a plugin made errors" | tee -a "$OUT/lines.txt"; fi
{ smlog | sed -nE 's/^L [^"]*\] DSG (ok|FAIL|info) /\1: /p'; cat "$OUT/lines.txt"; } >"$OUT/checks.txt"
smlog | grep -oE '(\[pets\] )?Disguise: .*' | sort | uniq -c | sort -rn >"$OUT/disguise-lines.txt" || true
cat "$OUT/checks.txt"; echo; cat "$OUT/disguise-lines.txt"
BAD=$(grep -c '^FAIL' "$OUT/checks.txt" || true) GOOD=$(grep -c '^ok' "$OUT/checks.txt" || true)
keep
{
	echo "**Spy disguises** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $GOOD right, $BAD wrong"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo
	echo '```'; cat "$OUT/disguise-lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0 && GOOD > 80)) || { echo "FAILED: $BAD checks, $GOOD right"; exit 1; }
say "PASSED"
