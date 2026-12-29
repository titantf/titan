// MvM XP boost (#140): 2x XP on any MvM server, rising to 4x while every
// defender slot holds a human ("invite your friends"). Additive like the
// legacy boosts (`boosts.ts`): +100 % on MvM, ramping to +300 % at full.
//
// Only real players fill the server: a defender is a SteamID on the players'
// side (RED, or BLU on the normal maps of Attack on Teufort) in the live
// player list (`ServerLive.playerList`, plugin rows) that also has an
// open game session (`GamePresence`, Steam-authenticated humans). Robots,
// bots, SourceTV and spectators never count. The slots are the server's
// visible slots clamped to TF2's MvM limits, so a server reporting 1 or 2
// slots cannot be "full" with one player.
// Mirrored for display by `titan-economy/pure.sp` (Boosts_MvMPct).
import { GamePresenceModel } from "@hype/db";

import type { ObjectId } from "../core/types";

export const MVM_XP_BOOST = {
	/** Bonus ×100 on any MvM server (2x XP). */
	basePct: 100,
	/** Bonus ×100 while every defender slot holds a human (4x XP). */
	fullPct: 300,
	/** Most defenders TF2 allows (`tf_mvm_max_connected_players`, 10 on titan). */
	maxSlots: 10,
	/** Fewest slots the fill is measured against (TF2's default team size). */
	minSlots: 6,
	/** The ramp moves in steps of this bonus ×100. */
	stepPct: 10,
} as const;

const RED = 2;
const BLU = 3;

export interface MvmFill {
	/** Humans on the players' side with an open session. */
	defenders: number;
	/** The server's visible slots (A2S / `sv_visiblemaxplayers`); 0 = unknown. */
	slots: number;
}

/** Defender slots the fill is measured against: the visible slots, clamped (unknown = the most). */
export function mvmSlots(slots: number): number {
	const { maxSlots, minSlots } = MVM_XP_BOOST;
	if (!(slots > 0)) {
		return maxSlots;
	}
	return Math.min(maxSlots, Math.max(minSlots, Math.floor(slots)));
}

/**
 * Bonus ×100 of the MvM boost: `basePct` up to half the slots, then a linear
 * ramp in `stepPct` steps to `fullPct` when every slot holds a human.
 * 10 slots: 5 → +100, 6 → +140, 7 → +180, 8 → +220, 9 → +260, 10 → +300.
 */
export function mvmFillPct(fill: MvmFill): number {
	const { basePct, fullPct, stepPct } = MVM_XP_BOOST;
	const slots = mvmSlots(fill.slots);
	const defenders = Math.max(0, Math.floor(fill.defenders));
	if (defenders >= slots) {
		return fullPct;
	}
	const half = Math.floor(slots / 2);
	const above = Math.max(0, defenders - half);
	const steps = Math.floor(
		((fullPct - basePct) * above) / ((slots - half) * stepPct)
	);
	return basePct + steps * stepPct;
}

/** True when every defender slot holds a human. */
export const mvmFull = (fill: MvmFill): boolean =>
	mvmFillPct(fill) === MVM_XP_BOOST.fullPct;

interface LiveRow {
	steamId?: string | null;
	team?: number | null;
}

/**
 * Humans defending on the server: open sessions that are on the players' side
 * in the live player list. On an `mvm_` map that is RED. On any other map
 * (Attack on Teufort) it can be BLU: the side with the most humans. Without
 * plugin rows (old plugin, list not reported yet) the open sessions alone count.
 */
export async function loadMvmFill(
	serverId: ObjectId,
	live: {
		map?: string | null;
		playerList?: LiveRow[] | null;
		slots?: number | null;
	} | null
): Promise<MvmFill> {
	const open = await GamePresenceModel.distinct("steamId", {
		endedAt: null,
		serverId,
	});
	const present = new Set(open.map(String));
	const rows = (live?.playerList ?? []).filter((p) => Boolean(p.steamId));
	const onSide = (team: number) =>
		new Set(
			rows
				.filter((p) => p.team === team && present.has(String(p.steamId)))
				.map((p) => String(p.steamId))
		).size;
	const map = live?.map ?? "";
	const redOnly = !map || map.toLowerCase().includes("mvm_");
	const played = redOnly ? onSide(RED) : Math.max(onSide(RED), onSide(BLU));
	const defenders = rows.length === 0 ? present.size : played;
	return { defenders, slots: live?.slots ?? 0 };
}
