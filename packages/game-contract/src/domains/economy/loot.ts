// Economy domain: `economy.loot`, everything a player can pick up or search on
// a map. Re-exported by domains/economy.ts.
import { z } from "zod";
import { ObjectIdString } from "../../common";
import { defineEvent } from "../../registry";

export const LOOT_KINDS = [
	"item",
	"gems",
	"xpBadge",
	"xpVial",
	"crumpkin",
	"fragment",
	"faucet",
	"trashBag",
	"cardboardBox",
] as const;
export type LootKind = (typeof LOOT_KINDS)[number];

export const LOOT_SOURCES = [
	"death",
	"timer",
	"drop",
	"supplyDrop",
	"supplyChest",
	"vault",
	"faucet",
	"pinata",
	"trashBag",
	"cardboardBox",
] as const;
export type LootSource = (typeof LOOT_SOURCES)[number];

export const LootPayload = z
	.object({
		kind: z.enum(LOOT_KINDS),
		/** `looter` = the player who broke the faucet; `team` = a team mate of the looter. */
		role: z.enum(["looter", "team"]).default("team"),
		/** Faucet roll ticket from `GET /supply/faucet` (required for `kind: "faucet"`). */
		rollId: ObjectIdString.optional(),
		source: z.enum(LOOT_SOURCES).default("death"),
	})
	.refine((p) => p.kind !== "faucet" || p.rollId !== undefined, {
		message: "rollId is required for faucet loot",
		path: ["rollId"],
	});
export type LootPayload = z.infer<typeof LootPayload>;

export const LootItem = z.object({
	itemId: ObjectIdString,
	name: z.string(),
	quality: z.string(),
});

export const LootResult = z.object({
	granted: z.object({
		cents: z.number().int().min(0),
		gems: z.number().int().min(0),
		items: z.array(LootItem),
		luckycoins: z.number().int().min(0),
		/** XP actually added to the score (boosted where the reward is boosted). */
		xp: z.number().int().min(0),
	}),
	kind: z.enum(LOOT_KINDS),
	/** Why nothing was granted (`NO_DROP`: the timer roll missed; `NO_ITEM`: empty catalog). */
	skipped: z.string().optional(),
});
export type LootResult = z.infer<typeof LootResult>;

export const economyLoot = defineEvent({
	class: "value",
	description:
		"A player picked up loot (floor gems/badges/vials, supply drop/chest fragments, faucet XP, item drops), searched a trash bag or cardboard box, or 20 minutes of their play time went by (it carries over map changes). The server rolls every amount with fair RNG (gems: 50 % a boosted gem drop, else 1 lucky coin; xpBadge 100–250 XP; xpVial 1 000–50 000 XP; timer items 1/30, 1/20 on weekends, and when that misses a trading card 1/15, 1/10 on weekends; on top of either a blueprint 1/12, 1/8 on weekends; a player behind on their weekly drops, 7 over 14 hours of active play, gets an item or a card when all of these miss), enforces hourly caps per kind (`LOOT_CAP`) and grants through the reward kernel. `faucet` needs the roll ticket of `GET /supply/faucet`; each player claims a ticket once and only the first claimer may be `looter`. Source `pinata` is not rolled: each piece is 1 gem or 200 XP without boosts, taken off the fixed total of the Piñata hung on this server (`PINATA_EMPTY` when none is left) and outside the hourly caps. `trashBag` and `cardboardBox` (source = the kind) are containers a player searched on the map: one roll on the table of the kind gives gems or a lucky coin, XP, a trading card or an item.",
	domain: "economy",
	emitters: ["titan-supply", "titan-economy"],
	// One player alone can pick up a whole supply drop: about 100 pieces in a minute (#5311).
	limits: { perPlayerPerMinute: 120, perServerPerMinute: 600 },
	payload: LootPayload,
	result: LootResult,
	type: "economy.loot",
});
