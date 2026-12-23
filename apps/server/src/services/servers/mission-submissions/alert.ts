// Tells staff that a mission waits for review: a card in the staff tickets
// channel on Discord (../../support/discord.ts), like a new screenshot for the
// photo wall. It links to the review page; the file stays on the site.
import {
	MISSION_REVIEW_HREF,
	type MissionSubmission,
} from "@hype/contracts/mission-submissions";

import { loadProfileCards } from "../../core/user-cards";
import {
	alertStaff,
	DISCORD_COLORS,
	type StaffAlert,
} from "../../support/discord";

export const missionAlert = (
	{ map, needsRafmod, title, version, waves }: MissionSubmission,
	playerName: string
): StaffAlert => ({
	color: DISCORD_COLORS.created,
	description: [
		`${title} on ${map}`,
		waves === 1 ? "1 wave" : `${waves} waves`,
		...(needsRafmod ? ["Needs rafmod"] : []),
	].join(". "),
	path: MISSION_REVIEW_HREF,
	title:
		version > 1
			? `New version of a Mission Maker mission from ${playerName}`
			: `New Mission Maker mission from ${playerName}`,
});

/** Never throws: the mission is in either way, and the staff list shows it. */
export async function alertNewMission(
	submission: MissionSubmission,
	userId: string
): Promise<void> {
	try {
		const card = (await loadProfileCards([userId])).get(userId);
		alertStaff(missionAlert(submission, card?.name || "a player"));
	} catch {
		// The count in the staff menu shows it too.
	}
}
