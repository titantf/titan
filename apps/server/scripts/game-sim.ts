// biome-ignore-all lint/style/noExcessiveClassesPerFile: one self-contained simulation script; its error, plugin box and API host are private to it
// End-to-end simulation of the Game API v1 (docs/game/ARCHITECTURE.md §14).
//
// Boots the real Hono app against a throw-away TEST database, serves it over
// real HTTP (Bun.serve), registers two GameServers with per-server Bearer
// tokens (sha256 stored, `rotateServerToken`) and drives them with a client
// that reproduces titan-api's outbox semantics: install id + per-install seq,
// per-player chains (`prevSeq`), connection-scoped sessions, debounced
// counters, batches of <= 200 events, ack-delete, retry with backoff.
//
// Traffic: players connect (snapshot fetch + ETag 304), thousands of
// damage / heal / kill counter deltas aggregated into `counters.delta`
// windows (community week, quest, challenge, stats, XP, playtime), shop
// purchases, a player moving between servers, end-of-session flushes.
// Chaos: lost responses, duplicated and concurrently re-sent batches,
// reversed and odd/even-split batches (chain gaps -> retry), a plugin reboot,
// an API outage (the HTTP listener is stopped while both servers keep
// queueing, then restarted), and a stale replay of already-acked batches.
//
// It then asserts exactly-once effects against the client-side tallies:
// stats, quest/challenge/community progress, playtime, XP, purchases, and the
// wallet invariant (balance == sum of ledger lines, each line tied to one
// applied GameEvent). Exit code 1 on any failed check.
//
//   TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_sim?replicaSet=rs0 \
//     bun run apps/server/scripts/game-sim.ts [--seed N] [--windows N] [--players N]
//
// Time: the API runs in this process and shares a virtual clock with the
// plugins (wall clock + a forward skip of 15 s per counter window), so ~9
// minutes of play take well under a minute while deadlines, the install clock
// and session windows are checked exactly as in production.
//
// The database name must contain "test"; it is DROPPED first. XP boost
// providers (wall-clock dependent: twilight, Friday, low player count) are
// suspended so XP is exact; level-up rewards (RNG credits) stay on and are
// checked through the ledger.
import { randomUUID } from "node:crypto";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	GameCommunityLawModel,
	GameEventModel,
	GameQuestDefModel,
	GameQuestStateModel,
	GameServerModel,
	InventoryItemModel,
	LawModuleModel,
	LedgerEntryModel,
	mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	ServerPlaytimeModel,
	ShopPurchaseModel,
	StoreItemModel,
	UserChallengeModel,
} from "@hype/db";
import { credit } from "@hype/db/lib/wallet";
import type { BatchResponse, EventResult } from "@hype/game-contract";
import {
	AFK_RULES,
	ECONOMY_XP_BASE,
	LIMITS,
	QUESTS,
} from "@hype/game-contract";
import { serve, sleep } from "bun";
import { seededRng } from "./rng";

/* ---------------------------------- options --------------------------------- */

function argNumber(name: string, fallback: number): number {
	const i = process.argv.indexOf(`--${name}`);
	const raw = i >= 0 ? Number(process.argv[i + 1]) : Number.NaN;
	return Number.isFinite(raw) ? raw : fallback;
}

const SEED = argNumber("seed", 20_261_023);
/** 15 s counter windows per player (36 = 9 minutes of play). */
const WINDOWS = Math.min(argNumber("windows", 36), 36);
const PLAYERS_PER_SERVER = Math.min(argNumber("players", 6), 12);
const WINDOW_SECONDS = 15;
const OUTAGE = { from: Math.floor(WINDOWS / 3), to: Math.floor(WINDOWS / 2) };
const MOVE_AT = Math.floor(WINDOWS / 2) + 1;
const SHOP_LEGACY_ID = 7001;
const SHOP_PRICE_CENTS = 500;
const SEED_CREDITS_CENTS = 10_000;
const QUEST_GOAL = 20_000;
const CHALLENGE_GOAL = 30_000;
const CHALLENGE_REWARD_DOLLARS = 5;

process.env.TEST_DATABASE_URL ??=
	"mongodb://127.0.0.1:27017/hype_test_game_sim?replicaSet=rs0";

const { int, rand } = seededRng(SEED);

/* ------------------------------- virtual clock ------------------------------- */

// The match runs ~15x faster than real time, but the API checks occurredAt
// against its own clock (60 s deadline of immediate events, install-wide
// monotonic clock, future skew). The API runs in this process, so both sides
// share one virtual clock: the wall clock plus a skip that only grows (each
// counter window jumps the clock to the window's end, like 15 s of play).
// A Proxy (not a subclass) so every instance stays a plain Date for Mongoose
// and BSON.
const RealDate = Date;
let skipMs = 0;
globalThis.Date = new Proxy(RealDate, {
	construct(target, args, newTarget) {
		return args.length === 0
			? new target(target.now() + skipMs)
			: Reflect.construct(target, args, newTarget);
	},
	get(target, prop, receiver) {
		if (prop === "now") {
			return () => target.now() + skipMs;
		}
		return Reflect.get(target, prop, receiver);
	},
});

/** Move the shared clock forward to `unixSeconds` (never backwards). */
function advanceClockTo(unixSeconds: number) {
	skipMs = Math.max(skipMs, unixSeconds * 1000 - RealDate.now());
}
const nowSeconds = () => Math.floor(Date.now() / 1000);

/* --------------------------------- the plugin -------------------------------- */

interface Row {
	attempts: number;
	notBefore: number;
	occurredAt: number;
	payload: Record<string, unknown>;
	prevSeq: number | null;
	seq: number;
	sessionId: string | null;
	steamId: string | null;
	type: string;
}

type Chaos =
	| "none"
	| "lostResponse"
	| "duplicate"
	| "concurrent"
	| "reverse"
	| "oddEven";

interface BoxStats {
	batches: number;
	httpErrors: number;
	networkErrors: number;
	statuses: Record<string, number>;
}

class NetworkError extends Error {}

/** One titan-api instance (one TF2 server box) talking HTTP to the API. */
class PluginBox {
	bootId = randomUUID();
	readonly chain = new Map<string, number>();
	readonly counters = new Map<string, Map<string, number>>();
	readonly installId = randomUUID();
	map = "pl_upward";
	nextSeq = 1;
	outbox: Row[] = [];
	/** Bodies of acknowledged batches (for the stale-replay check). */
	readonly sentBodies: unknown[] = [];
	readonly sessions = new Map<string, string>();
	readonly stats: BoxStats = {
		batches: 0,
		httpErrors: 0,
		networkErrors: 0,
		statuses: {},
	};
	/** Terminal status per event id (first terminal answer). */
	readonly terminal = new Map<string, EventResult>();

	readonly baseUrl: () => string;
	readonly name: string;
	readonly token: string;

	constructor(name: string, token: string, baseUrl: () => string) {
		this.name = name;
		this.token = token;
		this.baseUrl = baseUrl;
	}

	eventId(seq: number) {
		return `${this.installId}:${seq}`;
	}

	get emitted() {
		return this.nextSeq - 1;
	}

	push(
		type: string,
		steamId: string | null,
		payload: Record<string, unknown>,
		occurredAt: number
	): Row {
		const seq = this.nextSeq;
		this.nextSeq += 1;
		const key = steamId ?? "";
		const row: Row = {
			attempts: 0,
			notBefore: 0,
			occurredAt,
			payload,
			prevSeq: this.chain.get(key) ?? null,
			seq,
			sessionId: steamId ? (this.sessions.get(steamId) ?? null) : null,
			steamId,
			type,
		};
		this.chain.set(key, seq);
		this.outbox.push(row);
		return row;
	}

	connect(steamId: string, name: string, at: number, team: number) {
		const sessionId = this.eventId(this.nextSeq);
		this.sessions.set(steamId, sessionId);
		this.push(
			"session.start",
			steamId,
			{ country: "SG", ip: "127.0.0.1", map: this.map, name, sessionId, team },
			at
		);
	}

	disconnect(steamId: string, at: number, sessionSeconds: number) {
		const sessionId = this.sessions.get(steamId);
		if (!sessionId) {
			return;
		}
		this.push(
			"session.end",
			steamId,
			{
				map: this.map,
				reason: "Disconnect by user.",
				sessionId,
				sessionSeconds,
			},
			at
		);
		this.sessions.delete(steamId);
	}

	addCounter(steamId: string, key: string, delta: number) {
		const map = this.counters.get(steamId) ?? new Map<string, number>();
		map.set(key, (map.get(key) ?? 0) + delta);
		this.counters.set(steamId, map);
	}

	flushCounters(steamId: string, from: number, to: number) {
		const map = this.counters.get(steamId);
		if (!map || map.size === 0) {
			return;
		}
		this.push(
			"counters.delta",
			steamId,
			{
				counters: [...map].map(([key, delta]) => ({ delta, key })),
				from,
				to,
			},
			to
		);
		this.counters.delete(steamId);
	}

	async request(
		method: string,
		path: string,
		body?: unknown,
		headers: Record<string, string> = {}
	): Promise<Response> {
		try {
			return await fetch(`${this.baseUrl()}/api/game/v1${path}`, {
				body: body === undefined ? undefined : JSON.stringify(body),
				headers: {
					authorization: `Bearer ${this.token}`,
					...(body === undefined ? {} : { "content-type": "application/json" }),
					...headers,
				},
				method,
			});
		} catch (error) {
			throw new NetworkError(String(error), { cause: error });
		}
	}

	async heartbeat(players: string[]) {
		const res = await this.request("POST", "/heartbeat", {
			hostname: this.name,
			map: this.map,
			playerList: players.map((steamId) => ({ steamId, team: 2 })),
			players: players.length,
			slots: 32,
		});
		return res.status;
	}

	async snapshot(steamId: string, etag?: string) {
		const res = await this.request(
			"GET",
			`/players/${steamId}/snapshot`,
			undefined,
			etag ? { "if-none-match": etag } : {}
		);
		const text = await res.text();
		return {
			body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
			etag: res.headers.get("etag"),
			status: res.status,
		};
	}

	private body(rows: readonly Row[]) {
		return {
			events: rows.map((r) => ({
				id: this.eventId(r.seq),
				occurredAt: r.occurredAt,
				payload: r.payload,
				prevSeq: r.prevSeq,
				seq: r.seq,
				sessionId: r.sessionId,
				steamId: r.steamId,
				type: r.type,
				v: 1,
			})),
			server: {
				bootId: this.bootId,
				installId: this.installId,
				map: this.map,
				pluginVersion: "3.1.0.1",
			},
		};
	}

	private backoff(rows: readonly Row[]) {
		for (const r of rows) {
			r.attempts += 1;
			// Full jitter, capped low so the simulation stays fast.
			r.notBefore =
				Date.now() + Math.floor(rand() * Math.min(400, 25 * 2 ** r.attempts));
		}
	}

	private ack(response: BatchResponse) {
		for (const r of response.results) {
			this.stats.statuses[r.status] = (this.stats.statuses[r.status] ?? 0) + 1;
			const row = this.outbox.find((o) => this.eventId(o.seq) === r.id);
			if (r.status === "retry") {
				if (row) {
					row.attempts += 1;
					row.notBefore = Date.now() + Math.min(r.retryAfterMs ?? 100, 300);
				}
				continue;
			}
			if (r.status !== "duplicate" && !this.terminal.has(r.id)) {
				this.terminal.set(r.id, r);
			}
			if (r.status === "duplicate" && r.original && !this.terminal.has(r.id)) {
				this.terminal.set(r.id, { ...r, status: r.original });
			}
			if (row) {
				this.outbox = this.outbox.filter((o) => o !== row);
			}
		}
	}

	private async post(
		rows: readonly Row[],
		ackIt = true
	): Promise<BatchResponse | null> {
		const body = this.body(rows);
		this.stats.batches += 1;
		let res: Response;
		try {
			res = await this.request("POST", "/events:batch", body);
		} catch (error) {
			if (!(error instanceof NetworkError)) {
				throw error;
			}
			this.stats.networkErrors += 1;
			this.backoff(rows);
			return null;
		}
		if (res.status !== 200) {
			this.stats.httpErrors += 1;
			await res.text();
			if (res.status === 401 || res.status === 403) {
				throw new Error(`${this.name}: auth failed (${res.status})`);
			}
			this.backoff(rows);
			return null;
		}
		const json = (await res.json()) as BatchResponse;
		if (ackIt) {
			this.sentBodies.push(body);
			this.ack(json);
		}
		return json;
	}

	/** One sync-worker round with an optional fault. */
	async sync(chaos: Chaos = "none"): Promise<void> {
		const now = Date.now();
		const rows = this.outbox
			.filter((r) => r.notBefore <= now)
			.sort((a, b) => a.seq - b.seq)
			.slice(0, LIMITS.maxEventsPerBatch);
		if (rows.length === 0) {
			return;
		}
		switch (chaos) {
			case "lostResponse":
				// Applied on the server, response lost (timeout): rows stay queued.
				await this.post(rows, false);
				return;
			case "duplicate":
				await this.post(rows);
				await this.post(rows);
				return;
			case "concurrent":
				// A timed-out request still in flight while the worker re-sends.
				await Promise.all([this.post(rows), this.post(rows), this.post(rows)]);
				return;
			case "reverse":
				await this.post([...rows].reverse());
				return;
			case "oddEven":
				// Successors before predecessors: chain gaps answered `retry`.
				await this.post(rows.filter((r) => r.seq % 2 === 1));
				await this.post(rows.filter((r) => r.seq % 2 === 0));
				return;
			default:
				await this.post(rows);
		}
	}

	async drain(maxRounds = 200): Promise<void> {
		for (let i = 0; i < maxRounds && this.outbox.length > 0; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one lane, each round depends on the previous acks
			await this.sync();
			if (this.outbox.length > 0) {
				const wait = Math.max(
					0,
					Math.min(...this.outbox.map((r) => r.notBefore)) - Date.now()
				);
				await sleep(Math.min(wait, 500));
			}
		}
	}
}

/* ---------------------------------- the API ---------------------------------- */

type App = Awaited<
	ReturnType<
		typeof import("../src/services/game/testing/setup")["setupGameTests"]
	>
>;

class ApiHost {
	private port = 0;
	private server: ReturnType<typeof serve> | null = null;

	private readonly app: App;

	constructor(app: App) {
		this.app = app;
	}

	start() {
		this.server = serve({
			fetch: (req) => this.app.fetch(req),
			hostname: "127.0.0.1",
			port: this.port,
		});
		this.port = this.server.port ?? 0;
	}

	async stop() {
		await this.server?.stop(true);
		this.server = null;
	}

	get url() {
		return `http://127.0.0.1:${this.port}`;
	}
}

/* ---------------------------------- seeding ---------------------------------- */

type Oid = mongoose.Types.ObjectId;

interface World {
	shopItemId: Oid;
	weekId: string;
}

async function seedWorld(): Promise<
	World & { challengeId: Oid; questId: Oid; setId: Oid }
> {
	const [shop] = await StoreItemModel.insertMany([
		{
			function: "",
			legacyId: SHOP_LEGACY_ID,
			name: "Sim Trail",
			price: SHOP_PRICE_CENTS,
			quality: "Rare",
			type: "Trail",
		},
		{ legacyId: 2301, name: "Credits", quality: "Mythic", type: "Display" },
	]);
	const [damage, heal] = await LawModuleModel.insertMany([
		{ code: "damage" },
		{ code: "heal" },
	]);
	const community = await CommunityChallengeModel.create({
		name: "Deal 10M damage",
		points: 10_000_000,
	});
	await GameCommunityLawModel.create({
		challengeId: community._id,
		filter: { v: 1 },
		module: "damage",
	});
	const week = await CommunityChallengeWeekModel.create({
		challengeId: community._id,
		expiresAt: new Date(Date.now() + 86_400_000),
		goal: 10_000_000,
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
		itemId: (await StoreItemModel.findOne({ legacyId: 2301 }).lean())?._id,
		quantity: CHALLENGE_REWARD_DOLLARS,
	});
	if (!(shop && damage)) {
		throw new Error("seed failed");
	}
	return {
		challengeId: challenge._id as Oid,
		questId: quest._id as Oid,
		setId: set._id as Oid,
		shopItemId: shop._id as Oid,
		weekId: String(week._id),
	};
}

/* ----------------------------------- players ---------------------------------- */

interface Player {
	afkEvery: number;
	box: PluginBox;
	challengeId?: string;
	deaths: number;
	heal: number;
	kills: number;
	medic: boolean;
	name: string;
	playtimeActive: number;
	playtimeAfk: number;
	playtimeTeam: number;
	/** Purchase events; the expected charges are those answered `applied`. */
	purchaseIds: { box: PluginBox; id: string; offline: boolean }[];
	purchases: number;
	questDamage: number;
	questId?: string;
	steamId: string;
	team: number;
	totalDamage: number;
}

function makePlayers(s1: PluginBox, s2: PluginBox): Player[] {
	const out: Player[] = [];
	for (let i = 0; i < PLAYERS_PER_SERVER * 2; i += 1) {
		out.push({
			afkEvery: i === 1 ? 3 : 0,
			box: i < PLAYERS_PER_SERVER ? s1 : s2,
			deaths: 0,
			heal: 0,
			kills: 0,
			medic: i % PLAYERS_PER_SERVER === 2,
			name: `Sim Player ${i + 1}`,
			playtimeActive: 0,
			playtimeAfk: 0,
			playtimeTeam: 0,
			purchaseIds: [],
			purchases: 0,
			questDamage: 0,
			steamId: String(76_561_198_000_100_001n + BigInt(i)),
			team: i % 2 === 0 ? 2 : 3,
			totalDamage: 0,
		});
	}
	return out;
}

/** Website-side state a real player would already have (quest, challenge, credits). */
async function provision(
	players: Player[],
	world: Awaited<ReturnType<typeof seedWorld>>
) {
	for (const p of players) {
		// biome-ignore lint/performance/noAwaitInLoops: small, sequential seeding
		const profile = await ProfileModel.findOne({ steamId: p.steamId }).lean();
		if (!profile) {
			throw new Error(`no profile for ${p.steamId}`);
		}
		await credit(profile.userId, "credits", SEED_CREDITS_CENTS, {
			reason: "sim.seed",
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
	}
}

/** One 15 s window of play: thousands of AddCounter calls over the run. */
function playWindow(p: Player, w: number, weekId: string): number {
	let calls = 0;
	const hits = int(10, 25);
	for (let h = 0; h < hits; h += 1) {
		const dmg = int(20, 150);
		p.box.addCounter(p.steamId, `community:${weekId}`, dmg);
		p.box.addCounter(p.steamId, `quest:${p.questId}`, dmg);
		p.totalDamage += dmg;
		p.questDamage += dmg;
		calls += 2;
	}
	if (p.medic && p.challengeId) {
		const heals = int(10, 25);
		for (let h = 0; h < heals; h += 1) {
			const amount = int(20, 120);
			p.box.addCounter(p.steamId, `challenge:${p.challengeId}`, amount);
			p.heal += amount;
			calls += 1;
		}
	}
	const kills = int(0, 2);
	for (let k = 0; k < kills; k += 1) {
		p.box.addCounter(p.steamId, "stat:kills", 1);
		p.box.addCounter(p.steamId, "xp:kill", ECONOMY_XP_BASE.kill * 1000);
		calls += 2;
	}
	p.kills += kills;
	const deaths = int(0, 2);
	if (deaths > 0) {
		p.box.addCounter(p.steamId, "stat:deaths", deaths);
		p.deaths += deaths;
		calls += 1;
	}
	const team = p.team === 2 ? "red" : "blu";
	p.box.addCounter(p.steamId, `playtime:${team}`, WINDOW_SECONDS);
	p.playtimeTeam += WINDOW_SECONDS;
	const afk = p.afkEvery > 0 && w % p.afkEvery === 0 ? WINDOW_SECONDS : 0;
	if (afk > 0) {
		p.box.addCounter(p.steamId, "playtime:afk", afk);
	}
	p.playtimeActive += WINDOW_SECONDS - afk;
	p.playtimeAfk += afk;
	return calls + 1;
}

/* ---------------------------------- checks ---------------------------------- */

const GAME_REQUEST_ID = /^game:/u;
const failures: string[] = [];
let passed = 0;

function check(label: string, ok: boolean, detail = "") {
	if (ok) {
		passed += 1;
	} else {
		failures.push(`${label}${detail ? `: ${detail}` : ""}`);
	}
}

function eq(label: string, actual: unknown, expected: unknown) {
	check(
		label,
		actual === expected,
		`expected ${String(expected)}, got ${String(actual)}`
	);
}

async function stateFingerprint(steamIds: string[]) {
	const profiles = await ProfileModel.find(
		{ steamId: { $in: steamIds } },
		{ credits: 1, gems: 1, luckycoins: 1, score: 1, stats: 1, steamId: 1 }
	)
		.sort({ steamId: 1 })
		.lean();
	const events = await GameEventModel.countDocuments({});
	const ledger = await LedgerEntryModel.countDocuments({});
	return JSON.stringify({ events, ledger, profiles });
}

async function checkPlayer(p: Player, world: World) {
	for (const { box, id, offline } of p.purchaseIds) {
		const r = box.terminal.get(id);
		eq(
			`${p.name} purchase ${id} ${offline ? "(during the outage)" : ""}`,
			r?.status === "expired" ? `expired ${r.code}` : r?.status,
			offline ? "expired DEADLINE" : "applied"
		);
		if (r?.status === "applied") {
			p.purchases += 1;
		}
	}
	const tag = `${p.name} (${p.steamId})`;
	const profile = await ProfileModel.findOne({ steamId: p.steamId }).lean<{
		credits?: number;
		gems?: number;
		luckycoins?: number;
		score?: number;
		stats?: Record<string, number>;
		userId: Oid;
	}>();
	if (!profile) {
		check(`${tag} profile`, false, "missing");
		return;
	}
	eq(`${tag} stats.kills`, profile.stats?.kills ?? 0, p.kills);
	eq(`${tag} stats.deaths`, profile.stats?.deaths ?? 0, p.deaths);
	eq(`${tag} stats.questsCompleted`, profile.stats?.questsCompleted ?? 0, 1);

	const pq = await PlayerQuestModel.findById(p.questId).lean();
	eq(
		`${tag} quest progress`,
		pq?.progress,
		Math.min(QUEST_GOAL, p.questDamage)
	);
	check(`${tag} quest completedAt`, Boolean(pq?.completedAt));

	const contribution = await CommunityChallengeContributionModel.findOne({
		steamId: p.steamId,
		weekId: world.weekId,
	}).lean();
	eq(`${tag} community contribution`, contribution?.points ?? 0, p.totalDamage);

	const playtime = await ServerPlaytimeModel.findOne({
		steamId: p.steamId,
	}).lean<{
		total?: number;
	}>();
	eq(`${tag} playtime seconds`, playtime?.total ?? 0, p.playtimeTeam);

	// AFK seconds earn the AFK share of Time Played XP (85 XP per 300 s).
	const timeXp =
		Math.floor(p.playtimeActive / 300) * 85 +
		(Math.floor(p.playtimeAfk / 300) * 85 * AFK_RULES.keepPct) / 100;
	const expectedXp = p.kills * ECONOMY_XP_BASE.kill + timeXp + QUESTS.normal.xp;
	eq(`${tag} score (XP)`, profile.score ?? 0, expectedXp);

	if (p.medic) {
		const uc = await UserChallengeModel.findById(p.challengeId).lean();
		eq(
			`${tag} challenge progress`,
			uc?.progress,
			Math.min(CHALLENGE_GOAL, p.heal)
		);
		eq(
			`${tag} challenge status`,
			uc?.status,
			p.heal >= CHALLENGE_GOAL ? "completed" : "active"
		);
	}

	const purchases = await ShopPurchaseModel.countDocuments({
		requestId: GAME_REQUEST_ID,
		userId: profile.userId,
	});
	eq(`${tag} shop purchases`, purchases, p.purchases);
	eq(
		`${tag} items owned`,
		await InventoryItemModel.countDocuments({
			itemId: world.shopItemId,
			userId: profile.userId,
		}),
		p.purchases
	);
	await checkLedger(tag, profile, p);
}

async function checkLedger(
	tag: string,
	profile: {
		credits?: number;
		gems?: number;
		luckycoins?: number;
		userId: Oid;
	},
	p: Player
) {
	const lines = await LedgerEntryModel.find({ userId: profile.userId }).lean();
	for (const currency of ["credits", "gems", "luckycoins"] as const) {
		const sum = lines
			.filter((l) => l.currency === currency)
			.reduce((a, l) => a + l.delta, 0);
		eq(`${tag} ${currency} == sum(ledger)`, profile[currency] ?? 0, sum);
	}
	const byReason = (reason: string, currency: string) =>
		lines.filter((l) => l.reason === reason && l.currency === currency);
	const buys = byReason("game:store.purchase", "credits");
	eq(`${tag} purchase ledger lines`, buys.length, p.purchases);
	eq(
		`${tag} purchase total`,
		buys.reduce((a, l) => a + l.delta, 0),
		-p.purchases * SHOP_PRICE_CENTS
	);
	eq(
		`${tag} quest gem lines`,
		byReason("game:quests.completed", "gems").length,
		1
	);
	const seen = new Set<string>();
	for (const l of lines.filter((x) => x.refType === "GameEvent")) {
		const key = `${l.refId}|${l.currency}|${l.reason}`;
		check(`${tag} ledger line unique per event`, !seen.has(key), key);
		seen.add(key);
	}
	const refIds = [
		...new Set(
			lines.filter((l) => l.refType === "GameEvent").map((l) => l.refId)
		),
	];
	const applied = await GameEventModel.countDocuments({
		_id: { $in: refIds },
		status: "applied",
	});
	eq(`${tag} ledger lines tied to applied events`, applied, refIds.length);
	// Shop purchases go through the website purchase path: the debit refs the
	// ShopPurchase, whose requestId is `game:<eventId>` of an applied event.
	const purchaseLines = lines.filter((x) => x.refType === "ShopPurchase");
	const seenPurchases = new Set<string>();
	for (const l of purchaseLines) {
		const key = `${l.refId}|${l.currency}`;
		check(
			`${tag} ledger line unique per purchase`,
			!seenPurchases.has(key),
			key
		);
		seenPurchases.add(key);
	}
	const purchaseIds = [...new Set(purchaseLines.map((l) => l.refId))];
	const shopPurchases = await ShopPurchaseModel.find(
		{ _id: { $in: purchaseIds } },
		{ requestId: 1 }
	).lean();
	const purchaseEvents = await GameEventModel.countDocuments({
		eventId: {
			$in: shopPurchases.map((x) => x.requestId.replace(GAME_REQUEST_ID, "")),
		},
		status: "applied",
		type: "store.purchase",
	});
	eq(
		`${tag} purchase lines tied to applied store.purchase events`,
		purchaseEvents,
		purchaseIds.length
	);
}

/* ----------------------------------- main ----------------------------------- */

async function registerServers(host: ApiHost): Promise<PluginBox[]> {
	const { rotateServerToken } = await import("../src/services/servers/game");
	// Server registration: the token is shown once, only its sha256 is stored.
	const boxes: PluginBox[] = [];
	for (const [i, name] of ["Sim Official #1", "Sim Official #2"].entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: two servers
		const server = await GameServerModel.create({
			address: `10.9.0.${i + 1}:27015`,
			alias: name,
			trust: "official",
		});
		const token = await rotateServerToken(server._id);
		if (!token) {
			throw new Error("token rotation failed");
		}
		const stored = await GameServerModel.findById(server._id)
			.select("+apiKeyHash")
			.lean();
		check(
			`${name} stores only the token hash`,
			Boolean(stored?.apiKeyHash) &&
				stored?.apiKeyHash !== token &&
				!JSON.stringify(stored).includes(token)
		);
		boxes.push(new PluginBox(name, token, () => host.url));
	}
	const bad = new PluginBox("forged", "gs_forged", () => host.url);
	eq("forged token rejected", (await bad.request("GET", "/ping")).status, 401);
	return boxes;
}

/** Connect: heartbeat corroborates presence, then session.start per player; snapshot on join. */
async function connectAll(
	boxes: PluginBox[],
	players: Player[],
	world: Awaited<ReturnType<typeof seedWorld>>,
	t0: number
) {
	const onBox = (box: PluginBox) => players.filter((p) => p.box === box);
	for (const box of boxes) {
		eq(
			`${box.name} heartbeat`,
			// biome-ignore lint/performance/noAwaitInLoops: per server
			await box.heartbeat(onBox(box).map((p) => p.steamId)),
			200
		);
		for (const p of onBox(box)) {
			box.connect(p.steamId, p.name, t0, p.team);
		}
		await box.drain();
	}
	await provision(players, world);

	// Snapshot on join (+ ETag revalidation).
	for (const p of players) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential like the plugin's fetch queue
		const snap = await p.box.snapshot(p.steamId);
		const sections = (snap.body?.sections ?? {}) as Record<string, unknown>;
		check(
			`${p.name} snapshot`,
			snap.status === 200 &&
				["profile", "wallet", "quests", "community"].every(
					(s) => s in sections
				),
			`status ${snap.status}, sections ${Object.keys(sections).join(",")}`
		);
		const again = await p.box.snapshot(p.steamId, snap.etag ?? undefined);
		eq(`${p.name} snapshot ETag`, again.status, 304);
	}
}

const CHAOS_CYCLE: Chaos[] = [
	"none",
	"lostResponse",
	"oddEven",
	"concurrent",
	"duplicate",
	"reverse",
];

/** An immediate event: the player waits for its result (60 s deadline). */
function queuePurchase(p: Player, { offline = false } = {}) {
	const row = p.box.push(
		"store.purchase",
		p.steamId,
		{
			expectedUnitPriceCents: SHOP_PRICE_CENTS,
			itemRef: String(SHOP_LEGACY_ID),
			quantity: 1,
		},
		nowSeconds()
	);
	p.purchaseIds.push({ box: p.box, id: p.box.eventId(row.seq), offline });
}

/** The mover leaves server 1 and joins server 2 (heartbeat first, as the plugin does). */
async function moveServer(
	mover: Player,
	[s1, s2]: [PluginBox, PluginBox],
	players: Player[],
	{ from, t0, w }: { from: number; t0: number; w: number }
) {
	s1.flushCounters(mover.steamId, from - WINDOW_SECONDS, from);
	s1.disconnect(mover.steamId, from, from - t0);
	mover.box = s2;
	if (w > OUTAGE.to) {
		await s2.heartbeat(
			players.filter((p) => p.box === s2).map((p) => p.steamId)
		);
	}
	s2.connect(mover.steamId, mover.name, from, mover.team);
}

/** One counter window of every player (+ purchases of every third player). */
function playRound(
	players: Player[],
	w: number,
	weekId: string,
	{ buy, from, to }: { buy: boolean; from: number; to: number }
): number {
	let calls = 0;
	for (const [i, p] of players.entries()) {
		calls += playWindow(p, w, weekId);
		p.box.flushCounters(p.steamId, from, to);
		if (buy && i % 3 === 0) {
			queuePurchase(p);
		}
	}
	return calls;
}

/** The match: counter windows, purchases, a server move, chaos and an outage. */
async function play(
	host: ApiHost,
	[s1, s2]: [PluginBox, PluginBox],
	players: Player[],
	weekId: string,
	t0: number
) {
	const mover = players[PLAYERS_PER_SERVER - 1] as Player;
	// Purchases happen at these windows (immediate events).
	const buyAt = new Set([2, Math.floor(WINDOWS / 2) + 2, WINDOWS - 3]);
	let deltaCalls = 0;
	let outageSyncs = 0;
	for (let w = 0; w < WINDOWS; w += 1) {
		const from = t0 + 5 + w * WINDOW_SECONDS;
		const to = from + WINDOW_SECONDS;
		advanceClockTo(from);
		if (w === MOVE_AT) {
			// biome-ignore lint/performance/noAwaitInLoops: happens once (the move)
			await moveServer(mover, [s1, s2], players, { from, t0, w });
		}
		advanceClockTo(to);
		deltaCalls += playRound(players, w, weekId, {
			buy: buyAt.has(w),
			from,
			to,
		});
		if (w === OUTAGE.from + 1) {
			// Bought while the API is down: past its deadline when the API is
			// back, so it expires and must never be charged.
			queuePurchase(players[1] as Player, { offline: true });
		}
		if (w === OUTAGE.from) {
			await host.stop();
		}
		if (w === OUTAGE.to) {
			host.start();
			s1.bootId = randomUUID(); // the plugin restarted during the outage
		}
		if (w % 2 === 1) {
			const chaos =
				CHAOS_CYCLE[Math.floor(w / 2) % CHAOS_CYCLE.length] ?? "none";
			if (w > OUTAGE.from && w < OUTAGE.to) {
				outageSyncs += 1;
			}
			// Both servers sync concurrently.
			await Promise.all([s1.sync(chaos), s2.sync(chaos)]);
		}
	}
	// Map ends: everyone disconnects; both servers drain concurrently.
	const end = t0 + 5 + WINDOWS * WINDOW_SECONDS;
	advanceClockTo(end);
	for (const p of players) {
		p.box.disconnect(p.steamId, end, end - t0);
	}
	await Promise.all([s1.drain(), s2.drain()]);
	return { deltaCalls, mover, outageSyncs };
}

/**
 * Stale replay of every acknowledged batch: all duplicates, no state change.
 * Bodies of a superseded boot (the plugin restarted) are refused with 409
 * BOOT_SUPERSEDED; re-sent under the current boot they are duplicates too.
 */
async function staleReplay(boxes: PluginBox[], players: Player[]) {
	const steamIds = players.map((p) => p.steamId);
	const before = await stateFingerprint(steamIds);
	const statuses: Record<string, number> = {};
	const count = (key: string) => {
		statuses[key] = (statuses[key] ?? 0) + 1;
	};
	const send = async (box: PluginBox, body: unknown) => {
		const res = await box.request("POST", "/events:batch", body);
		const json = (await res.json()) as Partial<BatchResponse> & {
			error?: { code?: string };
		};
		if (!json.results) {
			count(`http ${res.status} ${json.error?.code ?? "?"}`);
			return;
		}
		for (const r of json.results) {
			count(r.status);
		}
	};
	let oldBoot = 0;
	for (const box of boxes) {
		for (const body of box.sentBodies as {
			server: { bootId: string };
		}[]) {
			// biome-ignore lint/performance/noAwaitInLoops: replayed sequentially
			await send(box, body);
			if (body.server.bootId !== box.bootId) {
				oldBoot += 1;
				await send(box, {
					...body,
					server: { ...body.server, bootId: box.bootId },
				});
			}
		}
	}
	const after = await stateFingerprint(steamIds);
	const { duplicate = 0, ...others } = statuses;
	const superseded = others["http 409 BOOT_SUPERSEDED"] ?? 0;
	check(
		"stale replay answered only `duplicate` (409 for a superseded boot)",
		duplicate > 0 &&
			superseded === oldBoot &&
			Object.keys(others).every((k) => k === "http 409 BOOT_SUPERSEDED"),
		JSON.stringify(statuses)
	);
	check("stale replay changed nothing", before === after);
	return statuses;
}

async function checkBox(box: PluginBox, expectedExpired: Set<string>) {
	eq(`${box.name} outbox drained`, box.outbox.length, 0);
	const stored = await GameEventModel.countDocuments({
		installId: box.installId,
	});
	eq(`${box.name} one GameEvent per emitted event`, stored, box.emitted);
	const notApplied = await GameEventModel.find(
		{
			eventId: { $nin: [...expectedExpired] },
			installId: box.installId,
			status: { $ne: "applied" },
		},
		{ code: 1, seq: 1, status: 1, type: 1 }
	).lean();
	check(
		`${box.name} every event applied (but the outage purchase)`,
		notApplied.length === 0,
		JSON.stringify(notApplied.slice(0, 5))
	);
	const clamped = await GameEventModel.countDocuments({
		clamped: true,
		installId: box.installId,
	});
	eq(`${box.name} no counter clamped`, clamped, 0);
}

async function assertAll(
	boxes: PluginBox[],
	players: Player[],
	world: World,
	mover: Player
) {
	for (const box of boxes) {
		// biome-ignore lint/performance/noAwaitInLoops: two servers
		await checkBox(
			box,
			new Set(
				players.flatMap((p) =>
					p.purchaseIds.filter((x) => x.offline).map((x) => x.id)
				)
			)
		);
	}
	const week = await CommunityChallengeWeekModel.findById(world.weekId).lean();
	eq(
		"community week progress == sum of all damage (2 servers)",
		week?.progress,
		players.reduce((a, p) => a + p.totalDamage, 0)
	);
	for (const p of players) {
		// biome-ignore lint/performance/noAwaitInLoops: readable sequential checks
		await checkPlayer(p, world);
	}
	const snap = await mover.box.snapshot(mover.steamId);
	const flat = (snap.body?.flat ?? {}) as Partial<
		Record<string, Record<string, string>>
	>;
	const moverProfile = await ProfileModel.findOne({
		steamId: mover.steamId,
	}).lean();
	eq(
		"snapshot wallet.credits matches the database",
		flat.wallet?.["wallet.credits"],
		String(moverProfile?.credits ?? 0)
	);
}

async function main() {
	const { setupGameTests } = await import("../src/services/game/testing/setup");
	const started = RealDate.now();
	const app = await setupGameTests(
		[
			"Challenge",
			"ChallengeCategory",
			"ChallengeReward",
			"ChallengeSet",
			"CommunityChallenge",
			"CommunityChallengeContribution",
			"CommunityChallengeWeek",
			"LawModule",
			"PlayerQuest",
			"Quest",
			"ServerPlaytime",
			"ShopPurchase",
			"UserChallenge",
		],
		{ rewardPlugins: true }
	);
	// After setup: the app's typed `ENV` must load with the test env in place.
	const { suspendRewardPluginsForTests } = await import(
		"../src/services/game/core/rewards"
	);
	suspendRewardPluginsForTests({ xpBoosts: true });
	const host = new ApiHost(app);
	host.start();

	const boxes = await registerServers(host);
	const [s1, s2] = boxes as [PluginBox, PluginBox];
	const world = await seedWorld();
	const players = makePlayers(s1, s2);
	const t0 = nowSeconds();

	await connectAll(boxes, players, world, t0);
	const { deltaCalls, mover, outageSyncs } = await play(
		host,
		[s1, s2],
		players,
		world.weekId,
		t0
	);
	const replayStatuses = await staleReplay(boxes, players);
	await assertAll(boxes, players, world, mover);

	await host.stop();
	const report = {
		addCounterCalls: deltaCalls,
		boxes: boxes.map((b) => ({
			batches: b.stats.batches,
			emitted: b.emitted,
			httpErrors: b.stats.httpErrors,
			name: b.name,
			networkErrors: b.stats.networkErrors,
			statuses: b.stats.statuses,
		})),
		checks: { failed: failures.length, passed },
		outageSyncRounds: outageSyncs,
		players: players.length,
		replayStatuses,
		realSeconds: ((RealDate.now() - started) / 1000).toFixed(1),
		simulatedSeconds: WINDOWS * WINDOW_SECONDS,
		seed: SEED,
		windows: WINDOWS,
	};
	console.log(JSON.stringify(report, null, 2));
	for (const f of failures) {
		console.error(`FAIL ${f}`);
	}
	await mongoose.disconnect();
	process.exit(failures.length === 0 ? 0 : 1);
}

await main();
