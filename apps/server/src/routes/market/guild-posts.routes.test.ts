// Trade posts of a guild for its members alone (#6340) over HTTP: who finds
// them, who may deal from them, and what a leaving owner or a disbanded guild
// does to them.
import { beforeEach, describe, expect, test } from "bun:test";
import type {
	TradePostDetail,
	TradePostPage,
} from "@hype/contracts/trade-posts";

import {
	call,
	codeOf,
	makePost,
	makeUser,
	ownItem,
	setupAppDatabase,
	type TestUser,
} from "./testing/posts-http";

const {
	InventoryItemModel,
	NotificationModel,
	PostModel,
	ProfileModel,
	TradeOfferModel,
	TradePostModel,
	WITH_GUILD_ONLY,
} = await import("@hype/db");
const { countOpenPosts, postBroadcastOf } = await import(
	"../../services/market/trade-post-list"
);

setupAppDatabase();

let guilds = 0;
let tag = "";
let owner: TestUser;
let member: TestUser;
let poster: TestUser;
let stranger: TestUser;

const join = (user: TestUser) => call("POST", `/guilds/${tag}/join`, { user });
const leave = (user: TestUser) =>
	call("POST", `/guilds/${tag}/leave`, { user });
const kick = (user: TestUser) =>
	call("DELETE", `/guilds/${tag}/members/${user.id}`, { user: owner });
const disband = () => call("DELETE", `/guilds/${tag}`, { user: owner });

beforeEach(async () => {
	owner = await makeUser();
	member = await makeUser("user", { credits: 2000 });
	poster = await makeUser();
	stranger = await makeUser("user", { credits: 2000 });
	guilds += 1;
	tag = `P${guilds}`;
	const made = await call("POST", "/guilds", {
		body: {
			color: "#3b82f6",
			emblem: "shield",
			joinMode: "open",
			name: `Traders ${guilds}`,
			tag,
		},
		user: owner,
	});
	expect(made.status).toBe(201);
	expect((await join(member)).status).toBe(200);
	expect((await join(poster)).status).toBe(200);
}, 60_000);

const guildPost = (user = poster) => makePost(user, { guildOnly: true });

/** The ids the board shows this player, with these filters. */
async function board(user?: TestUser, query = ""): Promise<string[]> {
	const res = await call("GET", `/market/posts?limit=30${query}`, { user });
	expect(res.status).toBe(200);
	return ((await res.json()) as TradePostPage).items.map(({ id }) => id);
}

async function detail(ref: string, user?: TestUser): Promise<TradePostDetail> {
	const res = await call("GET", `/market/posts/${ref}`, { user });
	expect(res.status).toBe(200);
	return (await res.json()) as TradePostDetail;
}

const offer = (user: TestUser, id: string, inv: string) =>
	call("POST", `/market/posts/${id}/offers`, {
		body: { myCredits: "5.00", theirItems: [inv] },
		user,
	});

const accept = (id: string, user = poster) =>
	call("POST", `/market/trades/${id}/accept`, { user });

const openUp = (id: string, user = poster) =>
	call("POST", `/market/posts/${id}/open`, { user });

const stored = (id: string) =>
	TradePostModel.findById(id, null, WITH_GUILD_ONLY).orFail().lean();

const holderOf = async (inv: string) =>
	String((await InventoryItemModel.findById(inv).orFail().lean()).userId);

const creditsOf = async ({ id }: TestUser) =>
	(await ProfileModel.findOne({ userId: id }).orFail().lean()).credits;

const closedNotes = ({ id }: TestUser) =>
	NotificationModel.countDocuments({
		recipientId: id,
		type: "market.post.closed",
	});

const feedPosts = () =>
	PostModel.countDocuments({ kind: { $in: ["trade_posted", "trade_sold"] } });

describe("who finds a guild-only post", () => {
	test("members see it on the board, on the guild page and by its link, with the mark", async () => {
		const { post } = await guildPost();
		const { post: shared } = await makePost(poster);
		for (const user of [poster, member, owner]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			const all = await board(user);
			expect(all).toContain(post.id);
			expect(all).toContain(shared.id);
			expect(await board(user, "&guild=1")).toEqual([post.id]);
			expect((await detail(post.code, user)).post.guildOnly).toBe(true);
		}
		expect((await detail(shared.id, member)).post.guildOnly).toBeUndefined();
		expect((await detail(post.id, member)).offerState).toBe("ok");
	});

	test("for everyone else it does not exist", async () => {
		const before = await countOpenPosts();
		const { hat, post } = await guildPost();
		const rival = await makeUser();
		await call("POST", "/guilds", {
			body: {
				color: "#3b82f6",
				emblem: "shield",
				joinMode: "open",
				name: `Rivals ${guilds}`,
				tag: `R${guilds}`,
			},
			user: rival,
		});
		for (const user of [undefined, stranger, rival]) {
			for (const query of [
				"",
				"&sort=newest",
				"&q=route",
				`&has=${hat.item}`,
				`&item=${hat.item}`,
				"&quality=Unusual",
				`&user=${poster.steamId}`,
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
				expect(await board(user, query)).not.toContain(post.id);
			}
			for (const ref of [post.id, post.code]) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
				const res = await call("GET", `/market/posts/${ref}`, { user });
				expect(res.status).toBe(404);
			}
		}
		expect(await board(stranger, "&guild=1")).toEqual([]);
		expect(await board(rival, "&guild=1")).toEqual([]);
		expect(await countOpenPosts()).toBe(before);
		// What `!wts` says in the game.
		expect(await postBroadcastOf(poster.steamId, "titan.tf")).toBeNull();
	});

	test("a player outside the guild can do nothing with it", async () => {
		const { hat, post } = await guildPost();
		const context = await call(
			"GET",
			`/market/posts/${post.id}/offer-context`,
			{ user: stranger }
		);
		expect(context.status).toBe(404);
		expect((await offer(stranger, post.id, hat.inv)).status).toBe(404);
		expect((await openUp(post.id, stranger)).status).toBe(404);
		const report = (user: TestUser) =>
			call("POST", "/support/reports", {
				body: {
					reason: "Asks for PayPal",
					targetId: post.id,
					type: "trade_post",
				},
				user,
			});
		expect((await report(stranger)).status).toBe(404);
		expect((await report(member)).status).toBe(201);
		expect(await TradeOfferModel.countDocuments({ postId: post.id })).toBe(0);
		expect((await stored(post.id)).guildOnly).toBe(true);
	});

	test("staff open it by its link and cannot deal from it", async () => {
		const mod = await makeUser("mod", { credits: 2000 });
		const { hat, post } = await guildPost();
		const seen = await detail(post.id, mod);
		expect(seen).toMatchObject({ canModerate: true, offerState: "guild" });
		expect(await board(mod)).not.toContain(post.id);
		expect((await offer(mod, post.id, hat.inv)).status).toBe(404);
	});

	test("without a guild there is no post for one", async () => {
		const { inv } = await ownItem(stranger);
		const refused = await call("POST", "/market/posts", {
			body: { guildOnly: true, hasItems: [inv], wants: [{ kind: "offers" }] },
			user: stranger,
		});
		expect(refused.status).toBe(403);
		expect(await codeOf(refused)).toBe("NO_GUILD");
	});

	test("it counts for the same limits", async () => {
		await makePost(poster);
		await guildPost();
		const res = await call("GET", "/market/posts/usage", { user: poster });
		expect(await res.json()).toMatchObject({ openPosts: 2 });
	});
});

describe("dealing from a guild-only post", () => {
	test("a member's offer is accepted: item and credits change hands, and the feed stays quiet", async () => {
		const quiet = await feedPosts();
		const { hat, post } = await guildPost();
		const sent = await offer(member, post.id, hat.inv);
		expect(sent.status).toBe(201);
		const { id } = (await sent.json()) as { id: string };
		expect((await accept(id)).status).toBe(200);
		expect((await stored(post.id)).status).toBe("traded");
		expect(await holderOf(hat.inv)).toBe(member.id);
		expect(await creditsOf(member)).toBe(1500);
		expect(await creditsOf(poster)).toBe(500);
		expect(await feedPosts()).toBe(quiet);
	});

	test("a sender who left since: the accept is refused and nothing moves", async () => {
		const { hat, post } = await guildPost();
		const sent = await offer(member, post.id, hat.inv);
		const { id } = (await sent.json()) as { id: string };
		expect((await leave(member)).status).toBe(200);
		const refused = await accept(id);
		expect(refused.status).toBe(403);
		expect(await codeOf(refused)).toBe("GUILD_ONLY");
		expect((await TradeOfferModel.findById(id).lean())?.status).toBe("pending");
		expect((await stored(post.id)).status).toBe("open");
		expect(await holderOf(hat.inv)).toBe(poster.id);
		expect(await creditsOf(member)).toBe(2000);
		// Back in the guild, the same offer can be accepted.
		expect((await join(member)).status).toBe(200);
		expect((await accept(id)).status).toBe(200);
		expect(await holderOf(hat.inv)).toBe(member.id);
	});

	test("accepting while the sender leaves: traded once or not at all", async () => {
		const { hat, post } = await guildPost();
		const sent = await offer(member, post.id, hat.inv);
		const { id } = (await sent.json()) as { id: string };
		const [took, left] = await Promise.all([accept(id), leave(member)]);
		expect(left.status).toBe(200);
		expect(took.status).toBeLessThan(500);
		const traded = took.status === 200;
		expect(await holderOf(hat.inv)).toBe(traded ? member.id : poster.id);
		expect(await creditsOf(member)).toBe(traded ? 1500 : 2000);
	});
});

describe("when it ends", () => {
	test("the owner leaves or is removed: closed, and told once", async () => {
		for (const go of [leave, kick]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			const { post } = await guildPost();
			const { post: shared } = await makePost(poster);
			const before = await closedNotes(poster);
			expect((await go(poster)).status).toBe(200);
			expect(await stored(post.id)).toMatchObject({
				closedReason: "guild",
				status: "closed",
			});
			expect((await stored(shared.id)).status).toBe("open");
			expect(await closedNotes(poster)).toBe(before + 1);
			expect(await board(member)).not.toContain(post.id);
			expect((await join(poster)).status).toBe(200);
		}
	});

	test("the guild is disbanded: every post of it closes", async () => {
		const [mine, theirs] = [await guildPost(), await guildPost(member)];
		expect((await disband()).status).toBe(200);
		for (const { post } of [mine, theirs]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential assertions
			expect((await stored(post.id)).closedReason).toBe("guild");
		}
		expect(await closedNotes(poster)).toBe(1);
		expect(await closedNotes(member)).toBe(1);
		// The owner still finds it in their own list.
		const own = await call("GET", "/market/posts/mine", { user: poster });
		const { items } = (await own.json()) as TradePostPage;
		expect(items.map(({ id }) => id)).toContain(mine.post.id);
	});

	test("opened to everyone: found by all, and it outlives the guild", async () => {
		const { hat, post } = await guildPost();
		const { bumpedAt } = await stored(post.id);
		const res = await openUp(post.id);
		expect(res.status).toBe(200);
		expect(((await res.json()) as { guildOnly?: true }).guildOnly).toBe(
			undefined
		);
		// Open already: the same answer.
		expect((await openUp(post.id)).status).toBe(200);
		expect((await stored(post.id)).bumpedAt).toEqual(bumpedAt);
		expect(await board(stranger)).toContain(post.id);
		expect(await board(member, "&guild=1")).toEqual([]);
		expect((await leave(poster)).status).toBe(200);
		expect((await stored(post.id)).status).toBe("open");
		expect((await offer(stranger, post.id, hat.inv)).status).toBe(201);
	});

	test("a closed post is not opened to anyone", async () => {
		const { post } = await guildPost();
		await call("POST", `/market/posts/${post.id}/close`, {
			body: {},
			user: poster,
		});
		const res = await openUp(post.id);
		expect(res.status).toBe(409);
		expect(await codeOf(res)).toBe("POST_CLOSED");
		const seen = await call("GET", `/market/posts/${post.id}`, {
			user: stranger,
		});
		expect(seen.status).toBe(404);
	});
});
