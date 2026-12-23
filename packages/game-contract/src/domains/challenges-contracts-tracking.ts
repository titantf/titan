// challenges-contracts: what the player tracks on the in-game side panel
// (#748). One ordered list per player of open contracts, active quests and
// challenges and the Team Contract, shared with the website
// (`/api/progression/tracking`). The side panel is a KeyHintText of 255
// bytes, so at most TRACK_MAX items are tracked; untracked ones still count.
// - event `tracking.set` (Track / Untrack in the in-game menus);
// - section `tracking` (private): the list, open items only, in order.
// The legacy pins (`challenges.pin`, `quests.pin`, the hub's pin routes)
// land in the same list, and `pinned` in the old sections follows it.
// After changing this file run `bun run game:gen-sp` and `bun run --cwd packages/game-contract docs:gen`.
import { z } from "zod";

import { defineEvent, defineSection } from "../registry";

/** Most items the in-game side panel shows at once (KeyHintText: 255 bytes). */
export const TRACK_MAX = 4;

/** What a player can track: `team` (the Team Contract) has the id "team". */
export const TRACKED_KINDS = [
	"contract",
	"quest",
	"challenge",
	"team",
] as const;
export const TrackedKindSchema = z.enum(TRACKED_KINDS);
export type TrackedKind = z.infer<typeof TrackedKindSchema>;

export const TrackedRefSchema = z.object({
	/** Run id (contract), player quest id (quest), user challenge id (challenge) or "team". */
	id: z.string().min(1).max(32),
	kind: TrackedKindSchema,
});
export type TrackedRef = z.infer<typeof TrackedRefSchema>;

export const trackingSet = defineEvent({
	class: "progress",
	description: `Track (\`tracked: true\`) or untrack one of the player's open contracts, active quests or challenges, or the Team Contract (\`kind: "team"\`, \`id: "team"\`), from an in-game menu. Tracked items show on the side panel in the player's order (\`tracking\` section); untracked ones still count progress. \`TRACK_LIMIT\` when ${TRACK_MAX} are already tracked; \`NOT_FOUND\` when the item is not the player's or no longer open.`,
	domain: "challenges-contracts",
	// titan-challenges keeps `challenges.pin`, which lands in the same list.
	emitters: ["titan-contracts"],
	limits: { perPlayerPerMinute: 60 },
	payload: TrackedRefSchema.extend({ tracked: z.boolean() }),
	result: TrackedRefSchema.extend({ tracked: z.boolean() }),
	type: "tracking.set",
});

export const TrackingSectionSchema = z.object({
	/** A newly taken contract is tracked (when there is room). */
	autoTrack: z.boolean(),
	/** Tracked items, open ones only, in the player's side panel order. */
	items: z.array(TrackedRefSchema).max(TRACK_MAX),
	/** TRACK_MAX: the most items the side panel holds. */
	max: z.number().int().min(1),
});
export type TrackingSection = z.infer<typeof TrackingSectionSchema>;

export const trackingSection = defineSection({
	description: `What the player tracks on the side panel: at most ${TRACK_MAX} open contracts, quests, challenges and the Team Contract (\`team\`), in the player's order. Plugins draw only tracked items; with the side panel on Auto (setting \`sidePanel\`) the closest to complete comes first. Untracked ones still count. Changed by \`tracking.set\`, the legacy pins and the website.`,
	domain: "challenges-contracts",
	name: "tracking",
	schema: TrackingSectionSchema,
	visibility: "private",
});
