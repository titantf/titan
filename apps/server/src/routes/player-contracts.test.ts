// HTTP checks of /api/player-contracts: create funds the job once per
// Idempotency-Key, every author gate and money limit answers with its own
// code, text is cleaned and the blocklist refuses abuse, tasks outside the
// allowlist or goal range are refused, pending jobs are private, the staff
// queue and actions need a moderator and are logged, and item rewards come
// from the author's own items unless the author is staff.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import type { RewardItems } from "@hype/contracts/item-rewards";
import type {
	PlayerContractCreateResult,
	PlayerContractDetail,
	PlayerContractOptions,
	PlayerContractQueuePage,
	PlayerContractTaskInput,
} from "@hype/contracts/player-contracts";
import {
	BanModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	PlayerContractModel,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../lib/http");
const { playerContractsRoutes } = await import("./player-contracts");
const helpers = await import("../services/player-contracts/test-helpers");
const { creditsOf, design, makeProfile, seedLaw } = helpers;

setDefaultTimeout(60_000);

type Oid = mongoose.Types.ObjectId;

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					name: "Tester",
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	c.set("profile", null);
	await next();
});
app.route("/api/player-contracts", playerContractsRoutes);
app.onError(onError);

function send(
	method: "GET" | "POST",
	path: string,
	user: Oid | null,
	body?: unknown,
	{ key = crypto.randomUUID(), role = "user" } = {}
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"idempotency-key": key,
		"x-test-role": role,
	};
	if (user) {
		headers["x-test-user"] = String(user);
	}
	// "/" is the collection itself: Hono routes are strict about a trailing
	// slash, and clients call /api/player-contracts.
	return app.request(
		`/api/player-contracts${path.replace(COLLECTION_SLASH, "")}`,
		{
			body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
			headers,
			method,
		}
	);
}

const APPROVED_LOG = /approved player contract/;
const COLLECTION_SLASH = /^\/(?=\?|$)/u;

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
	await seedLaw();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("POST /api/player-contracts", () => {
	test("funds the job once per idempotency key and cleans the text", async () => {
		const { userId } = await makeProfile({ credits: 10_000 });
		const key = crypto.randomUUID();
		const first = await send("POST", "/", userId, design(), { key });
		expect(first.status).toBe(201);
		const body = (await first.json()) as PlayerContractCreateResult;
		expect(body.balanceCents).toBe(10_000 - 6600);
		expect(body.contract.status).toBe("pending");
		expect(body.contract.description).toBe("Rocket practice for soldiers, see");
		const replay = await send("POST", "/", userId, design(), { key });
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeTruthy();
		expect(await creditsOf(userId)).toBe(10_000 - 6600);
		expect(await PlayerContractModel.countDocuments()).toBe(1);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: { $in: ["player_contract.fund", "player_contract.fee"] },
			})
		).toBe(2);
	});

	test("author gates: signed in, level, account age, bans", async () => {
		expect((await send("POST", "/", null, design())).status).toBe(401);
		const low = await makeProfile({ credits: 10_000, level: 9 });
		const res = await send("POST", "/", low.userId, design());
		expect(res.status).toBe(403);
		const err = (await res.json()) as {
			error: { code: string; message: string };
		};
		expect(err.error.code).toBe("PLAYER_CONTRACT_NOT_ELIGIBLE");
		expect(err.error.message).toBe(
			"You need level 10 to post a workshop contract. You are level 9."
		);
		const young = await makeProfile({ credits: 10_000, days: 13 });
		expect(await codeOf(await send("POST", "/", young.userId, design()))).toBe(
			"PLAYER_CONTRACT_NOT_ELIGIBLE"
		);
		const banned = await makeProfile({ credits: 10_000 });
		await BanModel.create({ permanent: true, steamId: banned.steamId });
		expect(await codeOf(await send("POST", "/", banned.userId, design()))).toBe(
			"PLAYER_CONTRACT_NOT_ELIGIBLE"
		);
		expect(await PlayerContractModel.countDocuments()).toBe(0);
	});

	test("money limits: funds, pool cap, open jobs, daily cap; fee math", async () => {
		const poor = await makeProfile({ credits: 6599 });
		const short = await send("POST", "/", poor.userId, design());
		expect(short.status).toBe(402);
		expect(await creditsOf(poor.userId)).toBe(6599);
		const rich = await makeProfile({ credits: 10_000_000 });
		const overCap = design({ rewardCents: 50_000, slots: 21 });
		expect(await codeOf(await send("POST", "/", rich.userId, overCap))).toBe(
			"PLAYER_CONTRACT_INVALID"
		);
		const big = design({ rewardCents: 100_000, slots: 10 });
		for (let i = 0; i < 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates of one author
			expect((await send("POST", "/", rich.userId, big)).status).toBe(201);
		}
		expect(await codeOf(await send("POST", "/", rich.userId, design()))).toBe(
			"PLAYER_CONTRACT_DAILY_LIMIT"
		);
		const other = await makeProfile({ credits: 10_000_000 });
		const small = design({ rewardCents: 100, slots: 1 });
		for (let i = 0; i < 3; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential creates of one author
			expect((await send("POST", "/", other.userId, small)).status).toBe(201);
		}
		expect(await codeOf(await send("POST", "/", other.userId, small))).toBe(
			"PLAYER_CONTRACT_OPEN_LIMIT"
		);
		// $1 pool: the fee is the $1 minimum.
		expect(await creditsOf(other.userId)).toBe(10_000_000 - 3 * 200);
		// $10,000 pool: 10% fee.
		expect(await creditsOf(rich.userId)).toBe(10_000_000 - 2 * 1_100_000);
	});

	test("text and tasks: blocklist, allowlist, goal range, known maps", async () => {
		const { userId } = await makeProfile({ credits: 100_000 });
		const slur = design({ name: "Kill all n1gg3rs" });
		expect(await codeOf(await send("POST", "/", userId, slur))).toBe(
			"PLAYER_CONTRACT_INVALID"
		);
		const short = design({ name: "<b></b>ab" });
		expect(await codeOf(await send("POST", "/", userId, short))).toBe(
			"PLAYER_CONTRACT_INVALID"
		);
		const base = design().tasks[0] as NonNullable<
			ReturnType<typeof design>["tasks"][number]
		>;
		const cases: PlayerContractTaskInput[] = [
			{
				...base,
				code: "finish_job" as string as PlayerContractTaskInput["code"],
			},
			// Allowlisted, but law_modules has no row for it.
			{ ...base, code: "stun", goal: 10 },
			{ ...base, goal: 9 },
			{ ...base, maps: ["not_a_map"] },
		];
		for (const task of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one case at a time
			const res = await send("POST", "/", userId, design({ tasks: [task] }));
			expect(res.status).toBe(400);
		}
		expect(await PlayerContractModel.countDocuments()).toBe(0);
		expect(await creditsOf(userId)).toBe(100_000);
		// The old "Special Parameters" help text ("Optional", "-") never hides an
		// objective: the designer offers every allowlisted module that exists.
		const options = (await (
			await send("GET", "/options", userId)
		).json()) as PlayerContractOptions;
		expect(options.modules.map((m) => m.code)).toEqual([
			"damage",
			"heal",
			"kill",
		]);
	});
});

describe("item rewards", () => {
	test("a player offers and gives their own items", async () => {
		const [hat, other] = await StoreItemModel.create([
			{ name: "Party Hat", quality: "Rare", type: "Miscellaneous" },
			{ name: "Party Horn", quality: "Rare", type: "Miscellaneous" },
		]);
		const { userId } = await makeProfile({ credits: 10_000 });
		await InventoryItemModel.insertMany(
			Array.from({ length: 6 }, () => ({ itemId: hat?._id, userId }))
		);
		expect((await send("GET", "/reward-items", null)).status).toBe(401);
		const list = async (role: string, q = "") =>
			(await (
				await send("GET", `/reward-items?q=${q}`, userId, null, { role })
			).json()) as RewardItems;
		const own = await list("user", "party");
		expect(own.source).toBe("inventory");
		expect(own.items).toMatchObject([
			{ available: 6, id: String(hat?._id), name: "Party Hat" },
		]);
		const staff = await list("mod", "party");
		expect(staff.source).toBe("catalogue");
		expect(staff.items.map((item) => item.available)).toEqual([null, null]);

		const notOwned = design({
			itemRewards: [{ itemId: String(other?._id), quantity: 1 }],
		});
		const refused = await send("POST", "/", userId, notOwned);
		expect(refused.status).toBe(409);
		expect(await codeOf(refused)).toBe("REWARD_ITEMS_SHORT");
		const nothing = design({ rewardCents: 0 });
		expect(await codeOf(await send("POST", "/", userId, nothing))).toBe(
			"PLAYER_CONTRACT_INVALID"
		);
		expect(await creditsOf(userId)).toBe(10_000);

		const res = await send(
			"POST",
			"/",
			userId,
			design({
				itemRewards: [{ itemId: String(hat?._id), quantity: 2 }],
				rewardCents: 0,
			})
		);
		expect(res.status).toBe(201);
		const { contract } = (await res.json()) as PlayerContractCreateResult;
		expect(contract.itemRewards).toMatchObject([
			{ label: "2 Rare Party Hats", quantity: 2 },
		]);
		expect(await InventoryItemModel.countDocuments({ userId })).toBe(0);
		const detail = (await (
			await send("GET", `/${contract.id}`, userId)
		).json()) as PlayerContractDetail;
		expect(detail.ledger).toMatchObject({ itemsHeld: 6, poolCents: 0 });
	});
});

describe("reads and staff", () => {
	test("pending jobs are private; staff approve through the queue, logged", async () => {
		const author = await makeProfile({ credits: 100_000 });
		const created = (await (
			await send("POST", "/", author.userId, design())
		).json()) as PlayerContractCreateResult;
		const { id } = created.contract;
		const viewer = await makeProfile();
		expect((await send("GET", `/${id}`, viewer.userId)).status).toBe(404);
		expect((await send("GET", `/${id}`, null)).status).toBe(404);
		const own = (await (
			await send("GET", `/${id}`, author.userId)
		).json()) as PlayerContractDetail;
		expect(own.ledger?.escrowCents).toBe(6000);
		expect(own.canCancel).toBe(true);
		expect((await send("GET", "/admin/queue", viewer.userId)).status).toBe(403);
		const queue = (await (
			await send("GET", "/admin/queue?tab=pending", viewer.userId, null, {
				role: "mod",
			})
		).json()) as PlayerContractQueuePage;
		expect(queue.counts.pending).toBe(1);
		expect(queue.items[0]?.id).toBe(id);
		const searched = async (query: string) => {
			const res = await send(
				"GET",
				`/admin/queue?tab=pending&${query}`,
				viewer.userId,
				null,
				{ role: "mod" }
			);
			const page = (await res.json()) as PlayerContractQueuePage;
			// The tab's own count does not follow the search.
			expect(page.counts.pending).toBe(1);
			return page.total;
		};
		const word = queue.items[0]?.name.split(" ")[0] ?? "";
		expect(await searched(`q=${encodeURIComponent(word)}&sort=reward`)).toBe(1);
		expect(await searched("q=no-such-contract")).toBe(0);
		const userTry = await send("POST", `/admin/${id}/approve`, viewer.userId, {
			reason: "ok",
		});
		expect(userTry.status).toBe(403);
		const approve = await send(
			"POST",
			`/admin/${id}/approve`,
			viewer.userId,
			{ reason: "Looks fine" },
			{ role: "mod" }
		);
		expect(approve.status).toBe(200);
		expect(
			await ServerLogModel.countDocuments({
				message: APPROVED_LOG,
			})
		).toBe(1);
		const pub = (await (
			await send("GET", `/${id}`, viewer.userId)
		).json()) as PlayerContractDetail;
		expect(pub.status).toBe("live");
		expect(pub.ledger).toBeNull();
		expect(pub.eligibility?.ok).toBe(true);
		const board = (await (await send("GET", "/?sort=reward", null)).json()) as {
			total: number;
		};
		expect(board.total).toBe(1);
		const mine = (await (await send("GET", "/mine", author.userId)).json()) as {
			stats: { feesCents: number; fundedCents: number };
		};
		expect(mine.stats).toMatchObject({ feesCents: 600, fundedCents: 6000 });
	});
});
