// Tool items: a one-use item spent on another item you own, which changes that
// one copy (TF2's Paint Can, Name Tag and Description Tag work like this). THE
// one flow for all of them: Paint Cans (./paint.ts, #1357) and the Title
// Resizer (./title-size.ts, #1676), the tags (./item-tags.ts) and the Strange
// tools (./strange.ts, #1358) each describe their tool as a `ToolItem`,
// and a new tool does the same instead of copying the steps.
//
// `applyTool` checks in one transaction that both copies are the caller's, that
// the target is a kind the tool works on and not an old stack (./old-stack.ts),
// that neither is a wrapped present and that the tool is one; then it consumes
// the tool (item history `used`, ref the changed copy) and writes the mark, so a
// tool is never spent without its change or the other way round. `clearMark`
// takes the mark off again; the tool stays used. The marks travel with the copy
// (ITEM_COPY_FIELDS).
import { isTitleItemType } from "@hype/contracts/player-titles";
import { InventoryItemModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { latestHold } from "../market/item-hold";
import { forgetEquippedTitle } from "../titles/equipped";
import { InventoryError } from "./errors";
import {
	consume,
	type Id,
	loadOwned,
	type Owner,
	type StoreItemDoc,
} from "./items";
import { ITEM_STACK, isStack, stackMessage } from "./old-stack";
import { assertNotWrapped, NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

/** The marks a tool can leave on a copy, and how each is stored. */
export interface ToolMarks {
	/** `InventoryItem.customName`: a Naming Tag's text (#1358). */
	customName: { at: Date; text: string };
	/** `InventoryItem.customText`: a Description Tag's text (#1358). */
	customText: { at: Date; text: string };
	/** `InventoryItem.paint`: a Paint Can's key and colour spec. */
	paint: { at: Date; key: string; spec: string };
	/** `InventoryItem.strange`: a Strange copy's kills (#1358). */
	strange: { at: Date; kills: number };
	/** `InventoryItem.titleSize`: percent of the normal size. */
	titleSize: { at: Date; percent: number };
}
type ToolField = keyof ToolMarks;

/** What using a tool leaves on the copy, and the line for the toast. */
interface ToolUse<Field extends ToolField> {
	mark: ToolMarks[Field];
	message: string;
}

/** The transaction a tool is used in, for one that needs more than its input. */
interface ToolWork {
	owner: Owner;
	session: mongoose.ClientSession;
	/** The copy the tool is used on, as it is before. */
	target: Awaited<ReturnType<typeof loadOwned>>["row"];
}

/** One kind of tool. `Input` is what the player picks for it. */
export interface ToolItem<Field extends ToolField, Input> {
	/** What was done to the target, for its refusals: "painted". */
	done: string;
	/** The field of the target copy the tool sets. */
	field: Field;
	/** Whether the tool works on an item of this type. */
	fits: (type: string | null | undefined) => boolean;
	/** Nothing to clear: the copy has no such mark. */
	notMarked: () => InventoryError;
	/** The refusal of a target the tool does not work on. */
	refusal: () => InventoryError;
	/**
	 * The mark this tool item leaves for `input` at `at`, with the line for the
	 * toast. Throws when the item is not such a tool or the input is not valid.
	 */
	use: (
		tool: StoreItemDoc,
		input: Input,
		at: Date,
		work: ToolWork
	) => Promise<ToolUse<Field>> | ToolUse<Field>;
}

export interface UseToolInput {
	/** The copy to change. */
	itemId: Id;
	/** Owner's SteamID64 (not read for the change itself). */
	steamId?: string | null;
	/** The tool copy to spend. */
	toolId: Id;
	userId: Id;
}

export interface ToolResult<Field extends ToolField> {
	/** The changed copy's `_id`. */
	itemId: string;
	/** The mark now on the copy, null after it was cleared. */
	mark: ToolMarks[Field] | null;
	message: string;
	/** Whether the copy is a title: the caller re-sends the game tag. */
	title: boolean;
}

const oid = (id: Id): ObjectId => new mongoose.Types.ObjectId(String(id));

const ownerOf = (input: { steamId?: string | null; userId: Id }): Owner => ({
	steamId: input.steamId ?? "",
	userId: input.userId,
});

const itemGone = () =>
	new InventoryError(
		409,
		"ITEM_GONE",
		"This item changed meanwhile. Nothing was spent or changed; try again."
	);

/**
 * Set (or with null, remove) one mark of a plain copy the owner holds. The
 * copy keeps the hold of the tool that left the mark (#483).
 */
async function writeMark<Field extends ToolField>(
	rowId: Id,
	userId: ObjectId,
	field: Field,
	mark: ToolMarks[Field] | null,
	session: mongoose.ClientSession,
	heldUntil?: Date
): Promise<void> {
	const done = await InventoryItemModel.updateOne(
		{ _id: rowId, userId, ...NOT_WRAPPED },
		mark
			? {
					$set: { [field]: mark },
					...(heldUntil ? { $max: { heldUntil } } : {}),
				}
			: { $unset: { [field]: 1 } },
		{ session }
	);
	if (done.matchedCount !== 1) {
		throw itemGone();
	}
}

/**
 * Spend one of the owner's tools on one of their items. A copy that already
 * has the mark gets the new one instead.
 */
export async function applyTool<Field extends ToolField, Input>(
	kind: ToolItem<Field, Input>,
	ids: UseToolInput,
	input: Input
): Promise<ToolResult<Field>> {
	if (String(ids.toolId) === String(ids.itemId)) {
		throw kind.refusal();
	}
	const owner = ownerOf(ids);
	const userId = oid(ids.userId);
	const result = await withTransaction(
		async (session): Promise<ToolResult<Field>> => {
			const target = await loadOwned(owner, ids.itemId, session);
			if (!kind.fits(target.item.type)) {
				throw kind.refusal();
			}
			assertNotWrapped(target.row, kind.done);
			// The mark is on the row, so every unit of an old stack would get it.
			if (isStack(target.row)) {
				throw new InventoryError(
					409,
					ITEM_STACK,
					stackMessage(target.row, kind.done)
				);
			}
			const tool = await loadOwned(owner, ids.toolId, session);
			const { mark, message } = await kind.use(tool.item, input, new Date(), {
				owner,
				session,
				target: target.row,
			});
			assertNotWrapped(tool.row, "used");
			const spent = await consume(owner, tool.row._id, session, {
				event: "used",
				ref: { id: target.row._id, type: "InventoryItem" },
				via: "applied",
			});
			await writeMark(
				target.row._id,
				userId,
				kind.field,
				mark,
				session,
				latestHold([spent])
			);
			return {
				itemId: String(target.row._id),
				mark,
				message,
				title: isTitleItemType(target.item.type),
			};
		}
	);
	if (result.title) {
		forgetEquippedTitle(userId);
	}
	return result;
}

/** An owned copy and what it is, as the tools read them. */
type OwnedCopy = Awaited<ReturnType<typeof loadOwned>>;

/**
 * Take the mark off one of the owner's copies. The tool is not given back.
 * `also` runs in the same transaction, with the copy as it was before.
 */
export async function clearMark<Field extends ToolField, Input>(
	kind: ToolItem<Field, Input>,
	ids: Omit<UseToolInput, "toolId">,
	message: string,
	also?: (copy: OwnedCopy, session: mongoose.ClientSession) => Promise<void>
): Promise<ToolResult<Field>> {
	const owner = ownerOf(ids);
	const userId = oid(ids.userId);
	const result = await withTransaction(
		async (session): Promise<ToolResult<Field>> => {
			const copy = await loadOwned(owner, ids.itemId, session);
			const { item, row } = copy;
			if (!row[kind.field]) {
				throw kind.notMarked();
			}
			assertNotWrapped(row, "changed");
			await writeMark(row._id, userId, kind.field, null, session);
			await also?.(copy, session);
			return {
				itemId: String(row._id),
				mark: null,
				message,
				title: isTitleItemType(item.type),
			};
		}
	);
	if (result.title) {
		forgetEquippedTitle(userId);
	}
	return result;
}
