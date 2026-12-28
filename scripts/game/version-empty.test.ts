// A map change disconnects every player, so the log said "The server is empty"
// with players on (titantf/titan#4578). Only a server that is really empty says
// that it restarts its map for a patch. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const VERSION = readFileSync(
	join(
		import.meta.dir,
		"../../game/tf/addons/sourcemod/scripting/titan-server/version.sp"
	),
	"utf8"
).replaceAll("\r\n", "\n");

/** A function of version.sp, from its name to its closing brace. */
const body = (name: string) => {
	const at = VERSION.search(new RegExp(`^\\S.*\\b${name}\\(.*\\)\\n\\{`, "mu"));
	expect(at).toBeGreaterThan(-1);
	return VERSION.slice(at, VERSION.indexOf("\n}\n", at));
};

test("only a server that is really empty says that it installs a patch", () => {
	expect(body("Version_OnClientDisconnect")).not.toContain("LogMessage");
	const restart = body("Timer_VersionRestartMap");
	const empty = restart.indexOf("Server_CountConnectedHumans() == 0");
	const line = restart.indexOf("The server is empty");
	expect(empty).toBeGreaterThan(-1);
	expect(line).toBeGreaterThan(empty);
	expect(line).toBeLessThan(restart.indexOf("ForceChangeLevel("));
});
