// Snapshot section `party` (titantf/titan#4954): the other members of the
// player's party on the same server. titan-server reads it once, when it picks
// the team of a joining player, so a change of the party needs no new rev.
import { PartyModel } from "@hype/db";
import { type GamePartySection, gamePartySection } from "@hype/game-contract";

import { presentOnServer } from "../../core/presence";
import { registerSnapshotSection } from "../../core/registry";
import type { GameServerCtx } from "../../core/types";

export async function loadPartySection(
	steamId: string,
	server: Pick<GameServerCtx, "_id" | "trust">,
	now = new Date()
): Promise<GamePartySection> {
	// Who is in a party with whom is for our own servers alone.
	if (server.trust !== "official") {
		return { here: [] };
	}
	const party = await PartyModel.findOne(
		{ expiresAt: { $gt: now }, "members.steamId": steamId },
		{ "members.steamId": 1 }
	).lean();
	const others = (party?.members ?? [])
		.map((member) => member.steamId)
		.filter((id) => id !== steamId);
	if (others.length === 0) {
		return { here: [] };
	}
	// Open sessions only: who left has no team to follow.
	const present = await presentOnServer(server._id, others, now, 0);
	return { here: others.filter((id) => present.has(id)) };
}

export function registerPartySection(): void {
	registerSnapshotSection("party", {
		load: ({ server, steamId }) => loadPartySection(steamId, server),
		schema: gamePartySection.schema,
	});
}
