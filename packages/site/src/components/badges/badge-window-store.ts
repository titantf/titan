// The badge window (#773) and the badges that open it meet here, so a level
// chip on every row can open the one window without loading its code. The
// window is mounted once (BadgeWindowHost, in the site's providers).

import type { AdminBadge } from "@hype/contracts/admin-xp";
import type { ContributorLevel } from "@hype/contracts/contributor-levels";
import type { DonorLevel } from "@hype/contracts/donor-levels";
import type { CommunityRole } from "@hype/contracts/role-levels";
import type { ReactNode } from "react";

import type { BadgeSheet } from "./badge-sheet";
import type { BadgeFamily } from "./badge-window-model";

/** Whose badges, and what is known of them already (the rest is read). */
export interface BadgeFamilyRequest {
	/** Career level since the last rebirth, as the chip showed it. */
	career?: number | null;
	family: BadgeFamily;
	name?: string | null;
	rebirths?: number | null;
	/** Level in the running season. */
	season?: number | null;
	/** Key of the badge that was pressed; the current one without it. */
	selected?: string;
	/** The badge's owner; none for the viewer's own (the rebirth page). */
	steamId?: string | null;
}

/** A level kept outside the game, as the profile's payload has it. */
export type LadderSource =
	| { badge: AdminBadge; kind: "team" }
	| { kind: "contributor"; level: ContributorLevel }
	| { kind: "donor"; level: DonorLevel }
	| { kind: CommunityRole; level: number }
	| { kind: "pass"; level: number };

/** A team, role (contributor, donor, Hero...) or battle pass level (#1430). */
export interface BadgeLadderRequest {
	/** One more section under the list (where the team XP came from). */
	extra?: ReactNode;
	/** Key of the level that was pressed; the current one without it. */
	selected?: string;
	source: LadderSource;
	/** Whose level: "You", or the player's name. */
	who: string;
}

/** Any other badge (#1430): it brings what the window shows of it. */
export interface BadgeSheetRequest {
	/** What the press does, for screen readers: "show every donor medal". */
	hint: string;
	/** Which badges: "medal:years", "medal:legacy", ... */
	kind: string;
	/** Built when the window opens, so a row of chips builds nothing. */
	sheet: () => BadgeSheet;
}

export type BadgeWindowRequest =
	| BadgeFamilyRequest
	| BadgeLadderRequest
	| BadgeSheetRequest;

/** Which badges a request opens, in one word (for tests and styles). */
export function requestKind(request: BadgeWindowRequest): string {
	if ("family" in request) {
		return request.family;
	}
	return "source" in request ? request.source.kind : request.kind;
}

type Listener = (request: BadgeWindowRequest) => void;
const listeners = new Set<Listener>();
let preload: (() => void) | null = null;

/** Opens the window; false when none is mounted (the desktop app). */
export function openBadgeWindow(request: BadgeWindowRequest): boolean {
	for (const listener of listeners) {
		listener(request);
	}
	return listeners.size > 0;
}

/** True once a window is mounted, so a badge can show it is pressable. */
export const badgeWindowReady = (): boolean => listeners.size > 0;

/** Starts the window's download (a badge was pointed at or focused). */
export function preloadBadgeWindow(): void {
	preload?.();
}

/** The mounted window listens here; the returned function stops it. */
export function onBadgeWindowOpen(
	listener: Listener,
	load: () => void
): () => void {
	listeners.add(listener);
	preload = load;
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) {
			preload = null;
		}
	};
}
