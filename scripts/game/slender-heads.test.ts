// Every boss of Slender Fortress has a head (#4593): the boss packs, the site's
// table, the models, the pictures and the guide agree.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { BOSS_HEADS_PER_DAY } from "../../packages/contracts/src/boss-heads";
import {
	ROBOT_HEAD_MODEL_DIR,
	SLENDER_HEAD_LOOKS,
	slenderHeadPicture,
} from "../../packages/contracts/src/robot-heads";
import {
	SAME_HEAD,
	SLENDER_HEADS,
	slenderHeadOf,
} from "../../packages/contracts/src/slender-heads";
import { bossesThatStayAway, packBossIds } from "./docs-gen-slender";

const ROOT = join(import.meta.dir, "../..");
const DOCS = "apps/fumadocs/content/docs";
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

const plugin = read(
	"game/tf/addons/sourcemod/scripting/titan-mvm/heads-slender.sp"
);
/** The default of a ConVar of the plugin. */
const setting = (name: string) =>
	new RegExp(`"${name}", "(\\d+)"`, "u").exec(plugin)?.[1];

test("every boss in the packs has a head with a rarity, and no head is without a boss", () => {
	const bosses = packBossIds();
	expect(bosses.length).toBeGreaterThan(0);
	const worn = new Set(bosses.map((boss) => slenderHeadOf(boss)?.key));
	expect([...worn].sort()).toEqual(SLENDER_HEADS.map(({ key }) => key).sort());
	for (const boss of Object.keys(SAME_HEAD)) {
		expect(bosses).toContain(boss);
	}
	for (const boss of bosses) {
		expect(slenderHeadOf(boss)?.quality).toBeTruthy();
	}
});

test("every head has a picture and a model on the site", () => {
	const served = read("tools/tf-assets/served-manifest.json");
	for (const { key } of SLENDER_HEADS) {
		const picture = slenderHeadPicture(key);
		for (const path of [picture, picture.replace("/items/", "/items-256/")]) {
			expect(existsSync(join(ROOT, "apps/web/public", path))).toBe(true);
		}
	}
	expect(SLENDER_HEAD_LOOKS.length).toBe(SLENDER_HEADS.length);
	for (const { model } of SLENDER_HEAD_LOOKS) {
		expect(served).toContain(`"${ROBOT_HEAD_MODEL_DIR}${model}"`);
	}
});

test("the guide names every head whose boss does not come by itself (#4909)", () => {
	const away = new Set(bossesThatStayAway());
	const heads = new Set(
		packBossIds()
			.filter((boss) => !away.has(boss))
			.map((boss) => slenderHeadOf(boss)?.key)
	);
	const names = SLENDER_HEADS.filter(({ key }) => !heads.has(key)).map(
		({ name }) => name
	);
	const guide = read(`${DOCS}/servers/game-modes.mdx`);
	const start = guide.indexOf("Some of these bosses do not come by themselves");
	expect(start).toBeGreaterThan(-1);
	const part = guide.slice(start, guide.indexOf("\n\n", start));
	const named = [...part.matchAll(/\*\*(.+?)\*\*/gu)].map(([, name]) => name);
	expect(named.sort()).toEqual(names.sort());
});

test("the guide has the bosses, the chances and the limits", () => {
	const chance = setting("titan_mvm_heads_sf");
	const boxing = setting("titan_mvm_heads_sf_boxing");
	const least = setting("titan_mvm_heads_sf_players");
	expect(read(`${DOCS}/economy/where-to-get-it.mdx`)).toContain(
		`${chance}% for each survivor, ${boxing}% for a knocked out boss, with at least ${least} real players. Up to ${BOSS_HEADS_PER_DAY} a day`
	);
	const guide = read(`${DOCS}/servers/game-modes.mdx`);
	expect(guide).toContain(`a **${chance}%** chance`);
	expect(guide).toContain(`**${boxing}%** of the time`);
	expect(guide).toContain(`At least **${least}** real players`);
	expect(guide).toContain(`keep **${BOSS_HEADS_PER_DAY}** boss heads a day`);
	for (const quality of new Set(SLENDER_HEADS.map((head) => head.quality))) {
		const names = SLENDER_HEADS.filter((head) => head.quality === quality);
		expect(guide).toContain(
			`| **${quality}** | ${names.map(({ name }) => name).join(", ")} |`
		);
	}
});
