// The super sapper plugin (titantf/titan#6849): its source is in the repo, every release brings it to the
// servers that have it, and its timer cannot outlive the robot. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCKED_PLUGINS } from "../../packages/contracts/src/plugin-upload-locks";

const SERVER = join(import.meta.dir, "..", "..", "game", "server");
const read = (rel: string) => readFileSync(join(SERVER, rel), "utf8");
const plugin = read("plugins/supersapper.sp");
const HUB_LOOP_RE =
	/^for p in (?<names>[^;]+); do if \[\[ " \$TITAN_HUB_PLUGINS "/mu;

describe("super sapper", () => {
	test("the timer keeps the robot's user id and ends when the robot is gone", () => {
		expect(plugin).toContain("Timer_Sapped, GetClientUserId(client)");
		const timer = plugin.slice(plugin.indexOf("public Action Timer_Sapped"));
		const gone = timer.indexOf(
			"client == 0 || !IsClientInGame(client) || !IsPlayerAlive(client)"
		);
		expect(gone).toBeGreaterThan(0);
		expect(gone).toBeLessThan(timer.indexOf("GetEntProp("));
		expect(gone).toBeLessThan(timer.indexOf("TF2_IsPlayerInCondition("));
	});

	test("setup.sh builds it where the server has it, releases replace it, and an upload cannot", () => {
		const loop = HUB_LOOP_RE.exec(read("setup.sh"))?.groups?.names.split(" ");
		expect(loop).toContain("supersapper");
		expect(read("plugin_github.py")).toContain('"supersapper"');
		expect(LOCKED_PLUGINS.has("supersapper")).toBe(true);
	});
});
