// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// titan-api (SourceMod) regression gate: `bun run game:test`. CI has no SourcePawn
// VM, so it is checked in two ways next to `scripts/game/compile.sh`:
//
// 1. Runtime, in real SQLite (bun:sqlite): the plugin's local schema is built
//    from its own migrations and EVERY literal SQL statement of titan-api is
//    prepared against it (spcomp cannot check SQL), and the statements the
//    soak/r4 fixes added are executed (negative dead-letter seqs, the deferred
//    chain upsert, the outbox health query, the seq floor update).
// 2. Source pins for the r4 findings (game/soak review), on extracted
//    function bodies: each would fail on the code before its fix. The fleet
//    behaviour of the same rules is exercised by the soak harness model
//    (apps/server/scripts/soak/plugin.ts, `bun run game:soak`).
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) => readFileSync(join(SCRIPTING, rel), "utf8");

const API_FILES = [
	"titan-api.sp",
	"titan-api/breaker.sp",
	"titan-api/commands.sp",
	"titan-api/config.sp",
	"titan-api/counters.sp",
	"titan-api/globals.sp",
	"titan-api/held.sp",
	"titan-api/http.sp",
	"titan-api/join_load.sp",
	"titan-api/load_state.sp",
	"titan-api/natives.sp",
	"titan-api/natives_outbox.sp",
	"titan-api/notices.sp",
	"titan-api/outbox.sp",
	"titan-api/outbox_upkeep.sp",
	"titan-api/players.sp",
	"titan-api/pure.sp",
	"titan-api/results.sp",
	"titan-api/sessions.sp",
	"titan-api/settings.sp",
	"titan-api/snapshot.sp",
	"titan-api/snapshot_cache.sp",
	"titan-api/revs.sp",
	"titan-api/store.sp",
	"titan-api/sync.sp",
	"titan-api/sync_backoff.sp",
	"titan-api/sync_batch.sp",
	"titan-api/sync_bootstrap.sp",
	"titan-api/util.sp",
	"titan-api/wait.sp",
];
const SOURCES = new Map(API_FILES.map((f) => [f, read(f)]));
const ALL = [...SOURCES.values()].join("\n");

/** Body (between the outer braces) of a SourcePawn function definition. */
function body(name: string, source = ALL): string {
	const head = new RegExp(
		`^(?:public |static |stock )*[A-Za-z_][\\w:]* ${name}\\([^;{]*?\\)\\s*\\{`,
		"mu"
	);
	const m = head.exec(source);
	if (!m) {
		throw new Error(`function ${name} not found`);
	}
	let depth = 1;
	let i = m.index + m[0].length;
	const start = i;
	for (; i < source.length && depth > 0; i += 1) {
		const c = source[i];
		if (c === "{") {
			depth += 1;
		} else if (c === "}") {
			depth -= 1;
		}
	}
	return source.slice(start, i - 1);
}

function define(name: string): number {
	const m = new RegExp(`#define ${name} (\\d+)`, "u").exec(ALL);
	if (!m) {
		throw new Error(`#define ${name} not found`);
	}
	return Number(m[1]);
}

/** C string literal → value (only the escapes the plugin uses). */
const unquote = (lit: string) => lit.slice(1, -1).replaceAll('\\"', '"');

function migrations(): string[] {
	const store = SOURCES.get("titan-api/store.sp") ?? "";
	const out: string[] = [];
	for (const name of ["g_Migration1", "g_Migration2"]) {
		const m = new RegExp(`${name}\\[\\]\\[\\] = \\{([\\s\\S]*?)\\};`, "u").exec(
			store
		);
		if (!m?.[1]) {
			throw new Error(`${name} not found`);
		}
		out.push(
			...[...m[1].matchAll(/"(?:[^"\\]|\\.)*"/gu)].map((x) => unquote(x[0]))
		);
	}
	return out;
}

function localDb(): Database {
	const db = new Database(":memory:");
	// Store_CurrentVersion creates the version table before the migrations.
	const version =
		/"(?<sql>CREATE TABLE IF NOT EXISTS schema_version[^"]*)"/u.exec(
			body("Store_CurrentVersion")
		)?.[1];
	if (!version) {
		throw new Error("schema_version DDL not found");
	}
	db.run(version);
	for (const sql of migrations()) {
		db.run(sql);
	}
	return db;
}

describe("titan-api local SQLite (runtime)", () => {
	test("every literal SQL statement prepares against the migrated schema", () => {
		const db = localDb();
		const literal =
			/\b(?:Store_Prepare|Store_Fast|Store_QueryInt|SQL_FastQuery\(g_DB,|SQL_Query\(g_DB,)\s*\(?\s*(?<sql>"(?:[^"\\]|\\.)*")/gu;
		const statements = [...ALL.matchAll(literal)]
			.map((m) => unquote(m[1] as string))
			.filter((sql) => !(sql.startsWith("PRAGMA") || sql.includes("%")));
		expect(statements.length).toBeGreaterThan(60);
		const broken: string[] = [];
		for (const sql of statements) {
			if (/^(?:BEGIN|COMMIT|ROLLBACK)/u.test(sql)) {
				continue;
			}
			try {
				db.prepare(sql).finalize();
			} catch (error) {
				broken.push(`${sql}\n  -> ${String(error)}`);
			}
		}
		expect(broken).toEqual([]);
	});

	test("seq floor: equality is the steady state; only a higher floor raises the sequence", () => {
		// game-seqfloor-raise-on-equal: replay ping/batch answers whose seqFloor
		// equals the last used seq (the outbox drained) and check nothing moves.
		const db = localDb();
		const raise = body("Store_RaiseSeqFloor");
		const setSql = [
			...body("Store_SetSequence").matchAll(/"(?:[^"\\]|\\.)*"/gu),
		].map((m) => unquote(m[0]));
		const insert = db.prepare(
			"INSERT INTO outbox (type, payload, occurred_at) VALUES ('t', '{}', 1)"
		);
		for (let i = 0; i < 5; i += 1) {
			insert.run();
		}
		const current = () =>
			(
				db
					.query("SELECT seq FROM sqlite_sequence WHERE name = 'outbox'")
					.get() as { seq: number }
			).seq;
		// The guard, as written in the plugin: `if (floor <= current) return;`.
		const guard = /if \(floor (?<operator><=|<) current\)\s*\{\s*return;/u.exec(
			raise
		);
		expect(guard?.[1]).toBe("<=");
		const margin = define("SEQ_FLOOR_MARGIN");
		const apply = (floor: number) => {
			if (floor <= current()) {
				return;
			}
			for (const sql of setSql) {
				db.prepare(sql).run(
					floor + margin,
					...(sql.includes("AND seq < ?") ? [floor + margin] : [])
				);
			}
		};
		for (let batch = 0; batch < 100; batch += 1) {
			apply(current()); // every drained batch and every ping
		}
		expect(current()).toBe(5);
		apply(4); // stale floor
		expect(current()).toBe(5);
		apply(42); // a real rewind (VM snapshot restore)
		expect(current()).toBe(42 + margin);
	});

	test("recovered counters without a session are dead-lettered with local seqs", () => {
		const db = localDb();
		const sql =
			/Store_Prepare\("(?<sql>INSERT INTO dead_letter[^"]*NO_SESSION[^"]*)"\)/u.exec(
				body("Counters_EmitRecovered")
			)?.[1];
		expect(sql).toBeTruthy();
		const stmt = db.prepare(sql as string);
		stmt.run("76561198000000001", "{}", 100);
		stmt.run("76561198000000002", "{}", 101);
		db.run(
			"INSERT INTO dead_letter (seq, type, steamid, payload, status, code, at) VALUES (7, 'x', '', '{}', 'rejected', 'X', 102)"
		);
		const seqs = db
			.query(
				"SELECT seq FROM dead_letter WHERE code = 'NO_SESSION' ORDER BY seq"
			)
			.all() as { seq: number }[];
		expect(seqs.map((r) => r.seq)).toEqual([-2, -1]);
		// Outbox_Stats counts local drops only (not server answers).
		const statsSql = /"(?<sql>SELECT COUNT\(\*\) FROM dead_letter[^"]*)"/u.exec(
			body("Outbox_Stats")
		)?.[1];
		expect(
			(db.prepare(statsSql as string).get(0) as Record<string, number>)[
				"COUNT(*)"
			]
		).toBe(2);
	});

	test("a benign retry defers the chain without escalating its backoff", () => {
		const db = localDb();
		const sql =
			/"(?<sql>INSERT INTO player_chain[^"]*MAX\(player_chain\.next_try_at[^"]*)"/u.exec(
				body("Sync_DeferChain")
			)?.[1];
		expect(sql).toBeTruthy();
		db.run(
			"INSERT INTO player_chain (steamid, last_seq, attempts, next_try_at) VALUES ('a', 3, 4, 500)"
		);
		const stmt = db.prepare(sql as string);
		stmt.run("a", 200); // earlier than the pending backoff: kept
		stmt.run("b", 300); // new chain
		const rows = db
			.query(
				"SELECT steamid, attempts, next_try_at FROM player_chain ORDER BY steamid"
			)
			.all();
		expect(rows).toEqual([
			{ attempts: 4, next_try_at: 500, steamid: "a" },
			{ attempts: 0, next_try_at: 300, steamid: "b" },
		]);
	});
});

describe("titan-api r4 fixes (source pins)", () => {
	test("map-change disconnects are detected before OnMapEnd (game-mapchange-detected-after-disconnect)", () => {
		expect(body("Players_OnDisconnect")).toContain(
			"Players_IsMapChangeDisconnect(client)"
		);
		const detect = body("Players_IsMapChangeDisconnect");
		expect(detect).toContain("g_bMapEnding");
		expect(detect).toContain("g_sDisconnectReason[client][0] == '\\0'");
		const start = body("OnPluginStart");
		for (const cmd of ["changelevel", "changelevel2", "map"]) {
			expect(start).toContain(
				`AddCommandListener(Command_LevelChange, "${cmd}")`
			);
		}
		expect(body("Command_LevelChange")).toContain("g_bMapEnding = true");
		// The backstop for a transition whose player never returns.
		expect(body("Sync_Tick")).toContain("Players_EndStaleMapChanges()");
	});

	test("OnPlayerLoaded only fires for in-game clients (game-playerloaded-before-putinserver)", () => {
		const fires = [...ALL.matchAll(/Call_StartForward\(g_fwdPlayerLoaded\)/gu)];
		expect(fires).toHaveLength(1);
		const fire = body("Players_FireLoaded");
		expect(fire).toContain("Call_StartForward(g_fwdPlayerLoaded)");
		expect(fire).toMatch(
			/if \(!IsClientInGame\(client\)\)\s*\{\s*g_iLoadedPending/u
		);
		expect(body("OnClientPutInServer")).toContain(
			"Players_OnPutInServer(client)"
		);
		// One frame later: after every plugin's OnClientPutInServer reset.
		expect(body("Players_OnPutInServer")).toContain(
			"RequestFrame(Frame_FireParkedLoad"
		);
	});

	test("account load: failures are told once, the manual retry is rate limited (#333)", () => {
		const response = body("OnSnapshotResponse");
		// Network error, auth failure, non-200 (a 404 past its retries) and an empty body.
		expect([
			...response.matchAll(/LoadState_OnFetchFailed\(client\)/gu),
		]).toHaveLength(4);
		expect(response).toMatch(/LoadState_OnLive\(client\);\s*Players_MarkLive/u);
		expect(response).toMatch(
			/LoadState_OnLive\(client\);\s*Players_ApplySnapshot/u
		);
		const failed = body("LoadState_OnFetchFailed");
		expect(failed).toContain("s_iFailedAt[client] > 0");
		expect(failed).toMatch(
			/if \(!IsClientInGame\(client\)\)\s*\{\s*s_bFailedPending/u
		);
		const retry = body("LoadState_Retry");
		expect(retry).toContain("LOAD_RETRY_COOLDOWN");
		expect(retry).toContain("LOAD_RETRY_SPACING");
		expect(retry).toMatch(
			/g_State == TitanApi_Degraded[\s\S]*return TitanRetry_Offline/u
		);
		// One GET per press, never the 404 retry chain.
		expect(retry).toContain("g_iSnapshotRetries[client] = SNAPSHOT_RETRIES");
		expect(
			retry.indexOf("return TitanRetry_Wait") <
				retry.indexOf("Players_FetchSnapshot")
		).toBe(true);
	});

	test("compaction moves merged rows' in-flight counters (game-compact-merged-counters-never-settle)", () => {
		const merge = body("Outbox_MergeCounters");
		expect(merge).toContain(
			"Counters_MoveInFlight(client, merged.Get(i), keep)"
		);
		const move = body("Counters_MoveInFlight");
		expect(move).toContain("g_CountersInFlightBySeq[client].Remove(fromKey)");
	});

	test("max batch recovers after a 413 and tuning can raise it (game-maxbatch-never-recovers)", () => {
		const tuning = body("Sync_ApplyTuning");
		expect(tuning).not.toContain("v < g_iMaxBatch");
		expect(tuning).toContain("g_iMaxBatchCap = v");
		expect(body("OnBatchResponse")).toContain("Sync_RecoverMaxBatch()");
		expect(body("Sync_RecoverMaxBatch")).toContain("g_iMaxBatch * 2");
	});

	test("recovered counters are split, never cut (game-recover-orphans-drops-counters)", () => {
		const recover = body("Counters_RecoverOrphans");
		expect(recover).not.toContain("list.Length < 200");
		expect(recover).toContain("RECOVER_MAX_KEYS");
		expect(recover).toContain("RECOVER_MAX_BYTES");
		expect(define("RECOVER_MAX_BYTES")).toBeLessThan(
			define("MAX_PAYLOAD_BYTES")
		);
	});

	test("benign retries never escalate the chain backoff (soak-retry-amplification-immediate-expiry)", () => {
		const benign = body("Sync_IsBenignRetry");
		for (const code of [
			"BATCH_TIME_BUDGET",
			"BLOCKED_BY_PREVIOUS",
			"BATCH_IN_PROGRESS",
		]) {
			expect(benign).toContain(`"${code}"`);
		}
		expect(body("Sync_HandleBatch")).toMatch(
			/if \(Sync_IsBenignRetry\(code\)\)\s*\{\s*Sync_DeferChain/u
		);
	});

	test("breaker cool-down is capped at 60 s with jitter; recovery refreshes are spread (soak-breaker-recovery-lag-herd)", () => {
		expect(define("BREAKER_COOLDOWN_MAX")).toBeLessThanOrEqual(60);
		expect(body("Sync_CooldownDeadline")).toContain("GetRandomInt(");
		expect(body("Sync_Failure")).toContain("Sync_CooldownDeadline(");
		expect(body("Sync_ProbeFailed")).toContain("Sync_CooldownDeadline(");
		const success = body("Sync_Success");
		expect(success).toContain("Players_RefreshAllSpread(");
		expect(success).not.toMatch(/Players_RefreshAll\(\)/u);
		expect(body("Players_RefreshAllSpread")).toContain(
			"GetRandomInt(0, spread)"
		);
	});

	test("only a full batch bypasses the flush debounce (soak-hot-lane-debounce)", () => {
		const handle = body("Sync_HandleBatch");
		const tail = handle.slice(handle.lastIndexOf("Sync_ApplyTuning(config)"));
		expect(tail).toMatch(
			/if \(lane == LANE_MAIN && g_bLastBatchFull\)\s*\{\s*g_bFlushRequested = true;/u
		);
		expect(tail.match(/g_bFlushRequested = true/gu)).toHaveLength(1);
	});

	test("hangs open the breaker fast and stalled lanes fail FailIfOffline emits (soak-breaker-slow-open-hang)", () => {
		expect(define("BREAKER_TIMEOUT_WEIGHT") * 2).toBeGreaterThanOrEqual(
			define("BREAKER_FAILURES")
		);
		expect(body("OnBatchResponse")).toContain(
			"timedOut ? BREAKER_TIMEOUT_WEIGHT : 1"
		);
		expect(body("Outbox_Emit")).toContain("Sync_LaneStalled()");
		expect(define("LANE_STALL_SECONDS")).toBeLessThan(10);
	});

	test("replayed notices are shown once (soak-notices-not-replayed)", () => {
		expect(body("Sync_HandleBatch")).toContain("Notices_Dispatch(");
		expect(body("OnRevsResponse")).toContain("Notices_Dispatch(");
		expect(body("Notices_Dispatch")).toContain(
			"Notices_First(eventId, kind, steamid, about)"
		);
		// Two challenges or daily contracts of one event are two notices (#1516).
		expect(body("Notices_First")).toContain('"%s|%s|%s|%s"');
		expect(body("Notices_About")).toContain('Id", "playerQuestId", "runId"');
	});

	test("the heartbeat reports the outbox health the contract expects (observability)", async () => {
		const heartbeat = read("titan-server/heartbeat.sp");
		const { HeartbeatOutbox } = await import(
			"../../packages/game-contract/src/domains/server-admin-heartbeat"
		);
		for (const key of Object.keys(HeartbeatOutbox.shape)) {
			expect(heartbeat).toContain(
				`outbox.Set${key === "breaker" ? "String" : "Int"}("${key}"`
			);
		}
		expect(heartbeat).toContain('payload.Set("outbox", outbox)');
		expect(read("include/titan/api.inc")).toContain(
			"native TitanApiState TitanAPI_GetOutboxStats("
		);
	});
});

/** Numeric #define (int or float) of any plugin source. */
function defineIn(source: string, name: string): number {
	const m = new RegExp(`#define ${name} (\\d+(?:\\.\\d+)?)`, "u").exec(source);
	if (!m) {
		throw new Error(`#define ${name} not found`);
	}
	return Number(m[1]);
}

describe("long-poll reads instead of repeat timers (hype live)", () => {
	const rcon = read("titan-server/rcon.sp");
	const version = read("titan-server/version.sp");
	const server = read("titan-server.sp");
	const api = read("include/titan/api.inc");

	test("the plugins ask for the contract's wait and hold its cursor", async () => {
		const { LONG_POLL } = await import(
			"../../packages/game-contract/src/long-poll"
		);
		expect(define("REVS_WAIT_SECONDS")).toBe(LONG_POLL.maxWaitSeconds);
		expect(defineIn(rcon, "RCON_WAIT_SECONDS")).toBe(LONG_POLL.maxWaitSeconds);
		expect(define("REVS_HELD_SECONDS")).toBe(LONG_POLL.minHeldSeconds);
		expect(defineIn(rcon, "RCON_HELD_SECONDS")).toBe(LONG_POLL.minHeldSeconds);
		expect(define("REVS_CURSOR_LEN")).toBeGreaterThan(
			LONG_POLL.maxCursorLength
		);
		const send = body("Revs_Send");
		expect(send).toContain('AppendQueryParam("wait", "%d", REVS_WAIT_SECONDS)');
		expect(send).toContain("request.Timeout = REVS_WAIT_SECONDS + 10");
	});

	test("revs: the next call at the next tick only when the API held the call", () => {
		const answer = body("OnRevsResponse");
		expect(answer).toContain('data.HasKey("wait")');
		expect(answer).toContain("g_iNextRevPoll = wall + g_iRevPollSec");
		expect(answer).toMatch(
			/if \(s_bLive && \(moved \|\| wall - s_iSentAt >= REVS_HELD_SECONDS\)\)\s*\{\s*g_iNextRevPoll = wall;/u
		);
		expect(body("Sync_Tick")).toContain("Revs_Tick(wall)");
		expect(body("Sync_HandleBatch")).toContain("Revs_ApplyObject(revs)");
	});

	test("revs: a new published build refetches the bootstrap once", () => {
		const reader = body("Revs_ReadVersion");
		expect(reader).toContain('g_ServerFlat.GetString("version.version"');
		expect(reader).toContain("g_iNextBootstrap = 0");
		expect(reader).toContain("s_VersionAsked");
		expect(api).toContain("native bool TitanAPI_HasLiveVersion();");
		expect(api).toContain('MarkNativeAsOptional("TitanAPI_HasLiveVersion")');
	});

	test("rcon: one open claim call, no repeat timer; an older API keeps 5 s", () => {
		expect(rcon).not.toContain("TIMER_REPEAT");
		expect(body("Rcon_Listen", rcon)).toContain(
			'TitanAPI_Get("/rcon", null, Rcon_OnClaimed, 0, 0, RCON_WAIT_SECONDS)'
		);
		const claimed = body("Rcon_OnClaimed", rcon);
		expect(claimed).toContain("RequestFrame(Frame_RconListen)");
		expect(claimed).toContain("Rcon_RetryIn(RCON_FALLBACK_SECONDS)");
		expect(defineIn(rcon, "RCON_FALLBACK_SECONDS")).toBe(5);
		expect(defineIn(rcon, "RCON_BACKOFF_MAX")).toBe(60);
		expect(body("TitanAPI_OnStateChanged", server)).toContain(
			"Rcon_OnApiOnline()"
		);
	});

	test("version: from the bootstrap; GET /version only while the API does not report the build", () => {
		const check = body("Timer_CheckVersion", version);
		expect(check.indexOf("Version_IsLive()")).toBeGreaterThan(-1);
		expect(check.indexOf("Version_IsLive()")).toBeLessThan(
			check.indexOf('TitanAPI_Get("/version"')
		);
		expect(body("Version_ReadSection", version)).toContain('"version.version"');
		expect(body("TitanAPI_OnBootstrap", server)).toContain(
			"Version_OnBootstrap()"
		);
		expect(body("AskPluginLoad2", server)).toContain(
			'MarkNativeAsOptional("TitanAPI_HasLiveVersion")'
		);
	});
});
