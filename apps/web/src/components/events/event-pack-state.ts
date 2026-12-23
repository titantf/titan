// How an event's own campaign (#1495) stands for the viewer. Pure, no React.
import { timeLeft } from "@/components/challenges/campaign/campaign-model";

import type { EventChallenge } from "./types";

/** When the event runs, and whether it was taken off. */
export interface CampaignTimes {
	deleted?: boolean;
	endsAt: string;
	startAt: string;
}

export interface CampaignState {
	kind: "locked" | "open" | "over";
	text: string;
}

export function campaignState(
	pack: Pick<EventChallenge, "campaign">,
	{ deleted, endsAt, startAt }: CampaignTimes,
	nowMs: number
): CampaignState {
	const left = timeLeft(endsAt, nowMs);
	if (deleted || !left) {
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
