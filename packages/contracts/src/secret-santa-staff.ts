/**
 * Secret Santa staff tools (`/api/secret-santa/admin/*`): the response types
 * the staff panel of the event page reads. No imports beyond types.
 */
import type {
	SantaEventView,
	SantaScheduleKey,
	SantaThreadRole,
} from "./secret-santa";

export interface SantaNumbers {
	confirmed: number;
	dropped: number;
	grinches: number;
	joined: number;
	matched: number;
	opened: number;
	returned: number;
	wrapped: number;
}

export interface SantaStaffOverview {
	/** Root can still change these times (they have not passed). */
	editable: SantaScheduleKey[];
	event: SantaEventView | null;
	numbers: SantaNumbers | null;
	/** Seed of the match shuffle, shown once players are matched. */
	seed: string | null;
}

export interface SantaGrinchRow {
	/** Ban id. */
	id: string;
	liftedAt: string | null;
	liftReason: string | null;
	name: string;
	steamId: string;
	until: string;
	year: number;
}

export interface SantaStaffMessage {
	author: string;
	createdAt: string;
	from: SantaThreadRole;
	id: string;
	text: string;
}
export interface SantaStaffThread {
	closed: boolean;
	id: string;
	items: SantaStaffMessage[];
	recipient: string;
	reportedAt: string | null;
	santa: string;
}
