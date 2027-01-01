// The event tags that do something on the game server: `raid` (#383), a
// scheduled Legends raid on the event's Titan server
// (services/legends/raid-schedule.ts, titan-legends raids.sp), the timed
// effects of @hype/contracts/event-effects (event-effects-schedule.ts), and
// the numbered name tags of `agent-tags` (#384, ./agent-tags.ts). Only
// staff set or clear them: they are dropped from a player's tags, and a
// player's edit keeps whatever staff set.
import { isAgentTagsTag } from "@hype/contracts/agent-tags";
import { eventEffectOf } from "@hype/contracts/event-effects";

export const normalizeTags = (tags: string[]) => [
	...new Set(tags.map((t) => t.trim()).filter(Boolean)),
];

/** The tag in any case. */
export const RAID_TAG_RE = /^raid$/i;

export const RAID_TAG = "raid";

export const isRaidTag = (tag: string) => RAID_TAG_RE.test(tag.trim());

const isStaffTag = (tag: string) =>
	isRaidTag(tag) || isAgentTagsTag(tag) || eventEffectOf(tag) !== null;

/**
 * The tags to store: staff's as given; a player's without the staff ones, plus
 * those the event had (`previous`, empty for a new event).
 */
export function raidTagPolicy(
	tags: readonly string[],
	staff: boolean,
	previous: readonly string[] = []
): string[] {
	if (staff) {
		return [...tags];
	}
	return [
		...tags.filter((t) => !isStaffTag(t)),
		...previous.filter(isStaffTag).map((t) => t.trim().toLowerCase()),
	];
}
