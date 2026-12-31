// The tanks of Machine Attacks episode 15 come on time (#1345): a tank waits for
// a free robot place, and the game gives it to the first part of the wave that
// wants one. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MISSION = join(
	import.meta.dir,
	"../../game/custom/mvm/population/mvm_ma_ep15_3_v5a_nor_default.pop"
);
const COMMENT = /\/\/.*$/gmu;
const PART = /^\s*WaveSpawn\b/mu;
const TANK = /^\s*Tank\s*$/mu;
const TOTAL = /\bTotalCount\s+(\d+)/u;

test("episode 15's tanks stand before its endless robots", () => {
	const parts = readFileSync(MISSION, "utf8")
		.replaceAll(COMMENT, "")
		.split(PART)
		.slice(1);
	const endless = parts.findIndex(
		(part) => Number(TOTAL.exec(part)?.[1] ?? 0) >= 50
	);
	expect(parts[0]).toContain("Robot Trigger Tank");
	expect(parts.flatMap((part, at) => (TANK.test(part) ? [at] : []))).toEqual([
		1, 2,
	]);
	expect(endless).toBe(3);
});
