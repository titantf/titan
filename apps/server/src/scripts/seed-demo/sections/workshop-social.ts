// Workshop votes, favourites and collections on top of the submissions of
// ./workshop.ts and ./workshop-designer.ts: enough votes that Top and Best differ, favourites for the
// e2e player (u06), and four collections (one featured, one unlisted).
import { WorkshopSubmissionModel } from "@hype/db";

import type { Seeder } from "../context";

interface CollectionSeed {
	description: string;
	fans: number;
	featured?: boolean;
	owner: string;
	/** Which of the seeded submissions it holds, in order. */
	picks: number[];
	title: string;
	visibility: "public" | "unlisted";
}

const COLLECTIONS: CollectionSeed[] = [
	{
		description:
			"What we load for a full **Mann vs Machine** evening: the maps and missions first, then the extras.\n\n- Start with the map\n- Missions are in the order we play them",
		fans: 9,
		featured: true,
		owner: "u06",
		picks: [2, 3, 6, 1],
		title: "MvM night essentials",
		visibility: "public",
	},
	{
		description: "Cosmetics and sounds I would buy the day they are accepted.",
		fans: 5,
		owner: "u07",
		// 7 and up: the Item Designer submissions of ./workshop-designer.ts
		// (a missing index is skipped).
		picks: [0, 7, 9, 18, 5, 1],
		title: "Day one buys",
		visibility: "public",
	},
	{
		description: "",
		fans: 2,
		owner: "u11",
		picks: [6, 2],
		title: "Maps worth a vote",
		visibility: "public",
	},
	{
		description: "My shortlist. Only people with the link see this.",
		fans: 0,
		owner: "u06",
		picks: [5, 0, 19],
		title: "Shortlist for the next vote",
		visibility: "unlisted",
	},
];

export async function seedWorkshopSocial(s: Seeder): Promise<void> {
	const subs = await WorkshopSubmissionModel.find({ deleted: { $ne: true } })
		.sort({ _id: 1 })
		.lean();
	const ids = subs.map((sub) => String(sub._id));

	// Votes: a different crowd and mood per submission.
	for (const [i, sub] of subs.entries()) {
		const voters = s.players.slice(4, 4 + 6 + ((i * 7) % 16));
		for (const [n, u] of voters.entries()) {
			if (u.id === String(sub.userId)) {
				continue; // nobody votes on their own submission
			}
			await s.attempt(u, "PUT", `/workshop/submissions/${ids[i]}/vote`, {
				value: (n + i) % (i + 3) === 0 ? -1 : 1,
			});
		}
	}

	// Favourites: every third submission per player; u06 keeps the first four.
	for (const [i, u] of s.players.slice(0, 14).entries()) {
		for (const [n, id] of ids.entries()) {
			if ((n + i) % 3 === 0) {
				await s.attempt(u, "PUT", `/workshop/submissions/${id}/favourite`, {
					favourited: true,
				});
			}
		}
	}
	for (const id of ids.slice(0, 4)) {
		const path = `/workshop/submissions/${id}/favourite`;
		await s.attempt(s.user("u06"), "PUT", path, { favourited: true });
	}

	for (const seed of COLLECTIONS) {
		const owner = s.user(seed.owner);
		const made = await s.attempt<{ id: string }>(
			owner,
			"POST",
			"/workshop/collections",
			{
				description: seed.description,
				title: seed.title,
				visibility: seed.visibility,
			}
		);
		if (!made) {
			continue;
		}
		const base = `/workshop/collections/${made.id}`;
		for (const pick of seed.picks) {
			const id = ids[pick];
			if (id) {
				await s.attempt(owner, "PUT", `${base}/items/${id}`);
			}
		}
		for (const fan of s.players.slice(2, 2 + seed.fans)) {
			await s.attempt(fan, "PUT", `${base}/favourite`, { favourited: true });
		}
		if (seed.featured) {
			await s.attempt(s.user("u01"), "PUT", `${base}/featured`, {
				featured: true,
			});
		}
	}
}
