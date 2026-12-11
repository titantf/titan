// Factions: two factions with owners, officers and members, a pending join
// request and an open invite, so every faction screen has data.
import type { Seeder } from "../context";

/** Tag of the seeded faction the e2e route manifest opens (`factions/[tag]`). */
export const DEMO_FACTION_TAG = "OWL";

export async function seedFactions(s: Seeder): Promise<void> {
	const owl = s.user("u06");
	const iron = s.user("u07");
	await s.attempt(owl, "POST", "/factions", {
		color: "#6366f1",
		description:
			"Late-night MvM grinders. Advanced and Expert tours most evenings.",
		emblem: "star",
		joinMode: "request",
		name: "Night Owls",
		tag: DEMO_FACTION_TAG,
	});
	await s.attempt(iron, "POST", "/factions", {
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
		await s.attempt(owl, "POST", `/factions/${DEMO_FACTION_TAG}/invites`, {
			steamId: u.steamId,
		});
		await s.attempt(u, "POST", `/factions/${DEMO_FACTION_TAG}/join`);
	}
	if (officer) {
		await s.attempt(
			owl,
			"PUT",
			`/factions/${DEMO_FACTION_TAG}/members/${officer.id}/rank`,
			{ rank: "officer" }
		);
	}
	// Iron Wolves: open, players join directly.
	for (const u of s.players.slice(14, 20)) {
		await s.attempt(u, "POST", "/factions/IRON/join");
	}
	// A pending request and an open invite on Night Owls.
	const asker = s.players.at(20);
	if (asker) {
		await s.attempt(asker, "POST", `/factions/${DEMO_FACTION_TAG}/join`);
	}
	const invited = s.players.at(21);
	if (invited) {
		await s.attempt(owl, "POST", `/factions/${DEMO_FACTION_TAG}/invites`, {
			steamId: invited.steamId,
		});
	}
}
