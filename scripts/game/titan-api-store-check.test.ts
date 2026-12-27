// titan-api must load on a machine that has just restarted: nothing of the local
// database is in memory then, and the integrity check alone passed SourceMod's
// 8 second limit (Europe MvM, 27 Dec 2026: no Titan plugin on its first map).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-api"
);
const store = readFileSync(join(DIR, "store.sp"), "utf8");
const check = readFileSync(join(DIR, "store_check.sp"), "utf8");
const LIMIT = /#define STORE_READ_MAX (?<seconds>\d+\.\d+)/u;

test("the database file is read before it is opened, and checked after", () => {
	const readAhead = store.indexOf("Store_ReadAhead()");
	const open = store.indexOf('SQLite_UseDatabase("titan_local"');
	const quickCheck = store.indexOf("inMemory && !Store_QuickCheck()");
	expect(readAhead).toBeGreaterThan(-1);
	expect(open).toBeGreaterThan(readAhead);
	expect(quickCheck).toBeGreaterThan(open);
});

test("a slow disk ends the read well before SourceMod's 8 seconds", () => {
	const seconds = Number(LIMIT.exec(check)?.groups?.seconds);
	expect(seconds).toBeGreaterThan(0);
	expect(seconds).toBeLessThan(5);
});
