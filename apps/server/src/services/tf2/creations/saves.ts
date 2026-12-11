// A user's saved list for one creation kind, and the saveCount it keeps on
// each creation. The row and the counter move in one transaction. Only other
// people's creations can be saved (your own are in your list already), and a
// save row exists only while its user can read the creation: every row is
// dropped when the owner makes it private or deletes it (service.ts runs
// that inside its own transaction).
//
// The counter moves without touching `updatedAt`, which orders the owner's
// own list by last edit.

import type {
	CreationKind,
	SaveState,
} from "@hype/contracts/tf2-creations/common";
import { MAX_SAVES_PER_KIND } from "@hype/contracts/tf2-creations/common";
import type { Tf2CreationRecord } from "@hype/db";
import { Tf2CreationModel, Tf2CreationSaveModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { ClientSession } from "mongoose";

import { retryOnDuplicate, SOCIAL_TX_RETRIES } from "../../workshop/social-tx";
import { assertReadable, ownsCreation } from "./access";
import { creationNotFound, Tf2CreationError } from "./errors";
import type { ListQuery } from "./queries";
import { afterCursor, orderSort, pageOf, SAVED_ORDER } from "./queries";

type CreationId = Tf2CreationRecord["_id"];

const COUNTER_WRITE = { returnDocument: "after", timestamps: false } as const;

export function createSaveStore(
	kind: CreationKind,
	maxSaves = MAX_SAVES_PER_KIND
) {
	const savedBy = (userId: string) =>
		Tf2CreationSaveModel.countDocuments({ kind, userId });

	/** Moves the counter by one; it never goes below zero. */
	async function moveCount(
		creationId: CreationId,
		delta: 1 | -1,
		session: ClientSession
	): Promise<number> {
		const moved = await Tf2CreationModel.findOneAndUpdate(
			delta > 0
				? { _id: creationId }
				: { _id: creationId, saveCount: { $gt: 0 } },
			{ $inc: { saveCount: delta } },
			{ ...COUNTER_WRITE, session }
		)
			.select({ saveCount: 1 })
			.lean();
		return Math.max(0, moved?.saveCount ?? 0);
	}

	/**
	 * The creation as the transaction reads it: a 404 when it is gone or the
	 * user can no longer read it, a 403 when saving one's own.
	 */
	async function writable(
		creationId: CreationId,
		userId: string,
		saved: boolean,
		session: ClientSession
	) {
		const creation = await Tf2CreationModel.findOne({
			_id: creationId,
			kind,
		})
			.session(session)
			.select({ saveCount: 1, userId: 1, visibility: 1 })
			.lean();
		if (!creation) {
			throw creationNotFound();
		}
		assertReadable(creation, userId);
		if (saved && ownsCreation(creation, userId)) {
			throw new Tf2CreationError(
				403,
				"OWN_CREATION",
				"This one is yours already. It is in your own list."
			);
		}
		return creation;
	}

	/**
	 * Adds or removes the user's row and moves the counter, in one
	 * transaction. The creation is read again inside it: one that went private
	 * or was deleted since the route read it is a 404, and nothing is written.
	 */
	function write(creationId: CreationId, userId: string, saved: boolean) {
		return retryOnDuplicate(() =>
			withTransaction(
				async (session) => {
					const creation = await writable(creationId, userId, saved, session);
					const key = { creationId, userId };
					const existing =
						await Tf2CreationSaveModel.exists(key).session(session);
					if (Boolean(existing) === saved) {
						return { changed: false, saveCount: creation.saveCount };
					}
					if (saved) {
						await Tf2CreationSaveModel.create([{ ...key, kind }], { session });
					} else {
						await Tf2CreationSaveModel.deleteOne(key).session(session);
					}
					return {
						changed: true,
						saveCount: await moveCount(creationId, saved ? 1 : -1, session),
					};
				},
				{ maxRetries: SOCIAL_TX_RETRIES }
			)
		);
	}

	const listFull = () =>
		new Tf2CreationError(
			409,
			"SAVED_LIST_FULL",
			`You can save at most ${maxSaves} of these. Unsave one first.`
		);

	return {
		/** The creation is being deleted or going private: every save of it goes. */
		async dropAll(
			creationId: CreationId,
			session: ClientSession
		): Promise<void> {
			await Tf2CreationSaveModel.deleteMany({ creationId }).session(session);
		},

		async isSaved(creationId: CreationId, userId: string): Promise<boolean> {
			return (
				(await Tf2CreationSaveModel.exists({ creationId, userId })) !== null
			);
		},

		/** One page of the user's save rows, last saved first. */
		async page(userId: string, query: ListQuery) {
			const rows = await Tf2CreationSaveModel.find(
				{ kind, userId, ...afterCursor(SAVED_ORDER, query.cursor) },
				{ createdAt: 1, creationId: 1 }
			)
				.sort(orderSort(SAVED_ORDER))
				.limit(query.limit + 1)
				.lean();
			return pageOf(rows, query.limit, SAVED_ORDER);
		},

		/**
		 * Adds the creation to the user's saved list. Saving twice is a no-op.
		 * The list holds at most `maxSaves` of one kind: the count before the
		 * write and the write are separate steps, so a save that raced past the
		 * cap is undone here and the user never keeps more.
		 */
		async save(creationId: CreationId, userId: string): Promise<SaveState> {
			const already = await Tf2CreationSaveModel.exists({ creationId, userId });
			if (!already && (await savedBy(userId)) >= maxSaves) {
				throw listFull();
			}
			const { changed, saveCount } = await write(creationId, userId, true);
			if (changed && (await savedBy(userId)) > maxSaves) {
				await write(creationId, userId, false);
				throw listFull();
			}
			return { saveCount, saved: true };
		},

		/** Removes the creation from the user's saved list. Unsaving twice is a no-op. */
		async unsave(creationId: CreationId, userId: string): Promise<SaveState> {
			const { saveCount } = await write(creationId, userId, false);
			return { saveCount, saved: false };
		},
	};
}

export type SaveStore = ReturnType<typeof createSaveStore>;
