// The working copies of the loadout page (#2031): what a class wears while the
// player picks. A draft is private and in no list. Picks change it in place,
// never the saved loadout it began with: only Save changes writes there. A
// draft with unsaved items that nothing wears any more goes into the player's
// list, so no pick is ever lost.

import type { TfClass } from "@hype/contracts/tf2-creations/common";
import {
	type Loadout,
	loadoutContract,
	sameLoadout,
} from "@hype/contracts/tf2-creations/loadout";
import { wearsAnything } from "@hype/contracts/tf2-creations/random";
import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";
import {
	type mongoose,
	Tf2ActiveLoadoutModel,
	type Tf2Creation,
	Tf2CreationModel,
	type Tf2CreationRecord,
} from "@hype/db";
import { ambientSession } from "@hype/db/lib/tx";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
/** How long a draft that nothing wears waits for an Undo. */
const UNWORN_DRAFT_DAYS = 30;

/** The creations a player finds in their list: every one but the drafts. */
export const IN_MY_LIST = {
	$or: [{ draft: { $ne: true } }, { listed: true }],
};

/** What a row of the worn loadouts pointed at before it changed. */
export interface FormerRow {
	creationId: Id;
	savedId?: Id | null;
}

export const className = (tfClass: TfClass): string =>
	WEAPON_CLASSES.find(({ id }) => id === tfClass)?.name ?? tfClass;

/** Made by a first pick before drafts had their mark: "Scout A" to "Scout H". */
const LETTER = /^ [A-H]$/;
function namedByPick({ name, payload }: Tf2CreationRecord): boolean {
	const start = className((payload as Loadout["Payload"]).class);
	return name.startsWith(start) && LETTER.test(name.slice(start.length));
}

/** Nobody saved it: a pick may change it in place. */
export const isDraft = (record: Tf2CreationRecord): boolean =>
	record.visibility === "private" && (record.draft ?? namedByPick(record));

export const sameItems = (
	a: Pick<Tf2Creation, "payload">,
	b: Pick<Tf2Creation, "payload">
): boolean =>
	sameLoadout(a.payload as Loadout["Payload"], b.payload as Loadout["Payload"]);

/** Which of these loadouts some class of some preset wears. */
async function stillWorn(
	ids: readonly Id[],
	session: mongoose.ClientSession | null
): Promise<Set<string>> {
	const rows = await Tf2ActiveLoadoutModel.find(
		{ creationId: { $in: ids } },
		{ creationId: 1 }
	)
		.session(session)
		.lean();
	return new Set(rows.map(({ creationId }) => String(creationId)));
}

/**
 * After these rows changed or went: a draft that nothing wears any more is
 * listed for its owner, unless it is empty, the same as the loadout it began
 * with, or a copy of somebody else's without a pick, whatever became of theirs
 * (#6704). That one waits unseen for an Undo.
 */
export async function leaveDrafts(
	userId: string | Id,
	former: readonly FormerRow[],
	session: mongoose.ClientSession | null = ambientSession()
): Promise<void> {
	if (former.length === 0) {
		return;
	}
	const drafts = await Tf2CreationModel.find({
		_id: { $in: former.map(({ creationId }) => creationId) },
		draft: true,
		userId,
	})
		.session(session)
		.lean();
	if (drafts.length === 0) {
		return;
	}
	const worn = await stillWorn(
		drafts.map(({ _id }) => _id),
		session
	);
	const left = drafts
		.filter(({ _id }) => !worn.has(String(_id)))
		.map((draft) => ({
			beganWith:
				former.find(({ creationId }) => draft._id.equals(creationId))
					?.savedId ?? draft.forkedFrom,
			draft,
		}));
	const sources = await Tf2CreationModel.find(
		{
			_id: {
				$in: left.flatMap(({ beganWith }) => (beganWith ? [beganWith] : [])),
			},
		},
		{ payload: 1 }
	)
		.session(session)
		.lean();
	const seen = left.filter(({ beganWith, draft }) => {
		const source = sources.find(
			({ _id }) => beganWith && _id.equals(beganWith)
		);
		return (
			!draft.untouched &&
			wearsAnything(draft.payload as Loadout["Payload"]) &&
			!(source && sameItems(source, draft))
		);
	});
	const now = new Date();
	await Tf2CreationModel.updateMany(
		{ _id: { $in: left.map(({ draft }) => draft._id) } },
		{ $set: { updatedAt: now } }
	).session(session);
	await Tf2CreationModel.updateMany(
		{ _id: { $in: seen.map(({ draft }) => draft._id) } },
		{ $set: { listed: true, updatedAt: now } }
	).session(session);
}

/**
 * Empties a preset of its loadouts. Answers how many classes wore one. In a
 * transaction pass its session: only a game event has an ambient one.
 */
export async function takeOffPreset(
	userId: string | Id,
	preset: number,
	session: mongoose.ClientSession | null = ambientSession()
): Promise<number> {
	const rows = { preset, userId };
	const former = await Tf2ActiveLoadoutModel.find(rows, {
		creationId: 1,
		savedId: 1,
	})
		.session(session)
		.lean();
	const taken = await Tf2ActiveLoadoutModel.deleteMany(rows).session(session);
	await leaveDrafts(userId, former, session);
	return taken.deletedCount;
}

/** Drafts that were left long ago with nothing unsaved in them. */
export async function dropOldDrafts(
	userId: string,
	session: mongoose.ClientSession
): Promise<void> {
	const old = await Tf2CreationModel.find(
		{
			draft: true,
			kind: loadoutContract.kind,
			listed: { $ne: true },
			updatedAt: { $lt: new Date(Date.now() - UNWORN_DRAFT_DAYS * DAY_MS) },
			userId,
		},
		{ _id: 1 }
	)
		.session(session)
		.lean();
	if (old.length === 0) {
		return;
	}
	const worn = await stillWorn(
		old.map(({ _id }) => _id),
		session
	);
	const unworn = old.flatMap(({ _id }) => (worn.has(String(_id)) ? [] : [_id]));
	await Tf2CreationModel.deleteMany({ _id: { $in: unworn } }).session(session);
}
