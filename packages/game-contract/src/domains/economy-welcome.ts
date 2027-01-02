// The welcome boost (#1716): the notice of the join that starts it, and of the
// starting credits once a new player gets them. What runs now is `profile.welcomeBoost` (../foundation.ts).
import { z } from "zod";

import { UnixSeconds } from "../common";

/**
 * Notice of a welcome boost that starts with this `session.start` (in its
 * batch answer), or of the starting credits, paid with a `counters.delta`. The player is often still loading then: titan-api keeps it
 * and shows it once they are in. Payload `WelcomeBoostNotice`.
 */
export const ECONOMY_WELCOME_BOOST_NOTICE = "economy.welcomeBoost";

export const WelcomeBoostNotice = z.object({
	days: z.number().int().min(1),
	/** `new`: first join ever. `returning`: back after a long break. */
	kind: z.enum(["new", "returning"]),
	/** Extra XP in percent. */
	pct: z.number().int().min(0),
	/** The chat line, ready to show: what they get and until when, in their own time zone. */
	text: z.string(),
	until: UnixSeconds,
});
export type WelcomeBoostNotice = z.infer<typeof WelcomeBoostNotice>;

/**
 * The same notice for chests and Pet Eggs that opened by themselves (#2281).
 * The level-up panel that waits for its chest shows `opened` (#7029), and the
 * server reads "<player> has unboxed: <item>" (#7055). `text` is for the player
 * alone: why something stayed closed.
 */
export const AutoOpenedNotice = z.object({
	opened: z.object({
		/** How many opened; 0: they stayed closed, `text` says why. */
		count: z.number().int().min(0),
		/** Per chest name what came out, the best item first. */
		items: z.array(
			z.object({
				/** The chest: "Rare Chest". */
				from: z.string(),
				/** How many items they gave. */
				given: z.number().int().min(1),
				/** The best item, without its quality. */
				name: z.string(),
				/** How many of these chests opened. */
				qty: z.number().int().min(0),
				quality: z.string(),
			})
		),
		kind: z.enum(["chests", "eggs"]),
		/** Items that came out besides the best one: "and 3 more". */
		more: z.number().int().min(0),
	}),
	/** A chat line for the player alone, ready to show. */
	text: z.string(),
});
export type AutoOpenedNotice = z.infer<typeof AutoOpenedNotice>;
