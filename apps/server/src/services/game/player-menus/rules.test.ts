// `!rules` (titantf/titan#1954): the menu says what the Rules page of the
// website says, and every page of it fits a TF2 menu without a cut.
//
// Run: bun test src/services/game/player-menus/rules.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { balanceBans } from "@hype/contracts/balance/bans";
import { BalanceVersionModel } from "@hype/db";
import { PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { GAME_MODES, RULES, RULES_INTRO } from "./rules";
import { MENU_WIDTH } from "./screen";

const WEAPON_BANS = "machine-attacks-weapons";

/* ------------------------------- the website ------------------------------ */

const PAGE = readFileSync(
	join(import.meta.dir, "../../../../../web/src/app/(site)/rules/page.tsx"),
	"utf8"
).replaceAll("\r\n", "\n");

const SECTION_RE =
	/\n\t\tbody: ([\s\S]*?),\n\t\tid: "([^"]+)",\n\t\ttitle: "([^"]+)"/gu;
const SECTION_TITLE_RE = /^\t\ttitle:/gmu;
/** Up to the rows of a table: its column names are not a rule. */
const TABLE_HEAD_RE = /<LegalTable[\s\S]*?rows=/gu;
const TAG_RE = /<[^>]*>/gu;
const WORD_RE = /[\p{L}\p{N}]+/gu;

/** The words alone: JSX, line breaks and punctuation do not matter. */
const words = (text: string) => (text.match(WORD_RE) ?? []).join(" ");

/** What only makes sense on the website, and how the menu says it. */
const REWORDED: [site: string, menu: string][] = [
	["the rules for content above", "the rules for content under Everywhere"],
	[
		"Report a player at Support, Report with",
		"Report a player at titan.tf/support/report with",
	],
	[
		"we update this page and the date at the top",
		"we update the page titan.tf/rules and the date at its top",
	],
];

const siteWords = (jsx: string) =>
	words(
		jsx
			.replaceAll(TABLE_HEAD_RE, "")
			.replaceAll("<MaWeaponBansVotes />", "weapon balance votes")
			.replaceAll(TAG_RE, "")
			.replaceAll("&apos;", "'")
	);

const siteSections = () =>
	[...PAGE.matchAll(SECTION_RE)].map(([, body = "", id = "", title = ""]) => ({
		id,
		text: siteWords(body),
		title,
	}));

/** The menu's sections, with the game modes back in "Game servers". */
function menuSections() {
	const modes = RULES.find(({ id }) => id === GAME_MODES)?.texts ?? [];
	return RULES.filter(({ id }) => id !== GAME_MODES).map((section) => {
		const { id, texts, title } = section;
		const all = id === "game-servers" ? [...texts, ...modes] : texts;
		return { id, text: words(all.join(" ")), title };
	});
}

/** As the menu says it. */
const reworded = (text: string) =>
	REWORDED.reduce(
		(out, [site, menu]) => out.replace(words(site), words(menu)),
		text
	);

describe("the menu and apps/web/src/app/(site)/rules/page.tsx", () => {
	test("the same sections with the same sentences: change both files together", () => {
		expect(menuSections()).toEqual(
			siteSections().map((section) => ({
				...section,
				text: reworded(section.text),
			}))
		);
		expect(siteWords(PAGE)).toContain(words(RULES_INTRO));
	});

	test("this file reads every section of the page", () => {
		expect(siteSections().length).toBeGreaterThan(0);
		expect(siteSections()).toHaveLength(
			PAGE.match(SECTION_TITLE_RE)?.length ?? 0
		);
	});

	test("every reworded part is still on the page", () => {
		const page = siteSections()
			.map(({ text }) => text)
			.join(" ");
		for (const [site] of REWORDED) {
			expect(page).toContain(words(site));
		}
	});
});

/* --------------------------------- the menu ------------------------------- */

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([...PLAYERS_CHAT_MODELS, "BalanceVersion"]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	await sim.flush();
});

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/rules?page=${encodeURIComponent(page)}`;

async function open(page: string): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

/** A section from `page` on, by its "Next" rows. */
async function readOn(page: string): Promise<PlayerMenuScreen[]> {
	const screen = await open(page);
	const [next] = screen.rows;
	return next ? [screen, ...(await readOn(next.id))] : [screen];
}

const textOf = (screens: PlayerMenuScreen[]) =>
	screens.map(({ text }) => text).join("\n\n");

describe("!rules", () => {
	test("first page: one whole row per section", async () => {
		const screen = await open("");
		expect(screen).toMatchObject({
			site: "/rules",
			text: RULES_INTRO,
			title: "Rules",
		});
		expect(screen.rows.map(({ id, kind, text }) => [id, kind, text])).toEqual(
			RULES.map(({ id, title }) => [id, "page", title])
		);
		for (const { title } of RULES) {
			expect(title.length).toBeLessThanOrEqual(MENU_WIDTH);
		}
	});

	test("a section reads to its end by Next, and nothing is cut", async () => {
		const sections = RULES.filter(({ id }) => id !== WEAPON_BANS);
		const read = await Promise.all(sections.map(({ id }) => readOn(id)));
		expect(read.map(textOf)).toEqual(
			sections.map(({ texts }) => texts.join("\n\n"))
		);
		const everywhere = read[sections.findIndex((s) => s.id === "everywhere")];
		expect(everywhere?.map(({ title }) => title)).toEqual([
			"Rules -> Everywhere 1/2",
			"Rules -> Everywhere 2/2",
		]);
		expect(everywhere?.[0]?.rows).toMatchObject([
			{ id: "everywhere:2", kind: "page", text: "Next" },
		]);
		expect(await open("changes")).toMatchObject({
			site: "/rules#changes",
			title: "Rules -> Changes to the rules",
		});
		expect((await open(GAME_MODES)).site).toBe("/rules#game-servers");
	});

	test("the banned weapons are the live list, each with its reason", async () => {
		const texts = RULES.find(({ id }) => id === WEAPON_BANS)?.texts ?? [];
		const [why = "", ...after] = texts;
		const bans = balanceBans("ma-bans", []);
		expect(bans.length).toBeGreaterThan(1);
		const all = bans.map(({ name, reason }) => `${name}: ${reason}`);
		expect(textOf(await readOn(WEAPON_BANS))).toBe(
			[why, ...all, ...after].join("\n\n")
		);

		await BalanceVersionModel.create({
			changes: bans.map(({ id }) => ({ attributes: [], id })),
			list: "ma-bans",
			number: 1,
			source: "edit",
		});
		expect(textOf(await readOn(WEAPON_BANS))).toBe(
			[why, "No weapon is banned now.", ...after].join("\n\n")
		);
	});

	test("words after the command open the first page", async () => {
		expect(await open("find:spam")).toEqual(await open(""));
	});

	test("a page that does not exist answers 404", async () => {
		const gone = ["nope", "chat:0", "chat:99", "chat:x", "Chat"];
		const answers = await Promise.all(
			gone.map((page) => getJson(sim, pathOf(page)))
		);
		expect(answers.map(({ status }) => status)).toEqual(gone.map(() => 404));
	});

	test("there is nothing to do in it", async () => {
		const answer = await sim.request("POST", "/player-menu", {
			action: "chat",
			key: crypto.randomUUID(),
			menu: "rules",
			page: "",
			steamId: A,
		});
		expect(answer.status).toBe(404);
	});

	test("only for a player on the server", async () => {
		sim.connect(B);
		await sim.flush();
		const other = await createSimServer(app);
		expect((await getJson(other, pathOf("", B))).status).toBe(403);
		expect((await getJson(sim, pathOf("", B))).status).toBe(200);
	});
});
