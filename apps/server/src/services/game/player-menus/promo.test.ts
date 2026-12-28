// `!promo <code>` (titantf/titan#1954): a page never uses a code, a confirm uses
// it once, and every code that does not work gets the same answer.
//
// Run: bun test src/services/game/player-menus/promo.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	CouponClaimModel,
	CouponModel,
	PLUS_LIFETIME,
	ProfileModel,
	RateLimitModel,
	UserModel,
} from "@hype/db";
import { PlayerMenuActResponse, PlayerMenuScreen } from "@hype/game-contract";

import type { App } from "../../../app";
import { createCoupon } from "../../commerce/coupons";
import {
	A,
	B,
	getJson,
	PLAYERS_CHAT_MODELS,
	resetPlayersChat,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const NOT_USABLE = "This code does not work.";
const USED = "You already used this code. It works once per account.";
const TOO_FAST = "You tried too many codes. Try again in a minute.";
const MADE_UP = `use:${"a".repeat(24)}`;

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests([
		...PLAYERS_CHAT_MODELS,
		"Coupon",
		"CouponClaim",
		"IdempotencyRecord",
		"LedgerEntry",
		"RateLimit",
	]);
}, 120_000);

beforeEach(async () => {
	await resetPlayersChat();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
	await ProfileModel.updateMany(
		{ steamId: { $in: [A, B] } },
		{ $set: { credits: 0, gems: 0 } }
	);
});

const coupon = (code: string, more: Record<string, unknown> = {}, now?: Date) =>
	createCoupon(
		{
			code,
			comments: "for the staff only",
			reward: { amount: 400, type: "gems" },
			uses: 0,
			validSeconds: 0,
			...more,
		},
		null,
		now
	);

async function profileOf(steamId = A) {
	const profile = await ProfileModel.findOne({ steamId }).lean();
	if (!profile?.userId) {
		throw new Error(`no profile for ${steamId}`);
	}
	return { gems: profile.gems ?? 0, id: String(profile.userId) };
}

const gemsOf = async (steamId = A) => (await profileOf(steamId)).gems;

const claims = () => CouponClaimModel.countDocuments({});

const limitKey = async () => `commerce.redeem:u:${(await profileOf()).id}`;

async function triesOf(): Promise<number> {
	const row = await RateLimitModel.findOne({ key: await limitKey() }).lean();
	return row?.count ?? 0;
}

const pathOf = (page: string, steamId = A) =>
	`/players/${steamId}/menus/promo?page=${encodeURIComponent(page)}`;

async function read(page = "", steamId = A): Promise<PlayerMenuScreen> {
	const { body, status } = await getJson(sim, pathOf(page, steamId));
	expect(status).toBe(200);
	return PlayerMenuScreen.parse(body);
}

const partsOf = ({ text }: PlayerMenuScreen) => text.split("\n\n");

/** The action of the row that uses `code`. */
async function actionOf(code: string, steamId = A): Promise<string> {
	const [row] = (await read(`find:${code}`, steamId)).rows;
	if (!row) {
		throw new Error(`${code} can not be used`);
	}
	return row.id;
}

const bodyOf = (code: string, action: string, more = {}) => ({
	action,
	key: crypto.randomUUID(),
	menu: "promo",
	page: `find:${code}`,
	steamId: A,
	...more,
});

const pick = (code: string, action: string, more = {}) =>
	sim.request("POST", "/player-menu", bodyOf(code, action, more));

async function errorOf(answer: Response) {
	const { error } = (await answer.json()) as {
		error: { code: string; message: string };
	};
	return { code: `${answer.status} ${error.code}`, message: error.message };
}

const codeOf = async (answer: Response) => (await errorOf(answer)).code;

describe("the pages", () => {
	test.each(["", "find:", "find:  "])(
		"page %p says how to type a code",
		async (page) => {
			const screen = await read(page);
			expect(screen).toMatchObject({
				rows: [],
				site: "/promotions",
				title: "Promo codes",
			});
			expect(partsOf(screen)[0]).toBe(
				"Type /promo and your code in chat, for example: /promo CODE"
			);
			expect(await triesOf()).toBe(0);
		}
	);

	test("a code: what it gives, and a confirm; staff notes are not shown", async () => {
		await coupon("WELCOME");
		const screen = await read("find:WELCOME");
		expect(screen).toMatchObject({
			page: "find:WELCOME",
			site: "/promotions",
			title: "Promo codes -> Your code",
		});
		expect(partsOf(screen)).toEqual([
			"Code: WELCOME",
			"It gives you 400 gems.",
			"It works once per account.",
		]);
		expect(screen.rows).toHaveLength(1);
		expect(screen.rows[0]).toMatchObject({
			confirm: "You get 400 gems. Use this code now?",
			kind: "act",
			off: false,
			text: "Use this code",
			yes: "Use it",
		});
	});

	test("looking never uses a code", async () => {
		const made = await coupon("LOOK", { uses: 1 });
		await read("find:LOOK");
		await read("find:LOOK");
		await read("find:LOOK", B);
		expect(await claims()).toBe(0);
		expect(await gemsOf()).toBe(0);
		expect((await CouponModel.findById(made?._id).lean())?.usesRemaining).toBe(
			1
		);
	});

	test("credits, Titan+ and comeback codes say what they are", async () => {
		await coupon("MONEY", { reward: { amount: 1250, type: "credits" } });
		await coupon("PLUS", { reward: { amount: 2, type: "plus" } });
		await coupon("BACK", { awayDays: 30 });
		expect(partsOf(await read("find:MONEY"))[1]).toBe(
			"It gives you $12.50 in credits."
		);
		expect(partsOf(await read("find:PLUS"))[1]).toBe(
			"It gives you 2 months of Titan+."
		);
		expect(partsOf(await read("find:BACK"))).toContain(
			"Only for players who come back after 30 days or more."
		);
	});

	test("a player with Titan+ for life is told that more adds nothing, and keeps the code", async () => {
		const made = await coupon("PLUS", {
			reward: { amount: 1, type: "plus" },
			uses: 1,
		});
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { plusUntil: PLUS_LIFETIME } }
		);
		const screen = await read("find:PLUS");
		expect(partsOf(screen)).toEqual([
			"Code: PLUS",
			"It gives you 1 month of Titan+.",
			"You have Titan+ for life, so this code adds nothing for you.",
		]);
		expect(screen.rows).toEqual([]);
		// A confirm from before the Titan+ for life is refused too.
		const old = await pick("PLUS", `use:${String(made?._id)}`);
		expect(await codeOf(old)).toBe("409 PLUS_LIFETIME");
		expect(await claims()).toBe(0);
	});

	test("an unknown page is not there", async () => {
		expect(await codeOf(await sim.request("GET", pathOf("nope")))).toBe(
			"404 NOT_FOUND"
		);
	});
});

describe("no help with guessing", () => {
	test("every code that does not work gets the same answer", async () => {
		const past = new Date(Date.now() - 60_000);
		await coupon("OVER", { validSeconds: 1 }, past);
		await coupon("OFF");
		await CouponModel.updateOne(
			{ code: "OFF" },
			{ $set: { disabledAt: past } }
		);
		await coupon("EMPTY", { uses: 1 });
		await CouponModel.updateOne(
			{ code: "EMPTY" },
			{ $set: { usesRemaining: 0 } }
		);
		await coupon("LATER", {}, new Date(Date.now() + 3_600_000));
		await coupon("Letters");
		// The first try makes the row of the limit; the others only count on it.
		await read("find:FIRST");
		const codes = ["NOPE", "OVER", "OFF", "EMPTY", "LATER", "LETTERS"];
		const screens = await Promise.all(
			codes.map((code) => read(`find:${code}`))
		);
		for (const [index, { rows, text }] of screens.entries()) {
			expect(rows).toEqual([]);
			expect(text).toStartWith(`Code: ${codes[index]}\n\n${NOT_USABLE}`);
		}
		const answers = screens.map((screen) => partsOf(screen).slice(1).join());
		expect(new Set(answers).size).toBe(1);
	});

	test("a made up action is refused the same way for an old and an unknown code", async () => {
		await coupon("OVER", { validSeconds: 1 }, new Date(Date.now() - 60_000));
		await read("find:FIRST");
		const [old, unknown] = await Promise.all(
			["OVER", "NOPE"].map(async (code) => errorOf(await pick(code, MADE_UP)))
		);
		expect(old).toEqual(unknown);
		expect(old?.code).toBe("404 NOT_FOUND");
		expect(old?.message).toStartWith(NOT_USABLE);
	});

	test("a look and a use both count for the website's limit", async () => {
		await coupon("COUNT");
		const action = await actionOf("COUNT");
		expect(await triesOf()).toBe(1);
		expect((await pick("COUNT", action)).status).toBe(200);
		expect(await triesOf()).toBe(2);
	});

	test("over the limit: no look and no use, also for a code that works", async () => {
		await coupon("GOOD");
		const action = await actionOf("GOOD");
		await RateLimitModel.updateOne(
			{ key: await limitKey() },
			{ $set: { count: 10, resetAt: new Date(Date.now() + 60_000) } }
		);
		const screen = await read("find:GOOD");
		expect(screen.rows).toEqual([]);
		expect(screen.text).toBe(TOO_FAST);
		expect(await errorOf(await pick("GOOD", action))).toEqual({
			code: "429 RATE_LIMITED",
			message: TOO_FAST,
		});
		expect(await claims()).toBe(0);
	});

	test("a code that chat may have cut is not looked up", async () => {
		const screen = await read(`find:${"X".repeat(58)}`);
		expect(screen.rows).toEqual([]);
		expect(screen.text).toStartWith("Too long for chat.");
		expect(await triesOf()).toBe(0);
	});
});

describe("using a code", () => {
	test("gives the reward, and the same confirm never gives it twice", async () => {
		await coupon("GIFT", { uses: 5 });
		const action = await actionOf("GIFT");
		const key = crypto.randomUUID();
		const first = await pick("GIFT", action, { key });
		const again = await pick("GIFT", action, { key });
		expect([first.status, again.status]).toEqual([200, 200]);
		const { message, screen } = PlayerMenuActResponse.parse(await first.json());
		expect(message).toBe("Code used: 400 gems.");
		expect(screen.page).toBe("");
		expect(await gemsOf()).toBe(400);
		expect(await claims()).toBe(1);
		const left = await CouponModel.findOne({ code: "GIFT" }).lean();
		expect(left?.usesRemaining).toBe(4);
	});

	test("a second confirm is refused, and the page says it is used", async () => {
		await coupon("ONCE");
		const action = await actionOf("ONCE");
		expect((await pick("ONCE", action)).status).toBe(200);
		expect(await errorOf(await pick("ONCE", action))).toEqual({
			code: "409 ALREADY_USED",
			message: USED,
		});
		const screen = await read("find:ONCE");
		expect(partsOf(screen)).toEqual(["Code: ONCE", USED]);
		expect(screen.rows).toEqual([]);
		expect(await gemsOf()).toBe(400);
	});

	test("two confirms at once give it once", async () => {
		await coupon("RACE");
		const action = await actionOf("RACE");
		const answers = await Promise.all([
			pick("RACE", action),
			pick("RACE", action),
		]);
		expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await gemsOf()).toBe(400);
		expect(await claims()).toBe(1);
	});

	test("an old code with two rows: a repeated confirm does not use the second", async () => {
		const row = (rewardAmount: number) => ({
			code: "OLDTWIN",
			rewardAmount,
			rewardType: "gems" as const,
			validFrom: new Date(Date.now() - 60_000),
		});
		await CouponModel.create(row(100));
		await CouponModel.create(row(250));
		const action = await actionOf("OLDTWIN");
		expect((await pick("OLDTWIN", action)).status).toBe(200);
		expect(await codeOf(await pick("OLDTWIN", action))).toBe("409 CONFLICT");
		expect(await gemsOf()).toBe(100);
		// The website gives the second row too, so a new look and confirm does.
		const next = await actionOf("OLDTWIN");
		expect(next).not.toBe(action);
		expect((await pick("OLDTWIN", next)).status).toBe(200);
		expect(await gemsOf()).toBe(350);
	});

	test("the last use goes to one player only", async () => {
		await coupon("LAST", { uses: 1 });
		const action = await actionOf("LAST");
		expect((await pick("LAST", action, { steamId: B })).status).toBe(200);
		expect(await codeOf(await pick("LAST", action))).toBe("404 NOT_FOUND");
		expect([await gemsOf(), await gemsOf(B)]).toEqual([0, 400]);
	});

	test("a comeback code is refused for a player who was not away", async () => {
		await coupon("BACK", { awayDays: 30 });
		const action = await actionOf("BACK");
		expect(await codeOf(await pick("BACK", action))).toBe("400 NOT_AWAY");
		expect(await claims()).toBe(0);
		expect(await gemsOf()).toBe(0);
	});

	test("refused: no code, another code, a made up action", async () => {
		await coupon("REAL");
		const action = await actionOf("REAL");
		const answers = await Promise.all([
			pick("", action),
			pick("REAL", action, { page: "" }),
			pick("OTHER", action),
			pick("REAL", "use:everything"),
			pick("REAL", MADE_UP),
		]);
		expect(await Promise.all(answers.map(codeOf))).toEqual([
			"404 NOT_FOUND",
			"404 NOT_FOUND",
			"404 NOT_FOUND",
			"404 NOT_FOUND",
			"409 CONFLICT",
		]);
		expect(await claims()).toBe(0);
	});

	test("not for a player who is elsewhere, a community server or a banned account", async () => {
		await coupon("REAL");
		const action = await actionOf("REAL");
		const body = bodyOf("REAL", action);
		const elsewhere = await createSimServer(app);
		expect(
			await codeOf(await elsewhere.request("GET", pathOf("find:REAL")))
		).toBe("403 NOT_PRESENT");
		expect(
			await codeOf(await elsewhere.request("POST", "/player-menu", body))
		).toBe("403 NOT_PRESENT");
		const community = await createSimServer(app, { trust: "community" });
		const answer = await community.request("POST", "/player-menu", body);
		expect(answer.status).toBe(403);
		await UserModel.updateOne({ steamId: A }, { $set: { banned: true } });
		expect(await codeOf(await pick("REAL", action))).toBe("403 FORBIDDEN");
		expect(await claims()).toBe(0);
	});
});
