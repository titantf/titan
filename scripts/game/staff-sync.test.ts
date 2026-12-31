// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the rule it pins
// Staff sync in game (docs/game/STAFF-SYNC.md) — `bun run game:test`.
//
// 1. Roles with the API down keep the last cached flags: titan-api's own
//    SQLite statements (snapshot_cache.sp, snapshot_save.sp, snapshot_rows.sp,
//    store.sp) run in real SQLite. A
//    snapshot whose `roles` section failed (missing from `flat`) leaves the
//    cached roles rows alone, a later connect loads them, and the map-start
//    purge only drops caches older than 30 days.
// 2. Source pins: the fail-open roles log (`rolesCheckSkipped`), the
//    `sm_reloadadmins` refresh the website queues, and the scoped ban kick.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

const store = read("titan-api/store.sp");
const cache = read("titan-api/snapshot_cache.sp");
const save = read("titan-api/snapshot_save.sp");
const rows = read("titan-api/snapshot_rows.sp");
const roles = read("titan-admin/roles.sp");
const bans = read("titan-admin/bans.sp");
const late = read("titan-admin/late.sp");

/** Body of the function whose definition starts with `header` (to the next top-level brace). */
function fn(source: string, header: string): string {
	const start = source.indexOf(header);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

/** The one string literal passed to Store_Prepare that starts with `head`. */
function sql(source: string, head: string): string {
	const found = [...source.matchAll(/Store_Prepare\("((?:[^"\\]|\\.)*)"\)/g)]
		.map((m) => (m[1] ?? "").replaceAll('\\"', '"'))
		.filter((s) => s.startsWith(head));
	expect(found).toHaveLength(1);
	return found[0] ?? "";
}

/** titan-api's local schema, from its own migrations. */
function localDb(): Database {
	const db = new Database(":memory:");
	for (const name of ["g_Migration1", "g_Migration2"]) {
		const block = new RegExp(`${name}\\[\\]\\[\\] = \\{([\\s\\S]*?)\\};`).exec(
			store
		)?.[1];
		expect(block).toBeDefined();
		for (const m of (block ?? "").matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
			db.run((m[1] ?? "").replaceAll('\\"', '"'));
		}
	}
	return db;
}

const STEAM_ID = "76561198000000042";

describe("roles with the API down (titan-api SQLite cache)", () => {
	const held = sql(
		rows,
		"SELECT path, value FROM snapshot_values WHERE steamid = ? AND path >= ?"
	);
	const del = sql(rows, "DELETE FROM snapshot_values WHERE steamid = ?");
	const ins = sql(rows, "INSERT INTO snapshot_values");
	const meta = sql(save, "INSERT OR REPLACE INTO snapshot_cache");
	const load = sql(cache, "SELECT path, value FROM snapshot_values");

	/** Players_ApplySnapshot: every section present in `flat` is made equal (SnapRows_Replace), the others stay. */
	function apply(
		db: Database,
		flat: Record<string, Record<string, string>>,
		at: number
	) {
		for (const [section, values] of Object.entries(flat)) {
			const old = db
				.query<{ path: string }, [string, string, string]>(held)
				.all(STEAM_ID, section, section);
			for (const { path } of old) {
				if (!(path in values)) {
					db.query(del).run(STEAM_ID, path);
				}
			}
			for (const [path, value] of Object.entries(values)) {
				db.query(ins).run(STEAM_ID, path, value);
			}
			db.query(meta).run(STEAM_ID, section, `${section}-rev`, at);
		}
	}

	const cached = (db: Database) =>
		Object.fromEntries(
			db
				.query<{ path: string; value: string }, [string]>(load)
				.all(STEAM_ID)
				.map((r) => [r.path, r.value])
		);

	const now = Math.floor(Date.now() / 1000);
	const ROLES = {
		"roles.flags": "bcdefgjk",
		"roles.immunity": "80",
		"roles.servers.0": "*",
		"roles.servers.length": "1",
		"roles.siteRole": "admin",
	};

	test("a snapshot whose roles section failed keeps the cached flags for the next join", () => {
		const db = localDb();
		apply(db, { bans: { "bans.banned": "false" }, roles: ROLES }, now - 600);
		// API degraded: `roles` answered UNAVAILABLE, so `flat` has no roles.
		apply(db, { bans: { "bans.banned": "false" } }, now);
		const after = cached(db);
		expect(after["roles.flags"]).toBe("bcdefgjk");
		expect(after["roles.immunity"]).toBe("80");
		expect(after["roles.siteRole"]).toBe("admin");
	});

	test("a later live roles section replaces the cached flags (an admin removed)", () => {
		const db = localDb();
		apply(db, { roles: ROLES }, now - 600);
		apply(db, { roles: { "roles.flags": "", "roles.siteRole": "user" } }, now);
		const after = cached(db);
		expect(after["roles.flags"]).toBe("");
		expect(after["roles.immunity"]).toBeUndefined();
	});

	test("the map-start purge keeps caches younger than 30 days", () => {
		const purge = sql(store, "DELETE FROM snapshot_values WHERE steamid IN");
		const db = localDb();
		apply(db, { roles: ROLES }, now - 3 * 86_400);
		db.query(purge).run(now - 30 * 86_400);
		expect(cached(db)["roles.flags"]).toBe("bcdefgjk");
		db.query(purge).run(now);
		expect(cached(db)["roles.flags"]).toBeUndefined();
	});

	test("only sections present in `flat` are rewritten; the connect loads the cache", () => {
		const applySnap = fn(cache, "void Players_ApplySnapshot(");
		expect(applySnap).toContain('data.Get("flat")');
		expect(applySnap).toContain(
			"Players_SaveFlat(client, flat, revs, updated);"
		);
		expect(fn(save, "void Players_SaveFlat(")).toContain(
			"SnapFlat_RemoveGone(g_Flat[client], names, seen);"
		);
		expect(fn(save, "static bool Players_CacheSection(")).toContain(
			"SnapRows_Replace(g_sSteamId[client], section, rows);"
		);
		expect(fn(cache, "void Players_LoadCache(int client)")).toContain(
			"g_bFromCache[client] = true;"
		);
	});
});

describe("titan-admin staff sync (source pins)", () => {
	test("a join without a live roles answer is logged once for the staff alert", () => {
		const finish = fn(roles, "static void Roles_Finish(int client)");
		expect(finish.indexOf("Roles_CheckLive(client);")).toBeGreaterThan(
			finish.indexOf("Bans_Check(client, true)")
		);
		expect(fn(late, "static bool Roles_IsLive(int client")).toContain(
			'TitanAPI_GetJSON(client, "roles")'
		);
		const skip = fn(late, "static void Roles_Skip(int client");
		expect(skip).toContain("g_bRolesSkipLogged[client] = true;");
		expect(skip).toContain('payload.SetString("kind", "rolesCheckSkipped");');
		expect(skip).toContain("TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG");
		// Without the `admin` capability the alert goes on its own (#3159).
		expect(skip).toContain(
			'TitanStaffAlert_Send("rolesCheckSkipped", reason);'
		);
		// The join is never refused for missing roles.
		expect(roles).not.toContain("KickClient");
	});

	test("a late live answer sends no alert, one that stays away does (#4174)", () => {
		const check = fn(late, "void Roles_CheckLive(int client)");
		// The API is down: staff hear of it at once.
		expect(check).toContain(
			"if (TitanAPI_GetState() != TitanApi_Online)\n\t{\n\t\tRoles_Skip(client, reason);\n\t\treturn;"
		);
		expect(check.match(/Roles_Skip\(/g)).toHaveLength(1);
		expect(check).toContain("Timer_RolesLate");
		const look = fn(late, "public Action Timer_RolesLate(Handle timer");
		const live = look.indexOf("if (Roles_IsLive(");
		const over = look.indexOf("if (waited >= ROLES_LATE_SECONDS)");
		expect(live).toBeGreaterThan(-1);
		expect(over).toBeGreaterThan(live);
		expect(look.indexOf("Roles_Skip(")).toBeGreaterThan(over);
		expect(look).toContain('TitanAPI_RefreshPlayer(client, "roles");');
		// The flags of the late answer are applied by the section update.
		expect(
			fn(
				read("titan-admin.sp"),
				"public void TitanAPI_OnPlayerSectionUpdated(int client"
			)
		).toContain(
			'if (StrEqual(section, "roles"))\n\t{\n\t\tRoles_Apply(client);'
		);
	});

	test("sm_reloadadmins (queued by the website) refetches roles and bans of every player", () => {
		expect(fn(roles, "void Roles_Init()")).toContain(
			'AddCommandListener(Command_ReloadAdmins, "sm_reloadadmins");'
		);
		expect(
			fn(roles, "public Action Command_ReloadAdmins(int client")
		).toContain('TitanAPI_RefreshPlayer(i, "roles,bans");');
	});

	test("a ban limited to some servers says so in the kick message", () => {
		const kick = fn(bans, "static bool Bans_KickIfActive(int client)");
		expect(kick).toContain('"bans.active.servers.0"');
		expect(kick).toContain('" on this server"');
		expect(kick).toContain("You are banned from Titan%s (%s)");
	});
});
