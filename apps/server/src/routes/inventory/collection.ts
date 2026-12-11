// Collection book / checklist (load_collection.php,
// load_available_items_for_collection.php).
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentProfile,
	notFound,
	requireUser,
	validate,
} from "../../lib/http";
import {
	availableForCollection,
	collectionBook,
} from "../../services/inventory";
import { findProfile, idParam, ownerView, privateInventory } from "./shared";

export const collectionRoutes = new Hono<AppEnv>()
	/** load_available_items_for_collection.php */
	.get(
		"/collection/available/:id",
		requireUser,
		validate("param", idParam),
		async (c) => {
			const profile = currentProfile(c);
			const items = await availableForCollection(
				profile.userId,
				c.req.valid("param").id
			);
			if (!items) {
				throw notFound("Item not found.");
			}
			return c.json({ items });
		}
	)

	/** load_collection.php — `view=book` (slotted) or `checklist` (owned). */
	.get(
		"/collection/:user",
		validate(
			"query",
			z.object({ view: z.enum(["book", "checklist"]).default("book") })
		),
		async (c) => {
			const { view } = c.req.valid("query");
			const profile = await findProfile(c, c.req.param("user"));
			if (!profile) {
				throw notFound("This collection does not exist.");
			}
			const owner = ownerView(profile, c.get("profile"));
			// The checklist exposes inventory contents → respect private inventories.
			if (view === "checklist" && owner.privateInventory && !owner.isOwner) {
				throw privateInventory(profile.name);
			}
			const book = await collectionBook(profile.userId, view, owner.isOwner);
			return c.json({ ...book, owner, view });
		}
	);
