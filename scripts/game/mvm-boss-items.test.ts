// Machine Attacks robots (titantf/titan#936): a boss with the boss health bar
// and "The Red-Tape Recorder" crashed every player's game the second it
// spawned (client.dll, episode 12's Metalgen). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const POPULATION = join(import.meta.dir, "../../game/custom/mvm/population");
const RECORDER = /^\s*Item\s+"The Red-Tape Recorder"/imu;
// Grenade launchers that take the place of the stock one.
const LAUNCHER =
	/^\s*Item\s+"(?:The )?(?:Iron Bomber|Loch-n-Load|Loose Cannon)"/imu;
const STOCK_LAUNCHER = /^\s*ItemName\s+"TF_WEAPON_GRENADELAUNCHER"/imu;
const BOSS_BAR = /UseBossHealthBar/u;
const BOT = /\bTFBot\b/u;

const withoutComments = (text: string) =>
	text
		.replaceAll("\r\n", "\n")
		.split("\n")
		.map((line) => line.split("//")[0])
		.join("\n");

describe("Machine Attacks boss items (#936)", () => {
	test("no boss-bar robot carries the Red-Tape Recorder", () => {
		const pops = readdirSync(POPULATION).filter((name) =>
			name.endsWith(".pop")
		);
		expect(pops.length).toBeGreaterThan(0);
		for (const pop of pops) {
			const text = readFileSync(join(POPULATION, pop), "utf8");
			for (const bot of withoutComments(text).split(BOT).slice(1)) {
				const crashes = BOSS_BAR.test(bot) && RECORDER.test(bot);
				expect(crashes, pop).toBe(false);
			}
		}
	});

	test("no robot has settings for a grenade launcher it does not hold (#4146)", () => {
		for (const pop of readdirSync(POPULATION)) {
			const text = readFileSync(join(POPULATION, pop), "utf8");
			for (const bot of withoutComments(text).split(BOT).slice(1)) {
				const lost = LAUNCHER.test(bot) && STOCK_LAUNCHER.test(bot);
				expect(lost, pop).toBe(false);
			}
		}
	});
});
