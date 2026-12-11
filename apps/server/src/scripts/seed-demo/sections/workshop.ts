// Workshop submissions (every type and state), comments, ratings, filters,
// and community votes with ballots.
import { StoreItemModel, VoteModel, WorkshopSubmissionModel } from "@hype/db";
import type { Seeder } from "../context";
import { daysFromNow } from "../context";
import { demoBanner } from "../data";

type SubmissionType = "Item" | "Weapon" | "Map" | "Mission" | "Other";

const SUBMISSIONS: [string, SubmissionType, string][] = [
	["Neon Trail Pack", "Item", "u06"],
	["The Tankbreaker (rocket launcher)", "Weapon", "u07"],
	["mvm_frostbite", "Map", "u11"],
	["Operation Iron Harvest", "Mission", "u14"],
	["Medic voice line pack", "Other", "u18"],
	["Golden Wrench Trail", "Item", "u20"],
	["koth_sunset_v2", "Map", "u23"],
];

export async function seedWorkshop(s: Seeder): Promise<void> {
	const admin = s.user("u01");
	for (const [i, [title, type, author]] of SUBMISSIONS.entries()) {
		const body: Record<string, unknown> = {
			description: `## ${title}\n\nMade over a few weekends. Feedback welcome!\n\n- Tested on 6-player lobbies\n- Includes source files`,
			screenshots: [
				{ title: "Preview", url: s.asset(`banners/0${i % 6}.svg`) },
			],
			tags: [type, i % 2 ? "Seasonal" : "Community"],
			thumbnail: s.asset(`banners/0${(i + 1) % 6}.svg`),
			title,
			type,
		};
		if (type === "Item") {
			Object.assign(body, {
				itemDescription: "Leaves a glowing neon streak behind you.",
				itemImage: s.asset("items/trail.svg"),
				itemName: title,
				itemPrice: 900,
				itemRarity: "Epic",
				itemType: "Trail",
			});
		}
		if (type === "Weapon") {
			Object.assign(body, {
				weaponClass: ["Soldier"],
				weaponDescription: "Bonus damage against tanks.",
				weaponName: "The Tankbreaker",
				weaponRarity: "Legendary",
				weaponSlot: "Primary",
				weaponStats: [
					{ description: "+25% damage vs tanks", type: "positive" },
					{ description: "-20% clip size", type: "negative" },
				],
			});
		}
		if (type === "Map" || type === "Mission") {
			Object.assign(body, {
				mapTypes: ["Mann vs Machine"],
				missionTypes: ["Advanced"],
			});
		}
		await s.attempt(s.user(author), "POST", "/workshop/submissions", body);
	}
	const subs = await WorkshopSubmissionModel.find({}).sort({ _id: 1 }).lean();
	for (const [i, sub] of subs.entries()) {
		const id = String(sub._id);
		for (const [n, u] of s.players.slice(i * 2, i * 2 + 6).entries()) {
			if (u.id === String(sub.userId)) {
				continue; // nobody votes on their own submission
			}
			// More votes, favourites and collections: ./workshop-social.ts.
			await s.attempt(u, "PUT", `/workshop/submissions/${id}/vote`, {
				value: n % 4 === 3 ? -1 : 1,
			});
		}
		for (const u of s.players.slice(i + 10, i + 12)) {
			await s.attempt(u, "POST", `/workshop/submissions/${id}/comments`, {
				message: "Looks great — the colours really pop.",
			});
		}
		if (i === 0 || i === 2) {
			await s.attempt(admin, "POST", `/workshop/submissions/${id}/accept`);
		} else if (i === 4) {
			await s.attempt(admin, "POST", `/workshop/submissions/${id}/close`, {
				reason: "Duplicate of an existing submission.",
			});
		}
	}
	await s.attempt(admin, "POST", "/workshop/filters", {
		name: "Maps only",
		type: "map",
	});

	// Creating a vote costs a voting ticket (bought in the shop).
	const ticket = await StoreItemModel.findOne({ legacyId: 3698 }).lean();
	if (ticket) {
		for (const [n, u] of [admin, admin, s.user("u06")].entries()) {
			await s.attempt(
				u,
				"POST",
				"/commerce/shop/buy",
				{
					itemId: String(ticket._id),
				},
				{ key: `voting-ticket:${n}` }
			);
		}
	}

	// Votes: an official open vote, a community vote, a closed one.
	const votes: [string, string[], boolean, number][] = [
		[
			"Next map for MvM rotation",
			["mvm_frostbite", "mvm_mannhattan", "mvm_ghost_town"],
			true,
			7,
		],
		[
			"Favourite Halloween item?",
			["Haunted Gift", "Halloween Chest", "Skull Charm"],
			false,
			5,
		],
		["Should we add a 4th MvM server?", ["Yes", "No"], true, 3],
	];
	for (const [i, [title, options, official, days]] of votes.entries()) {
		await s.attempt(
			official ? admin : s.user("u06"),
			"POST",
			"/workshop/votes",
			{
				allowMultiple: i === 1,
				allowVotingTickets: false,
				banner: s.asset(demoBanner(i + 3)),
				description:
					"Vote for your favourite. Results are final when the vote closes.",
				endsAt: daysFromNow(days).toISOString(),
				maxReward: 0,
				minReward: 0,
				official,
				options,
				tags: ["Community"],
				title,
			}
		);
	}
	const allVotes = await VoteModel.find({}).lean();
	for (const [i, vote] of allVotes.entries()) {
		const detail = await s
			.call<{
				options?: { id: string }[];
				vote?: { options?: { id: string }[] };
			}>(null, "GET", `/workshop/votes/${vote._id}`)
			.catch(() => null);
		const options = detail?.options ?? detail?.vote?.options ?? [];
		for (const [n, u] of s.players.slice(0, 15).entries()) {
			const option = options[(n + i) % Math.max(1, options.length)];
			if (option) {
				await s.attempt(u, "POST", `/workshop/votes/${vote._id}/ballots`, {
					optionIds: [option.id],
				});
			}
		}
		await s.attempt(
			s.players[i] ?? null,
			"POST",
			`/workshop/votes/${vote._id}/comments`,
			{
				message: "Great options this time!",
			}
		);
		if (i === 2) {
			await s.attempt(admin, "POST", `/workshop/votes/${vote._id}/close`, {
				reason: "Decided — the new server is coming.",
			});
		}
	}
}
