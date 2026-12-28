#!/bin/bash
# What recording SourceTV demos costs a TF2 server (titantf/titan#259, step 1). .github/workflows/demo-cost.yml runs it as
# root on a throwaway GitHub-hosted runner, never on a live server.
#
#   demo-cost.sh <normal | mvm> <pairs> <seconds> <out dir>
#
# normal  12 against 12 bots on koth_viaduct
# mvm     10 bots on RED against 22 robots in a wave without an end on mvm_decoy: all 32 slots, SourceTV has the 33rd
# items_normal, items_mvm   the same games with our items on the bots, one demo each (demo-items/demo-items.sh)
#
# Each session is a new server: the bots come in, they play for WARM seconds, then <seconds> are measured. Sessions go off
# on, on off, off on ..., so a machine that gets slower counts for both. After each one the map changes while a demo
# records, as that is where SourceTV may crash. A server that stops before `quit` is a crash.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && $(id -u) == 0 && ! -e /srv/tf2 ]] || { echo "only as root on a fresh GitHub-hosted runner"; exit 2; }
CASE=$1 PAIRS=$2 WINDOW=$3 OUT=$4
[[ $CASE =~ ^(items_)?(normal|mvm)$ && $PAIRS =~ ^([2-9]|1[0-9])$ && $WINDOW =~ ^[1-9][0-9]{1,2}$ ]] || { echo "usage: demo-cost.sh <normal | mvm | items_normal | items_mvm> <2-19 pairs> <10-999 seconds> <out dir>"; exit 2; }
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
WARM=45 LAST_START=$((105 * 60)) # no new pair after this; the job has 130 minutes
FIFO=/run/cost-console WORK=/tmp/demo-cost TRACE=/sys/kernel/tracing LOG=/dev/null PID=
mkdir -p "$OUT" $WORK
say() { echo; echo "=== $*"; }
report() { python3 $WORK/cost.py report "$OUT" "$CASE" "$WINDOW" | tee "$OUT/report.md"; }
die() { echo "FAILED: $*"; tail -n 60 "$LOG" 2>/dev/null || true; [[ ! -s $OUT/order.txt ]] || { report || true; cat "$OUT/report.md" >>"$GITHUB_STEP_SUMMARY"; }; chmod -R a+rX "$OUT"; exit 1; }
. "$ROOT/game/tests/tf2-server.sh"
SM=$TF/addons/sourcemod
ITEMS= RATE=16
[[ $CASE != items_* ]] || . "$ROOT/game/tests/demo-items/demo-items.sh"

if [[ $CASE == mvm ]]; then MAP=mvm_decoy RED=10 BLU=0 ALL=32; else MAP=koth_viaduct RED=12 BLU=12 ALL=24; fi
CLASSES=(scout soldier pyro demoman heavyweapons engineer medic sniper spy soldier demoman scout)

# The plugin says who is in the game, and starts the MvM wave with only bots on RED (as mvm-invalid-test.sp does).
cat >$WORK/demo-cost.sp <<'SP'
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>

bool g_bWave;
int g_iWait;

public Plugin myinfo = { name = "Titan test: cost of demos", author = "Titan", description = "Counts players, starts the wave", version = "1.0.0", url = "https://titan.tf" };

public void OnPluginStart()
{
	RegServerCmd("dc_wave", Command_Wave);
	RegServerCmd("dc_say", Command_Say);
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	g_bWave = false;
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	PrintToServer("DC map up %s", map);
}

Action Command_Wave(int args)
{
	g_bWave = true;
	g_iWait = 0;
	return Plugin_Handled;
}

Action Command_Say(int args)
{
	char text[64];
	GetCmdArgString(text, sizeof(text));
	PrintToServer("DC mark %s", text);
	return Plugin_Handled;
}

bool Fighting()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource != -1 && GameRules_GetRoundState() == RoundState_RoundRunning
		&& !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}

Action Tick(Handle timer)
{
	int teams[4], alive, tv;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		if (IsClientSourceTV(client))
		{
			tv++;
			continue;
		}
		teams[GetClientTeam(client) & 3]++;
		if (IsPlayerAlive(client))
		{
			alive++;
		}
	}
	bool fights = g_bWave && Fighting();
	if (g_bWave && !fights && --g_iWait < 0)
	{
		g_iWait = 8;
		FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
		GameRules_SetProp("m_bAwaitingReadyRestart", 0);
		GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
		PrintToServer("DC the wave is asked to start");
	}
	PrintToServer("DC state red=%d blu=%d other=%d alive=%d tv=%d max=%d wave=%d", teams[2], teams[3], teams[0] + teams[1], alive, tv, MaxClients, fights);
	return Plugin_Continue;
}
SP

cat >$WORK/cost.py <<'PY'
import glob, json, math, os, re, statistics as st, struct, subprocess, sys, time

HZ = os.sysconf("SC_CLK_TCK")
BUDGET = 15.0  # ms: 66.67 frames a second
T95 = [0, 12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10]


def offset(lib, names):
    """Where the first known function of <names> is in the file."""
    symbols = {}
    for more in (["-D"], []):
        for line in subprocess.run(["nm", *more, lib], capture_output=True, text=True).stdout.splitlines():
            part = line.split()
            if len(part) == 3 and part[1] in "tTwW":
                symbols[part[2]] = int(part[0], 16)
    at = next((symbols[name] for name in names if name in symbols), None)
    if at is None:
        sys.exit(f"none of {names} in {lib}")
    for line in subprocess.run(["readelf", "-lW", lib], capture_output=True, text=True).stdout.splitlines():
        part = line.split()
        if part and part[0] == "LOAD":
            where, start, size = int(part[1], 16), int(part[2], 16), int(part[4], 16)
            if start <= at < start + size:
                print(hex(at - start + where))
                return
    sys.exit("no segment has it")


def loop_ms():
    """The same small work each time: how fast the machine is now."""
    times = []
    for _ in range(5):
        start, x = time.perf_counter(), 0
        for i in range(2_000_000):
            x = (x * 31 + i) & 0xFFFFFFFF
        times.append((time.perf_counter() - start) * 1000)
    return st.median(times)


def look(pid):
    stat = open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()
    run, wait = open(f"/proc/{pid}/task/{pid}/schedstat").read().split()[:2]
    cpu = [int(n) for n in open("/proc/stat").readline().split()[1:9]]
    return {"at": time.monotonic(), "cpu": (int(stat[11]) + int(stat[12])) / HZ, "main": int(run) / 1e9, "wait": int(wait) / 1e9, "steal": cpu[7], "all": sum(cpu)}


def memory(pid):
    text = open(f"/proc/{pid}/status").read()
    return [int(re.search(key + r":\s+(\d+)", text)[1]) / 1024 for key in ("VmRSS", "VmHWM")]


def measure(pid, seconds, demo, out):
    size = lambda: os.path.getsize(demo) if demo else 0
    a, bytes_a, rss = look(pid), size(), []
    while time.monotonic() < a["at"] + seconds:
        time.sleep(min(5, max(0.01, a["at"] + seconds - time.monotonic())))
        rss.append(memory(pid)[0])
    b = look(pid)
    span = b["at"] - a["at"]
    share = lambda key: 100 * (b[key] - a[key]) / span
    json.dump({"span": span, "cpu": share("cpu"), "main": share("main"), "wait": share("wait"), "rss": st.mean(rss), "peak": memory(pid)[1],
        "steal": 100 * (b["steal"] - a["steal"]) / max(1, b["all"] - a["all"]), "demo_rate": (size() - bytes_a) / span}, open(out, "w"))


def frames(trace):
    """Time in each function between its in and its out."""
    open_at, took, starts = {}, {}, []
    for line in open(trace, errors="replace"):
        found = re.search(r"\s(\d+\.\d+): (\w+)_(in|out):", line)
        if not found:
            continue
        at, name, way = float(found[1]), found[2], found[3]
        if way == "in":
            open_at.setdefault(name, []).append(at)
            if name == "frame":
                starts.append(at)
        elif open_at.get(name):
            took.setdefault(name, []).append((at - open_at[name].pop()) * 1000)
    result = {}
    ms = sorted(took.get("frame", []))
    if len(ms) > 100:
        result = {"frame": st.mean(ms), "p95": ms[int(len(ms) * 0.95)], "p99": ms[int(len(ms) * 0.99)], "worst": ms[-1],
            "over": 100 * sum(x > BUDGET for x in ms) / len(ms), "fps": (len(starts) - 1) / (starts[-1] - starts[0])}
        if took.get("tv"):
            result["tv"] = sum(took["tv"]) / len(ms)
    return result


def header(demo):
    data = open(demo, "rb").read(1072)
    if data[:7] != b"HL2DEMO" or len(data) < 1072:
        return {}
    length, ticks, count = struct.unpack("<fii", data[1056:1068])
    return {"length": length, "ticks": ticks, "snapshots": count}


def finish(name, out, demo):
    """One json for a session, out of its pieces."""
    at = f"{out}/{name}"
    data = json.load(open(at + ".json"))
    if os.path.exists(at + ".trace"):
        data.update(frames(at + ".trace"))
        os.remove(at + ".trace")
    text = open(at + ".log", errors="replace").read().replace("\r", "")
    part = text.split("DC mark start", 1)[-1].split("DC mark end", 1)[0]
    seen = [dict((k, int(v)) for k, v in re.findall(r"(\w+)=(\d+)", line)) for line in part.splitlines() if line.startswith("DC state")]
    if seen:
        data["players"] = min(s["red"] + s["blu"] + s["other"] for s in seen)
        data["alive"] = st.mean(s["alive"] for s in seen)
        data["sourcetv"], data["slots"] = min(s["tv"] for s in seen), seen[-1]["max"]
        data["fights"] = 100 * st.mean(s["wave"] for s in seen)
    if demo and os.path.exists(demo):
        data["demo"] = os.path.getsize(demo)
        data.update(header(demo))
        for tool, args in {"gzip": ["gzip", "-6"], "zstd": ["zstd", "-q", "-3"]}.items():
            start = time.monotonic()
            with open("/tmp/demo.packed", "wb") as packed:
                done = subprocess.run([*args, "-c", demo], stdout=packed).returncode == 0
            if done:
                data[tool], data[tool + "_s"] = os.path.getsize("/tmp/demo.packed") / data["demo"], time.monotonic() - start
    json.dump(data, open(at + ".json", "w"), indent=1)


def report(out, case, window):
    order = [line.split() for line in open(f"{out}/order.txt")]
    rows, crashes = [], []
    for name, mode, pair, loop in order:
        at = f"{out}/{name}"
        if os.path.exists(at + ".crash"):
            crashes.append((mode, name, open(at + ".crash").read().strip()))
        row = json.load(open(at + ".json")) if os.path.exists(at + ".json") else None
        if row and "players" in row:
            rows.append({**row, "name": name, "mode": mode, "pair": pair, "loop": float(loop)})
    side = {mode: [r for r in rows if r["mode"] == mode] for mode in ("off", "on")}
    pairs = [(a, b) for a in side["off"] for b in side["on"] if a["pair"] == b["pair"]]
    model = next((line.split(":", 1)[1].strip() for line in open("/proc/cpuinfo") if line.startswith("model name")), "?")
    show = lambda row, key, digits=1: f"{row[key]:.{digits}f}" if key in row else "-"

    print(f"## Cost of SourceTV demos: {'MvM wave, 10 against 22' if case == 'mvm' else 'normal game, 12 against 12'}\n")
    limits, lines = "", []
    for key, what, unit, digits in (("cpu", "Processor, whole server", "% of a core", 1), ("main", "Processor, game thread", "% of a core", 1),
            ("frame", "Frame time, mean", "ms", 2), ("p95", "Frame time, 95th percentile", "ms", 2), ("p99", "Frame time, 99th percentile", "ms", 2),
            ("over", f"Frames over {BUDGET:.0f} ms", "%", 2), ("fps", "Frames a second", "", 1), ("rss", "Memory", "MB", 1), ("peak", "Memory, peak", "MB", 1)):
        both = [(a[key], b[key]) for a, b in pairs if key in a and key in b]
        if len(both) < 2:
            lines.append(f"| {what} | not measured | | | | |")
            continue
        diff = [b - a for a, b in both]
        half = T95[min(len(diff), len(T95)) - 1] * st.stdev(diff) / math.sqrt(len(diff))
        noise = math.sqrt((st.variance([a for a, _ in both]) + st.variance([b for _, b in both])) / 2)
        if key == "cpu":
            limits = (st.mean(diff), half)
        lines.append(f"| {what} {f'({unit})' if unit else ''} | {st.mean(a for a, _ in both):.{digits}f} | {st.mean(b for _, b in both):.{digits}f} "
            f"| **{st.mean(diff):+.{digits}f}** | {st.mean(diff) - half:+.{digits}f} to {st.mean(diff) + half:+.{digits}f} | {noise:.{digits}f} |")

    on_crash = [c for c in crashes if c[0] == "on"]
    if on_crash:
        print(f"**NO-GO: the server crashed in {len(on_crash)} of the sessions with SourceTV on** (and in {len(crashes) - len(on_crash)} with it off).")
    elif not limits:
        print("**NO ANSWER: fewer than two whole pairs.**")
    else:
        mean, half = limits
        word = "GO" if mean + half < 10 else "NO-GO" if mean - half >= 10 else "NOT SURE"
        print(f"**{word}: SourceTV with a demo adds {mean:.1f}% of one core (95% sure: {mean - half:.1f} to {mean + half:.1f}), no crash with it on** (crashes with it off: {len(crashes)}). The line is under 10% and no crash.")
    print(f"\n{len(pairs)} pairs of sessions, {window} s measured each.\n")
    print("| | off | on | added | 95% interval | noise |\n| --- | --- | --- | --- | --- | --- |")
    print("\n".join(lines))
    print("\nAdded: mean of on minus off in each pair. An interval with 0 in it is no difference that shows. Noise: standard deviation between sessions of the same kind.")

    demos = [r for r in side["on"] if r.get("demo_rate")]
    if demos:
        rate = st.mean(r["demo_rate"] for r in demos) * 3600 / 1e6
        print(f"\n**Demo:** {rate:.0f} MB an hour raw ({min(r['demo_rate'] for r in demos) * 0.0036:.0f} to {max(r['demo_rate'] for r in demos) * 0.0036:.0f})", end="")
        for tool, label in (("gzip", "gzip -6"), ("zstd", "zstd -3")):
            some = [r for r in demos if tool in r]
            if some:
                hours = st.mean(r[tool + "_s"] / r["demo"] for r in some) * rate * 1e6
                print(f", {rate * st.mean(r[tool] for r in some):.0f} MB with {label} ({hours:.0f} s of one core)", end="")
        rates = [r["snapshots"] / r["length"] for r in demos if r.get("length")]
        print(f". Snapshots a second in the demo: {st.mean(rates):.1f}." if rates else ". Its header has no length.")
    direct = [r["tv"] for r in side["on"] if "tv" in r]
    if direct:
        print(f"\nOf the added frame time {st.mean(direct):.3f} ms are in SourceTV's own function (CHLTVServer::RunFrame); the rest is packing the world for it.")
    for mode, name, where in crashes:
        print(f"\nCRASH in session {name}, SourceTV {mode}: {where}")

    print("\n| session | CPU % | game thread % | frame ms | p99 ms | over 15 ms % | frames/s | MB | players | alive | SourceTV | slots | waited % | stolen % | machine loop ms |")
    print("|" + " --- |" * 15)
    for r in rows:
        print(f"| {r['name']} | " + " | ".join([show(r, "cpu"), show(r, "main"), show(r, "frame", 2), show(r, "p99", 2), show(r, "over", 2), show(r, "fps"), show(r, "rss", 0),
            show(r, "players", 0), show(r, "alive"), show(r, "sourcetv", 0), show(r, "slots", 0), show(r, "wait"), show(r, "steal", 2), show(r, "loop", 0)]) + " |")
    if case == "mvm" and rows:
        print(f"\nThe wave ran {st.mean(r['fights'] for r in rows):.0f}% of the measured time.")
    print(f"\nLimits: a GitHub runner ({model}, {os.cpu_count()} threads) shares its processor with other machines; `waited`, `stolen` and the loop show how much. "
        "The server has SourceMod but none of our plugins. With only bots nobody else gets snapshots, so SourceTV pays for packing the whole world alone: "
        "on a server with players part of that work is done already. Nobody watched over SourceTV and nothing was uploaded.")
    if len(pairs) < 2:
        sys.exit(1)


if __name__ == "__main__":
    do, args = sys.argv[1], sys.argv[2:]
    if do == "offset":
        offset(args[0], args[1:])
    elif do == "loop":
        print(f"{loop_ms():.1f}")
    elif do == "measure":
        measure(int(args[0]), int(args[1]), args[2], args[3])
    elif do == "finish":
        finish(*args)
    elif do == "report":
        report(*args)
PY

tf2_server zstd binutils
tf2_sourcemod "$ROOT" $WORK/demo-cost.sp $SM/plugins/demo-cost.smx
[[ -z $ITEMS ]] || items_plugin
mkdir -p $SM/logs $TF/scripts/population
{ # robots without an end: Support ones come back until the last WaveSpawn is done, which never starts
	printf 'WaveSchedule\n{\n\tStartingCurrency 400\n\tWave\n\t{\n\t\tStartWaveOutput\n\t\t{\n\t\t\tTarget wave_start_relay\n\t\t\tAction Trigger\n\t\t}\n\t\tDoneOutput\n\t\t{\n\t\t\tTarget wave_finished_relay\n\t\t\tAction Trigger\n\t\t}\n'
	robots() { # class, how many at a time, more lines
		printf '\t\tWaveSpawn\n\t\t{\n\t\t\tWhere spawnbot\n\t\t\tTotalCount %s\n\t\t\tMaxActive %s\n\t\t\tSpawnCount 1\n\t\t\tWaitBetweenSpawns 1\n\t\t\tTotalCurrency 0\n%b\t\t\tTFBot\n\t\t\t{\n\t\t\t\tClass %s\n\t\t\t\tSkill Normal\n\t\t\t\tAttributes IgnoreFlag\n\t\t\t}\n\t\t}\n' "$2" "$2" "$3" "$1"
	}
	for kind in 'Scout 6' 'Soldier 6' 'Demoman 4' 'Pyro 4' 'HeavyWeapons 2'; do robots ${kind% *} ${kind#* } '\t\t\tSupport 1\n'; done
	robots Scout 1 '\t\t\tWaitBeforeStarting 90000\n'
	printf '\t}\n}\n'
} >$TF/scripts/population/mvm_decoy_democost.pop
chown -R tf2:tf2 $TF/addons $TF/scripts

send() { echo "$1" >&9; }
alive() { [[ -n $PID && -d /proc/$PID ]] && ! grep -q '^State:.*Z' /proc/$PID/status 2>/dev/null; }
MARK=0
mark() { MARK=$(wc -l <"$LOG"); }
wait_new() { # seconds, regex in the console since mark
	local end=$((SECONDS + $1))
	while ((SECONDS < end)); do
		tail -n +$((MARK + 1)) "$LOG" | grep -E "$2" >/dev/null && return 0
		[[ -z $PID ]] || alive || return 1
		sleep 1
	done
	return 1
}
crashed() { # where; true when the server is gone
	alive && return 1
	{ echo "$1"; tail -n 3 "$LOG" | tr -d '\r' | cut -c1-200; } | tr '\n' ' ' >"$OUT/$NAME.crash"
	echo "CRASH: $(cat "$OUT/$NAME.crash")"
}
stop_server() {
	alive && send quit
	for _ in {1..20}; do pgrep -x srcds_linux >/dev/null || break; sleep 1; done
	pkill -9 -x srcds_linux || true
	sleep 2; PID=
}

PROBES=unset
probes() { # once, when a server runs: the kernel notes when a frame of the engine starts and ends
	[[ $PROBES == unset ]] || return 0
	PROBES=
	local lib at name symbols
	lib=$(awk '/\/engine(_srv)?\.so/ { print $6; exit }' /proc/$PID/maps)
	[[ -e $TRACE/uprobe_events ]] || mount -t tracefs nodev $TRACE || return 0
	echo mono >$TRACE/trace_clock && echo 8192 >$TRACE/buffer_size_kb || return 0
	for name in frame tv; do
		symbols=(_Z14_Host_RunFramef _Z13Host_RunFramef); [[ $name == frame ]] || symbols=(_ZN11CHLTVServer8RunFrameEv)
		at=$(python3 $WORK/cost.py offset "$lib" "${symbols[@]}") || continue
		{ echo "p:dc/${name}_in $lib:$at" >>$TRACE/uprobe_events && echo "r:dc/${name}_out $lib:$at" >>$TRACE/uprobe_events; } || continue
		PROBES+="$name "
	done
	echo "times: ${PROBES:-not measured} ($lib)"
}
probe() { [[ -z $PROBES ]] || echo "$1" >$TRACE/events/dc/enable || true; }

session() { # number, off | on, pair
	local mode=$2 slots=32 demo= loop i
	NAME=$(printf 's%02d-%s' "$1" "$mode") LOG=$OUT/$NAME.log
	[[ $CASE == mvm && $mode == on ]] && slots=33
	local tv=0; [[ $mode == off ]] || tv=1
	say "session $NAME"
	loop=$(python3 $WORK/cost.py loop)
	echo "$NAME $mode $3 $loop" >>"$OUT/order.txt"
	{
		printf 'hostname "demos"\nsv_lan 1\nmp_timelimit 0\nmp_winlimit 0\nmp_maxrounds 0\nsv_hibernate_when_empty 0\ntf_allow_server_hibernation 0\nmp_autoteambalance 0\nmp_teams_unbalance_limit 0\nmp_idledealmethod 0\nmp_waitingforplayers_time 1\ntf_bot_quota 0\nsv_cheats 1\nlog on\nsv_logecho 1\n'
		printf 'tf_mvm_defenders_team_size 10\ntf_mvm_max_connected_players 10\n'
		# everything of every player, for the demo only: no viewers, no delay
		printf 'tv_enable %s\ntv_snapshotrate %s\ntv_transmitall 1\ntv_delay 0\ntv_maxclients 0\ntv_autorecord 0\n' $tv $RATE
	} >$TF/cfg/server.cfg
	chown tf2:tf2 $TF/cfg/server.cfg
	: >"$LOG"; MARK=0 PID=
	rm -f $FIFO; mkfifo $FIFO; exec 9<>$FIFO
	cd $SRV
	setsid script -qfc "setpriv --reuid=tf2 --regid=tf2 --init-groups env HOME=$T LD_LIBRARY_PATH=.:bin ./srcds_linux -game tf -console -norestart -insecure -port 27015 +ip 0.0.0.0 +sv_lan 1 +tv_enable $tv +tv_snapshotrate $RATE +maxplayers $slots +map $MAP" /dev/null <$FIFO >>"$LOG" 2>&1 9>&- &
	for i in {1..30}; do PID=$(pgrep -x srcds_linux | head -n 1) && [[ -n $PID ]] && break; sleep 1; done
	[[ -n $PID ]] || die "the server did not start"
	wait_new 240 "DC map up $MAP" || { crashed "while the map loaded" || die "the map did not start"; return 1; }
	sleep 6
	probes
	if [[ $CASE == mvm ]]; then send 'tf_mvm_popfile mvm_decoy_democost'; sleep 8; fi
	send 'tf_bot_reevaluate_class_in_spawnroom 0'; send 'tf_bot_keep_class_after_death 1'
	for ((i = 0; i < RED; i++)); do send "tf_bot_add 1 ${CLASSES[i]} red noquota"; done
	for ((i = 0; i < BLU; i++)); do send "tf_bot_add 1 ${CLASSES[i]} blue noquota"; done
	mark; send 'mp_waitingforplayers_cancel 1'
	local want="red=$RED blu=$BLU"
	if [[ $CASE == mvm ]]; then send 'dc_wave'; want="red=$RED .*wave=1"; fi
	mark; wait_new 60 "DC state $want" || { crashed "while the bots came in" || die "the bots are not in the game, or the wave does not run"; return 1; }
	for i in tv_enable tv_snapshotrate tv_transmitall tv_maxclients tv_delay status; do send $i; done
	if [[ $mode == on && -z $ITEMS ]]; then
		demo=$TF/$NAME.dem
		send "tv_record $NAME"
		for i in {1..15}; do [[ -s $demo ]] && break; sleep 1; done
		if [[ ! -s $demo ]]; then crashed "when the demo started" && return 1; die "no demo is recorded"; fi
	fi
	sleep $WARM
	crashed "in the first $WARM s" && return 1
	if [[ -n $ITEMS ]]; then items_play; return; fi

	send 'dc_say start'
	: >$TRACE/trace || true
	probe 1
	python3 $WORK/cost.py measure "$PID" "$WINDOW" "$demo" "$OUT/$NAME.json" || { probe 0; rm -f "$OUT/$NAME.json"; crashed "while measured" || die "not measured"; return 1; }
	probe 0
	[[ -z $PROBES ]] || cat $TRACE/trace >"$OUT/$NAME.trace"
	send 'dc_say end'
	sleep 2
	if [[ $mode == on ]]; then send tv_stoprecord; send tv_status; sleep 3; send "tv_record $NAME-change"; sleep 5; fi

	mark; send "changelevel $MAP"
	wait_new 120 "DC map up $MAP" || crashed "at the map change" || die "the map did not change"
	if alive; then
		sleep 5
		if [[ $mode == on ]]; then send "tv_record $NAME-after"; sleep 10; send tv_stoprecord; fi
		sleep 3
		crashed "after the map change" || true
	fi
	stop_server
	python3 $WORK/cost.py finish "$NAME" "$OUT" "$demo" || die "the numbers of $NAME cannot be read"
	python3 -c 'import json, sys; print({k: round(v, 2) for k, v in json.load(open(sys.argv[1])).items()})' "$OUT/$NAME.json"
	if [[ -n $demo && ! -e $OUT/example.dem.zst ]]; then zstd -q -3 "$demo" -o "$OUT/example.dem.zst"; fi
	rm -f $TF/"$NAME"*.dem
	[[ $(python3 -c 'import json, sys; d = json.load(open(sys.argv[1])); print(d.get("players", 0), d.get("sourcetv", 0))' "$OUT/$NAME.json") == "$ALL $tv" ]] \
		|| die "not $ALL players and $tv SourceTV all the time"
}

if [[ -n $ITEMS ]]; then items_run; exit; fi
n=0
for ((pair = 1; pair <= PAIRS; pair++)); do
	((SECONDS < LAST_START)) || { echo "no time for pair $pair"; break; }
	order=(off on); ((pair % 2)) || order=(on off)
	for mode in "${order[@]}"; do
		n=$((n + 1))
		session $n $mode $pair || stop_server
	done
done

say "result"
report || die "too few whole sessions"
cat "$OUT/report.md" >>"$GITHUB_STEP_SUMMARY"
chmod -R a+rX "$OUT"
