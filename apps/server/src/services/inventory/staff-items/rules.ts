// Rules of a staff edit to a store item: who may change which field, what
// the values must look like, and which confirmations and reason the change
// needs. Pure (no database): the caller passes the copies players own.
import { DomainError } from "@hype/contracts/errors";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import {
	composeItemFunction,
	ITEM_KIND_BY_ID,
	itemKindFitsType,
	itemKindOf,
} from "@hype/contracts/staff-item-kinds";
import type {
	StaffItemFieldChange,
	StaffItemFieldKey,
	StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import {
	canEditStaffItemField,
	STAFF_ITEM_FIELD_BY_KEY,
	STAFF_ITEM_LEVEL_MAX,
	STAFF_ITEM_PRICE_MAX,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import type { StaffItemFunctionSpec } from "@hype/contracts/staff-items";

import { ITEM_CATEGORIES, LOADOUT_SLOT_BY_ID, slotsForType } from "../catalog";
import { unknownFunctionReason } from "./function-patterns";

/** Error of the staff item services, rendered by the global onError. */
export class StaffItemError extends DomainError {
	constructor(
		status: 400 | 403 | 404 | 409,
		code: string,
		message: string,
		details?: unknown
	) {
		super(status, code, message, details);
		this.name = "StaffItemError";
	}
}

export const staffItemNotFound = () =>
	new StaffItemError(404, "ITEM_NOT_FOUND", "This item does not exist.");

/** Item types the editor offers: the inventory categories plus "Display". */
export const STAFF_ITEM_TYPES: readonly string[] = [
	...ITEM_CATEGORIES,
	"Display",
];

export const MIN_REASON_LENGTH = 3;

export interface EditFlags {
	confirmFree?: boolean;
	confirmOwned?: boolean;
	reason?: string;
}

export interface EditCheck {
	after: StaffItemValues;
	before: StaffItemValues;
	changes: StaffItemFieldChange[];
	/** A new item: every value is checked, nothing is "owned" yet. */
	creating: boolean;
	flags: EditFlags;
	isRoot: boolean;
	/** Copies players hold (backpacks, games, market), and their owners. */
	owned: { copies: number; players: number };
}

export interface EditVerdict {
	reason: string;
}

const changed = (check: EditCheck, ...fields: StaffItemFieldKey[]): boolean =>
	check.creating ||
	check.changes.some((change) => fields.includes(change.field));

function assertPermissions(check: EditCheck): void {
	const locked = check.changes
		.map((change) => change.field)
		.filter((field) => !canEditStaffItemField(field, check.isRoot));
	if (locked.length > 0) {
		const labels = locked.map((field) => STAFF_ITEM_FIELD_BY_KEY[field].label);
		throw new StaffItemError(
			403,
			"ITEM_FIELD_FORBIDDEN",
			`Only the owner role can change: ${labels.join(", ")}.`,
			{ fields: locked }
		);
	}
}

function assertIdentity(check: EditCheck): void {
	const { after } = check;
	if (changed(check, "name") && after.name.trim() === "") {
		throw new StaffItemError(
			400,
			"ITEM_NAME_REQUIRED",
			"Give the item a name."
		);
	}
	if (
		changed(check, "quality") &&
		!(ITEM_QUALITIES as readonly string[]).includes(after.quality)
	) {
		throw new StaffItemError(
			400,
			"ITEM_QUALITY_UNKNOWN",
			`"${after.quality}" is not a quality.`
		);
	}
	if (changed(check, "type") && !STAFF_ITEM_TYPES.includes(after.type)) {
		throw new StaffItemError(
			400,
			"ITEM_TYPE_UNKNOWN",
			`"${after.type}" is not an item type.`
		);
	}
}

/** Why the function is not a known one for the item's type, or null. */
export function functionProblem(type: string, fn: string): string | null {
	if (fn === "") {
		return null;
	}
	const kind = itemKindOf(type, fn);
	const unknown = unknownFunctionReason(kind, fn);
	if (unknown) {
		return unknown;
	}
	return itemKindFitsType(kind, type)
		? null
		: `A ${ITEM_KIND_BY_ID[kind].label.toLowerCase()} function does not belong on an item of type ${type}.`;
}

/**
 * A function the registry cannot read is never stored: there is no override.
 * A new kind of function is added to the registry by an engineer first.
 */
function assertFunction(check: EditCheck): void {
	if (!changed(check, "function", "type")) {
		return;
	}
	const problem = functionProblem(check.after.type, check.after.function);
	if (problem) {
		throw new StaffItemError(400, "ITEM_FUNCTION_UNKNOWN", problem, {
			function: check.after.function,
		});
	}
}

/**
 * The function string of a kind picker choice, written by the server.
 * 400 when the kind is unknown; the result is checked like any function.
 */
export function buildFunction(spec: StaffItemFunctionSpec): string {
	if (!Object.hasOwn(ITEM_KIND_BY_ID, spec.kind)) {
		throw new StaffItemError(
			400,
			"ITEM_KIND_UNKNOWN",
			`"${spec.kind}" is not a kind of item.`
		);
	}
	return composeItemFunction(spec.kind, spec);
}

function assertSlotAndLevels(check: EditCheck): void {
	const { after } = check;
	if (changed(check, "loadoutSlot", "type") && after.loadoutSlot !== 0) {
		if (!LOADOUT_SLOT_BY_ID.has(after.loadoutSlot)) {
			throw new StaffItemError(
				400,
				"ITEM_SLOT_UNKNOWN",
				`${after.loadoutSlot} is not a loadout slot.`
			);
		}
		const fits = slotsForType(after.type).some(
			(slot) => slot.slot === after.loadoutSlot
		);
		if (!fits) {
			throw new StaffItemError(
				400,
				"ITEM_SLOT_TYPE_MISMATCH",
				`Slot ${after.loadoutSlot} (${LOADOUT_SLOT_BY_ID.get(after.loadoutSlot)?.label}) does not take items of type ${after.type}.`
			);
		}
	}
	if (changed(check, "minLevel", "maxLevel")) {
		const levels = [after.minLevel, after.maxLevel];
		const valid = levels.every(
			(level) =>
				Number.isSafeInteger(level) &&
				level >= 0 &&
				level <= STAFF_ITEM_LEVEL_MAX
		);
		if (!valid || after.minLevel > after.maxLevel) {
			throw new StaffItemError(
				400,
				"ITEM_LEVELS_INVALID",
				`Levels are whole numbers from 0 to ${STAFF_ITEM_LEVEL_MAX}, and the minimum cannot be above the maximum.`
			);
		}
	}
}

/** The shop would hand the item out for nothing. */
const isFree = (values: StaffItemValues): boolean =>
	values.price > 0 && staffItemSalePrice(values.price, values.sale) <= 0;

function assertPrice(check: EditCheck): void {
	const { after, before } = check;
	if (!changed(check, "price", "sale")) {
		return;
	}
	if (
		!Number.isSafeInteger(after.price) ||
		after.price < 0 ||
		after.price > STAFF_ITEM_PRICE_MAX
	) {
		throw new StaffItemError(
			400,
			"ITEM_PRICE_INVALID",
			`The price is a whole number of cents from 0 to ${STAFF_ITEM_PRICE_MAX}.`
		);
	}
	if (!(after.sale >= 0 && after.sale <= 1)) {
		throw new StaffItemError(
			400,
			"ITEM_SALE_INVALID",
			"The sale is a fraction from 0 to 1."
		);
	}
	// A priced item going to 0 leaves the shop and the plain chests and can
	// no longer be sold back; a sale that rounds the price to 0 gives it away.
	const zeroed = !check.creating && before.price > 0 && after.price === 0;
	if ((zeroed || isFree(after)) && !check.flags.confirmFree) {
		throw new StaffItemError(
			409,
			"ITEM_CONFIRM_FREE",
			zeroed
				? "A price of 0 takes the item out of the shop and out of plain chests, and players can no longer sell it back. Confirm to continue."
				: "This sale makes the item free in the shop. Confirm to continue.",
			{ fields: ["price", "sale"] }
		);
	}
}

function assertOwned(check: EditCheck): void {
	if (check.creating || check.owned.copies === 0) {
		return;
	}
	const fields = check.changes
		.map((change) => change.field)
		.filter((field) => STAFF_ITEM_FIELD_BY_KEY[field].ownedConfirm);
	if (fields.length > 0 && !check.flags.confirmOwned) {
		throw new StaffItemError(
			409,
			"ITEM_CONFIRM_OWNED",
			`Players hold ${check.owned.copies} copies of this item (${check.owned.players} players). The change applies to every copy. Confirm to continue.`,
			{
				fields,
				ownedCopies: check.owned.copies,
				ownedPlayers: check.owned.players,
			}
		);
	}
}

function reasonOf(check: EditCheck): string {
	const reason = (check.flags.reason ?? "").trim();
	const needed =
		check.creating ||
		check.changes.some(
			(change) => STAFF_ITEM_FIELD_BY_KEY[change.field].needsReason
		);
	if (needed && reason.length < MIN_REASON_LENGTH) {
		throw new StaffItemError(
			400,
			"REASON_REQUIRED",
			check.creating
				? "Say what the new item is for."
				: "A change to the price, the sale, the function, the quality or the trade flags needs a reason."
		);
	}
	return reason;
}

/**
 * Check one create or edit. Throws the first problem as a StaffItemError
 * (403 field permission, 400 validation, 409 missing confirmation).
 */
export function checkEdit(check: EditCheck): EditVerdict {
	assertPermissions(check);
	assertIdentity(check);
	assertFunction(check);
	assertSlotAndLevels(check);
	assertPrice(check);
	assertOwned(check);
	return { reason: reasonOf(check) };
}
