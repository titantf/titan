// A setting changed on the website reaches the plugins of a player who is on a
// server, without a reconnect (issue #668): titan-api's half, from the held
// `players:revs` call to TitanAPI_GetSetting and the forward the other plugins
// listen to. The API's half runs for real in
// apps/server/src/routes/game/settings-live.routes.test.ts. Source pins.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const scripting = (...path: string[]): string =>
	readFileSync(join(SCRIPTING, ...path), "utf8").replaceAll("\r\n", "\n");

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

const REVS = scripting("titan-api", "revs.sp");
const SNAPSHOT = scripting("titan-api", "snapshot.sp");
const CACHE = scripting("titan-api", "snapshot_cache.sp");
const NATIVES = scripting("titan-api", "natives.sp");

describe("a website change on a connected player (#668)", () => {
	test("the answer of the held call reaches the player's sections", () => {
		expect(REVS).toContain('request.AppendQueryParam("wait", "%d"');
		expect(body(REVS, "public void OnRevsResponse(")).toContain(
			"Revs_ApplyObject(revs)"
		);
		expect(body(REVS, "void Revs_ApplyObject(")).toContain(
			"Players_ApplyRevs(steamid, sections)"
		);
	});

	test("a newer rev reads the section again, for any player in a session", () => {
		const apply = body(SNAPSHOT, "void Players_ApplyRevs(");
		expect(apply).toContain("strcmp(rev, cached) > 0");
		expect(apply).toContain("Players_FetchSnapshot(client, wanted)");
		expect(body(SNAPSHOT, "public void OnSnapshotResponse(")).toContain(
			"Players_ApplySnapshot(client, data, full)"
		);
	});

	test("the new value is stored before the plugins hear of it", () => {
		const apply = body(CACHE, "void Players_ApplySnapshot(");
		const stored = apply.indexOf("Players_SaveFlat(client, flat");
		expect(stored).toBeGreaterThan(0);
		expect(stored).toBeLessThan(
			apply.indexOf("Players_FireSectionsUpdated(client, updated)")
		);
		expect(scripting("titan-api", "globals.sp")).toContain(
			'new GlobalForward("TitanAPI_OnPlayerSectionUpdated"'
		);
	});

	test("TitanAPI_GetSetting reads that value", () => {
		const native = body(NATIVES, "public any Native_GetSetting(");
		expect(native).toContain('"settings.%s", key');
		expect(native).toContain("FlatGet(GetNativeCell(1), path, value");
	});

	test("the plugins with a copy of their own take the change over", () => {
		// The cookies of other plugins: titan-cosmetics.
		expect(
			body(
				scripting("titan-cosmetics.sp"),
				"public void TitanAPI_OnPlayerSectionUpdated("
			)
		).toContain('"settings"');
		// The weapon slots with your own TF2 weapon.
		const loadout = body(
			scripting("titan-robotweapons", "loadout.sp"),
			"public void TitanAPI_OnPlayerSectionUpdated("
		);
		expect(loadout).toContain('StrEqual(section, "settings")');
		expect(loadout).toContain("Own_OnAccount(client)");
	});
});

describe("your own TF2 weapon on the account (#668)", () => {
	const own = scripting("titan-robotweapons", "own.sp");

	test("a choice from an old cookie is sent before the account counts", () => {
		const account = body(own, "void Own_OnAccount(");
		// Not before the cookie is there, and not to an API without the setting.
		expect(account).toContain("Own_IsLoading(client)");
		expect(
			account.indexOf("!TitanAPI_GetSetting(client, OWN_SETTING, account)")
		).toBeLessThan(
			account.indexOf("Own_Merge(s_iOwn[client], account, moved)")
		);
		expect(account.indexOf("TitanAPI_SetSetting(")).toBeLessThan(
			account.indexOf("Own_Keep(client)")
		);
	});

	test("a pick in the menu goes to the account and to the cookie", () => {
		const set = body(own, "void Own_Set(");
		expect(set).toContain("TitanAPI_SetSetting(client, OWN_SETTING, now)");
		expect(set).toContain("Own_Keep(client)");
	});

	test("nothing is taken from titan-api's copy on disk", () => {
		expect(
			body(
				scripting("titan-robotweapons", "loadout.sp"),
				"public void TitanAPI_OnPlayerLoaded("
			)
		).toContain("if (!fromCache)");
		expect(body(own, "void Own_Start(")).toContain(
			"!TitanAPI_IsPlayerFromCache(client)"
		);
	});
});
