"use client";

import type { AdminBadge } from "@hype/contracts/admin-xp";
import type { ContributorLevel } from "@hype/contracts/contributor-levels";
import type { DonorLevel } from "@hype/contracts/donor-levels";
import type { CommunityLevel } from "@hype/contracts/role-levels";

import { teamXpSources } from "@/components/admin-xp/profile-xp-sources";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import type { BadgeLadderRequest } from "@/components/badges/badge-window-store";
import { staffLadder } from "@/components/badges/staff-levels-model";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";
import { formatNumberFull } from "@/lib/format";

/** A level badge's picture on the card (px), as big as a medal's. */
const ART = 52;

/** A level of the card: where it comes from, and what its list adds. */
export interface StaffShelf {
	extra?: BadgeLadderRequest["extra"];
	source: Exclude<BadgeLadderRequest["source"], { kind: "pass" }>;
}

/** The levels a player has outside the game; null or absent for none. */
export interface StaffLevels {
	/** A staff member's Team level (rank, level, XP). */
	adminBadge?: AdminBadge | null;
	/** From GitHub work; null when hidden too. */
	contributorLevel?: ContributorLevel | null;
	/** The level only, never the total. */
	donorLevel?: DonorLevel | null;
	/** Hero, YouTube and Twitch levels (#1431). */
	roleLevels?: readonly CommunityLevel[];
}

/** A shelf for each level the player has. */
export function staffShelves({
	adminBadge,
	contributorLevel,
	donorLevel,
	roleLevels = [],
}: StaffLevels): StaffShelf[] {
	const list: StaffShelf[] = [];
	if (adminBadge) {
		list.push({
			extra: teamXpSources(adminBadge),
			source: { badge: adminBadge, kind: "team" },
		});
	}
	if (contributorLevel) {
		list.push({ source: { kind: "contributor", level: contributorLevel } });
	}
	if (donorLevel) {
		list.push({ source: { kind: "donor", level: donorLevel } });
	}
	for (const { level, role } of roleLevels) {
		list.push({ source: { kind: role, level } });
	}
	return list;
}

/**
 * One shelf of level badges (#1333) on the profile's Medals card: the Team
 * levels of a staff member or the levels of a role (contributor, donor, Hero,
 * YouTube, Twitch), every one reached, the current one first. Each opens the
 * badge window (#1430) on it, with the full list of levels.
 */
export function StaffLevelShelfView({
	shelf,
	who,
}: {
	shelf: StaffShelf;
	/** Whose badges: "You", or the player's name. */
	who: string;
}) {
	const ladder = staffLadder(shelf.source);
	const reached = ladder.steps.slice(0, ladder.current + 1).reverse();
	const id = `profile-medals-${ladder.id}-levels`;
	return (
		<section aria-labelledby={id} className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-2">
				<h3 className="font-semibold text-xs" id={id}>
					{ladder.title}
				</h3>
				<span className="text-muted-foreground text-xs tabular-nums">
					{formatNumberFull(reached.length)}
				</span>
			</div>
			<ul className="grid grid-cols-4 gap-1 sm:grid-cols-8 lg:grid-cols-4">
				{reached.map((step) => (
					<li className="flex min-w-0" key={step.key} title={step.caption}>
						<BadgeTrigger
							className="flex w-full min-w-0"
							request={{ ...shelf, selected: step.key, who }}
						>
							<span className="flex w-full flex-col items-center gap-1 rounded-md px-0.5 py-1 text-center transition-colors hover:bg-muted/60">
								<StaffLevelBadge {...step.target} decorative size={ART} />
								<span className="line-clamp-3 text-[11px] text-muted-foreground leading-tight">
									{step.caption.replace(" Lv ", " Lv\u00a0")}
								</span>
							</span>
						</BadgeTrigger>
					</li>
				))}
			</ul>
		</section>
	);
}

/** How many levels a shelf shows: every one reached. */
export const shelfCount = (shelf: StaffShelf): number =>
	staffLadder(shelf.source).current + 1;
