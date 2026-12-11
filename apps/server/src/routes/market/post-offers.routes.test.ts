// HTTP-level checks of /api/market/posts/*, part 2: a trade offer made from
// a post through the real trade routes (no secret, tagged, traded on accept,
// money and the item conserved), the ordinary trade route keeping its secret
// check, reporting a post, and the bump cooldown with its Retry-After.
import { describe, expect, test } from "bun:test";
import type { PostBody, TestUser } from "./testing/posts-http";
import {
	call,
	codeOf,
	makePost,
	makeUser,
	SECRET,
	setupAppDatabase,
} from "./testing/posts-http";

const {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	SupportTicketModel,
	TradeOfferModel,
	TradePostModel,
} = await import("@hype/db");

setupAppDatabase();

describe("offers and reports over HTTP", () => {
	test("an offer from a post needs no secret, is tagged, and an accept marks the post traded", async () => {
		const owner = await makeUser();
		const sender = await makeUser("user", { credits: 2000 });
		const { hat, post } = await makePost(owner);
		const context = (await (
			await call("GET", `/market/posts/${post.id}/offer-context`, {
				user: sender,
			})
		).json()) as { items: { inventoryItemId: string }[]; state: string };
		expect(context.state).toBe("ok");
		expect(context.items.map((i) => i.inventoryItemId)).toEqual([hat.inv]);
		const sent = await call("POST", `/market/posts/${post.id}/offers`, {
			body: { myCredits: "5.00", theirItems: [hat.inv] },
			user: sender,
		});
		expect(sent.status).toBe(201);
		const { id } = (await sent.json()) as { id: string };
		expect(String((await TradeOfferModel.findById(id).lean())?.postId)).toBe(
			post.id
		);
		const second = await call("POST", `/market/posts/${post.id}/offers`, {
			body: { myCredits: "6.00", theirItems: [hat.inv] },
			user: sender,
		});
		expect(second.status).toBe(409);
		expect(await codeOf(second)).toBe("OFFER_PENDING");
		const detail = (await (
			await call("GET", `/market/posts/${post.id}`, { user: owner })
		).json()) as { offers: { id: string }[]; post: PostBody };
		expect(detail.post.offerCount).toBe(1);
		expect(detail.offers.map((o) => o.id)).toEqual([id]);
		const accept = await call("POST", `/market/trades/${id}/accept`, {
			user: owner,
		});
		expect(accept.status).toBe(200);
		expect((await TradePostModel.findById(post.id).lean())?.status).toBe(
			"traded"
		);
		const profile = async (u: TestUser) =>
			(await ProfileModel.findOne({ userId: u.id }).lean())?.credits ?? 0;
		expect(await profile(sender)).toBe(1500);
		expect(await profile(owner)).toBe(500);
		expect(
			String((await InventoryItemModel.findById(hat.inv).lean())?.userId)
		).toBe(sender.id);
	});

	test("the ordinary trade route ignores a postId in its body: the secret check stays", async () => {
		const owner = await makeUser();
		const sender = await makeUser("user", { credits: 2000 });
		const { hat, post } = await makePost(owner);
		const base = {
			myCredits: "1.00",
			partner: owner.id,
			postId: post.id,
			theirItems: [hat.inv],
		};
		const wrong = await call("POST", "/market/trades", {
			body: { ...base, secret: "wrongkey" },
			user: sender,
		});
		expect(wrong.status).toBe(403);
		expect(await codeOf(wrong)).toBe("SECRET_MISMATCH");
		const none = await call("POST", "/market/trades", {
			body: base,
			user: sender,
		});
		// No secret at all, asking for an item: refused (400 or 403, never sent).
		expect([400, 403]).toContain(none.status);
		expect(await TradeOfferModel.countDocuments({ senderId: sender.id })).toBe(
			0
		);
		const right = await call("POST", "/market/trades", {
			body: { ...base, secret: SECRET },
			user: sender,
		});
		expect(right.status).toBe(201);
		const { id } = (await right.json()) as { id: string };
		// Sent with the trade URL: an ordinary offer, not an offer of the post.
		expect((await TradeOfferModel.findById(id).lean())?.postId).toBeUndefined();
	});

	test("a post can be reported once per player; unknown posts are 404", async () => {
		const owner = await makeUser();
		const reporter = await makeUser();
		const { post } = await makePost(owner);
		const report = (targetId: string) =>
			call("POST", "/support/reports", {
				body: { reason: "Asks for PayPal", targetId, type: "trade_post" },
				user: reporter,
			});
		const first = await report(post.id);
		expect(first.status).toBe(201);
		const ticket = await SupportTicketModel.findOne({
			"ref.id": post.id,
			"ref.type": "trade_post",
		}).lean();
		expect(String(ticket?.userId)).toBe(reporter.id);
		const again = await report(post.id);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_REPORTED");
		expect((await report(String(new mongoose.Types.ObjectId()))).status).toBe(
			404
		);
		expect(
			(
				await call("POST", "/support/reports", {
					body: {
						reason: "Asks for PayPal",
						targetId: post.id,
						type: "trade_post",
					},
				})
			).status
		).toBe(401);
	});

	test("bump over HTTP: 409 with Retry-After inside the 60 minutes", async () => {
		const owner = await makeUser();
		const { post } = await makePost(owner);
		const early = await call("POST", `/market/posts/${post.id}/bump`, {
			user: owner,
		});
		expect(early.status).toBe(409);
		expect(await codeOf(early)).toBe("BUMP_COOLDOWN");
		expect(Number(early.headers.get("retry-after"))).toBeGreaterThan(3000);
		await TradePostModel.updateOne(
			{ _id: post.id },
			{ $set: { bumpedAt: new Date(Date.now() - 61 * 60_000) } }
		);
		const ok = await call("POST", `/market/posts/${post.id}/bump`, {
			user: owner,
		});
		expect(ok.status).toBe(200);
		const closed = await call("POST", `/market/posts/${post.id}/close`, {
			user: owner,
		});
		expect(((await closed.json()) as PostBody).status).toBe("closed");
	});
});
