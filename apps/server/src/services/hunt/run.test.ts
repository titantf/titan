// The Hunt runs by itself (#2027): the next hunt starts on time with the
// first prize of the queue, a hunt ends without nine cards, staff hear when
// prizes run out, and each moment is told once.
//
// Run: bun test src/services/hunt/run.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	HUNT_CARD_COUNT,
	HUNT_GEMS,
	huntAnswerSchema,
	staffHuntsSchema,
} from "@hype/contracts/hunt";
import { HUNT_RUN_DEFAULTS } from "@hype/contracts/hunt-run";
import {
	BanModel,
	HuntCardModel,
	HuntModel,
	InventoryItemModel,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import { huntJob } from "../../jobs/hunt";
import type { JobContext } from "../../jobs/types";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { grantItems } from "../inventory/items";
import { cancelHunt, staffHunts } from "./admin";
import { claimHunt } from "./claim";
import { endDueHunt } from "./end";
import {
	cardRow,
	findCard,
	HUNT_TEST_MODELS,
	handOver,
	huntRow,
	later,
	makePlayer,
	makePrize,
	makeServer,
	type Player,
	runHunt,
	STAFF,
	setLive,
	setRun,
} from "./hunt.fixtures";
import type { Id } from "./hunts";
import { announceHunt, announceWin } from "./notices";
import { huntSettings, saveHuntSettings } from "./settings";
import { startNextHunt } from "./start";
import { publicHunt } from "./view";

const STARTED = /started hunt 1/u;
const UNQUEUED = /took Prize 1 out of the queue/u;

setDefaultTimeout(30_000);

let sam: Player;
let kim: Player;

const makeQueue = async (count: number): Promise<Id[]> => {
	const ids: Id[] = [];
	for (let n = 1; n <= count; n += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: a few prizes, in order
		ids.push(await makePrize(`Prize ${n}`));
	}
	return ids;
};

/** `player` finds each of `cards`; the last one at `at`. */
async function findAll(
	player: Player,
	cards: readonly number[],
	at = new Date()
): Promise<void> {
	for (const card of cards) {
		// biome-ignore lint/performance/noAwaitInLoops: one find after the other, as in play
		await findCard(player, card);
	}
	const last = await cardRow(cards.at(-1) ?? 1);
	await HuntCardModel.updateOne({ _id: last._id }, { $set: { foundAt: at } });
}

const staffNotes = (type: string) => NotificationModel.countDocuments({ type });
const logged = (message: RegExp) =>
	ServerLogModel.countDocuments({ message, name: "The Hunt" });
const copiesOf = (player: Player, itemId: Id) =>
	InventoryItemModel.countDocuments({ itemId, userId: player.userId });

const codeOf = async (work: Promise<unknown>): Promise<string> => {
	try {
		await work;
		return "";
	} catch (error) {
		return (error as { code?: string }).code ?? String(error);
	}
};

beforeAll(async () => {
	await setupGameTests(HUNT_TEST_MODELS);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sam = await makePlayer("76561198358700101");
	kim = await makePlayer("76561198358700102");
	await UserModel.create({
		email: "boss@example.test",
		name: "Boss",
		role: "admin",
	});
});

describe("the next hunt", () => {
	test("does not start before staff turn it on", async () => {
		await setRun({ queue: await makeQueue(1) });
		expect(await startNextHunt()).toBeNull();
		expect(await HuntModel.countDocuments()).toBe(0);
		expect((await publicHunt()).next).toBeNull();
	});

	test("starts with the first prize of the queue and an end", async () => {
		const queue = await makeQueue(4);
		await setRun({ auto: true, queue });
		const now = new Date();
		expect((await publicHunt(now)).next).toMatchObject({
			at: now.toISOString(),
			prize: { name: "Prize 1" },
		});
		expect(await startNextHunt(now)).toBe(1);
		const hunt = await huntRow();
		expect(hunt).toMatchObject({
			endsAt: later(now, 28),
			startedAt: now,
			state: "running",
		});
		expect(String(hunt.prizeItemId)).toBe(String(queue[0]));
		expect((await huntSettings()).queue.map(String)).toEqual(
			queue.slice(1).map(String)
		);
		expect(await HuntCardModel.countDocuments()).toBe(HUNT_CARD_COUNT);
		expect(await logged(STARTED)).toBe(1);
		// Three are left: no notice yet, and no second hunt.
		expect(await staffNotes("hunt.prizes.low")).toBe(0);
		expect(await startNextHunt(now)).toBeNull();
		const answer = await publicHunt(now);
		huntAnswerSchema.parse(answer);
		expect(answer).toMatchObject({
			hunt: { endsAt: later(now, 28).toISOString() },
			next: null,
		});
	});

	test("two runs at once start one hunt", async () => {
		await setRun({ auto: true, queue: await makeQueue(3) });
		const started = await Promise.all([startNextHunt(), startNextHunt()]);
		expect(started.filter((number) => number !== null)).toEqual([1]);
		expect(await HuntModel.countDocuments()).toBe(1);
		expect(await HuntCardModel.countDocuments()).toBe(HUNT_CARD_COUNT);
		expect((await huntSettings()).queue).toHaveLength(2);
	});

	test("waits 7 days after the last one ended", async () => {
		const now = new Date();
		await runHunt();
		await cancelHunt(STAFF, 1, now);
		await setRun({ auto: true, queue: await makeQueue(3) });
		expect((await publicHunt(now)).next?.at).toBe(later(now, 7).toISOString());
		expect(await startNextHunt(later(now, 6.99))).toBeNull();
		expect(await startNextHunt(later(now, 7))).toBe(2);
		// Two prizes are left.
		expect(await staffNotes("hunt.prizes.low")).toBe(1);
	});

	test("without a prize it does not start, and staff hear it once", async () => {
		await setRun({ auto: true });
		expect(await startNextHunt()).toBeNull();
		expect(await startNextHunt()).toBeNull();
		expect(await staffNotes("hunt.prizes.empty")).toBe(1);
		expect(await HuntModel.countDocuments()).toBe(0);
	});

	test("a prize somebody has by now is passed over", async () => {
		const queue = await makeQueue(2);
		const [first, second] = queue;
		if (!(first && second)) {
			throw new Error("no prizes");
		}
		await setRun({ auto: true, queue });
		await grantItems(kim, first, 1, undefined, { cause: { origin: "staff" } });
		expect(await startNextHunt()).toBe(1);
		expect(String((await huntRow()).prizeItemId)).toBe(String(second));
		expect(await logged(UNQUEUED)).toBe(1);
	});
});

describe("the end of a hunt", () => {
	test("the player with the most cards wins, once", async () => {
		const now = new Date();
		const { prize } = await runHunt();
		const end = (await huntRow()).endsAt ?? now;
		await findAll(sam, [1, 2, 3]);
		await findAll(kim, [4, 5]);
		expect(await endDueHunt(new Date(end.getTime() - 1))).toBeNull();
		const both = await Promise.all([endDueHunt(end), endDueHunt(end)]);
		expect(both.filter((done) => done !== null)).toEqual([
			{ number: 1, result: "won" },
		]);
		expect(await copiesOf(sam, prize)).toBe(1);
		const profile = await ProfileModel.findOne({ userId: sam.userId }).lean();
		expect(profile?.gems).toBe(HUNT_GEMS);
		const { hunt } = await publicHunt(end);
		expect(hunt).toMatchObject({
			state: "won",
			winner: { steamId: sam.steamId },
			winnerCards: 3,
		});
		const note = await NotificationModel.findOne({ type: "hunt.won" }).lean();
		expect(note?.message).toContain("the most cards");
		// Everybody keeps their cards.
		expect(
			await InventoryItemModel.countDocuments({ userId: kim.userId })
		).toBe(2);
		// The post about it says how.
		const posts: string[] = [];
		await announceWin(end, (_feed, _key, message) => {
			posts.push(JSON.stringify(message));
			return Promise.resolve("off" as const);
		});
		expect(posts.join("")).toContain("3 of 9");
	});

	test("of two with as many, the one who had them first wins", async () => {
		await runHunt();
		const now = Date.now();
		await findAll(kim, [1, 2], new Date(now + 60_000));
		await findAll(sam, [3, 4], new Date(now + 30_000));
		await endDueHunt((await huntRow()).endsAt ?? new Date());
		expect((await huntRow()).winner).toMatchObject({
			cards: 2,
			steamId: sam.steamId,
		});
	});

	test("a card handed over right before the end is not held since its find", async () => {
		await runHunt();
		const now = Date.now();
		const other = await makePlayer("76561198358700103");
		await findAll(kim, [3], new Date(now));
		await findAll(other, [4], new Date(now));
		await findAll(sam, [1, 2], new Date(now + 30_000));
		await handOver((await cardRow(4)).serial ?? 0, kim);
		// Two each, and no look at the cards since the trade.
		expect(
			await InventoryItemModel.countDocuments({ userId: kim.userId })
		).toBe(2);
		await endDueHunt((await huntRow()).endsAt ?? new Date());
		expect((await huntRow()).winner).toMatchObject({
			cards: 2,
			steamId: sam.steamId,
		});
	});

	test("a banned player can't win it", async () => {
		await runHunt();
		await findAll(sam, [1, 2, 3]);
		await findAll(kim, [4]);
		await BanModel.create({
			permanent: true,
			reason: "Aimbot",
			steamId: sam.steamId,
		});
		await endDueHunt((await huntRow()).endsAt ?? new Date());
		expect((await huntRow()).winner?.steamId).toBe(kim.steamId);
	});

	test("nobody has a card: no winner, and the prize waits", async () => {
		const [waiting] = await makeQueue(1);
		const { prize } = await runHunt();
		await setRun({ auto: true, queue: waiting ? [waiting] : [] });
		const end = (await huntRow()).endsAt ?? new Date();
		expect(await endDueHunt(end)).toEqual({ number: 1, result: "over" });
		expect(await huntRow()).toMatchObject({ state: "over", winner: null });
		expect((await huntSettings()).queue.map(String)).toEqual([
			String(prize),
			String(waiting),
		]);
		const answer = await publicHunt(end);
		huntAnswerSchema.parse(answer);
		expect(answer).toMatchObject({
			hunt: { state: "over" },
			next: {
				at: later(end, 7).toISOString(),
				prize: { itemId: String(prize) },
			},
		});
		expect(await startNextHunt(later(end, 7))).toBe(2);
	});

	test("nine cards at the same moment as the end pay once", async () => {
		const { number, prize } = await runHunt();
		await findAll(
			sam,
			Array.from({ length: HUNT_CARD_COUNT }, (_, index) => index + 1)
		);
		const end = (await huntRow()).endsAt ?? new Date();
		await Promise.all([claimHunt(sam, number), endDueHunt(end)]);
		expect(await copiesOf(sam, prize)).toBe(1);
		const profile = await ProfileModel.findOne({ userId: sam.userId }).lean();
		expect(profile?.gems).toBe(HUNT_GEMS);
	});
});

describe("what everybody hears", () => {
	test("the start, the last 3 days and the last day, each once", async () => {
		await runHunt();
		const { endsAt, startedAt } = await huntRow();
		if (!(endsAt && startedAt)) {
			throw new Error("the hunt has no times");
		}
		const sent: string[] = [];
		const post: Parameters<typeof announceHunt>[1] = (_feed, key) => {
			sent.push(key);
			return Promise.resolve("off" as const);
		};
		const minute = 1 / (24 * 60);
		for (const at of [
			later(startedAt, minute),
			later(startedAt, 10),
			later(endsAt, -3 + minute),
			later(endsAt, -1 + minute),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one moment after the other
			await announceHunt(at, post);
		}
		expect(sent).toEqual(["hunt:1:start", "hunt:1:3days", "hunt:1:lastday"]);
		await endDueHunt(endsAt);
		expect(await announceHunt(endsAt, post)).toContain("hunt:1:over");
	});
});

describe("the minute job", () => {
	test("starts a hunt and hides its first card in one run", async () => {
		await setRun({ auto: true, queue: await makeQueue(6) });
		await setLive(await makeServer());
		const lines: string[] = [];
		const ctx = {
			alert: () => Promise.resolve(),
			log: (message: string) => lines.push(message),
			name: "hunt",
			signal: new AbortController().signal,
			startedAt: new Date(),
			trigger: "manual",
		} as unknown as JobContext;
		await huntJob.run(ctx);
		expect(lines).toContain("started hunt 1");
		expect((await cardRow(1)).placement).not.toBeNull();
		const before = await HuntModel.countDocuments();
		await huntJob.run(ctx);
		expect(await HuntModel.countDocuments()).toBe(before);
	});
});

describe("what staff set", () => {
	const input = (more: Partial<Parameters<typeof saveHuntSettings>[1]>) => ({
		...HUNT_RUN_DEFAULTS,
		queue: [],
		...more,
	});

	test("a change is saved and logged; the same again is not", async () => {
		const [prize] = await makeQueue(1);
		const next = input({ auto: true, queue: [String(prize)], restDays: 3 });
		await saveHuntSettings(STAFF, next);
		await saveHuntSettings(STAFF, next);
		const answer = await staffHunts();
		staffHuntsSchema.parse(answer);
		expect(answer.run).toMatchObject({
			auto: true,
			queue: [{ name: "Prize 1" }],
			restDays: 3,
		});
		expect(await ServerLogModel.countDocuments({ name: STAFF.name })).toBe(1);
	});

	test("an old form does not undo what somebody else saved", async () => {
		const seen = input({});
		await saveHuntSettings(STAFF, input({ auto: true }));
		await saveHuntSettings(STAFF, { ...input({ restDays: 3 }), seen });
		expect(await huntSettings()).toMatchObject({ auto: true, restDays: 3 });
		await saveHuntSettings(STAFF, input({ restDays: 5 }));
		expect(
			await codeOf(saveHuntSettings(STAFF, { ...input({ restDays: 9 }), seen }))
		).toBe("CHANGED_MEANWHILE");
		expect((await huntSettings()).restDays).toBe(5);
	});

	test("an old form leaves the queue alone; a new order is saved", async () => {
		const [first, second, third] = (await makeQueue(3)).map(String) as [
			string,
			string,
			string,
		];
		const seen = input({ queue: [first, second, third] });
		// A hunt started by itself and took the first prize.
		await saveHuntSettings(STAFF, input({ queue: [second, third] }));
		await saveHuntSettings(STAFF, { ...seen, restDays: 3, seen });
		const queueNow = async () => (await huntSettings()).queue.map(String);
		expect(await queueNow()).toEqual([second, third]);
		await saveHuntSettings(STAFF, {
			...input({ queue: [third, second] }),
			seen: input({ queue: [second, third] }),
		});
		expect(await queueNow()).toEqual([third, second]);
	});

	test("only an Iconic item nobody has gets into the queue", async () => {
		const rare = String(await makePrize("Plain Trail", "Rare"));
		expect(
			await codeOf(saveHuntSettings(STAFF, input({ queue: [rare] })))
		).toBe("BAD_REQUEST");
		const used = await makePrize("Used Trail");
		await grantItems(kim, used, 1, undefined, { cause: { origin: "staff" } });
		expect(
			await codeOf(saveHuntSettings(STAFF, input({ queue: [String(used)] })))
		).toBe("CONFLICT");
		expect((await huntSettings()).queue).toEqual([]);
	});

	test("the cards of the running hunt say the rule once it is on", async () => {
		await runHunt();
		const textOf = async () =>
			(await StoreItemModel.findById((await cardRow(1)).itemId).lean())
				?.description;
		expect(await textOf()).not.toContain("goes back into play");
		await saveHuntSettings(STAFF, input({ returns: true }));
		expect(await textOf()).toContain(
			"10 minutes in 7 days goes back into play"
		);
	});
});
