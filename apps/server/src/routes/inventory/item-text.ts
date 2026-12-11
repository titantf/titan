// A player's own text of a blank text item (Hud Title, Join, Join Team and
// Leave Message, Death Card, Spectator and Dead Tag; @hype/contracts
// item-effects). The text is shown to other players in game, so the service
// checks ownership, that the item is blank and the shared text rules; the
// body is only a string.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { requireUser, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	clearItemText,
	getItemText,
	setItemText,
} from "../../services/inventory";
import { idParam, itemActionLimit, me } from "./shared";

const TEXT_ERRORS = [
	{ code: "ITEM_NOT_FOUND", status: 404 },
	{ code: "NOT_A_TEXT_ITEM", status: 400 },
	{ code: "NOT_BLANK", status: 400 },
];

const textView = z.object({
	editable: z.boolean(),
	function: z.string(),
	itemId: z.string(),
	text: z.string().nullable(),
});

/** Generous transport cap; the type's own limit is checked by the service. */
const textBody = z.object({ text: z.string().max(400) });

export const itemTextRoutes = new Hono<AppEnv>()
	.get(
		"/items/:id/text",
		describe({
			errors: TEXT_ERRORS,
			response: textView,
			summary: "Your own text of a blank text item",
			tags: ["inventory"],
		}),
		requireUser,
		validate("param", idParam),
		async (c) => c.json(await getItemText(me(c), c.req.valid("param").id))
	)
	.put(
		"/items/:id/text",
		describe({
			description:
				"Sets the text a blank title, tag, message or death card shows in game. Checked against the type's length, plain text rules and the staff imitation blocklist.",
			errors: [...TEXT_ERRORS, { code: "INVALID_TEXT", status: 400 }],
			response: textView,
			summary: "Write your own text on a blank text item",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		validate("param", idParam),
		validate("json", textBody),
		async (c) =>
			c.json(
				await setItemText(
					me(c),
					c.req.valid("param").id,
					c.req.valid("json").text
				)
			)
	)
	.delete(
		"/items/:id/text",
		describe({
			errors: TEXT_ERRORS,
			response: textView,
			summary: "Remove your own text from a blank text item",
			tags: ["inventory"],
		}),
		requireUser,
		itemActionLimit,
		validate("param", idParam),
		async (c) => c.json(await clearItemText(me(c), c.req.valid("param").id))
	);
