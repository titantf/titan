// How an event's own campaign (#1495) stands for the viewer. Pure, no React.
import { timeLeft } from "@/components/challenges/campaign/campaign-model";

import type { EventChallenge } from "./types";

/** When the event runs, and whether it was taken off. */
export interface CampaignTimes {
	deleted?: boolean;
	endsAt: string;
	/** The other dates of a repeating event, the first one first. */
	series?: readonly { deleted: boolean; startAt: string }[];
	startAt: string;
}

export interface CampaignState {
	kind: "locked" | "open" | "over";
	text: string;
}

type Pack = Pick<EventChallenge, "campaign"> &
	Partial<Pick<EventChallenge, "expiresAt" | "unlockAt">>;

/**
 * Where the campaign goes on after this date of the event, or null when it is
 * over: the server moves it to the next date when that starts (#5337).
 */
function goesOn(
	{ expiresAt, unlockAt }: Pack,
	series: CampaignTimes["series"],
	nowMs: number
): string | null {
	const started = unlockAt && !timeLeft(unlockAt, nowMs);
	if (started && expiresAt && timeLeft(expiresAt, nowMs)) {
		return "The campaign is open on another date of this event now.";
	}
	const next = series?.find(
		(date) => !date.deleted && timeLeft(date.startAt, nowMs)
	);
	return next
		? `The campaign opens again with the next one, in ${timeLeft(next.startAt, nowMs)}.`
		: null;
}

export function campaignState(
	pack: Pack,
	{ deleted, endsAt, series, startAt }: CampaignTimes,
	nowMs: number
): CampaignState {
	const left = timeLeft(endsAt, nowMs);
	if (deleted || !left) {
		const more = goesOn(pack, series, nowMs);
		if (more) {
			return {
				kind: "locked",
				text: `This date ${deleted ? "is cancelled" : "is over"}. ${more}`,
			};
		}
		return {
			kind: "over",
			text: "This campaign is over. Nothing counts any more, and players keep what they finished.",
		};
	}
	const wait = timeLeft(startAt, nowMs);
	if (wait) {
		return {
			kind: "locked",
			text: `Opens when the event starts, in ${wait}. Join the event server then to get it.`,
		};
	}
	return pack.campaign?.joined
		? { kind: "open", text: `Ends in ${left}. It counts on the event server.` }
		: {
				kind: "locked",
				text: `Join the event server to unlock. Ends in ${left}.`,
			};
}
