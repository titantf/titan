#!/bin/bash
# Players who join, leave, come back, go to the spectators or go down in the middle of an MvM wave (titantf/titan#2760,
# #2761, #2762, #2764, #2767, #2769, #2771, #2804, #3604), with the real titan-mvm on a real TF2 server.
# .github/workflows/mvm-midwave.yml runs it as root on a throwaway GitHub-hosted runner, never on a live server.
#
#   mvm-midwave.sh <out dir> [modes]      modes: only the modes that are voted on or off (#3255, #3256, #3257)
#
# Up to four bots, "Mate 1" to "Mate 4", play a mission of three short waves. A copy of titan-mvm is built for this test:
# in it these bots are players, with an account that they still have when they come back. The rest of its code is what the
# servers have. TF2 itself keeps what a player spent by Steam id, which a bot does not have, so a mate who comes back has
# the full cash again. A player's own upgrades and spent cash after a reconnect are not tested here.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
FIFO=/run/midwave-console LOG=/var/log/srcds.log MAP=mvm_decoy MISSION=mvm_decoy_midwave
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
SCRIPTING=$ROOT/game/tf/addons/sourcemod/scripting
MVM=$SCRIPTING/titan-mvm
as_player() { # file, text, what stands there in the test
	grep -qF "$2" "$1" || die "$(basename "$1") has no \"$2\" any more"
	python3 -c 'import sys; f, a, b = sys.argv[1:]; t = open(f, encoding="utf-8").read(); open(f, "w", encoding="utf-8").write(t.replace(a, b))' "$1" "$2" "$3"
}
as_player "$MVM/globals.sp" 'IsClientInGame(client) && !IsFakeClient(client);' 'IsClientInGame(client) && (!IsFakeClient(client) || Test_Account(client) != 0);'
as_player "$MVM/chaos-effects.sp" 'IsClientInGame(client) && !IsFakeClient(client)' 'Mvm_IsHuman(client)'
for file in fast mods-respawn perks perks-menu scale-spend; do
	as_player "$MVM/$file.sp" 'GetSteamAccountID(client)' 'Test_Account(client)'
done
cat >>"$MVM/globals.sp" <<'SP'

/** The account of a bot named "Mate <n>", 0 for anyone else. */
int Test_Account(int client)
{
	char name[16];
	return GetClientName(client, name, sizeof(name)) && strncmp(name, "Mate ", 5) == 0 ? 100 + StringToInt(name[5]) : 0;
}
SP
cat >>"$MVM/perks-menu.sp" <<'SP'

int Test_Offers(int client)
{
	return g_iPerkOffers[client];
}
SP
as_player "$MVM/perks.sp" $'\tPerksMenu_Init();' $'\tPerksMenu_Init();\n\tRegServerCmd("mw_perks", Test_Perks);\n\tRegServerCmd("mw_use", Test_Use);\n\tRegServerCmd("mw_chaos", Test_Chaos);\n\tRegServerCmd("mw_fastvote", Test_FastVote);'
cat >>"$MVM/perks.sp" <<'SP'

/** mw_perks: the perks of everyone, and what they used of them in this wave. */
public Action Test_Perks(int args)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvm_IsHuman(client))
		{
			continue;
		}
		int levels;
		for (int perk = 0; perk < PERKS_COUNT; perk++)
		{
			levels += Perks_Level(client, perk);
		}
		int used[2];
		PerksEffects_GetUsed(client, used);
		LogMessage("MW perks %d: offers %d levels %d winds %d risen %d", Test_Account(client) - 100, Test_Offers(client), levels, used[0], used[1]);
	}
	LogMessage("MW perks done");
	return Plugin_Handled;
}

/** mw_use: everyone has used their Second Wind and Phoenix. */
public Action Test_Use(int args)
{
	int used[2] = { 1, 1 };
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			PerksEffects_SetUsed(client, used);
		}
	}
	return Plugin_Handled;
}
SP
cat >>"$MVM/fast.sp" <<'SP'

/** mw_fastvote: the vote that turns Fast mode on has passed. */
public Action Test_FastVote(int args)
{
	g_bFastVoteOn = true;
	Fast_Result(true);
	return Plugin_Handled;
}
SP
cat >>"$MVM/chaos.sp" <<'SP'

/** mw_chaos <0 | 1>: Chaos mode without the vote, with the defenders' Low Gravity picked. */
public Action Test_Chaos(int args)
{
	if (GetCmdArgInt(1) != 0)
	{
		Chaos_TurnOn();
		g_iChaosRed |= 1 << CHAOS_RED_GRAVITY;
	}
	else
	{
		Chaos_TurnOff("the test");
	}
	return Plugin_Handled;
}
SP
SPCOMP=/tmp/sm/addons/sourcemod/scripting/spcomp64
SPCOMP=$SPCOMP SM_INCLUDE=/tmp/sm/addons/sourcemod/scripting/include bash "$ROOT/game/scripts/compile.sh" --out /tmp/plugins titan-api.sp titan-mvm.sp >/tmp/compile.log 2>&1 \
	|| { tail -n 60 /tmp/compile.log; die "the plugins do not compile"; }
build() { (cd /tmp && $SPCOMP "$1" -i"$SCRIPTING" -i/tmp/sm/addons/sourcemod/scripting/include -i"$SCRIPTING/include" -o"/tmp/plugins/$(basename "$1" .sp).smx") || die "$(basename "$1") does not compile"; }
build "$ROOT/game/server/plugins/tf2attributes.sp"
build "$ROOT/game/tests/mvm-midwave-test.sp"

tf2_server
for a in metamod sourcemod ripext; do bash "$ROOT/game/scripts/vendor.sh" fetch $a $TF; done
rm -f $SM/plugins/{nextmap,randomcycle,rockthevote,nominations,mapchooser}.smx
cp /tmp/plugins/{titan-api,titan-mvm,tf2attributes,mvm-midwave-test}.smx $SM/plugins/
cp -r "$ROOT"/game/tf/addons/sourcemod/{gamedata,translations} $SM/
# tf_econ_data, the release the servers have (game/server/setup-addons.sh); its gamedata is the repo's
curl -fsSL --retry 3 -o $SM/plugins/tf_econ_data.smx https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10/tf_econ_data.smx
sha256sum -c <<<"80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67  $SM/plugins/tf_econ_data.smx" || die "another tf_econ_data"
mkdir -p $SM/logs $SM/data $TF/scripts/population
{
	printf 'WaveSchedule\n{\n\tStartingCurrency 5000\n'
	for _ in 1 2 3; do
		printf '\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n'
		printf '\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount 4\n\t\t\tMaxActive 4\n\t\t\tSpawnCount 1\n\t\t\tTotalCurrency 100\n\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass Scout\n\t\t\t\tSkill Easy\n\t\t\t}\n\t\t}\n\t}\n'
	done
	printf '}\n'
} >$TF/scripts/population/$MISSION.pop
chown -R tf2:tf2 $TF/addons $TF/scripts

say "the server"
printf 'hostname "middle of a wave"\nsv_lan 1\nmp_timelimit 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_idledealmethod 0\ntf_bot_quota 0\nsv_cheats 0\nlog on\nsv_logecho 1\ntitan_mvm_unstick 0\n' >$TF/cfg/server.cfg
chown tf2:tf2 $TF/cfg/server.cfg
: >$LOG; mkfifo $FIFO; exec 9<>$FIFO
send() { echo "$1" >&9; }
MARK=0
mark() { MARK=$(smlog | wc -l); }
new() { smlog | tail -n +$((MARK + 1)); } # the plugin log since mark
wait_new() { # seconds, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		grep -qE "$2" <<<"$(new)" && return 0
		pgrep -x srcds_linux >/dev/null || die "the server stopped"
		sleep 1
	done
	return 1
}
BAD=0
ok() { echo "ok: $1" | tee -a "$OUT/checks.txt"; }
fail() { echo "FAIL: $1" | tee -a "$OUT/checks.txt"; BAD=$((BAD + 1)); }
check() { if wait_new 15 "$2"; then ok "$1"; else fail "$1"; new | grep -E 'time:|MvM scale|titan-mvm:' | tail -n 5 || true; fi; } # what, regex since mark
never() { if grep -E "$2" <<<"$(new)"; then fail "$1"; else ok "$1"; fi; }

SEEN=""
ask() { # command, last line of its answer, which goes to SEEN
	local from end=$((SECONDS + 20))
	from=$(smlog | wc -l)
	send "$1"
	while ((SECONDS < end)); do
		sleep 0.5
		SEEN=$(smlog | tail -n +$((from + 1)))
		[[ $SEEN == *"$2"* ]] && return 0
	done
	die "no answer to $1"
}
look() { ask mw_look "MW look done"; }
until_seen() { # seconds, regex, command, last line
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		ask "$3" "$4"
		grep -qE "$2" <<<"$SEEN" && return 0
		sleep 1
	done
	return 1
}
becomes() { # seconds, what, mate, regex
	if until_seen "$1" "MW mate $3: $4" mw_look "MW look done"; then ok "$2"; else fail "$2"; grep -E "MW (mate $3|respawns):" <<<"$SEEN" || true; fi
}
stays() { # seconds, what, mate, regex
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		look
		grep -qE "MW mate $3: $4" <<<"$SEEN" || { fail "$2"; grep "MW mate $3:" <<<"$SEEN" || true; return 0; }
		sleep 1
	done
	ok "$2"
}
perks() { # seconds, what, mate, regex
	if until_seen "$1" "MW perks $3: $4" mw_perks "MW perks done"; then ok "$2"; else fail "$2"; grep "MW perks $3:" <<<"$SEEN" || true; fi
}
cash() { sed -n "s/.*MW mate $1: .* cash \([0-9-]*\) .*/\1/p" <<<"$SEEN"; } # of the last look
same_cash() { # what, two mates
	look
	local a b
	a=$(cash "$2") b=$(cash "$3")
	if [[ -n $a && $a == "$b" ]]; then ok "$1 ($a)"; else fail "$1 (mate $2 has ${a:-none}, mate $3 has ${b:-none})"; fi
}
UP='team 2 alive 1 ' DOWN='team 2 alive 0 '
phase() { until_seen "$1" "MW look done: $2" mw_look "MW look done"; } # seconds, setup or wave
join() { send "mw_join $1 $2"; }
gone() { send "mw_leave $1"; until_seen 15 "MW mate $1: gone" mw_look "MW look done" || die "mate $1 does not leave"; sleep 2; }
spec() { send "mw_spec $1"; until_seen 10 "MW mate $1: team 1 " mw_look "MW look done" || die "mate $1 is not a spectator"; sleep 3; } # TF2: one team change in 2 s
red() { send "mw_red $1"; }
kill_mate() { send "mw_kill $1"; until_seen 15 "MW mate $1: $DOWN" mw_look "MW look done" || die "mate $1 does not go down"; }
load() { send "mw_robots 0"; send "tf_mvm_popfile $MISSION"; sleep 8; phase 60 setup || die "the mission does not load"; mark; }
fight() {
	phase 60 setup || die "no setup before the wave"
	sleep 6; mark; send mw_wave
	wait_new 20 'MW wave runs' && return 0
	send mw_wave
	wait_new 40 'MW wave runs' || die "the wave does not start"
}
win() { mark; send "mw_robots 1"; wait_new 90 'time: wave [0-9]+ of .* won in' || die "the wave is not won"; send "mw_robots 0"; }
mod() { mark; send "sm_mvmmod $1 $2"; wait_new 10 "run modifier .* $2 \(" || die "the modifier $1 does not go $2"; }

start() {
	mark; cd $SRV
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -nohltv -port 27035 +ip 0.0.0.0 +sv_lan 1 +maxplayers 32 +map $MAP" /dev/null <$FIFO >>$LOG 2>&1 &
	for _ in {1..30}; do pgrep -x srcds_linux >/dev/null && break; sleep 1; done # it takes a moment to start
	wait_new 300 'MW loaded' || die "the test plugin did not load"
}
errors() { # the lines for the summary, and no script errors
	smlog | grep -E 'time: |MvM scale: |titan-mvm: |MW wave|joined while' | sed 's/^L [^ ]* - \([0-9:]*\): */\1 /' | cut -c1-240 >"$OUT/lines.txt" || true
	cat $SM/logs/errors_*.log 2>/dev/null | cut -c1-220 | sort | uniq -c | head -n 30 || true
	if grep -qE 'titan-mvm|midwave' <<<"$(cat $SM/logs/errors_*.log 2>/dev/null || true)"; then fail "no script errors"; else ok "no script errors"; fi
}
finish() {
	keep
	{
		echo "**MvM: players in the middle of a wave** (TF2 $(sed -n 's/^PatchVersion=//p' $TF/steam.inf | tr -d '\r')): $( ((BAD)) && echo "$BAD wrong" || echo passed)"
		echo
		sed 's/^/- /' "$OUT/checks.txt"
		echo
		echo '```'; head -n 150 "$OUT/lines.txt"; echo '```'
	} >>"$GITHUB_STEP_SUMMARY"
	send quit
	((BAD == 0)) || { echo "FAILED: $BAD checks"; exit 1; }
	say "PASSED"
	exit 0
}

modes() { # a mode that is voted on or off while the run counts
	say "modes: records" # #3255
	load; fight; win
	check "a run without modes is ranked" 'time: wave 1 of .* won in .*, ranked$'
	load
	send "titan_mvm_fast 1"
	becomes 40 "Fast mode gives 30,000" 1 "$UP""cash 30000 "
	send "titan_mvm_fast 0"
	fight
	check "Fast mode off again: its cash is still there, so the run is not ranked" 'time: the run is no longer ranked: '
	win
	check "and its time neither" 'time: wave 1 of .* won in .*, not ranked: '
	load; fight
	mark; send "mw_chaos 1"
	check "Chaos comes on in a wave: the run is not ranked" 'time: the run is no longer ranked: '
	send "mw_chaos 0"
	win
	check "also when it is off before the wave ends" 'time: wave 1 of .* won in .*, not ranked: '

	say "modes: Chaos and the same mission from the start" # #3256
	load; send "mw_chaos 1"
	fight
	becomes 10 "mate 1 has the low gravity of Chaos in this run" 1 "$UP"'.* gravity 0\.50'
	load; fight; sleep 3
	stays 3 "the next run starts without the effect" 1 "$UP"'.* gravity 1\.00'
	send "mw_chaos 0"

	say "modes: a Fast mode vote ends in a wave" # #3257
	load; fight
	send mw_fastvote; sleep 2
	stays 3 "it changes nothing: the cash stays" 1 "$UP"'cash [0-9]{4} '
	send "titan_mvm_fast 0"
}

start
sleep 10; send "titan_mvm_scale_progress 2"
join 1 soldier; join 2 heavyweapons
for n in 1 2; do until_seen 40 "MW mate $n: $UP" mw_look "MW look done" || die "mate $n did not come in"; done
if [[ ${2:-} == modes ]]; then modes; errors; finish; fi
load

say "wave 1: cash and robot scaling" # #2767
for n in 1 2; do becomes 40 "mate $n has the starting cash" $n "$UP""cash 5000 "; done
sleep 3; send "mw_spend 1 2000"; sleep 3
fight
check "the robots know what the team spent" 'MvM scale progress wave 1: .*; 1000 credits spent per defender'
mark; gone 1
check "one leaves: the robots are for 1 defender" 'MvM scale: 1 defenders'
mark; join 1 soldier
check "they come back: for 2" 'MvM scale: 2 defenders'
# The first robot of the wave dropped its 25 for everybody by now
becomes 40 "they play in the same wave, with the cash of the mission" 1 "$UP""cash 50[0-9][0-9] "
same_cash "and with the cash of the others" 1 2
mark; join 3 pyro
check "one more in the middle of the wave: for 3" 'MvM scale: 3 defenders'
becomes 40 "a late joiner plays in the same wave" 3 "$UP"
same_cash "a late joiner has the cash of the others" 3 2
mark; spec 2
check "one goes to the spectators: for 2" 'MvM scale: 2 defenders'
mark; red 2
check "and back: for 3" 'MvM scale: 3 defenders'
becomes 40 "and plays again" 2 "$UP"
kill_mate 2
becomes 45 "without a modifier they respawn after the spectators" 2 "$UP"
win
check "the wave is won, the run stays valid" 'time: wave 1 of .* won in '
never "nobody made the run invalid" 'run invalid|, invalid'
sleep 3
same_cash "the late joiner has the wave's cash too" 3 2

say "perks" # #2769, #2771
for n in 1 2 3; do perks 20 "mate $n may pick a perk" $n 'offers [1-9] levels 0 '; done
gone 1; join 1 soldier
perks 40 "who comes back before the wave may still pick" 1 'offers [1-9] levels 0 '
spec 2; gone 3
fight
check "what somebody spent before they left still counts" 'MvM scale progress wave 2: .*; 2000 credits spent per defender'
perks 10 "nobody picked: the wave gives the first perk" 1 'offers 0 levels 1 '
perks 10 "also to a spectator" 2 'offers 0 levels 1 '
join 3 pyro; red 2
perks 40 "and to who was away" 3 'offers 0 levels 1 '
becomes 40 "the spectator plays again" 2 "$UP"
send mw_use; sleep 1
gone 1; join 1 soldier
perks 40 "a used Second Wind and Phoenix stay used after a reconnect, the perk stays" 1 'offers 0 levels 1 winds 1 risen 1'

say "Fast mode" # #2761
send "titan_mvm_fast 1"
for n in 1 2 3; do becomes 40 "mate $n has 30,000" $n "$UP""cash 30000 "; done
spec 2; red 2
becomes 10 "still after the spectators" 2 'team 2 alive . cash 30000 '
sleep 3; red 3; sleep 2
becomes 5 "still after jointeam red on RED" 3 "$UP""cash 30000 "
gone 3; join 3 pyro
becomes 40 "still after a reconnect" 3 "$UP""cash 30000 "
join 4 demoman
becomes 40 "a late joiner has them too" 4 "$UP""cash 30000 "
send "titan_mvm_fast 0"
win; sleep 3
same_cash "after the wave the late joiner has what the others have" 4 1

say "No Respawns" # #2760, #2762, #2764
send "titan_mvm_perks 0" # Phoenix would bring them back
gone 4; load
for n in 1 2 3; do until_seen 40 "MW mate $n: $UP" mw_look "MW look done" || die "mate $n is not back"; done
mod norespawns on
spec 2
send "mw_spend 1 3000"; sleep 3
fight
check "what was bought before the wave counts for the robots" 'MvM scale progress wave 1: .*; 1500 credits spent per defender'
sleep 20 # TF2's next respawn is now a day away
red 2
becomes 10 "who comes from the spectators plays at once" 2 "$UP"
join 4 demoman
becomes 20 "a late joiner plays at once" 4 "$UP"
kill_mate 3
stays 12 "who went down stays down" 3 "$DOWN"
spec 3; red 3; sleep 2
stays 5 "also after the spectators" 3 "$DOWN"
mark; gone 3; join 3 pyro
check "also after a reconnect" 'Mate 3 went down before they left, they stay down'
sleep 3
stays 8 "and they do not come back later" 3 "$DOWN"
send "mw_revive 3"
becomes 5 "a revive brings them back" 3 "$UP"
stays 5 "and they stay" 3 "$UP"
gone 4; join 4 demoman
becomes 20 "who left alive plays again" 4 "$UP"
stays 5 "and stays" 4 "$UP"
for n in 1 2 3; do kill_mate $n; done
sleep 3; mark; gone 4
check "the last one standing leaves: the wave is lost" 'every defender is down under No Respawns \(3\), the wave is lost'
for n in 1 2 3; do becomes 60 "mate $n is back for the next try" $n "$UP"; done
fight
check "after the lost wave it does not count any more: TF2 took it back" 'MvM scale progress wave 1: .*; 0 credits spent per defender'
sleep 15; kill_mate 2; win
ok "the next try can be won"
becomes 10 "who was down when the wave was won is down again" 2 "$DOWN" # #4956
stays 8 "and stays down" 2 "$DOWN"
send "mw_revive 2"
becomes 5 "until a revive" 2 "$UP"
sleep 5; mod norespawns off
fight; kill_mate 1
becomes 45 "after No Respawns the respawns work again" 1 "$UP"

say "Hardcore" # #2760, #2762, #3604
load; mod hardcore on
join 4 scout
until_seen 40 "MW mate 4: $UP" mw_look "MW look done" || die "mate 4 is not back"
fight; sleep 15
kill_mate 4
stays 20 "a Scout who went down stays down, also after the freeze cam" 4 "$DOWN"
send "mw_buyback 4"; sleep 1
stays 3 "and does not buy back in" 4 "$DOWN"
kill_mate 1
mark; gone 1; join 1 soldier
check "who went down stays down after a reconnect" 'Mate 1 went down before they left, they stay down'
sleep 3
stays 6 "until the wave ends" 1 "$DOWN"
win
becomes 25 "the wave's end brings them back" 1 "$UP"
becomes 25 "the Scout too" 4 "$UP"
gone 4
sleep 5; mod hardcore off

say "low gravity ends for everyone" # #2804
mod gravity on
for n in 1 2; do becomes 30 "mate $n has low gravity" $n "$UP"'.* gravity 0\.40'; done
spec 2; mod gravity off
becomes 5 "it is gone when the modifier ends" 1 '.* gravity 1\.00'
red 2
becomes 45 "also for who was a spectator then" 2 "$UP"'.* gravity 1\.00'
fight; kill_mate 2
becomes 45 "after Hardcore the respawns work again" 2 "$UP"
send "mw_chaos 1"
for n in 1 2; do becomes 10 "mate $n has the low gravity of Chaos" $n "$UP"'.* gravity 0\.50'; done
spec 2; send "mw_chaos 0"
becomes 5 "it is gone when Chaos ends" 1 '.* gravity 1\.00'
red 2
becomes 45 "also for who was a spectator then (Chaos)" 2 "$UP"'.* gravity 1\.00'

modes

say "an invalid run, and nobody left"
load; send 'sm_slap "Mate 1" 0'
check "a staff command before the run" 'time: run invalid, command \(sm_slap\), wave 0$'
fight
gone 1; join 1 soldier
becomes 40 "they left and came back" 1 "$UP"
win
check "the run is still invalid" 'time: wave 1 of .* won in .*, invalid'
sleep 3; fight
for n in 1 2 3; do gone $n; done
sleep 10; mark; join 1 soldier
check "everyone left and one came back: the robots are for 1 defender" 'MvM scale: 1 defenders'
becomes 60 "they play" 1 "$UP"
look
grep -q 'MW look done: wave' <<<"$SEEN" || fight
win
ok "and win the wave"

errors

# A mate who was a spectator hangs in TF2's dying state here, and the test plugin helps them out of it. That is only right if
# it is not titan-mvm that keeps them there. It depends on what the mates did before (run 52069518065), so this takes a new
# server without titan-mvm and the steps of wave 1 up to there.
if grep -q 'hangs in the dying state' <<<"$(smlog)"; then
	say "wave 1 on a new server without titan-mvm"
	send quit
	for _ in {1..30}; do pgrep -x 'srcds_linux|script' >/dev/null || break; sleep 1; done
	pkill -9 -x 'srcds_linux|script' || true
	rm $SM/plugins/titan-mvm.smx
	start
	sleep 10
	join 1 soldier; join 2 heavyweapons
	for n in 1 2; do until_seen 40 "MW mate $n: $UP" mw_look "MW look done" || die "mate $n did not come in"; done
	load; sleep 6
	fight; sleep 1
	gone 1; sleep 1; join 1 soldier
	until_seen 40 "MW mate 1: $UP" mw_look "MW look done" || die "mate 1 is not back"
	join 3 pyro
	until_seen 40 "MW mate 3: $UP" mw_look "MW look done" || die "mate 3 is not there"
	spec 2; sleep 1; red 2; sleep 1
	until_seen 40 "MW mate 2: $UP" mw_look "MW look done" || die "mate 2 is not back"
	mark; kill_mate 2
	until_seen 45 "MW mate 2: $UP" mw_look "MW look done" || die "mate 2 does not respawn"
	new | grep 'MW mate 2' || true
	if grep -q 'MW mate 2 hangs in the dying state' <<<"$(new)"; then ok "a mate hangs in the dying state without titan-mvm too"
	else fail "only with titan-mvm a mate hangs in the dying state"; fi
fi
finish
