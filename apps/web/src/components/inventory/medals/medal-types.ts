import type { MedalProgress } from "@hype/contracts/medal-progress";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import type {
	PlayerSeasonsResponse,
	SeasonBadgeKind,
	SeasonDto,
} from "@hype/contracts/progression";

import type { SeasonLook } from "@/components/seasons/season-look";

/* The medal collection's shapes (medal-catalog.ts builds them). */

export type MedalFamily =
	| "career"
	| "prestige"
	| "season"
	| "pass"
	| "collector"
	| "rebirth"
	| "season-end"
	| "season-rank"
	| "legacy"
	| "contributor"
	| "donor"
	| "years"
	| "smissmas"
	| "secret-santa"
	| "challenges"
	| "contracts";

/** How the 2D badge (the fallback and the small tile) is drawn. */
export type MedalArt =
	| { kind: "level"; level: "career" | "season" | "pass"; value: number }
	| {
			kind: "collector";
			of: "items" | "cards";
			value: number;
			complete: boolean;
	  }
	| { kind: "rebirth"; rebirths: number }
	| { kind: "season-end"; badge: SeasonBadgeKind; season: SeasonLook }
	| { kind: "season-rank"; place: number; season: SeasonLook }
	| { kind: "legacy"; generation: 1 | 2 | 3; year: number | null }
	/** The families of medal-kit.ts, by key, with the number they carry. */
	| { kind: "family"; key: string; number: number | null };

export interface Medal {
	/** The 2D drawing of the same medal. */
	art: MedalArt;
	/** One line on when or where it was earned ("Season 3 and Season 5"). */
	detail: string | null;
	earned: boolean;
	family: MedalFamily;
	/** How to earn it, in a sentence. */
	how: string;
	/** Stable and URL safe: the open medal is kept in the address (?medal=). */
	id: string;
	/** The 3D model's key (`extras.badge`). */
	model: string;
	name: string;
	/** The number the site draws on the model (levels), if any. */
	number?: number;
	/** The place on a season rank medal's face ("#37"). */
	place?: number;
	/**
	 * The season the medal belongs to, for its colour: a past season keeps
	 * its own, never the running season's.
	 */
	season?: SeasonLook;
	/** The enlist year on a Titan 2 Legacy medal's clasp. */
	year?: number | null;
}

export interface MedalGroup {
	/** Earned medals in this group. */
	earned: number;
	family: MedalFamily;
	medals: Medal[];
	/** A line under the heading. */
	note: string;
	title: string;
}

/** What the collection is built from (null: not readable, or none). */
export interface MedalSources {
	/** Owned flair ids and the Titan 2 join year (a profile's: the legacy medals only). */
	flair: { badgeYear: number | null; owned: readonly string[] } | null;
	levels: PlayerLevelsResponse | null;
	/**
	 * Progress toward the family medals: GET /api/medals/progress (your own),
	 * or GET /api/medals/players/:steamId (a profile's, `tierOnly`).
	 */
	progress: MedalProgress | null;
	/** Every season (GET /api/progression/seasons), for colours and names. */
	seasonList: readonly SeasonDto[];
	seasons: PlayerSeasonsResponse | null;
	/** The donor total is only the start of its tier (anyone's profile). */
	tierOnly?: boolean;
	/** Whole years with Titan, worked out on the server (null: not known). */
	years: number | null;
}

export function group(
	family: MedalFamily,
	title: string,
	note: string,
	medals: Medal[]
): MedalGroup {
	return {
		earned: medals.filter((m) => m.earned).length,
		family,
		medals,
		note,
		title,
	};
}

/** A stand-in season before Season 1: the default colours. */
export const NO_SEASON: SeasonLook = {
	endsAt: "",
	name: "",
	number: 0,
	startsAt: "",
	status: "frozen",
};
