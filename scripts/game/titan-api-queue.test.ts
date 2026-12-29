// A long outage must not stop a game server. Above 10 000 waiting rows titan-api
// merges the counters; each merged row read the whole outbox twice, and all of it
// ran in one frame: seconds, up to the 8 SourceMod allows. A merge that is cut
// off there leaves its transaction open and the counters in two rows.
// In a real TF2 server: tests/test-titan-api-queue.sp.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-api"
);
const read = (file: string) => readFileSync(join(DIR, file), "utf8");
const store = read("store.sp");
const outbox = read("outbox.sp");
const upkeep = read("outbox_upkeep.sp");
const sync = read("sync.sp");

const MIGRATION = /g_Migration\d\[\]\[\] = \{(?<list>[\s\S]*?)\n\};/gu;
const STRING = /"(?<sql>(?:[^"\\]|\\.)*)"/gu;
const RELINK = /Store_Prepare\("(?<sql>UPDATE [^"]*)"\)/gu;
const SESSION = /Store_Prepare\("(?<sql>SELECT steamid, session_id [^"]*)"\)/u;
const ROWS = /#define COMPACT_ROWS (?<rows>\d+)/u;

/** The text of a function, up to its closing brace at the start of a line. */
function fn(source: string, head: string): string {
	const start = source.indexOf(`${head}(`);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
}

function localDb(): Database {
	const db = new Database(":memory:");
	for (const list of store.matchAll(MIGRATION)) {
		for (const line of (list.groups?.list ?? "").matchAll(STRING)) {
			db.run(line.groups?.sql ?? "");
		}
	}
	return db;
}

const relinks = [...fn(outbox, "void Outbox_DropUnsent").matchAll(RELINK)].map(
	(match) => match.groups?.sql ?? ""
);

test("dropping a row reads its own chain, not the whole queue", () => {
	const db = localDb();
	expect(relinks).toHaveLength(2);
	for (const sql of relinks) {
		const plan = db
			.query<{ detail: string }, []>(`EXPLAIN QUERY PLAN ${sql}`)
			.all()
			.map((step) => step.detail);
		expect(plan.join("\n")).toContain("SEARCH");
		expect(plan.filter((detail) => detail.startsWith("SCAN"))).toEqual([]);
	}
});

test("the next session to merge comes from the index, in turn", () => {
	const db = localDb();
	const next =
		SESSION.exec(fn(upkeep, "void Outbox_CompactStep"))?.groups?.sql ?? "";
	const plan = db
		.query<{ detail: string }, string[]>(`EXPLAIN QUERY PLAN ${next}`)
		.all("", "", "")
		.map((step) => step.detail);
	expect(plan).toHaveLength(1);
	expect(plan[0]).toContain("SEARCH");
	expect(plan[0]).toContain("outbox_counters");

	const insert = db.prepare(
		"INSERT INTO outbox (type, steamid, session_id, payload, occurred_at) VALUES ('counters.delta', ?, ?, '{}', 1)"
	);
	// B1 has one row: there is nothing to merge.
	for (const name of ["A1", "A1", "A2", "A2", "B1", "C1", "C1"]) {
		insert.run(name.slice(0, 1), name);
	}
	const after = (player: string, session: string) =>
		db.query(next).values(player, player, session);
	expect(after("", "")).toEqual([["A", "A1"]]);
	expect(after("A", "A1")).toEqual([["A", "A2"]]);
	expect(after("A", "A2")).toEqual([["C", "C1"]]);
	expect(after("C", "C1")).toEqual([]);
});

test("the row behind a dropped one follows the row before it", () => {
	const db = localDb();
	const insert = db.prepare(
		"INSERT INTO outbox (seq, type, steamid, chain, prev_seq, payload, occurred_at) VALUES (?, 'counters.delta', ?, ?, ?, '{}', 1)"
	);
	insert.run(1, "A", "A", 0);
	insert.run(2, "B", "B", 0);
	insert.run(3, "A", "A", 1);
	insert.run(4, "A", "A", 3);
	insert.run(5, "B", "B", 2);
	db.run(
		"INSERT INTO player_chain (steamid, last_seq) VALUES ('A', 4), ('B', 5)"
	);
	const drop = (seq: number, prev: number) => {
		for (const sql of relinks) {
			db.prepare(sql).run(prev, seq, seq);
		}
		db.prepare("DELETE FROM outbox WHERE seq = ?").run(seq);
	};
	drop(3, 1);
	expect(
		db.query("SELECT seq, prev_seq FROM outbox ORDER BY seq").values()
	).toEqual([
		[1, 0],
		[2, 0],
		[4, 1],
		[5, 2],
	]);
	drop(4, 1);
	expect(
		db
			.query("SELECT steamid, last_seq FROM player_chain ORDER BY steamid")
			.values()
	).toEqual([
		["A", 1],
		["B", 5],
	]);
});

test("the queue is tidied up a few rows each tick", () => {
	expect(Number(ROWS.exec(read("globals.sp"))?.groups?.rows)).toBeLessThan(51);
	expect(fn(sync, "void Sync_Tick")).toContain("\n\tOutbox_CompactStep();");
	expect(fn(upkeep, "void Outbox_Compact")).not.toContain(
		"Outbox_MergeCounters"
	);
	const step = fn(upkeep, "void Outbox_CompactStep");
	expect(step).toContain('LIMIT 1"');
	expect(step).not.toContain("for (");
	expect(fn(upkeep, "static bool Outbox_MergeCounters")).toContain(
		"SQL_BindParamInt(stmt, 2, COMPACT_ROWS)"
	);
});
