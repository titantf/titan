// Trade posts (as players): 12 posts on the board across 12 players, some
// with offers, one traded through an accepted offer, one declined, one closed
// by its owner and one expired. Posts and offers go through the real API;
// only the age of a post (bump and expiry times) is set on the model, as no
// API can backdate it.
import { TradePostModel } from "@hype/db";

import { expirePosts } from "../../../services/market/trade-post-sweep";
import type { Seeder, SeedUser } from "../context";
import { rng } from "../context";
import { inventoryOf } from "./economy";

interface CatalogHit {
	id: string;
	name: string;
}
interface PostResult {
	has: { items: { inventoryItemId: string }[] };
	id: string;
}

const NOTES = [
	"Clean, never painted. Quick trade preferred.",
	"Looking for hats of the same quality, or pure.",
	"Open to offers. I check my trade offers every evening (UTC).",
	"Swapping duplicates. Send what you have.",
	"Firm on the price. No lowballs please.",
	"",
	"Will add a sweetener for the right item.",
	"",
	"Trading up. Adds welcome.",
	"Leaving this up for the week.",
	"",
	"First come, first served.",
];

const MINUTE = 60_000;
/** Minutes since the last bump, so the board shows a spread of ages. */
const BUMPED_AGO = [4, 12, 27, 45, 70, 130, 200, 320, 600, 1100, 2400, 4000];

async function tradable(u: SeedUser) {
	return (await inventoryOf(u)).filter(
		(row) =>
			!row.favourite &&
			(row.loadoutSlot === null || row.loadoutSlot === undefined)
	);
}

/** Wants of post `n`: a catalogue item, credits, gems or "offers", in rotation. */
function wantsOf(n: number, wanted: CatalogHit[]) {
	const item = wanted[n % Math.max(wanted.length, 1)];
	const second = wanted[(n + 3) % Math.max(wanted.length, 1)];
	const patterns: Record<string, unknown>[][] = [
		item ? [{ itemId: item.id, kind: "item" }, { kind: "offers" }] : [],
		[{ amount: (4 + n * 1.5).toFixed(2), kind: "credits" }],
		[{ amount: 500 + n * 250, kind: "gems" }, { kind: "offers" }],
		item && second && item.id !== second.id
			? [
					{ itemId: item.id, kind: "item" },
					{ itemId: second.id, kind: "item" },
				]
			: [],
	];
	const wants = patterns[n % patterns.length] ?? [];
	return wants.length > 0 ? wants : [{ kind: "offers" }];
}

export async function seedTradePosts(s: Seeder): Promise<void> {
	const r = rng("trade-posts");
	const catalog = await s.call<{ items: CatalogHit[] }>(
		null,
		"GET",
		"/market/posts/catalog"
	);
	const wanted = catalog.items;
	// 12 players after the market section's 16 sellers; the rest send offers.
	const posters = s.players.slice(16, 28);
	const senders = s.players.slice(28);
	const posts: { owner: SeedUser; post: PostResult }[] = [];
	for (const [n, owner] of posters.entries()) {
		const items = (await tradable(owner)).slice(0, r.int(1, 3));
		if (items.length === 0) {
			continue;
		}
		const post = await s.attempt<PostResult>(owner, "POST", "/market/posts", {
			allowOffers: n !== 7,
			hasItems: items.map((row) => String(row._id)),
			notes: NOTES[n % NOTES.length] ?? "",
			wants: wantsOf(n, wanted),
		});
		if (post?.id) {
			posts.push({ owner, post });
		}
	}

	// Offers made from the posts: pending on the first two, accepted on the
	// third (the post becomes "traded"), declined on the fourth.
	const outcomes = [null, null, "accept", "decline"] as const;
	for (const [n, outcome] of outcomes.entries()) {
		const target = posts[n];
		const sender = senders[n % Math.max(senders.length, 1)];
		if (!(target && sender)) {
			continue;
		}
		const [first] = target.post.has.items;
		const mine = (await tradable(sender)).slice(0, 1);
		const offer = await s.attempt<{ id: string }>(
			sender,
			"POST",
			`/market/posts/${target.post.id}/offers`,
			{
				message: "Saw your trade post. Does this work?",
				myCredits: outcome === "accept" ? "2.00" : undefined,
				myItems: mine.map((row) => String(row._id)),
				theirItems: first ? [first.inventoryItemId] : [],
			}
		);
		if (offer?.id && outcome) {
			await s.attempt(
				target.owner,
				"POST",
				`/market/trades/${offer.id}/${outcome}`
			);
		}
	}

	// One post closed by its owner.
	const closing = posts.at(5);
	if (closing) {
		await s.attempt(
			closing.owner,
			"POST",
			`/market/posts/${closing.post.id}/close`
		);
	}

	// Ages: spread the bump times, and let the last post run past its 14 days
	// so the sweep expires it (and notifies its owner) like the job would.
	const now = Date.now();
	for (const [n, { post }] of posts.entries()) {
		const bumpedAt = new Date(now - (BUMPED_AGO[n] ?? 60) * MINUTE);
		const last = n === posts.length - 1 && posts.length > 6;
		await TradePostModel.updateOne(
			{ _id: post.id, status: "open" },
			{
				$set: last
					? {
							bumpedAt: new Date(now - 15 * 24 * 60 * MINUTE),
							createdAt: new Date(now - 15 * 24 * 60 * MINUTE),
							expiresAt: new Date(now - 24 * 60 * MINUTE),
						}
					: {
							bumpedAt,
							createdAt: new Date(bumpedAt.getTime() - n * 37 * MINUTE),
							expiresAt: new Date(bumpedAt.getTime() + 14 * 24 * 60 * MINUTE),
						},
			},
			{ timestamps: false }
		);
	}
	await expirePosts(new Date(now));
}
