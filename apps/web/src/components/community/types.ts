/**
 * Community goals (weekly + seasonal): the shapes the look kit draws.
 * Engineering's API matches these (see the community goals brief).
 */

export type CommunityMilestoneKind =
	| "credits"
	| "crate"
	| "boost"
	| "frame"
	| "badge"
	| "nameStyle"
	| "passXp";

export interface CommunityMilestone {
	kind: CommunityMilestoneKind;
	paidToYou: boolean;
	/** 50, 100, 150 (weekly) or 20 to 125 (season). */
	percent: number;
	reached: boolean;
	/** "500 credits", "Legendary chest", "48h XP boost for everyone". */
	reward: string;
	/** Past 100%: sits on the meter's overdrive section. */
	stretch?: boolean;
}

export interface CommunityContributor {
	amount: number;
	avatarUrl?: string | null;
	href?: string;
	name: string;
	rank: number;
}

export interface CommunityTrack {
	current: number;
	goal: number;
	id: string;
	label: string;
	unit: string;
}

export interface WeeklyGoalData {
	current: number;
	endsAt: string;
	goal: number;
	milestones: CommunityMilestone[];
	objective: string;
	/** How many players contributed. */
	players: number;
	title: string;
	top: CommunityContributor[];
	unit: string;
	/** Null when signed out. */
	you: { amount: number; qualifies: boolean; needed: number } | null;
}

export interface SeasonGoalData {
	/** The 60% server-wide XP boost, while it runs. */
	boostActiveUntil: string | null;
	milestones: CommunityMilestone[];
	/** The season meter: the average of the tracks' percents. */
	percent: number;
	/** SeasonLook-compatible. */
	season: { number: number; name: string; startsAt: string; endsAt: string };
	top: CommunityContributor[];
	/** Three tracks. */
	tracks: CommunityTrack[];
	you: { hours: number; qualifies: boolean; contributed: boolean } | null;
}
