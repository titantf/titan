// server-admin: the `banlifts` server section (#5086): which accounts had a
// ban lifted lately, so a game server also takes away the ban that only it has
// (titan-admin/localbans.sp).
import { BanModel } from "@hype/db";
import { onServerFilter } from "@hype/db/lib/server-scope";
import {
	BAN_LIFTS_SECTION_DAYS,
	BAN_LIFTS_SECTION_MAX,
	type BanLiftsSection,
} from "@hype/game-contract";
import { log } from "evlog";
import type { z } from "zod";

import type { GameServerCtx } from "../core/types";
import { toUnix } from "./util";

const DAY_MS = 86_400_000;

/** Official servers only: who was banned is for our staff, not for other owners. */
export async function banLiftsSectionBody(
	server: Pick<GameServerCtx, "_id" | "tags" | "trust">,
	now = new Date()
): Promise<z.infer<typeof BanLiftsSection>> {
	if (server.trust !== "official") {
		return { accounts: {} };
	}
	const since = new Date(now.getTime() - BAN_LIFTS_SECTION_DAYS * DAY_MS);
	const found = await BanModel.find(
		{
			...onServerFilter(server),
			revokedAt: { $gte: since },
		},
		{ revokedAt: 1, steamId: 1 }
	)
		.sort({ revokedAt: -1 })
		.limit(BAN_LIFTS_SECTION_MAX + 1)
		.lean<{ revokedAt: Date; steamId: string }[]>();
	const rows = found.slice(0, BAN_LIFTS_SECTION_MAX);
	if (found.length > rows.length) {
		log.warn({
			action: "banlifts.section.capped",
			max: BAN_LIFTS_SECTION_MAX,
			server: String(server._id),
		});
	}
	const accounts: Record<string, number> = {};
	for (const row of rows) {
		// The newest lift of an account comes first.
		accounts[row.steamId] ??= toUnix(row.revokedAt) ?? 0;
	}
	return { accounts };
}
