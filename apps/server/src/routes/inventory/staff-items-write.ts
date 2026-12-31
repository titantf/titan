// Staff Items manager and Item Editor: the write routes (mounted by
// ./staff-items.ts under /api/inventory/admin). Editing is open to admins
// for the presentation fields only: the services refuse any other field
// (403 ITEM_FIELD_FORBIDDEN), whatever the request says. Creating, retiring,
// restoring, duplicating, reverting and bulk actions are for the owner role.
// There is no delete route.
import { staffReasonSchema } from "@hype/contracts/admin";
import type {
	StaffItemBulkInput,
	StaffItemSaveInput,
} from "@hype/contracts/staff-items";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppContext,
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { logStaffAction } from "../../services/admin/logs";
import type { ItemActor } from "../../services/inventory/staff-items/audit";
import {
	bulkStaffItems,
	duplicateStaffItem,
	setStaffItemRetired,
} from "../../services/inventory/staff-items/lifecycle";
import {
	createStaffItem,
	revertStaffItemChange,
	updateStaffItem,
} from "../../services/inventory/staff-items/mutations";
import {
	createItemFromSubmission,
	draftFromSubmission,
	proposeItemForSubmission,
} from "../../services/inventory/staff-items/submission";
import { actorOf, idParam, isRoot } from "../admin/shared";
import {
	bulkResultSchema,
	bulkSchema,
	createSchema,
	draftSchema,
	itemResultSchema,
	revertSchema,
	saveResultSchema,
	updateSchema,
} from "./staff-items-schemas";

const TAGS = ["inventory"];
const NOT_FOUND = { code: "ITEM_NOT_FOUND", status: 404 };
const SAVE_ERRORS = [
	{ code: "ITEM_FIELD_FORBIDDEN", status: 403 },
	{ code: "ITEM_FUNCTION_UNKNOWN", status: 400 },
	{ code: "ITEM_KIND_UNKNOWN", status: 400 },
	{ code: "ITEM_KIND_MISMATCH", status: 400 },
	{ code: "ITEM_SLOT_UNKNOWN", status: 400 },
	{ code: "ITEM_SLOT_TYPE_MISMATCH", status: 400 },
	{ code: "ITEM_LEVELS_INVALID", status: 400 },
	{ code: "ITEM_SALE_WINDOW_INVALID", status: 400 },
	{ code: "ITEM_PRICE_INVALID", status: 400 },
	{ code: "REASON_REQUIRED", status: 400 },
	{ code: "ITEM_CONFIRM_FREE", status: 409 },
	{ code: "ITEM_CONFIRM_OWNED", status: 409 },
];

const writeLimit = rateLimit({
	key: "inventory.staff-items.write",
	max: 60,
	windowMs: 60_000,
});
const bulkLimit = rateLimit({
	key: "inventory.staff-items.bulk",
	max: 10,
	windowMs: 60_000,
});

/**
 * The signed-in staff member as the item services see them (also the staff
 * vote, whose accept lists the item: ../admin/workshop-reviews).
 */
export function itemActor(c: AppContext): ItemActor {
	const actor = actorOf(c);
	return {
		id: String(actor.id),
		isRoot: isRoot(c),
		name: actor.name,
		role: String(currentUser(c).role ?? ""),
		steamId: actor.steamId,
	};
}

const changeParam = z.object({ changeId: objectId, id: objectId });
const submissionParam = z.object({ submissionId: objectId });

export const staffItemWriteRoutes = new Hono<AppEnv>()
	/**
	 * POST /admin/items (root): create an item. With `submissionId` the item
	 * is linked to that accepted workshop submission (one item per submission).
	 */
	.post(
		"/items",
		describe({
			errors: [
				...SAVE_ERRORS,
				{ code: "SUBMISSION_NOT_FOUND", status: 404 },
				{ code: "SUBMISSION_ALREADY_USED", status: 409 },
				{ code: "SUBMISSION_IN_REVIEW", status: 409 },
			],
			response: saveResultSchema,
			status: 201,
			summary: "Create a store item (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("json", createSchema),
		async (c) => {
			const input = c.req.valid("json") as StaffItemSaveInput;
			const result = input.submissionId
				? await createItemFromSubmission(
						itemActor(c),
						input,
						input.submissionId
					)
				: await createStaffItem(itemActor(c), input);
			return c.json(result, 201);
		}
	)
	/**
	 * POST /admin/items/bulk { action, ids, reason, sale? } (root): feature,
	 * unfeature, put on sale, end the sale or retire up to 100 items. One
	 * history row and one staff log line per item that changed.
	 */
	.post(
		"/items/bulk",
		describe({
			errors: [{ code: "BULK_SIZE", status: 400 }],
			response: bulkResultSchema,
			summary: "One action on many store items (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		bulkLimit,
		idempotent(),
		validate("json", bulkSchema),
		async (c) =>
			c.json(
				await bulkStaffItems(
					itemActor(c),
					c.req.valid("json") as StaffItemBulkInput
				)
			)
	)
	/**
	 * POST /admin/items/from-submission/:submissionId (root): the editor's
	 * starting values for a pending or accepted workshop item submission.
	 * Nothing is saved.
	 */
	.post(
		"/items/from-submission/:submissionId",
		describe({
			errors: [
				{ code: "SUBMISSION_NOT_FOUND", status: 404 },
				{ code: "SUBMISSION_NOT_AN_ITEM", status: 409 },
				{ code: "SUBMISSION_CLOSED", status: 409 },
			],
			response: draftSchema,
			summary: "Item draft prefilled from a workshop submission (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("param", submissionParam),
		async (c) => {
			const draft = await draftFromSubmission(
				c.req.valid("param").submissionId
			);
			await logStaffAction(
				actorOf(c),
				`opened an item draft from workshop submission "${draft.submission.title}" (${draft.submission.id})`
			);
			return c.json(draft);
		}
	)
	/**
	 * PUT /admin/items/from-submission/:submissionId (root): the values a
	 * pending submission goes live with when the staff vote accepts it. Clears
	 * the votes given so far.
	 */
	.put(
		"/items/from-submission/:submissionId",
		describe({
			errors: [
				...SAVE_ERRORS,
				{ code: "OWN_SUBMISSION", status: 403 },
				{ code: "SUBMISSION_NOT_FOUND", status: 404 },
				{ code: "SUBMISSION_NOT_AN_ITEM", status: 409 },
				{ code: "SUBMISSION_NOT_IN_REVIEW", status: 409 },
			],
			response: z.object({ reviewId: z.string() }),
			summary: "Set the values of a workshop item for the staff vote (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("param", submissionParam),
		validate("json", updateSchema),
		async (c) => {
			const { submissionId } = c.req.valid("param");
			const result = await proposeItemForSubmission(
				itemActor(c),
				c.req.valid("json") as StaffItemSaveInput,
				submissionId
			);
			await logStaffAction(
				actorOf(c),
				`set the values workshop submission ${submissionId} goes live with (staff vote ${result.reviewId})`
			);
			return c.json(result);
		}
	)
	/**
	 * PATCH /admin/items/:id (admin): change fields. Admins: name,
	 * description, image, custom type label, featured. Root: every field. A
	 * change to the price, the sale, the function, the quality or a trade flag
	 * needs `reason`; see the 409 codes for the confirmations. With `seen` a
	 * field that changed since the editor loaded it is refused.
	 */
	.patch(
		"/items/:id",
		describe({
			errors: [
				NOT_FOUND,
				...SAVE_ERRORS,
				{ code: "ITEM_CHANGED", status: 409 },
			],
			response: saveResultSchema,
			summary: "Edit a store item (admin: presentation, root: everything)",
			tags: TAGS,
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", updateSchema),
		async (c) =>
			c.json(
				await updateStaffItem(
					itemActor(c),
					c.req.valid("param").id,
					c.req.valid("json") as StaffItemSaveInput
				)
			)
	)
	/**
	 * POST /admin/items/:id/retire { reason } (root): out of the shop, the
	 * random drops and the reward pickers. Copies players own keep working.
	 */
	.post(
		"/items/:id/retire",
		describe({
			errors: [NOT_FOUND, { code: "ITEM_ALREADY_RETIRED", status: 409 }],
			response: itemResultSchema,
			summary: "Retire a store item (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json({
				item: await setStaffItemRetired(
					itemActor(c),
					c.req.valid("param").id,
					true,
					c.req.valid("json").reason
				),
			})
	)
	/** POST /admin/items/:id/restore { reason } (root): undo a retire. */
	.post(
		"/items/:id/restore",
		describe({
			errors: [NOT_FOUND, { code: "ITEM_NOT_RETIRED", status: 409 }],
			response: itemResultSchema,
			summary: "Restore a retired store item (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json({
				item: await setStaffItemRetired(
					itemActor(c),
					c.req.valid("param").id,
					false,
					c.req.valid("json").reason
				),
			})
	)
	/**
	 * POST /admin/items/:id/duplicate (root): a draft copy named "… (copy)",
	 * price 0 and retired, so it is in no shop and no drop until restored.
	 */
	.post(
		"/items/:id/duplicate",
		describe({
			errors: [NOT_FOUND],
			response: itemResultSchema,
			status: 201,
			summary: "Duplicate a store item as a retired draft (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				{
					item: await duplicateStaffItem(itemActor(c), c.req.valid("param").id),
				},
				201
			)
	)
	/**
	 * POST /admin/items/:id/changes/:changeId/revert { reason } (root): set
	 * the fields of that change back to their values before it. Checked and
	 * logged like any edit.
	 */
	.post(
		"/items/:id/changes/:changeId/revert",
		describe({
			errors: [
				NOT_FOUND,
				...SAVE_ERRORS,
				{ code: "CHANGE_NOT_FOUND", status: 404 },
				{ code: "CHANGE_NOT_REVERTABLE", status: 409 },
				{ code: "CHANGED_SINCE", status: 409 },
				{ code: "NOTHING_TO_REVERT", status: 409 },
			],
			response: saveResultSchema,
			summary: "Undo one change from an item's history (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		writeLimit,
		idempotent(),
		validate("param", changeParam),
		validate("json", revertSchema),
		async (c) => {
			const { changeId, id } = c.req.valid("param");
			return c.json(
				await revertStaffItemChange(
					itemActor(c),
					id,
					changeId,
					c.req.valid("json")
				)
			);
		}
	);
