// Types of the found-items inbox service (no runtime code). The wire shapes
// live in `@hype/contracts/found`; the model in `@hype/db` (FoundEntryModel).
import type {
	FoundMethod,
	FoundRefKind,
	FoundSurface,
} from "@hype/contracts/found";
import type { mongoose } from "@hype/db";

export type ObjectId = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;
export type Id = string | ObjectId;

/** A player who receives items. */
export interface FoundOwner {
	steamId: string;
	userId: Id;
}

/**
 * What a stored entry points at. `itemId`: the StoreItem shown (null for
 * flair). Entries from before the bank was retired (3 Dec 2026) can have the
 * kind `bank`.
 */
export interface StoredFoundRef {
	id: string;
	itemId: Id | null;
	kind: FoundRefKind;
}

/** What a new entry points at: an inventory row or a flair item. */
export interface FoundRef extends StoredFoundRef {
	kind: Exclude<FoundRefKind, "bank">;
}

export interface FoundRecipient extends FoundOwner {
	refs: readonly FoundRef[];
}

/** The text of the one notification a batch makes per recipient (default: per method). */
export interface FoundNotice {
	href?: string;
	message: string;
	/** Extra payload fields (merged with `{ found, method }`). */
	payload?: Record<string, unknown>;
	senderId?: Id;
	title: string;
	type: string;
}

/** Everything one grant hands out, written by `recordFound` in the grant's transaction. */
export interface FoundBatch {
	/** Gifts: who sent it. */
	from?: { name: string; userId?: Id | null } | null;
	method: FoundMethod;
	/** Overrides the default notification text (sites that had their own notification). */
	notice?: (recipient: FoundRecipient) => FoundNotice;
	recipients: readonly FoundRecipient[];
	/**
	 * Already shown where it happened (a live game drop, an unboxing on the
	 * website): written seen, so neither surface shows it again, no notification.
	 */
	seenOn?: FoundSurface | null;
	/** No notification even when unseen (derived awards materialized by a claim). */
	silent?: boolean;
}

/** An entry as the claim and the list read it. */
export interface FoundEntryLean {
	_id: ObjectId;
	claimId?: ObjectId | null;
	createdAt: Date;
	from?: { name?: string | null; userId?: ObjectId | null } | null;
	itemId?: ObjectId | null;
	method: FoundMethod;
	ref: { id: string; kind: FoundRefKind };
	seenAt?: Date | null;
	seenOn?: FoundSurface | null;
	steamId: string;
	userId: ObjectId;
}
