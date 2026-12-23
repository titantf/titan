// The plugin refuses a filter with a part it doesn't know (Law_CheckKeys in
// include/titan/law/compile.inc), so a part added to LawFilterSchema alone
// makes its tasks count nothing in game (titantf/titan#357, #776).
// Source pins: there is no SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { LawFilterSchema } from "../../packages/game-contract/src/law/filter-schema";

const COMPILE = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/include/titan/law/compile.inc"
);
const KNOWN_RE =
	/stock bool Law_CompileFilter\([^)]*\)\s*\{\s*static const char known\[\]\[\] = \{([^}]*)\}/u;
const NAME_RE = /"(\w+)"/gu;

test("the plugin knows every part of a law filter", () => {
	const list = KNOWN_RE.exec(readFileSync(COMPILE, "utf8"))?.[1] ?? "";
	const known = [...list.matchAll(NAME_RE)].map(([, name]) => name ?? "");
	expect(known.sort()).toEqual(Object.keys(LawFilterSchema.shape).sort());
});
