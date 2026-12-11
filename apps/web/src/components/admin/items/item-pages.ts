// The three staff Items pages and who may open them. The lowest role of each
// page is the role of the API route it cannot work without
// (apps/server/src/routes/inventory/staff-items*.ts): the list and the editor
// read with GET /items and GET /items/:id and save with PATCH /items/:id
// (admin), creating needs POST /items and the submission draft (root).
// item-pages.test.ts holds the pages, the nav entry and the routes to this.
import type { Role } from "@hype/auth/role-rank";
import type { StaffItemFieldKey } from "@hype/contracts/staff-item-registry";
import {
	canEditStaffItemField,
	STAFF_ITEM_FIELDS,
} from "@hype/contracts/staff-item-registry";
import type { Route } from "next";

export const ITEM_PAGE_ROLES = {
	create: "root",
	edit: "admin",
	list: "admin",
} as const satisfies Record<string, Role>;

export type ItemPage = keyof typeof ITEM_PAGE_ROLES;

export const ITEMS_HREF = "/admin/items" as Route;
export const NEW_ITEM_HREF = "/admin/items/new" as Route;

const OBJECT_ID = /^[a-f0-9]{24}$/iu;

/** An item or submission id as the API takes it (24 hex digits). */
export const isObjectId = (value: unknown): value is string =>
	typeof value === "string" && OBJECT_ID.test(value);

/** The fields an admin may change (the server refuses the others). */
export const ADMIN_ITEM_FIELDS: readonly StaffItemFieldKey[] =
	STAFF_ITEM_FIELDS.filter((field) =>
		canEditStaffItemField(field.key, false)
	).map((field) => field.key);

/** "name, description and image", from the registry labels. */
function listLabels(keys: readonly StaffItemFieldKey[]): string {
	const labels = STAFF_ITEM_FIELDS.filter((field) =>
		keys.includes(field.key)
	).map((field) => field.label.toLowerCase());
	return labels.length > 1
		? `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`
		: (labels[0] ?? "");
}

/** What the editor tells an admin about the locked fields. */
export const ADMIN_EDIT_NOTE = `As an admin you can change the ${listLabels(ADMIN_ITEM_FIELDS)}. The locked fields are for the owner role.`;
