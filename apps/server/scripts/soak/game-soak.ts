// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: a probe harness whose phases (setup, gameplay loop, verification) read top to bottom
// biome-ignore-all lint/performance/useTopLevelRegex: report/parse helpers run once per run
// biome-ignore-all lint/complexity/noVoid: fire-and-forget child-process and timer promises
// biome-ignore-all lint/suspicious/noNestedPromises: sequential child-process shutdown chains
// biome-ignore-all lint/suspicious/noUnnecessaryConditions: mismatch tallies are created lazily per area
// Soak / resilience probe of the Game API pipeline (titan-api outbox ->
// POST /events:batch -> exactly-once effects), at fleet scale and with faults.
//
//   cd apps/server
//   bun scripts/soak/game-soak.ts [--servers 24] [--players 32] [--minutes 30]
//        [--speed 1] [--seed N] [--lane faithful|legacy] [--scenario full|none]
//        [--tag name] [--keep]
//
// Topology (all real processes, real HTTP, real MongoDB replica set):
//   harness (this file: 24 PluginBox models + ground truth + verification)
//     -> HTTP -> API child (`bun src/index.ts`, NODE_ENV=production)
//                  -> TCP mongo-proxy child (latency / partition faults)
//                       -> mongod (rs0)
//
// The database `hype_test_soak_<tag>` is created (all indexes, like a deploy)
// and DROPPED at the end unless --keep. Only the GAME clock can be scaled
// (--speed, shared by both processes, ./clock.ts); request timeouts and the
// server's batch time budget stay real.
//
// Faults (scenario "full", times are fractions of --minutes):
//   lb503      every box gets 503 from the edge for 10% of the run
//   lost       8 boxes lose every response (applied, then timeout) 3.3%
//   dup        8 boxes deliver every request twice concurrently 6.6%
//   kill       SIGKILL of the API while >= 3 batches are in flight, 20 s down
//   slowMongo  +30 ms per Mongo round trip chunk for 10% of the run
//   partition  Mongo unreachable (packets held) for 60 s
//   hang       every request hangs to the 10 s timeout for 6.6%
//   term       SIGTERM (graceful drain) restart of the API
//   reboot     one plugin restarts (new bootId)
//
// Ground truth: every counter delta, purchase and turn-in is tallied when the
// plugin model puts it in its outbox; at the end the database must match it
// EXACTLY (stats, quest / challenge / contract / community progress, playtime,
// XP, gems, lucky coins, credits by ledger reason, purchases, GameEvent rows).

import {
	appendFileSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { file, sleep, spawn, spawnSync } from "bun";
import { seededRng } from "../rng";
import { installClock, realNow } from "./clock";
import type { NetFault, Row, Terminal } from "./plugin";
import { PluginBox } from "./plugin";

/* ---------------------------------- options --------------------------------- */

function arg(name: string, fallback: string): string {
	const i = process.argv.indexOf(`--${name}`);
	return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
}
const SERVERS = Number(arg("servers", "24"));
const PLAYERS = Number(arg("players", "32"));
const MINUTES = Number(arg("minutes", "30"));
const SPEED = Number(arg("speed", "1"));
const SEED = Number(arg("seed", "20261025"));
const LANE = arg("lane", "faithful") as "faithful" | "legacy";
const SCENARIO = arg("scenario", "full");
const TAG = arg("tag", `${process.pid}`);
const KEEP = process.argv.includes("--keep");
/** A/B switch: leave out the `community:<weekId>` key (one document shared by every player). */
const COMMUNITY = !process.argv.includes("--no-community");
const OUT = arg(
	"out",
	join(process.env.SOAK_OUT ?? "/tmp/claude-0/soak", `soak-${TAG}`)
);
const DRAIN_MS = Number(arg("drain", "600")) * 1000;
const DB_NAME = `hype_test_soak_${TAG}`;
const DIRECT_URL = `mongodb://127.0.0.1:27017/${DB_NAME}?replicaSet=rs0`;
const API_PORT = 3900 + (process.pid % 90);
const PROXY_PORT = 27_100 + (process.pid % 90);
const SERVER_DIR = join(import.meta.dir, "..", "..");

const WINDOW_SECONDS = 15;
const SHOP_LEGACY_ID = 7001;
const SHOP_PRICE_CENTS = 500;
const SEED_CREDITS_CENTS = 10_000;
const QUEST_GOAL = 20_000;
const CHALLENGE_GOAL = 30_000;
const CHALLENGE_REWARD_DOLLARS = 5;
const CONTRACT_KILLS = 40;
const CONTRACT_DAMAGE = 60_000;
const CONTRACT_REWARD_DOLLARS = 7;

mkdirSync(OUT, { recursive: true });
const CLOCK_BASE = realNow();
installClock(CLOCK_BASE, SPEED);
const nowS = () => Math.floor(Date.now() / 1000);
const t0 = nowS();
const vmin = () => (nowS() - t0) / 60;
const sleepV = (virtualMs: number) => sleep(virtualMs / SPEED);

const log = (msg: string) => {
	const line = `[${(realNow() - CLOCK_BASE) / 1000}s v${vmin().toFixed(2)}m] ${msg}`;
	console.log(line);
	appendFileSync(join(OUT, "harness.log"), `${line}\n`);
};

const { int, rand } = seededRng(SEED);

/* ------------------------------- env + imports ------------------------------ */

const TEST_ENV: Record<string, string> = {
	BETTER_AUTH_SECRET: "soak-only-secret-for-the-game-api-0123456789",
	BETTER_AUTH_URL: "http://localhost:3001",
	CORS_ORIGIN: "http://localhost:3001",
	POLAR_SUCCESS_URL: "http://localhost:3001/success",
};
for (const [k, v] of Object.entries(TEST_ENV)) {
	process.env[k] ??= v;
}
process.env.DATABASE_URL = DIRECT_URL;
process.env.NODE_ENV = "test";
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const db = await import("@hype/db");
const { mongoose } = db;
const { credit } = await import("@hype/db/lib/wallet");
const { ensureIndexes } = await import("@hype/db/lib/indexes");
const contract = await import("@hype/game-contract");
const { AFK_RULES, ECONOMY_XP_BASE, QUESTS } = contract;
const { gemsPerDrop, luckyPerCoin, TIME_RATES } = await import(
	"../../src/services/game/economy/boosts"
);
const { isTwilight, localTime } = await import(
	"../../src/services/game/economy/clock"
);

/**
 * Wall-clock XP boosts (twilight 00–08 h, Friday) are not modelled by the
 * ground truth: run in a region whose local time has neither for the whole
 * run (checked hourly over the run + drain + an hour of margin).
 */
function pickRegion(): string {
	const horizonMs = MINUTES * 60_000 + DRAIN_MS * SPEED + 3_600_000; // game clock
	for (const region of ["US", "EU", "UK", "SEA", "AU", "BR", "RU"]) {
		let ok = true;
		for (let t = 0; t <= horizonMs && ok; t += 900_000) {
			const local = localTime(new Date(Date.now() + t), region);
			ok = !isTwilight(local) && local.weekday !== "Friday";
		}
		if (ok) {
			return region;
		}
	}
	throw new Error("no region without wall-clock XP boosts right now");
}
const REGION = pickRegion();

type Oid = InstanceType<typeof mongoose.Types.ObjectId>;

/* --------------------------------- processes -------------------------------- */

let api: Subprocess | null = null;
let apiStarts = 0;
const apiStartMs: number[] = [];
let proxy: Subprocess<"ignore", "pipe", "pipe"> | null = null;
let proxyReplies: ((m: unknown) => void)[] = [];

async function startProxy() {
	proxy = spawn(
		[
			"bun",
			join(import.meta.dir, "mongo-proxy.ts"),
			String(PROXY_PORT),
			"127.0.0.1",
			"27017",
		],
		{
			ipc(message) {
				const waiters = proxyReplies;
				proxyReplies = [];
				for (const w of waiters) {
					w(message);
				}
			},
			stderr: "pipe",
			stdout: "pipe",
		}
	) as typeof proxy;
	await new Promise((r) => proxyReplies.push(r));
}

function proxyCtl(msg: Record<string, unknown>): Promise<unknown> {
	return new Promise((resolve) => {
		proxyReplies.push(resolve);
		proxy?.send(msg);
	});
}

async function startApi() {
	const begin = realNow();
	apiStarts += 1;
	const logFile = file(join(OUT, `api-${apiStarts}.log`));
	api = spawn(
		[
			"bun",
			"--preload",
			join(import.meta.dir, "api-preload.ts"),
			"src/index.ts",
		],
		{
			cwd: SERVER_DIR,
			env: {
				...(process.env as Record<string, string>),
				...TEST_ENV,
				DATABASE_URL: `mongodb://127.0.0.1:${PROXY_PORT}/${DB_NAME}?directConnection=true`,
				GAME_API_ALLOW_HTTP: "true",
				GAME_REV_WATCHER: process.env.SOAK_REV_WATCHER ?? "true",
				HYPE_TEST_SESSIONS: "false",
				JOBS_ENABLED: "false",
				NODE_ENV: "production",
				PORT: String(API_PORT),
				PUSH_ENABLED: "false",
				TRUSTED_PROXY_HOPS: "0",
				SOAK_CLOCK_BASE: String(CLOCK_BASE),
				SOAK_SPEED: String(SPEED),
			},
			stderr: file(join(OUT, `api-${apiStarts}.err`)),
			stdout: logFile,
		}
	);
	for (let i = 0; i < 600; i += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: polling readiness
			const res = await fetch(`http://127.0.0.1:${API_PORT}/readyz`);
			if (res.status === 200) {
				apiStartMs.push(realNow() - begin);
				return;
			}
		} catch {
			// not listening yet
		}
		await sleep(100);
	}
	throw new Error("API did not become ready");
}

async function stopApi(signal: "SIGKILL" | "SIGTERM") {
	const p = api;
	api = null;
	if (!p) {
		return;
	}
	p.kill(signal);
	await p.exited;
}

const baseUrl = () => `http://127.0.0.1:${API_PORT}`;

/* ---------------------------------- metrics --------------------------------- */

const CLK_TCK = 100;
function procStat(pid: number): { cpu: number; rss: number } | null {
	try {
		const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
		const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
		const cpu = (Number(fields[11]) + Number(fields[12])) / CLK_TCK;
		const status = readFileSync(`/proc/${pid}/status`, "utf8");
		const rss =
			Number(/VmRSS:\s+(?<rssKb>\d+)/u.exec(status)?.[1] ?? "0") * 1024;
		return { cpu, rss };
	} catch {
		return null;
	}
}
const mongodPid = Number(
	spawnSync(["pgrep", "-o", "-x", "mongod"]).stdout.toString().trim() || "0"
);

interface Sample {
	apiCpuPct: number;
	apiRssMb: number;
	batchReqPerS: number;
	degraded: number;
	depthMax: number;
	depthSum: number;
	eventsPerS: number;
	mongoCpuPct: number;
	otherReqPerS: number;
	t: number;
	vmin: number;
}
const samples: Sample[] = [];
const phaseMarks: { at: number; name: string }[] = [];
let boxes: PluginBox[] = [];
let samplerTimer: ReturnType<typeof setInterval> | null = null;

function startSampler() {
	let last = {
		api: api?.pid ? procStat(api.pid) : null,
		batch: 0,
		events: 0,
		mongo: mongodPid ? procStat(mongodPid) : null,
		other: 0,
		pid: api?.pid ?? 0,
		t: realNow(),
	};
	const SAMPLE_MS = 2000;
	samplerTimer = setInterval(() => {
		const t = realNow();
		const dt = (t - last.t) / 1000;
		const apiPid = api?.pid ?? 0;
		const a = apiPid ? procStat(apiPid) : null;
		const m = mongodPid ? procStat(mongodPid) : null;
		let batch = 0;
		let other = 0;
		let events = 0;
		let depthSum = 0;
		let depthMax = 0;
		let degraded = 0;
		for (const b of boxes) {
			for (const [k, v] of Object.entries(b.stats.requests)) {
				if (k === "batch") {
					batch += v;
				} else {
					other += v;
				}
			}
			events += b.stats.batchEvents;
			depthSum += b.depth;
			depthMax = Math.max(depthMax, b.depth);
			degraded += b.state === "Online" ? 0 : 1;
		}
		const sameApi = last.pid === apiPid && a && last.api;
		const s: Sample = {
			apiCpuPct:
				sameApi && a && last.api ? (100 * (a.cpu - last.api.cpu)) / dt : 0,
			apiRssMb: a ? Math.round(a.rss / 1_048_576) : 0,
			batchReqPerS: (batch - last.batch) / dt,
			depthMax,
			depthSum,
			degraded,
			eventsPerS: (events - last.events) / dt,
			mongoCpuPct: m && last.mongo ? (100 * (m.cpu - last.mongo.cpu)) / dt : 0,
			otherReqPerS: (other - last.other) / dt,
			t: Math.round((t - CLOCK_BASE) / 1000),
			vmin: Number(vmin().toFixed(2)),
		};
		samples.push(s);
		appendFileSync(join(OUT, "samples.jsonl"), `${JSON.stringify(s)}\n`);
		last = { api: a, batch, events, mongo: m, other, pid: apiPid, t };
	}, SAMPLE_MS);
}

function mark(name: string) {
	phaseMarks.push({ at: Math.round((realNow() - CLOCK_BASE) / 1000), name });
	log(`== ${name}`);
}

/* ---------------------------------- world ----------------------------------- */

interface World {
	challengeId: Oid;
	contractId: Oid;
	questId: Oid;
	setId: Oid;
	shopItemId: Oid;
	weekId: string;
}

async function seedWorld(): Promise<World> {
	const {
		ChallengeCategoryModel,
		ChallengeModel,
		ChallengeRewardModel,
		ChallengeSetModel,
		CommunityChallengeModel,
		CommunityChallengeWeekModel,
		ContractModel,
		ContractTaskModel,
		GameCommunityLawModel,
		GameContractMetaModel,
		GameContractRewardModel,
		GameQuestDefModel,
		LawModuleModel,
		QuestModel,
		StoreItemModel,
	} = db;
	const [shop, credits] = await StoreItemModel.insertMany([
		{
			function: "",
			legacyId: SHOP_LEGACY_ID,
			name: "Soak Trail",
			price: SHOP_PRICE_CENTS,
			quality: "Rare",
			type: "Trail",
		},
		{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
	]);
	const [, heal, kill] = await LawModuleModel.insertMany([
		{ code: "damage" },
		{ code: "heal" },
		{ code: "kill" },
	]);
	const damage = await LawModuleModel.findOne({ code: "damage" }).lean();
	const community = await CommunityChallengeModel.create({
		name: "Deal 1B damage",
		points: 1_000_000_000,
	});
	await GameCommunityLawModel.create({
		challengeId: community._id,
		filter: { v: 1 },
		module: "damage",
	});
	const week = await CommunityChallengeWeekModel.create({
		challengeId: community._id,
		expiresAt: new Date(Date.now() + 7 * 86_400_000),
		goal: 1_000_000_000,
		week: 1,
	});
	const quest = await QuestModel.create({
		description: "Deal damage",
		enabled: true,
		legacyId: 9901,
		points: QUEST_GOAL,
		reward: 5,
	});
	await GameQuestDefModel.create({
		code: "damage",
		questId: quest._id,
		retired: false,
		type: "PvP",
	});
	const category = await ChallengeCategoryModel.create({
		description: "Support",
		name: "Medic",
	});
	const set = await ChallengeSetModel.create({
		categoryId: category._id,
		description: "Heal",
		enabled: true,
		name: "Field Medic",
		rewardRequirement: 0,
		unlockAt: new Date(Date.now() - 86_400_000),
	});
	const challenge = await ChallengeModel.create({
		lawModuleId: heal?._id,
		name: "Heal a lot",
		points: CHALLENGE_GOAL,
		setId: set._id,
		unlockAt: new Date(Date.now() - 86_400_000),
	});
	await ChallengeRewardModel.create({
		challengeId: challenge._id,
		itemId: credits?._id,
		quantity: CHALLENGE_REWARD_DOLLARS,
	});
	const c = await ContractModel.create({
		description: "Soak contract",
		enabled: true,
		name: "Soak Sweeper",
	});
	await GameContractMetaModel.create({
		author: "Soak",
		contractId: c._id,
		level: 2,
		scoreGoal: 0,
		timeLimitSeconds: 86_400,
	});
	await ContractTaskModel.insertMany([
		{
			contractId: c._id,
			description: "Kills",
			goal: CONTRACT_KILLS,
			lawModuleId: kill?._id,
		},
		{
			contractId: c._id,
			description: "Damage",
			goal: CONTRACT_DAMAGE,
			lawModuleId: damage?._id,
		},
	]);
	await GameContractRewardModel.create({
		contractId: c._id,
		itemId: credits?._id,
		quantity: CONTRACT_REWARD_DOLLARS,
	});
	return {
		challengeId: challenge._id as Oid,
		contractId: c._id as Oid,
		questId: quest._id as Oid,
		setId: set._id as Oid,
		shopItemId: shop?._id as Oid,
		weekId: String(week._id),
	};
}

/* ---------------------------------- truth ----------------------------------- */

interface Purchase {
	box: PluginBox;
	seq: number;
	t?: Terminal;
}

interface P {
	accr: { afkXpSec: number; gemSec: number; luckySec: number; xpSec: number };
	active: number;
	afkEvery: number;
	box: PluginBox;
	challengeId?: string;
	contractDamage: number;
	contractKills: number;
	damage: number;
	deaths: number;
	failFastPurchases: number;
	gems: number;
	heal: number;
	index: number;
	kills: number;
	lastFlush: number;
	lucky: number;
	medic: boolean;
	name: string;
	nextFlush: number;
	notified: boolean;
	playtime: number;
	purchases: Purchase[];
	questDamage: number;
	questId?: string;
	runId?: string;
	sessionStart: number;
	steamId: string;
	taskDamageId?: string;
	taskKillId?: string;
	team: number;
	/** Time Played drops earned by AFK seconds (AFK share of the base). */
	timeXpAfkDrops: number;
	timeXpDrops: number;
	turnIn: { attempts: number; failFast: number; rows: Purchase[] };
	userId?: Oid;
}

const players: P[] = [];
const bySteam = new Map<string, P>();
const nonCounterResults: Record<string, Record<string, number>> = {};
const counterProblems: { code?: string; status: string; type: string }[] = [];
let noticeCount = 0;

function onResult(box: PluginBox, row: Row, t: Terminal) {
	const per = nonCounterResults[row.type] ?? {};
	const key = `${t.status}${t.code ? ` ${t.code}` : ""}`;
	per[key] = (per[key] ?? 0) + 1;
	nonCounterResults[row.type] = per;
	if (
		(row.type === "counters.delta" ||
			row.type === "session.start" ||
			row.type === "session.end") &&
		t.status !== "applied"
	) {
		counterProblems.push({ code: t.code, status: t.status, type: row.type });
	}
	void box;
}

function onNotice(_box: PluginBox, steamId: string, kind: string) {
	noticeCount += 1;
	const p = bySteam.get(steamId);
	if (p && kind === "contracts.completed") {
		p.notified = true;
	}
}

/* ------------------------------- registration ------------------------------- */

async function registerServers(): Promise<PluginBox[]> {
	const { rotateServerToken } = await import("../../src/services/servers/game");
	const out: PluginBox[] = [];
	for (let i = 0; i < SERVERS; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential registration
		const server = await db.GameServerModel.create({
			address: `10.77.${Math.floor(i / 200)}.${(i % 200) + 1}:27015`,
			alias: `Soak #${i + 1}`,
			region: REGION,
			trust: "official",
		});
		const token = await rotateServerToken(server._id);
		if (!token) {
			throw new Error("token rotation failed");
		}
		out.push(
			new PluginBox(`Soak #${i + 1}`, token, baseUrl, {
				hooks: { onNotice, onResult },
				lane: LANE,
				rand,
				speed: SPEED,
			})
		);
	}
	return out;
}

function heartbeat(box: PluginBox) {
	const list = players.filter(
		(p) => p.box === box && box.players.has(p.steamId)
	);
	box.emit(
		"server.heartbeat",
		null,
		{
			bots: 0,
			connecting: 0,
			currentWave: 0,
			hostname: box.name,
			locked: false,
			map: box.map,
			mission: "",
			playerList: list.map((p) => ({
				class: 1,
				sessionTime: nowS() - p.sessionStart,
				steamId: p.steamId,
				team: p.team,
			})),
			players: list.length,
			pluginVersion: "3.1.0.1",
			slots: 32,
			status: "In Round",
			totalWaves: 0,
		},
		{}
	);
}

/* --------------------------------- gameplay --------------------------------- */

function addPlaytimeRewards(p: P, active: number, afk: number, at: number) {
	const a = p.accr.afkXpSec + afk;
	p.timeXpAfkDrops += Math.floor(a / TIME_RATES.timeXpSeconds);
	p.accr.afkXpSec = a % TIME_RATES.timeXpSeconds;
	if (active <= 0) {
		return;
	}
	const local = localTime(new Date(at * 1000), REGION);
	const state = {
		at: at * 1000,
		gemsEvent: "",
		humans: PLAYERS,
		isMvM: false,
		raid: { active: false, gamemode: "" },
		sponsor: null,
		xpEvent: "",
	};
	const g = p.accr.gemSec + active;
	const gemDrops = Math.floor(g / TIME_RATES.gemSeconds);
	p.accr.gemSec = g % TIME_RATES.gemSeconds;
	p.gems += gemDrops * gemsPerDrop({ local, name: p.name, plus: false, state });
	const l = p.accr.luckySec + active;
	p.lucky += Math.floor(l / TIME_RATES.luckySeconds) * luckyPerCoin(local);
	p.accr.luckySec = l % TIME_RATES.luckySeconds;
	const x = p.accr.xpSec + active;
	p.timeXpDrops += Math.floor(x / TIME_RATES.timeXpSeconds);
	p.accr.xpSec = x % TIME_RATES.timeXpSeconds;
}

/** One flush of a player's counters (the plugin's 15 s Counters_Flush). */
function flushPlayer(p: P, to: number, gameplay = true) {
	const from = p.lastFlush;
	const seconds = to - from;
	if (seconds <= 0) {
		return;
	}
	const c = new Map<string, number>();
	const add = (k: string, d: number) => c.set(k, (c.get(k) ?? 0) + d);
	const scale = seconds / WINDOW_SECONDS;
	if (gameplay) {
		const hits = Math.round(int(10, 25) * Math.min(1.5, scale));
		let dmg = 0;
		for (let h = 0; h < hits; h += 1) {
			dmg += int(20, 150);
		}
		if (dmg > 0) {
			if (COMMUNITY) {
				add(`community:${worldRef.weekId}`, dmg);
			}
			add(`quest:${p.questId}`, dmg);
			add(`contract:${p.runId}:${p.taskDamageId}`, dmg);
			p.damage += dmg;
			p.questDamage += dmg;
			p.contractDamage += dmg;
		}
		if (p.medic && p.challengeId) {
			let healed = 0;
			const heals = Math.round(int(10, 25) * Math.min(1.5, scale));
			for (let h = 0; h < heals; h += 1) {
				healed += int(20, 120);
			}
			if (healed > 0) {
				add(`challenge:${p.challengeId}`, healed);
				p.heal += healed;
			}
		}
		const kills = int(0, 2);
		if (kills > 0) {
			add("stat:kills", kills);
			add("xp:kill", kills * ECONOMY_XP_BASE.kill * 1000);
			add(`contract:${p.runId}:${p.taskKillId}`, kills);
			p.kills += kills;
			p.contractKills += kills;
		}
		const deaths = int(0, 2);
		if (deaths > 0) {
			add("stat:deaths", deaths);
			p.deaths += deaths;
		}
	}
	add(`playtime:${p.team === 2 ? "red" : "blu"}`, seconds);
	p.playtime += seconds;
	let afk = 0;
	if (p.afkEvery > 0 && Math.floor(to / WINDOW_SECONDS) % p.afkEvery === 0) {
		afk = seconds;
		add("playtime:afk", afk);
	}
	const active = seconds - afk;
	p.active += active;
	addPlaytimeRewards(p, active, afk, to);
	p.box.emit(
		"counters.delta",
		p.steamId,
		{
			counters: [...c].map(([key, delta]) => ({ delta, key })),
			from,
			to,
		},
		{ occurredAt: to }
	);
	p.lastFlush = to;
}

let worldRef: World;

function buy(p: P) {
	const row = p.box.emit(
		"store.purchase",
		p.steamId,
		{
			expectedUnitPriceCents: SHOP_PRICE_CENTS,
			itemRef: String(SHOP_LEGACY_ID),
			quantity: 1,
		},
		{ failIfOffline: true, immediate: true }
	);
	if (row) {
		p.purchases.push({ box: p.box, seq: row.seq });
	} else {
		p.failFastPurchases += 1;
	}
}

function tryTurnIn(p: P) {
	if (!p.runId) {
		return;
	}
	if (
		p.turnIn.rows.some(
			(r) =>
				!r.box.terminal.has(r.seq) ||
				r.box.terminal.get(r.seq)?.status === "applied"
		)
	) {
		return; // one in flight, or already rewarded
	}
	p.turnIn.attempts += 1;
	const row = p.box.emit(
		"contracts.turnIn",
		p.steamId,
		{ runId: p.runId },
		{ failIfOffline: true, immediate: true }
	);
	if (row) {
		p.turnIn.rows.push({ box: p.box, seq: row.seq });
	} else {
		p.turnIn.failFast += 1;
	}
}

/* --------------------------------- scenario --------------------------------- */

interface Action {
	at: number;
	name: string;
	run: () => Promise<void> | void;
}

function setNet(list: PluginBox[], fault: NetFault) {
	for (const b of list) {
		b.net = fault;
	}
}

async function killMidBatch(signal: "SIGKILL" | "SIGTERM", downMs: number) {
	const until = realNow() + 20_000;
	// biome-ignore lint/suspicious/noExplicitAny: test probe reads a private flag
	const inflight = () => boxes.filter((b) => (b as any).inFlight).length;
	while (inflight() < 3 && realNow() < until) {
		// biome-ignore lint/performance/noAwaitInLoops: waiting for a busy moment
		await sleep(5);
	}
	log(`${signal} API with ${inflight()} batches in flight`);
	await stopApi(signal);
	await sleep(downMs);
	await startApi();
	log(`API back (cold start ${apiStartMs.at(-1)} ms)`);
}

function scenario(): Action[] {
	if (SCENARIO === "none") {
		return [];
	}
	const m = MINUTES;
	const f = (x: number) => x * m;
	const some = (n: number, off = 0) =>
		boxes
			.filter((_, i) => (i + off) % Math.max(1, Math.floor(SERVERS / n)) === 0)
			.slice(0, n);
	return [
		{
			at: f(0.2),
			name: "lb503 all (backend 5xx)",
			run: () => setNet(boxes, "lb503"),
		},
		{ at: f(0.3), name: "lb503 end", run: () => setNet(boxes, "none") },
		{
			at: f(0.36),
			name: "lost responses on 8 boxes",
			run: () => setNet(some(8), "lost"),
		},
		{ at: f(0.393), name: "lost end", run: () => setNet(boxes, "none") },
		{
			at: f(0.4),
			name: "dup deliveries on 8 boxes",
			run: () => setNet(some(8, 1), "dup"),
		},
		{ at: f(0.466), name: "dup end", run: () => setNet(boxes, "none") },
		{ at: f(0.48), name: "plugin reboot box 3", run: () => boxes[2]?.reboot() },
		{
			at: f(0.5),
			name: "SIGKILL API mid-batch (20 s down)",
			run: () => killMidBatch("SIGKILL", 20_000),
		},
		{
			at: f(0.58),
			name: "slow mongo +30ms",
			run: async () => void (await proxyCtl({ mode: "delay", ms: 30 })),
		},
		{
			at: f(0.68),
			name: "slow mongo end",
			run: async () => void (await proxyCtl({ mode: "pass" })),
		},
		{
			at: f(0.72),
			name: "mongo partition 60 s",
			run: async () => {
				await proxyCtl({ mode: "partition" });
				await sleepV(60_000);
				await proxyCtl({ mode: "pass" });
				log("mongo partition healed");
			},
		},
		{
			at: f(0.8),
			name: "hang all (timeouts)",
			run: () => setNet(boxes, "hang"),
		},
		{ at: f(0.866), name: "hang end", run: () => setNet(boxes, "none") },
		{
			at: f(0.9),
			name: "SIGTERM API (graceful) mid-batch",
			run: () => killMidBatch("SIGTERM", 3000),
		},
	];
}

/* ----------------------------------- main ----------------------------------- */

async function provision(world: World) {
	const {
		ContractRunModel,
		ContractTaskModel,
		GameQuestStateModel,
		PlayerQuestModel,
		ProfileModel,
		UserChallengeModel,
	} = db;
	const templates = await ContractTaskModel.find({
		contractId: world.contractId,
		runId: null,
	}).lean();
	for (const p of players) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential provisioning
		const profile = await ProfileModel.findOne({ steamId: p.steamId }).lean();
		if (!profile) {
			throw new Error(`no profile for ${p.steamId}`);
		}
		p.userId = profile.userId as Oid;
		await credit(profile.userId, "credits", SEED_CREDITS_CENTS, {
			reason: "soak.seed",
		});
		await GameQuestStateModel.updateOne(
			{ userId: profile.userId },
			{ $set: { lastDropAt: new Date(), steamId: p.steamId } },
			{ upsert: true }
		);
		const pq = await PlayerQuestModel.create({
			progress: 0,
			questId: world.questId,
			receivedAt: new Date(Date.now() - 60_000),
			status: 0,
			steamId: p.steamId,
			userId: profile.userId,
		});
		p.questId = String(pq._id);
		if (p.medic) {
			const uc = await UserChallengeModel.create({
				challengeId: world.challengeId,
				setId: world.setId,
				steamId: p.steamId,
				userId: profile.userId,
			});
			p.challengeId = String(uc._id);
		}
		const run = await ContractRunModel.create({
			acceptedAt: new Date(),
			contractId: world.contractId,
			score: 0,
			status: "active",
			steamId: p.steamId,
			userId: profile.userId,
		});
		p.runId = String(run._id);
		const tasks = await ContractTaskModel.insertMany(
			templates.map((t) => ({
				contractId: world.contractId,
				data: { templateId: String(t._id) },
				description: t.description ?? "",
				goal: t.goal ?? 0,
				lawModuleId: t.lawModuleId,
				progress: 0,
				runId: run._id,
			}))
		);
		p.taskKillId = String(tasks[0]?._id);
		p.taskDamageId = String(tasks[1]?._id);
	}
}

async function waitDrained(label: string, timeoutMs: number) {
	const until = realNow() + timeoutMs;
	while (boxes.some((b) => b.depth > 0) && realNow() < until) {
		for (const b of boxes) {
			b.tryFlush(true);
		}
		// biome-ignore lint/performance/noAwaitInLoops: polling
		await sleep(250);
	}
	const left = boxes.reduce((n, b) => n + b.depth, 0);
	log(`${label}: ${left === 0 ? "drained" : `${left} rows left`}`);
	return left;
}

async function main() {
	log(
		`soak: ${SERVERS} servers x ${PLAYERS} players, ${MINUTES} min, speed ${SPEED}, lane ${LANE}, scenario ${SCENARIO}, region ${REGION}, db ${DB_NAME}, out ${OUT}`
	);
	await mongoose.connect(DIRECT_URL, { autoIndex: false });
	if (!mongoose.connection.db?.databaseName.includes("test_soak")) {
		throw new Error("refusing: not a soak database");
	}
	await mongoose.connection.dropDatabase();
	const idxFailures = await ensureIndexes();
	log(`indexes built (${idxFailures.length} failures)`);
	if (process.argv.includes("--profile")) {
		// Every operation of the run in system.profile (op count per event transaction).
		await mongoose.connection.db?.createCollection("system.profile", {
			capped: true,
			size: 200_000_000,
		});
		await mongoose.connection.db?.command({ profile: 2, slowms: 0 });
	}
	worldRef = await seedWorld();
	boxes = await registerServers();

	await startProxy();
	await startApi();
	log(
		`API ready on :${API_PORT} (cold start ${apiStartMs[0]} ms), mongo proxy :${PROXY_PORT}`
	);
	startSampler();

	// Players: team, medic, AFK pattern, steamId.
	for (let s = 0; s < SERVERS; s += 1) {
		for (let j = 0; j < PLAYERS; j += 1) {
			const index = s * PLAYERS + j;
			const p: P = {
				accr: { afkXpSec: 0, gemSec: 0, luckySec: 0, xpSec: 0 },
				active: 0,
				afkEvery: j % 8 === 1 ? 3 : 0,
				box: boxes[s] as PluginBox,
				contractDamage: 0,
				contractKills: 0,
				damage: 0,
				deaths: 0,
				failFastPurchases: 0,
				gems: 0,
				heal: 0,
				index,
				kills: 0,
				lastFlush: 0,
				lucky: 0,
				medic: j % 4 === 2,
				name: `Soak Player ${index + 1}`,
				nextFlush: 0,
				notified: false,
				playtime: 0,
				purchases: [],
				questDamage: 0,
				sessionStart: 0,
				steamId: String(76_561_198_300_000_000n + BigInt(index)),
				team: j % 2 === 0 ? 2 : 3,
				timeXpAfkDrops: 0,
				timeXpDrops: 0,
				turnIn: { attempts: 0, failFast: 0, rows: [] },
			};
			players.push(p);
			bySteam.set(p.steamId, p);
		}
	}

	mark("connect");
	for (const b of boxes) {
		b.start();
	}
	// Each server: its players join over ~30 s, a heartbeat every 10 joins.
	await Promise.all(
		boxes.map(async (b) => {
			const mine = players.filter((p) => p.box === b);
			for (const [k, p] of mine.entries()) {
				p.sessionStart = nowS();
				b.connect(p.steamId, p.name, p.team);
				if (k % 10 === 9 || k === mine.length - 1) {
					heartbeat(b);
				}
				// biome-ignore lint/performance/noAwaitInLoops: staggered joins
				await sleepV(1000);
			}
		})
	);
	await waitDrained("joins", 180_000);
	await provision(worldRef);
	log("provisioned quests / challenges / contracts / credits");
	// Let the boost cache see every human (10 s cache) before XP-bearing flushes.
	await sleepV(11_000);

	// Gameplay.
	const start = nowS();
	for (const p of players) {
		p.lastFlush = start;
		p.nextFlush = start + WINDOW_SECONDS + (p.index % WINDOW_SECONDS);
	}
	const end = start + MINUTES * 60;
	const purchaseAt = [0.12, 0.25, 0.43, 0.62, 0.84].map((x) =>
		Math.floor(start + x * MINUTES * 60)
	);
	const reconnectAt = start + Math.floor(0.47 * MINUTES * 60);
	const actions = scenario()
		.map((a) => ({ ...a, at: start + Math.floor(a.at * 60) }))
		.sort((a, z) => a.at - z.at);
	let nextAction = 0;
	let nextHeartbeat = start + 60;
	let purchaseIdx = 0;
	const reconnected = new Set<string>();
	mark("gameplay");
	const running: Promise<void>[] = [];
	while (nowS() < end) {
		const now = nowS();
		while (
			nextAction < actions.length &&
			(actions[nextAction]?.at ?? 0) <= now
		) {
			const a = actions[nextAction] as Action;
			nextAction += 1;
			mark(a.name);
			running.push(
				Promise.resolve(a.run()).catch((err: unknown) =>
					log(`action ${a.name} failed: ${String(err)}`)
				)
			);
		}
		if (now >= nextHeartbeat) {
			nextHeartbeat += 60;
			for (const b of boxes) {
				heartbeat(b);
			}
		}
		if (
			purchaseIdx < purchaseAt.length &&
			now >= (purchaseAt[purchaseIdx] ?? 0)
		) {
			purchaseIdx += 1;
			for (const p of players) {
				if (p.index % 4 === purchaseIdx % 4) {
					buy(p);
				}
			}
			log(`purchase wave ${purchaseIdx}`);
		}
		for (const p of players) {
			if (now >= p.nextFlush) {
				flushPlayer(p, now);
				p.nextFlush = now + WINDOW_SECONDS;
				if (p.notified) {
					tryTurnIn(p);
				}
			}
			// Every player reconnects once (sessions stay < 30 min: no supercharge XP).
			if (now >= reconnectAt + (p.index % 120) && !reconnected.has(p.steamId)) {
				reconnected.add(p.steamId);
				flushPlayer(p, now, false);
				p.box.disconnect(p.steamId, now - p.sessionStart);
				p.sessionStart = now;
				p.box.connect(p.steamId, p.name, p.team);
				p.lastFlush = now;
				p.nextFlush = now + WINDOW_SECONDS;
			}
		}
		// biome-ignore lint/performance/noAwaitInLoops: the game loop
		await sleepV(250);
	}
	mark("map end");
	await Promise.all(running);
	for (const b of boxes) {
		b.net = "none";
	}
	await proxyCtl({ mode: "pass" });
	// Final flush (no XP-bearing gameplay), then turn-ins, then disconnects.
	const fin = nowS();
	for (const p of players) {
		flushPlayer(p, fin, false);
	}
	await waitDrained("final counters", DRAIN_MS);
	for (let round = 0; round < 6; round += 1) {
		for (const p of players) {
			if (p.notified) {
				tryTurnIn(p);
			}
		}
		// biome-ignore lint/performance/noAwaitInLoops: turn-in rounds
		await waitDrained(`turn-ins ${round}`, Math.min(120_000, DRAIN_MS));
	}
	const bye = nowS();
	for (const p of players) {
		p.box.disconnect(p.steamId, bye - p.sessionStart);
	}
	const left = await waitDrained("disconnects", DRAIN_MS);
	mark("drained");
	for (const b of boxes) {
		b.stop();
		b.finish();
	}
	if (samplerTimer) {
		clearInterval(samplerTimer);
	}
	const proxyStats = await proxyCtl({ stats: true });
	await stopApi("SIGTERM");
	proxy?.kill();

	const verdict = await verify(left);
	const report = buildReport(verdict, proxyStats);
	writeFileSync(join(OUT, "report.json"), JSON.stringify(report, null, 2));
	console.log(JSON.stringify(report.summary, null, 2));
	for (const f of verdict.failures.slice(0, 80)) {
		console.error(`FAIL ${f}`);
	}
	if (!KEEP) {
		await mongoose.connection.dropDatabase();
		log(`dropped ${DB_NAME}`);
	}
	await mongoose.disconnect();
	process.exit(verdict.failures.length === 0 ? 0 : 1);
}

/* --------------------------------- verification ----------------------------- */

interface Verdict {
	byReason: Record<string, number>;
	checks: number;
	failures: string[];
	gameEvents: Record<string, unknown>;
	mismatch: Record<string, number>;
}

async function verify(leftRows: number): Promise<Verdict> {
	const failures: string[] = [];
	const mismatch: Record<string, number> = {};
	let checks = 0;
	const eq = (
		label: string,
		cat: string,
		actual: unknown,
		expected: unknown
	) => {
		checks += 1;
		if (actual !== expected) {
			mismatch[cat] = (mismatch[cat] ?? 0) + 1;
			failures.push(
				`${label}: expected ${String(expected)}, got ${String(actual)}`
			);
		}
	};
	eq("outbox rows left after drain", "outbox", leftRows, 0);
	const {
		CommunityChallengeContributionModel,
		CommunityChallengeWeekModel,
		ContractRunModel,
		ContractTaskModel,
		GameCommunityDeltaModel,
		GameEventModel,
		InventoryItemModel,
		LedgerEntryModel,
		PlayerQuestModel,
		ProfileModel,
		ServerPlaytimeModel,
		ShopPurchaseModel,
		UserChallengeModel,
	} = db;

	// Per install: one GameEvent per event that was ever sent.
	for (const b of boxes) {
		// biome-ignore lint/performance/noAwaitInLoops: per box
		const stored = await GameEventModel.countDocuments({
			installId: b.installId,
		});
		const sent = b.nextSeq - 1 - b.stats.expiredLocally;
		eq(`${b.name} GameEvent rows == events sent`, "events", stored, sent);
	}
	const byStatus = await GameEventModel.aggregate([
		{
			$group: {
				_id: { code: "$code", status: "$status", type: "$type" },
				n: { $sum: 1 },
			},
		},
	]);
	const clamped = await GameEventModel.countDocuments({ clamped: true });
	eq("clamped counter events", "clamp", clamped, 0);
	const gapSkipped = await GameEventModel.countDocuments({ gapSkipped: true });
	const durations = await GameEventModel.aggregate([
		{ $match: { status: "applied" } },
		{
			$group: {
				_id: "$type",
				avg: { $avg: "$durationMs" },
				max: { $max: "$durationMs" },
				n: { $sum: 1 },
			},
		},
	]);

	const week = await CommunityChallengeWeekModel.findById(
		worldRef.weekId
	).lean();
	// Week progress is folded after commit (community-fold.ts); deltas a fold
	// had not reached yet still count (the server section adds them too).
	const [pendingRow] = await GameCommunityDeltaModel.aggregate<{
		n: number;
		points: number;
	}>([
		{ $match: { weekId: new mongoose.Types.ObjectId(worldRef.weekId) } },
		{ $group: { _id: null, n: { $sum: 1 }, points: { $sum: "$delta" } } },
	]);
	if (pendingRow?.n) {
		log(
			`community: ${pendingRow.n} delta rows not folded yet (${pendingRow.points} points)`
		);
	}
	eq(
		"community week progress == sum of all damage",
		"community",
		(week?.progress ?? 0) + (pendingRow?.points ?? 0),
		COMMUNITY ? players.reduce((a, p) => a + p.damage, 0) : 0
	);
	for (const b of boxes) {
		// game-seqfloor-raise-on-equal: seqFloor == the last used seq is the steady state.
		eq(`${b.name} seq floor raises`, "seqfloor", b.stats.seqRaises, 0);
		if (SCENARIO === "none") {
			// soak-batch-request-unbounded / community livelock: with no faults every
			// request is answered inside the plugin's 10 s timeout.
			eq(
				`${b.name} request timeouts (no faults)`,
				"timeouts",
				b.stats.timeouts,
				0
			);
		}
	}

	const byReason: Record<string, number> = {};
	for (const p of players) {
		const tag = p.name;
		// biome-ignore lint/performance/noAwaitInLoops: per player checks
		const profile = await ProfileModel.findOne({ steamId: p.steamId }).lean<{
			credits?: number;
			gems?: number;
			luckycoins?: number;
			score?: number;
			stats?: Record<string, number>;
			userId: Oid;
		}>();
		if (!profile) {
			failures.push(`${tag}: profile missing`);
			continue;
		}
		eq(`${tag} stats.kills`, "stats", profile.stats?.kills ?? 0, p.kills);
		eq(`${tag} stats.deaths`, "stats", profile.stats?.deaths ?? 0, p.deaths);
		const questDone = p.questDamage >= QUEST_GOAL;
		eq(
			`${tag} stats.questsCompleted`,
			"quest",
			profile.stats?.questsCompleted ?? 0,
			questDone ? 1 : 0
		);
		const pq = await PlayerQuestModel.findById(p.questId).lean();
		eq(
			`${tag} quest progress`,
			"quest",
			pq?.progress,
			Math.min(QUEST_GOAL, p.questDamage)
		);
		const contribution = await CommunityChallengeContributionModel.findOne({
			steamId: p.steamId,
			weekId: worldRef.weekId,
		}).lean();
		eq(
			`${tag} community contribution`,
			"community",
			contribution?.points ?? 0,
			COMMUNITY ? p.damage : 0
		);
		const playtime = await ServerPlaytimeModel.findOne({
			steamId: p.steamId,
		}).lean<{ total?: number }>();
		eq(`${tag} playtime seconds`, "playtime", playtime?.total ?? 0, p.playtime);
		const expectedXp =
			p.kills * ECONOMY_XP_BASE.kill +
			p.timeXpDrops * TIME_RATES.timeXpBase +
			(p.timeXpAfkDrops * TIME_RATES.timeXpBase * AFK_RULES.keepPct) / 100 +
			(questDone ? QUESTS.normal.xp : 0);
		eq(`${tag} score (XP)`, "xp", profile.score ?? 0, expectedXp);
		if (p.medic) {
			const uc = await UserChallengeModel.findById(p.challengeId).lean();
			eq(
				`${tag} challenge progress`,
				"challenge",
				uc?.progress,
				Math.min(CHALLENGE_GOAL, p.heal)
			);
		}
		// Contract.
		const tasks = await ContractTaskModel.find({ runId: p.runId }).lean();
		const killTask = tasks.find((t) => String(t._id) === p.taskKillId);
		const dmgTask = tasks.find((t) => String(t._id) === p.taskDamageId);
		const run = await ContractRunModel.findById(p.runId).lean();
		const complete =
			p.contractKills >= CONTRACT_KILLS && p.contractDamage >= CONTRACT_DAMAGE;
		// Progress stops at completion (status leaves "active").
		if (!complete) {
			eq(
				`${tag} contract kills`,
				"contract",
				killTask?.progress,
				Math.min(CONTRACT_KILLS, p.contractKills)
			);
			eq(
				`${tag} contract damage`,
				"contract",
				dmgTask?.progress,
				Math.min(CONTRACT_DAMAGE, p.contractDamage)
			);
		}
		const turnedIn = p.turnIn.rows.some(
			(r) => r.box.terminal.get(r.seq)?.status === "applied"
		);
		let expectedStatus = "active";
		if (complete) {
			expectedStatus = turnedIn ? "rewarded" : "complete";
		}
		eq(`${tag} contract status`, "contract", run?.status, expectedStatus);
		if (complete && !p.notified) {
			mismatch.contractNoticeMissed = (mismatch.contractNoticeMissed ?? 0) + 1;
		}
		// Purchases: charged exactly for the ones answered applied.
		const applied = p.purchases.filter(
			(x) => x.box.terminal.get(x.seq)?.status === "applied"
		).length;
		const unresolved = p.purchases.filter(
			(x) => !x.box.terminal.has(x.seq)
		).length;
		eq(`${tag} purchases unresolved`, "purchase", unresolved, 0);
		const shop = await ShopPurchaseModel.countDocuments({
			requestId: /^game:/u,
			userId: profile.userId,
		});
		eq(`${tag} shop purchases`, "purchase", shop, applied);
		eq(
			`${tag} items owned`,
			"purchase",
			await InventoryItemModel.countDocuments({
				itemId: worldRef.shopItemId,
				userId: profile.userId,
			}),
			applied
		);
		// Ledger by reason.
		const lines = await LedgerEntryModel.find({
			userId: profile.userId,
		}).lean();
		const sum = (
			cur: string,
			pred: (l: (typeof lines)[number]) => boolean = () => true
		) =>
			lines
				.filter((l) => l.currency === cur && pred(l))
				.reduce((a, l) => a + l.delta, 0);
		for (const cur of ["credits", "gems", "luckycoins"] as const) {
			eq(`${tag} ${cur} == sum(ledger)`, "wallet", profile[cur] ?? 0, sum(cur));
		}
		for (const l of lines) {
			const k = `${l.currency}|${l.reason}`;
			byReason[k] = (byReason[k] ?? 0) + l.delta;
		}
		const levelUp = sum("credits", (l) => /level/iu.test(String(l.reason)));
		const challengeCredits =
			p.medic && p.heal >= CHALLENGE_GOAL ? CHALLENGE_REWARD_DOLLARS * 100 : 0;
		const contractCredits = turnedIn ? CONTRACT_REWARD_DOLLARS * 100 : 0;
		eq(
			`${tag} credits (seed + challenge + contract - purchases + level-ups)`,
			"credits",
			profile.credits ?? 0,
			SEED_CREDITS_CENTS +
				challengeCredits +
				contractCredits -
				applied * SHOP_PRICE_CENTS +
				levelUp
		);
		const questGems = sum("gems", (l) => /quest/iu.test(String(l.reason)));
		eq(
			`${tag} gems (playtime + quest)`,
			"gems",
			(profile.gems ?? 0) - questGems,
			p.gems
		);
		eq(
			`${tag} quest gem grant`,
			"gems",
			questGems,
			questDone ? QUESTS.normal.gems : 0
		);
		eq(`${tag} lucky coins`, "lucky", profile.luckycoins ?? 0, p.lucky);
		// Ledger lines unique per event.
		const seen = new Set<string>();
		for (const l of lines.filter((x) => x.refType === "GameEvent")) {
			const key = `${l.refId}|${l.currency}|${l.reason}`;
			checks += 1;
			if (seen.has(key)) {
				mismatch.ledgerDup = (mismatch.ledgerDup ?? 0) + 1;
				failures.push(`${tag} duplicate ledger line ${key}`);
			}
			seen.add(key);
		}
	}
	return {
		byReason,
		checks,
		failures,
		gameEvents: { byStatus, clamped, durations, gapSkipped },
		mismatch,
	};
}

/* ----------------------------------- report --------------------------------- */

/** Server-side view from the API's wide events (one JSON line per request). */
function apiLogStats() {
	const byRoute: Record<
		string,
		{ n: number; ms: number[]; status: Record<string, number> }
	> = {};
	const errors: Record<string, number> = {};
	for (let i = 1; i <= apiStarts; i += 1) {
		let text = "";
		try {
			text = readFileSync(join(OUT, `api-${i}.log`), "utf8");
		} catch {
			continue;
		}
		for (const m of text.matchAll(
			/\{"method":"(?<method>\w+)","path":"(?<path>[^"]+)"[^\n]*?"status":(?<status>\d+),"durationMs":(?<durationMs>\d+)/gu
		)) {
			const path = String(m[2])
				.replace(/players\/\d+\/snapshot/u, "players/:id/snapshot")
				.replace(/\?.*$/u, "");
			const k = `${m[1]} ${path}`;
			const r = byRoute[k] ?? { ms: [], n: 0, status: {} };
			r.n += 1;
			r.ms.push(Number(m[4]));
			r.status[String(m[3])] = (r.status[String(m[3])] ?? 0) + 1;
			byRoute[k] = r;
		}
		for (const m of text.matchAll(/"message":"(?<message>[^"]{0,120})/gu)) {
			const k = String(m[1]);
			errors[k] = (errors[k] ?? 0) + 1;
		}
	}
	return {
		messages: Object.fromEntries(
			Object.entries(errors)
				.sort((a, z) => z[1] - a[1])
				.slice(0, 25)
		),
		routes: Object.fromEntries(
			Object.entries(byRoute).map(([k, r]) => [
				k,
				{
					n: r.n,
					p50: pct(r.ms, 0.5),
					p95: pct(r.ms, 0.95),
					p99: pct(r.ms, 0.99),
					max: Math.max(...r.ms),
					status: r.status,
				},
			])
		),
	};
}

const pct = (xs: number[], q: number) => {
	if (xs.length === 0) {
		return 0;
	}
	const s = [...xs].sort((a, z) => a - z);
	return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
};

function buildReport(v: Verdict, proxyStats: unknown) {
	const sum = (f: (b: PluginBox) => number) =>
		boxes.reduce((a, b) => a + f(b), 0);
	const merge = (f: (b: PluginBox) => Record<string, number>) => {
		const out: Record<string, number> = {};
		for (const b of boxes) {
			for (const [k, n] of Object.entries(f(b))) {
				out[k] = (out[k] ?? 0) + n;
			}
		}
		return out;
	};
	const sizes = boxes.flatMap((b) => b.stats.batchSizes);
	const cpu = samples.map((s) => s.apiCpuPct).filter((x) => x > 0);
	const rss = samples.map((s) => s.apiRssMb);
	const mongoCpu = samples.map((s) => s.mongoCpuPct);
	const seconds = samples.length * 2;
	const purchases = players.flatMap((p) => p.purchases);
	const purchaseOutcomes: Record<string, number> = {};
	for (const x of purchases) {
		const t = x.box.terminal.get(x.seq);
		const k = t ? `${t.status}${t.code ? ` ${t.code}` : ""}` : "unresolved";
		purchaseOutcomes[k] = (purchaseOutcomes[k] ?? 0) + 1;
	}
	const summary = {
		api: {
			coldStartMs: apiStartMs,
			cpuPct: {
				avg: cpu.reduce((a, x) => a + x, 0) / Math.max(1, cpu.length),
				p50: pct(cpu, 0.5),
				p95: pct(cpu, 0.95),
				max: Math.max(0, ...cpu),
			},
			rssMb: {
				max: Math.max(0, ...rss),
				start: rss.find((x) => x > 0) ?? 0,
				end: rss.at(-1) ?? 0,
			},
			starts: apiStarts,
		},
		checks: {
			failed: v.failures.length,
			total: v.checks,
			mismatchByArea: v.mismatch,
		},
		config: {
			community: COMMUNITY,
			lane: LANE,
			minutes: MINUTES,
			players: PLAYERS,
			scenario: SCENARIO,
			seed: SEED,
			servers: SERVERS,
			speed: SPEED,
		},
		gameEvents: v.gameEvents,
		mongod: {
			cpuPct: {
				avg: mongoCpu.reduce((a, x) => a + x, 0) / Math.max(1, mongoCpu.length),
				p95: pct(mongoCpu, 0.95),
				max: Math.max(0, ...mongoCpu),
			},
		},
		plugin: {
			batchSize: {
				avg: sizes.reduce((a, x) => a + x, 0) / Math.max(1, sizes.length),
				p50: pct(sizes, 0.5),
				p95: pct(sizes, 0.95),
			},
			batches: sum((b) => b.stats.batches),
			breakerOpens: sum((b) => b.stats.breakerOpens),
			degradedSecondsTotal: Math.round(sum((b) => b.stats.degradedMs) / 1000),
			duplicatesAnswered: sum((b) => b.stats.duplicates),
			eventsEmitted: sum((b) => b.nextSeq - 1),
			eventsSentInBatches: sum((b) => b.stats.batchEvents),
			expiredLocally: sum((b) => b.stats.expiredLocally),
			failFast: sum((b) => b.stats.failFast),
			httpStatus: merge((b) => b.stats.httpStatus),
			maxDepthPerBox: Math.max(...boxes.map((b) => b.stats.maxDepth)),
			maxDepthFleet: Math.max(0, ...samples.map((s) => s.depthSum)),
			netErrors: sum((b) => b.stats.netErrors),
			notices: noticeCount,
			probes: sum((b) => b.stats.probes),
			requests: merge((b) => b.stats.requests),
			requestsPerSecond: Object.fromEntries(
				Object.entries(merge((b) => b.stats.requests)).map(([k, n]) => [
					k,
					Number((n / Math.max(1, seconds)).toFixed(2)),
				])
			),
			retries: merge((b) => b.stats.retries),
			snapshot304: sum((b) => b.stats.snapshot304),
			snapshotSections: merge((b) => b.stats.snapshotSections),
			statuses: merge((b) => b.stats.statuses),
			timeouts: sum((b) => b.stats.timeouts),
		},
		proxy: proxyStats,
		purchases: {
			outcomes: purchaseOutcomes,
			failFast: players.reduce((a, p) => a + p.failFastPurchases, 0),
		},
		resultsByType: nonCounterResults,
		counterProblems: counterProblems.slice(0, 20),
		turnIns: {
			attempts: players.reduce((a, p) => a + p.turnIn.attempts, 0),
			failFast: players.reduce((a, p) => a + p.turnIn.failFast, 0),
			notified: players.filter((p) => p.notified).length,
		},
	};
	return {
		apiLog: apiLogStats(),
		failures: v.failures,
		ledgerByReason: v.byReason,
		phases: phaseMarks,
		samples,
		summary,
	};
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
	// biome-ignore lint/suspicious/noLoopFunc: the signal handler must kill whichever api and proxy processes are running at the time
	process.on(sig, async () => {
		log(`${sig}: cleaning up`);
		api?.kill("SIGKILL");
		proxy?.kill();
		if (!KEEP) {
			await mongoose.connection.dropDatabase().catch(() => undefined);
		}
		process.exit(3);
	});
}

await main().catch(async (err: unknown) => {
	console.error(err);
	await stopApi("SIGKILL").catch(() => undefined);
	proxy?.kill();
	if (!KEEP) {
		await mongoose.connection.dropDatabase().catch(() => undefined);
	}
	process.exit(2);
});
