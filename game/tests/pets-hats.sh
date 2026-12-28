#!/bin/bash
# Mini Hats on a pet and on a building (titantf/titan#1998), with the real pets_tf2, buildinghats, titan-api and CBaseNPC on
# a real TF2 server. .github/workflows/pets-walk.yml runs it as root on a throwaway GitHub-hosted runner, never on a live
# server.
#
#   pets-hats.sh <out dir>
#
# pets-hats-api.py stands in for the website: what a player equips there reaches the game as it does live. Copies of the
# plugins are built for this test, and in them a bot called "Person <n>" is a player with a made-up SteamID. After every
# change pets-hats-test.sp counts the pets, hats and effects that are on the map.
# It also asks the pets plugin who is sent a pet while the Single Player round of Slender Fortress is on (#2965); the
# test plugin stands in for the mode.
# Not tested here: how a hat looks, whether the game asks the plugin at every update, and the website's own checks (mini-hats.test.ts).
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/pets-console LOG=/var/log/srcds.log MAP=ctf_2fort API=/tmp/pets-api PORT=18985
FROG=77 SOLDIER=47 # in pets.cfg: a pet whose hats stand on its model, and one whose head moves
say() { echo; echo "=== $*"; }
smlog() { cat $SM/logs/L*.log 2>/dev/null | tr -d '\r' || true; }
keep() {
	smlog >"$OUT/sourcemod.log"; cp $LOG "$OUT/console.log" 2>/dev/null || true; cp $API/requests.log "$OUT/" 2>/dev/null || true
	cat $SM/logs/errors_*.log >"$OUT/errors.log" 2>/dev/null || true; chmod -R a+rX "$OUT"
}
die() { echo "FAILED: $*"; smlog | tail -n 40; tail -n 40 "$LOG" 2>/dev/null || true; keep; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
mkdir -p "$OUT"

say "CBaseNPC" # as in pets-walk.sh
mkdir -p /tmp/npc
curl -fsSL --retry 3 -o /tmp/npc.tgz https://github.com/titantf/CBaseNPC/releases/download/1.15.4.130/cbasenpc1.15.4.130_linux.tar.gz
sha256sum -c <<<"1ebab01c44e800902466c086f2ad82c20194416dc86e43a20a913833ace26f62  /tmp/npc.tgz" || die "another CBaseNPC"
tar -xzf /tmp/npc.tgz -C /tmp/npc

say "the plugins" # first, as TF2 takes minutes to download
export VENDOR_CACHE=/var/cache/titan-vendor
mkdir -p /tmp/sm /tmp/src /tmp/plugins
bash "$ROOT/game/scripts/vendor.sh" fetch compiler /tmp/sm
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
as_player() { # file, text, what stands there in the test
	grep -qF "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3"
}
build() { # source
	(cd /tmp && $SPCOMP "$1" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -i/tmp/npc/addons/sourcemod/scripting/include \
		-o"/tmp/plugins/$(basename "$1" .sp).smx") || die "$(basename "$1") does not compile"
}
as_player "$SCRIPTING/titan-api.sp" '!IsFakeClient(client) && IsClientAuthorized(client)' 'IsHumanClient(client) && IsClientAuthorized(client)'
as_player "$SCRIPTING/titan-api/util.sp" '&& !IsFakeClient(client) && !IsClientSourceTV(client)' '&& (!IsFakeClient(client) || Test_IsPerson(client)) && !IsClientSourceTV(client)'
as_player "$SCRIPTING/titan-api/sessions.sp" 'GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true)' 'Test_SteamId(client, steamid, sizeof(steamid))'
cat >>"$SCRIPTING/titan-api/util.sp" <<'SP'

bool Test_IsPerson(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Person ", 7) == 0;
}

bool Test_SteamId(int client, char[] out, int maxlen)
{
	char name[16];
	GetClientName(client, name, sizeof(name));
	return FormatEx(out, maxlen, "7656119800000000%c", name[7]) == 17;
}
SP
SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-api.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "titan-api does not compile"; }
cp "$ROOT/game/tests/spy-disguise/bots.inc" /tmp/src/test-bots.inc
for plugin in pets_tf2 buildinghats; do
	cp -r "$ROOT/game/server/plugins/$plugin.sp" "$ROOT/game/server/plugins/$plugin" /tmp/src/
	as_player "/tmp/src/$plugin.sp" '#include <sourcemod>' $'#include <sourcemod>\n#include "test-bots.inc"'
	build "/tmp/src/$plugin.sp"
done
build "$ROOT/game/tests/pets-hats-test.sp"

say "the stand-in for the website"
mkdir -p $API; : >$API/requests.log
wears() { # person, slots: what they have equipped from now on
	local n=$1; shift
	(($# == 0)) || printf '%s\n' "$@" >$API/new
	(($# > 0)) || : >$API/new
	mv $API/new "$API/$n.txt"
}
wears 1 "pet $FROG"
python3 "$ROOT/game/tests/pets-hats-api.py" $PORT $API >$API/out.log 2>&1 &
trap "kill $! 2>/dev/null || true" EXIT
for _ in {1..20}; do curl -fsS --max-time 5 http://127.0.0.1:$PORT/players/76561198000000001/snapshot >/tmp/one.json 2>/dev/null && break; sleep 0.5; done
grep -q "\"loadout.slots.pet.pet.species\": \"$FROG\"" /tmp/one.json || { cat $API/out.log; die "the stand-in has no pet"; }

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/*.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
cp "$ROOT"/game/tf/addons/sourcemod/configs/{pets,buildinghats}.cfg $SM/configs/
cp -r /tmp/npc/addons/sourcemod/{extensions,gamedata} $SM/
mkdir -p $SM/logs $SM/data $SM/configs/titan
printf '"TitanAPI"\n{\n\t"base_url" "http://127.0.0.1:%s"\n\t"token" "gs_only_for_this_test_server"\n\t"allow_insecure" "1"\n}\n' $PORT >$SM/configs/titan/api.cfg
printf 'hostname "hats"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_waitingforplayers_cancel 1\nlog on\nsv_logecho 1\n' >$TF/cfg/server.cfg
chown -R tf2:tf2 $TF/addons $TF/cfg # SourceMod writes a config per plugin

say "the server"
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
lines() { smlog | wc -l; }
MARK=0
mark() { MARK=$(lines); }
wait_after() { # line, seconds, regex: in the plugin log after that line
	local end=$((SECONDS + $2))
	while ((SECONDS < end)); do
		smlog | tail -n +$(($1 + 1)) | grep -aE "$3" >/dev/null && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
BAD=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
says() { # what, regex: a line of the plugins since mark
	if wait_after "$MARK" 25 "$2"; then ok "$1"; else fail "$1"; smlog | tail -n +$((MARK + 1)) | tail -n 15; fi
}
silent() { # what, regex: no such line since mark
	if smlog | tail -n +$((MARK + 1)) | grep -aE "$2"; then fail "$1"; else ok "$1"; fi
}
look() { # what is on the map now, or with "sent" who is sent it
	local from kind=${1:-look}; from=$(lines)
	send "ph_$kind"
	wait_after "$from" 10 "PH $kind: " || die "the test plugin does not answer"
	smlog | tail -n +$((from + 1)) | grep -aoE "PH $kind: .*" | tail -n 1
}
sees() { # what, regex, seconds to get there (0: it must be so now), "sent" for that line
	local end=$((SECONDS + ${3:-25})) line
	while line=$(look "${4:-look}"); ! grep -qE "$2" <<<"$line" && ((SECONDS < end)); do sleep 1; done
	if grep -qE "$2" <<<"$line"; then ok "$1"; else fail "$1"; fi
	echo "    $line"
}
asked() { # person: the game has what they wear now
	local rev end=$((SECONDS + 40))
	rev=$(python3 -c 'import os, sys; print("%019d" % os.stat(sys.argv[1]).st_mtime_ns)' "$API/$1.txt")
	while ((SECONDS < end)); do
		grep -q "^GET /players/7656119800000000$1/snapshot 200 $rev" $API/requests.log && return 0
		sleep 1
	done
	fail "titan-api asks for the new loadout of Person $1"
}
cd $SRV
setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27015 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
wait_after 0 300 "PH loaded $MAP" || die "the test plugin did not load"
wait_after 0 60 '\[pets\] loaded v' || die "the pets did not load"
sleep 10
send "sm plugins list"; sleep 2
tr -d '\r' <$LOG | grep -aE '^ *[0-9]+ (<|")' | tee "$OUT/plugins.txt" || true
grep -iE '<(error|failed)' "$OUT/plugins.txt" && die "a plugin does not run"

NONE='0 hats, 0 on it, 0 drawn \[\], 0 effects \[\]'
THREE='3 hats, 3 on it, 3 drawn \[dueler_spy [-0-9.]+, xms_santa_hat_scout [-0-9.]+, wikicap_spy [-0-9.]+\], 1 effects \[superrare_burning1 on xms_santa_hat_scout\]'
HATS=("pethat1 dueler" "pethat2 bmoc hat superrare_burning1" "pethat3 wiki_cap")

say "a pet"
wears 2 "${HATS[@]}"
rounds() { tr -d '\r' <$LOG | grep -ac 'World triggered "Round_Start"' || true; }
before=$(rounds)
for person in "1 3" "2 9"; do # a Soldier and an Engineer
	send "ph_join $person"
	wait_after 0 20 "PH Person ${person% *} is in" || die "Person ${person% *} did not come in"
	asked "${person% *}"
done
# Half a minute after the first player the round starts and everybody spawns again, so the pet is away for a second.
for _ in {1..60}; do (($(rounds) > before)) && break; sleep 1; done
(($(rounds) > before)) || die "the round did not start"
sleep 3
sees "a pet without hats is out; someone with hats and no pet shows none" "look: 1 pets, $NONE"

say "three hats, one of them Unusual"
mark; wears 1 "pet $FROG" "${HATS[@]}"
says "the server log has the line" '\[pets\] hats: Person 1, 3 hats on Frog \(dueler, bmoc, wiki_cap\), 1 with an effect$'
sees "three hats stand on the pet in the order of the slots, and the second has its effect" "look: 1 pets, $THREE"

say "a fourth hat"
mark; wears 1 "pet $FROG" "${HATS[@]}" "pethat4 ghostly_gibus"
asked 1; sleep 7 # longer than the 3 seconds after which the plugin looks for missing hats
sees "the fourth is not put on, the three stay" "look: 1 pets, $THREE" 0
silent "and the log says nothing new" '\[pets\] hats: '

say "the hats taken off"
mark; wears 1 "pet $FROG"
sees "all hats and the effect are gone, the pet stays" "look: 1 pets, $NONE"
sleep 7
sees "and they do not come back" "look: 1 pets, $NONE" 0
silent "and the log says nothing of hats" '\[pets\] hats: '

say "the hats go with the pet"
mark; wears 1 "pet $FROG" "${HATS[@]}"
says "they are on again, with a line in the log" '\[pets\] hats: Person 1, 3 hats on Frog \(dueler, bmoc, wiki_cap\), 1 with an effect$'
sees "all three" "look: 1 pets, $THREE"
send "ph_die 1"
sees "the owner died: no pet, hat or effect is left" "look: 0 pets, $NONE" 3
send "ph_spawn 1"
sees "the owner is back: so are the pet and its three hats" "look: 1 pets, $THREE"

say "the Single Player round of Slender Fortress"
BOTH='sent: pet to 1 2, hats to 1 2, effect to 1 2$' OWNER='sent: pet to 1, hats to 1, effect to 1$'
send "ph_meet 1 2"
sees "another round: everybody is sent the pet, its hats and their effect" "$BOTH" 25 sent
mark; send "ph_alone 1"
says "the round starts, with a line in the server log" '\[pets\] Single Player round: its 2 players see only their own pet$'
sees "only the owner is sent them" "$OWNER" 25 sent
send "ph_die 1"; sees "the owner died" "look: 0 pets, $NONE" 3
send "ph_spawn 1"; sees "and is back with a new pet" "look: 1 pets, $THREE"
send "ph_meet 1 2"; sleep 2
sees "only the owner is sent the new one" "$OWNER" 25 sent
send "ph_out 2 1"
sees "the other one got out and is sent them" "$BOTH" 25 sent
send "ph_out 2 0"
sees "and in the round again is not" "$OWNER" 25 sent
send "ph_alone 0"
sees "the round is over: everybody is sent them" "$BOTH" 25 sent

say "other pets"
wears 1 "pet $SOLDIER" "${HATS[@]}"; asked 1
sees "another pet has them on, on a head that moves" "look: 1 pets, $THREE"
wears 1 "${HATS[@]}"; asked 1
sees "no pet in its slot: no hat is left" "look: 0 pets, $NONE"
mark; wears 1 "pet $FROG" "pethat3 cheaters_lament"
says "one hat, in the last slot" '\[pets\] hats: Person 1, 1 hat on Frog \(cheaters_lament\), 0 with an effect$'
sees "it is the only one" "look: 1 pets, 1 hats, 1 on it, 1 drawn \[all_halo [-0-9.]+\], 0 effects"
send "ph_leave 1"
sees "the owner left the server: nothing is left" "look: 0 pets, $NONE"

say "a building"
mark; send "ph_build 2"
wait_after "$MARK" 10 'PH Person 2 has a dispenser' || die "no dispenser"
sees "a dispenser, and the hats for a pet are not on it" "dispenser level [0-3], $NONE" 0
wears 2 "buildinghat1 dueler" "buildinghat2 bmoc hat superrare_burning1" "buildinghat3 wiki_cap" "buildinghat4 ghostly_gibus"
says "the server log has the line" '\[buildinghats\] hats: Person 2, 3 hats on a level [1-3] dispenser \(dueler, bmoc, wiki_cap\), 1 with an effect$'
sees "three hats stand on it at level 3, a fourth does not" "dispenser level 3, $THREE" 60
wears 2; asked 2
sees "taken off: none is left on the dispenser" "dispenser level 3, $NONE"
sees "and it has a random hat again" "free: 1 on" 25 free
wears 2 "buildinghat1 dueler" "buildinghat2 bmoc hat superrare_burning1" "buildinghat3 wiki_cap"
sees "on again" "dispenser level 3, $THREE"
send ph_wreck
sees "the dispenser is destroyed: no hat is left" "dispenser level 0, $NONE" 5

say "a building in Mann vs. Machine"
mark; send "changelevel mvm_decoy"
wait_after "$MARK" 180 'PH loaded mvm_decoy' || die "mvm_decoy did not load"
says "the plugin knows the mode" '\[buildinghats\] ready: equipped hats only'
sleep 10; mark; send "ph_join 2 9"
wait_after "$MARK" 20 'PH Person 2 is in' || die "Person 2 did not come in"
mark; send "ph_build 2"
wait_after "$MARK" 10 'PH Person 2 has a dispenser' || die "no dispenser"
says "the server log has the line" '\[buildinghats\] hats: Person 2, 3 hats on a level [1-3] dispenser \(dueler, bmoc, wiki_cap\), 1 with an effect$'
sees "three hats stand on it" "dispenser level 3, $THREE" 60
wears 2; asked 2
sees "taken off: none is left on the dispenser" "dispenser level 3, $NONE"
sleep 3
sees "and it gets no random hat" "free: 0 on" 0 free

errors=$(cat $SM/logs/errors_*.log 2>/dev/null | tr -d '\r' | grep -aE 'titan-api|pets_tf2|buildinghats' || true)
[[ -z $errors ]] && ok "no error of the three plugins" || { fail "errors of the plugins"; cut -c1-220 <<<"$errors" | head -n 30; }
smlog | grep -aE 'hats: Person|pet item: |PH (look|sent|Person)|Single Player round' | sed 's/^L \([^ ]*\) - \([0-9:]*\): */\1 \2 /' | tee "$OUT/lines.txt" || true
keep
{
	echo "**Mini Hats on a pet and a building** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
	echo
	sed 's/^/- /' "$OUT/checks.txt"
	echo
	echo '```'; cat "$OUT/lines.txt"; echo '```'
} >>"$GITHUB_STEP_SUMMARY"
send quit
((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
say "PASSED"
