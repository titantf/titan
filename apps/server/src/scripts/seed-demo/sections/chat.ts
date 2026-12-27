// Cross-server chat, emotes (+ favourites) and couples.
import { MarriageModel, MarriageProposalModel } from "@hype/db";

import { daysAgo, type Seeder } from "../context";
import { CHAT_LINES, demoCdn } from "../data";

const EMOTES: [string, string, number][] = [
	["gg", "Good game!", 1842],
	["pog", "Big moment", 1843],
	["sadge", "Lost the wave", 1844],
	["uber", "Uber ready", 1845],
	["sentry", "Spy sapping my sentry", 1846],
	["sandvich", "OM NOM NOM", 1847],
	["tank", "Here comes the tank", 1848],
	["kappa", "Classic", 1849],
	["hype", "HYPE", 1850],
	["crit", "Random crits", 1851],
];

export async function seedChat(s: Seeder): Promise<void> {
	// Emotes by staff/Titan+ players; others favourite them.
	const creators = ["u01", "u02", "u04", "u08", "u12"];
	for (const [i, [name, description, img]] of EMOTES.entries()) {
		const creator = s.user(creators[i % creators.length] ?? "u01");
		await s.attempt(creator, "POST", "/chat/emotes", {
			description,
			image: demoCdn(`emotes/${String(img % 12).padStart(2, "0")}.svg`),
			name,
		});
	}
	// Players' emotes wait for staff (#529).
	const staff = s.user("u01");
	const { waiting = [] } = await s.call<{ waiting?: { id: string }[] }>(
		staff,
		"GET",
		"/chat/emotes"
	);
	for (const e of waiting) {
		await s.attempt(staff, "POST", `/chat/emotes/${e.id}/approve`);
	}
	const emotes = await s.call<{ items?: { id: string }[] } | { id: string }[]>(
		null,
		"GET",
		"/chat/emotes"
	);
	const list = Array.isArray(emotes) ? emotes : (emotes.items ?? []);
	for (const [i, u] of s.players.slice(0, 15).entries()) {
		for (const e of list.slice(i % 3, (i % 3) + 2)) {
			await s.attempt(u, "POST", `/chat/emotes/${e.id}/favourite`);
		}
	}

	// Global chat history.
	for (let i = 0; i < 30; i += 1) {
		const u = s.players[(i * 7) % s.players.length];
		if (!u) {
			continue;
		}
		let message = CHAT_LINES[i % CHAT_LINES.length] ?? "hi";
		if (i % 6 === 0) {
			message += " :gg:";
		}
		await s.attempt(
			u,
			"POST",
			"/chat/messages",
			{
				channel: "global",
				message,
			},
			{ key: `chat:${i}` }
		);
	}

	// Couples (written by the in-game !marry flow in production).
	const couples: [string, string, number, number][] = [
		["u07", "u18", 1520, 320],
		["u09", "u24", 880, 120],
		["u12", "u27", 2410, 600],
	];
	for (const [a, b, score, days] of couples) {
		const ua = s.user(a);
		const ub = s.user(b);
		await MarriageModel.updateOne(
			{ sourceSteamId: ua.steamId },
			{
				$set: {
					score,
					since: daysAgo(days),
					sourceUserId: ua.id,
					targetSteamId: ub.steamId,
					targetUserId: ub.id,
				},
			},
			{ upsert: true }
		);
	}
	for (const [a, b] of [
		["u30", "u31"],
		["u16", "u17"],
	] as const) {
		const ua = s.user(a);
		const ub = s.user(b);
		await MarriageProposalModel.updateOne(
			{ sourceSteamId: ua.steamId, targetSteamId: ub.steamId },
			{ $set: { sourceUserId: ua.id, targetUserId: ub.id } },
			{ upsert: true }
		);
	}
}
