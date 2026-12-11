// Guilds: two guilds with owners, officers and members, a pending join
// request and an open invite, so every guild screen has data. Everything
// goes through the API; only the join dates are moved back afterwards, so
// the HQ shows members who joined over the past weeks (and one new one).
import { GuildMemberModel, GuildModel } from "@hype/db";
import type { Seeder } from "../context";
import { daysAgo } from "../context";

/** Tag of the seeded guild the e2e route manifest opens (`guilds/[tag]`). */
export const DEMO_GUILD_TAG = "OWL";

export async function seedGuilds(s: Seeder): Promise<void> {
	const owl = s.user("u06");
	const iron = s.user("u07");
	await s.attempt(owl, "POST", "/guilds", {
		color: "#6366f1",
		description:
			"Late-night MvM grinders. Advanced and Expert tours most evenings.",
		emblem: "star",
		joinMode: "request",
		name: "Night Owls",
		tag: DEMO_GUILD_TAG,
	});
	await s.attempt(iron, "POST", "/guilds", {
		color: "#ef4444",
		description: "Open to everyone. Bring rockets.",
		emblem: "shield",
		joinMode: "open",
		name: "Iron Wolves",
		tag: "IRON",
	});
	// Night Owls: invite and accept a few players, one becomes officer.
	const [officer, ...members] = s.players.slice(8, 14);
	for (const u of [officer, ...members]) {
		if (!u) {
			continue;
		}
		await s.attempt(owl, "POST", `/guilds/${DEMO_GUILD_TAG}/invites`, {
			steamId: u.steamId,
		});
		await s.attempt(u, "POST", `/guilds/${DEMO_GUILD_TAG}/join`);
	}
	if (officer) {
		await s.attempt(
			owl,
			"PUT",
			`/guilds/${DEMO_GUILD_TAG}/members/${officer.id}/rank`,
			{ rank: "officer" }
		);
	}
	// Iron Wolves: open, players join directly.
	for (const u of s.players.slice(14, 20)) {
		await s.attempt(u, "POST", "/guilds/IRON/join");
	}
	// A pending request and an open invite on Night Owls.
	const [asker, invited] = s.players.slice(20, 22);
	if (asker) {
		await s.attempt(asker, "POST", `/guilds/${DEMO_GUILD_TAG}/join`);
	}
	if (invited) {
		await s.attempt(owl, "POST", `/guilds/${DEMO_GUILD_TAG}/invites`, {
			steamId: invited.steamId,
		});
	}
	await spreadJoinDates(DEMO_GUILD_TAG);
	await spreadJoinDates("IRON");
}

/** Members joined over the past weeks; the newest one joined an hour ago. */
async function spreadJoinDates(tag: string): Promise<void> {
	const guild = await GuildModel.findOne({ tag }).select("_id").lean();
	if (!guild) {
		return;
	}
	const members = await GuildMemberModel.find({ guildId: guild._id })
		.sort({ joinedAt: 1, _id: 1 })
		.select("_id")
		.lean();
	const last = members.length - 1;
	await GuildMemberModel.bulkWrite(
		members.map((m, index) => ({
			updateOne: {
				filter: { _id: m._id },
				update: {
					$set: {
						joinedAt:
							index === last && index > 0
								? daysAgo(1 / 24)
								: daysAgo(60 - index * 6),
					},
				},
			},
		}))
	);
}
