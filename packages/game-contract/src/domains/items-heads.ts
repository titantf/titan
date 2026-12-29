// Domain contract: items, heads taken from MvM robots (#883; owned by the
// items domain, ARCHITECTURE.md §15.2).
//
// A robot destroyed in Mann vs. Machine can leave its head on the ground
// (titan-mvm). The defender who walks over it keeps it: the plugin sends
// `items.head.keep` with the robot's class and size and the server adds a real
// inventory copy. The catalog definition is one StoreItem per class and size
// ("Giant Soldier Robot Head"), type `ROBOT_HEAD_ITEM_TYPE`, found by
// `weaponKey` `head:<size>:<classType>` (`head:buster` for a Sentry Buster).
// A beaten Freak Fortress boss leaves its head the same way (#4163): size `ff2`
// with the boss's name, `head:ff2:<boss>`. A Slender Fortress boss gives one to those who
// get away from it or stun it (#4593): size `sf`, `head:sf:<boss>`.
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { defineEvent } from "../registry";

/** What the head came from. */
export const ROBOT_HEAD_SIZES = [
	"robot",
	"giant",
	"boss",
	"buster",
	"ff2",
	"sf",
] as const;
export type RobotHeadSize = (typeof ROBOT_HEAD_SIZES)[number];

/** StoreItem `type` of every robot head definition. */
export const ROBOT_HEAD_ITEM_TYPE = "Robot Head";

/** A robot's head, as the plugin saw the robot. */
export const RobotHead = z.object({
	/** Only for `ff2` (the name in characters.cfg, "saxtonhale") and `sf` (the profile, "scp096"). */
	boss: z.string().min(1).max(48).optional(),
	/** TF2 class (TFClassType): 1 Scout, 2 Sniper, 3 Soldier, 4 Demoman, 5 Medic, 6 Heavy, 7 Pyro, 8 Spy, 9 Engineer. */
	classType: z.number().int().min(1).max(9),
	size: z.enum(ROBOT_HEAD_SIZES),
});
export type RobotHead = z.infer<typeof RobotHead>;

export const itemsHeadKeep = defineEvent({
	class: "value",
	description:
		"A player walked over the head that a destroyed MvM robot, a beaten Freak Fortress boss or a stunned Slender Fortress boss left on the ground, or got away from a Slender Fortress boss and took its head (titan-mvm): add it to their Titan inventory as a real copy. The definition is the StoreItem of `weaponKey` `head:<size>:<classType>`, `head:buster`, `head:ff2:<boss>` or `head:sf:<boss>` (type `Robot Head`, created on first keep), and the found-items inbox shows the copy once. A boss without a head is refused with `ITEM_NOT_FOUND`, a boss head over the daily limit with `DAILY_LIMIT`. Returns the new inventory row and the name and rarity for the chat line.",
	domain: "items",
	emitters: ["titan-mvm"],
	limits: { perPlayerPerMinute: 6 },
	payload: RobotHead.strict(),
	result: z.object({
		inventoryId: z.string(),
		name: z.string(),
		/** Rarity (`ITEM_RARITY_ORDER`). */
		quality: z.string(),
	}),
	type: "items.head.keep",
});
