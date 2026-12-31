// Every boss of Freak Fortress has a head of its own (#4163): the site's table,
// the plugin's table, the boss's cfg, the model, the picture and the guide agree.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ff2BossList } from "../../apps/server/src/services/content/ff2-pack";
import {
	BOSS_HEADS,
	BOSS_HEADS_PER_DAY,
} from "../../packages/contracts/src/boss-heads";
import {
	BOSS_HEAD_LOOKS,
	bossHeadPicture,
	ROBOT_HEAD_MODEL_DIR,
} from "../../packages/contracts/src/robot-heads";

const ROOT = join(import.meta.dir, "../..");
const SM = "game/tf/addons/sourcemod/";
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

const ROW = /^\t\{ "([^"]+)", "([^"]+)", "([^"]+)" \},?$/gmu;
const CFG_NAME = /^\t"name"\s+"([^"]+)"/mu;
const CFG_MODEL = /^\t"model"\s+"([^"]+)"/mu;
const CHANCE = /"titan_mvm_heads_ff2", "(\d+)"/u;
const LEAST = /"titan_mvm_heads_ff2_players", "(\d+)"/u;

const plugin = [
	...read(`${SM}scripting/titan-mvm/heads-pure.sp`).matchAll(ROW),
].map(([, name, key, model]) => ({ key, model, name }));

test("every boss that can load has a head", () => {
	const listed = ff2BossList(read(`${SM}data/freak_fortress_2/characters.cfg`));
	expect(listed.length).toBeGreaterThan(0);
	const heads = BOSS_HEADS.map(({ key }) => key);
	// Gray Mann is out for now (#4710); the heads players won from him stay.
	expect(heads.sort()).toEqual([...listed, "graymann"].sort());
});

test("the plugin and the site have the same bosses", () => {
	expect(plugin.map(({ key, name }) => ({ key, name }))).toEqual(
		BOSS_HEADS.map(({ key, name }) => ({ key, name }))
	);
});

test("a head has the name and the model of its boss", () => {
	for (const { key, model, name } of plugin) {
		const cfg = read(`${SM}configs/freak_fortress_2/${key}.cfg`);
		expect(CFG_NAME.exec(cfg)?.[1]).toBe(name);
		const own = CFG_MODEL.exec(cfg)?.[1];
		if (own) {
			expect(model).toBe(own);
		} else {
			// Demopan has no model of his own: his is the hat he drops.
			expect(cfg).toContain(`"model"\t\t\t"${model}"`);
		}
	}
});

test("every head has a picture and a model on the site", () => {
	const served = read("tools/tf-assets/served-manifest.json");
	for (const { key } of BOSS_HEADS) {
		const picture = join(ROOT, "apps/web/public", bossHeadPicture(key));
		expect(existsSync(picture)).toBe(true);
	}
	for (const { model } of BOSS_HEAD_LOOKS) {
		expect(served).toContain(`"${ROBOT_HEAD_MODEL_DIR}${model}"`);
	}
});

test("the guide has the bosses, the chance and the limits", () => {
	const bosses = read(`${SM}scripting/titan-mvm/heads-bosses.sp`);
	const chance = CHANCE.exec(bosses)?.[1];
	const least = LEAST.exec(bosses)?.[1];
	const docs = "apps/fumadocs/content/docs/economy";
	expect(read(`${docs}/where-to-get-it.mdx`)).toContain(
		`${chance}% of wins with at least ${least} real players. Up to ${BOSS_HEADS_PER_DAY} a day`
	);
	const guide = read(`${docs}/inventory.mdx`);
	expect(guide).toContain(`**${chance}%** of the time`);
	expect(guide).toContain(`You can keep **${BOSS_HEADS_PER_DAY}** a day`);
	expect(guide).toContain(`At least **${least}** real players`);
	for (const quality of new Set(BOSS_HEADS.map((boss) => boss.quality))) {
		const names = BOSS_HEADS.filter((boss) => boss.quality === quality);
		expect(guide).toContain(
			`| **${quality}** | ${names.map(({ name }) => name).join(", ")} |`
		);
	}
});
