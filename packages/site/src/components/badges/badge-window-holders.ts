import {
	type PlayerLevel,
	usePlayerLevels,
} from "@/components/progression/player-levels";
import { useMe } from "@/hooks/use-me";

import type { BadgeFamily } from "./badge-window-model";
import type { BadgeFamilyRequest } from "./badge-window-store";

// Whose badges the badge window (#773) shows, and the viewer's beside them.

/** Whose badges these are, and their levels as far as they are known. */
export interface Holder {
	career: number;
	/** "You", or the player's name. */
	name: string;
	place: number | null;
	rebirths: number;
	/** Null: no season level (no XP this season, or private). */
	season: number | null;
	seasonNumber: number | null;
	self: boolean;
}

function holderOf(
	levels: readonly PlayerLevel[],
	fallback: { career: number; rebirths: number; season: number | null },
	name: string,
	self: boolean
): Holder {
	const career = levels.find((l) => l.kind === "career");
	const read = levels.find((l) => l.kind === "season");
	// A season board's row gives its own level (a past season's, maybe);
	// the board place read here is the running season's, so it goes with
	// the running season's level only.
	const season = fallback.season ?? read?.level ?? null;
	const same = read !== undefined && read.level === season;
	return {
		career: career?.level ?? fallback.career,
		name,
		place: same ? (read.place ?? null) : null,
		rebirths: career?.rebirths ?? fallback.rebirths,
		season,
		seasonNumber: same ? (read.season ?? null) : null,
		self,
	};
}

/** The level a family counts: career level, season level or rebirths. */
export function familyValue(
	family: BadgeFamily,
	holder: Holder
): number | null {
	if (family === "career") {
		return holder.career;
	}
	if (family === "season") {
		return holder.season;
	}
	return holder.rebirths;
}

/**
 * Whose badges the window shows, and the viewer's own beside them. No player
 * and no level given: the viewer's own (the rebirth page). A level without a
 * player: someone whose profile is private.
 */
function holderSteamId(
	request: BadgeFamilyRequest,
	meSteamId: string | null
): string | null {
	if (request.steamId) {
		return request.steamId;
	}
	return (request.career ?? null) === null ? meSteamId : null;
}

export function useHolders(request: BadgeFamilyRequest): {
	holder: Holder | null;
	viewer: Holder | null;
} {
	const me = useMe().data ?? null;
	const meSteamId = me?.user.steamId ?? null;
	const career = request.career ?? null;
	const steamId = holderSteamId(request, meSteamId);
	const self = steamId !== null && steamId === meSteamId;
	const levels = usePlayerLevels({
		career: career ?? me?.level ?? 1,
		rebirths: request.rebirths ?? me?.rebirths,
		steamId,
	});
	const viewerLevels = usePlayerLevels({
		career: me?.level ?? 1,
		rebirths: me?.rebirths,
		steamId: steamId === meSteamId ? null : meSteamId,
	});
	const holder =
		steamId !== null || career !== null
			? holderOf(
					levels,
					{
						career: career ?? 1,
						rebirths: request.rebirths ?? 0,
						season: request.season ?? null,
					},
					self ? "You" : (request.name ?? "This player"),
					self
				)
			: null;
	const viewer =
		me && !self
			? holderOf(
					viewerLevels,
					{ career: me.level, rebirths: me.rebirths ?? 0, season: null },
					"You",
					true
				)
			: null;
	return { holder, viewer };
}
