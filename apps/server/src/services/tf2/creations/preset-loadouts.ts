// The loadout page's side of the worn loadouts (#1726): every item of a
// preset, and picks there, which are kept and worn at once. They go into a
// draft (./drafts.ts); a loadout the player saved stays as it was saved until
// they press Save changes (#2031).

import { presetNameOf } from "@hype/contracts/loadout-presets";
import type { PresetLoadout } from "@hype/contracts/tf2-creations/active";
import type { TfClass } from "@hype/contracts/tf2-creations/common";
import {
	type Loadout,
	loadoutContract,
} from "@hype/contracts/tf2-creations/loadout";
import type { PresetChange } from "@hype/contracts/tf2-creations/preset-changes";
import { wearsAnything } from "@hype/contracts/tf2-creations/random";
import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";
import {
	Tf2ActiveLoadoutModel,
	Tf2CreationModel,
	type Tf2CreationRecord,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { ClientSession } from "mongoose";

import type { Owner } from "../../inventory/items";
import { setWeapon } from "../../inventory/loadout-weapons";
import {
	type PresetEntry,
	presetIn,
	readPresets,
} from "../../inventory/presets/list";
import { retryOnDuplicate } from "../../workshop/social-tx";
import {
	type WornLoadout,
	wearsNow,
	wornInPresets,
	wornLoadouts,
} from "./active";
import { isDraft, sameItems } from "./drafts";
import { randomNow } from "./random-now";
import type { CreationService } from "./service";
import { withoutLostTaunts } from "./titan-taunts";

type Id = Tf2CreationRecord["_id"];

/** The saved loadout behind each worn one: itself, or the one its unsaved
 * picks began with. */
async function savedOnes(
	worn: readonly WornLoadout[]
): Promise<(one: WornLoadout) => PresetLoadout["saved"]> {
	const ids = worn.flatMap(({ record, savedId }) =>
		savedId && isDraft(record) ? [savedId] : []
	);
	const records =
		ids.length > 0
			? await Tf2CreationModel.find({ _id: { $in: ids } }).lean()
			: [];
	return ({ record, savedId }) => {
		const saved = isDraft(record)
			? records.find(({ _id }) => savedId?.equals(_id))
			: record;
		return saved
			? {
					changed: !sameItems(saved, record),
					name: saved.name,
					slug: saved.slug,
					visibility: saved.visibility,
				}
			: null;
	};
}

/** What the user wears on each class in a preset, with every item. */
export async function presetLoadouts(
	userId: string,
	preset: number
): Promise<PresetLoadout[]> {
	const worn = await wornLoadouts(userId, preset);
	const savedOf = await savedOnes(worn);
	const rows = worn.flatMap((one) => {
		const { class: tfClass, record } = one;
		// Checked when it was saved; one the rules no longer allow is not given
		// in game either.
		const payload = loadoutContract.payload.safeParse(record.payload);
		return payload.success
			? [
					{
						class: tfClass,
						name: record.name,
						payload: payload.data as Loadout["Payload"],
						saved: savedOf(one),
						slug: record.slug,
					},
				]
			: [];
	});
	const [payloads, nowOf] = await Promise.all([
		withoutLostTaunts(
			userId,
			rows.map(({ payload }) => payload)
		),
		randomNow(userId, rows),
	]);
	return rows.map((row, at) => {
		const now = nowOf(row);
		return {
			...row,
			...(now && { now }),
			payload: payloads[at] ?? row.payload,
		};
	});
}

/** "Scout A": the loadout a first pick in preset A makes. */
function loadoutName(tfClass: TfClass, preset: PresetEntry): string {
	const name = WEAPON_CLASSES.find(({ id }) => id === tfClass)?.name;
	return `${name ?? tfClass} ${presetNameOf(preset)}`;
}

/** The loadouts, by id, that only one class of one preset wears. */
async function wornOnce(
	records: readonly Tf2CreationRecord[],
	session: ClientSession
): Promise<Set<string>> {
	const rows = await Tf2ActiveLoadoutModel.find(
		{ creationId: { $in: records.map((record) => record._id) } },
		{ creationId: 1 }
	)
		.session(session)
		.lean();
	const times = new Map<string, number>();
	for (const { creationId } of rows) {
		const id = String(creationId);
		times.set(id, (times.get(id) ?? 0) + 1);
	}
	return new Set([...times].flatMap(([id, n]) => (n === 1 ? [id] : [])));
}

/** What holds a change from now on. */
interface Stored {
	creationId: Id;
	payload: PresetChange["payload"];
	preset: number;
	/** The saved loadout a new draft began with; left out when that stays. */
	savedId?: Id | null;
}

/**
 * The loadout that holds each change from now on. A pick changes a draft that
 * no other preset wears; a saved loadout stays as it is, and a new draft keeps
 * which one it began with. Taking off what was never on makes none.
 */
async function storeItems(
	service: CreationService,
	userId: string,
	changes: readonly PresetChange[],
	session: ClientSession
): Promise<Stored[]> {
	const list = await readPresets(userId, session);
	const presets = [...new Set(changes.map(({ preset }) => preset))];
	for (const preset of presets) {
		presetIn(list, preset);
	}
	const worn = await wornInPresets(userId, presets, session);
	const once = await wornOnce(
		worn.map(({ record }) => record),
		session
	);
	const all = changes.map((change) => {
		const now = worn.find(
			(one) =>
				one.preset === change.preset && one.class === change.payload.class
		);
		const draft = now !== undefined && isDraft(now.record);
		const own =
			draft && once.has(String(now.record._id)) ? now.record._id : undefined;
		return {
			...change,
			own,
			savedId: (draft ? now.savedId : now?.record._id) ?? null,
			worn: now !== undefined,
		};
	});
	const edits = all.flatMap(({ own, payload, preset }) =>
		own ? [{ creationId: own, payload, preset }] : []
	);
	if (edits.length > 0) {
		await Tf2CreationModel.bulkWrite(
			edits.map(({ creationId, payload }) => ({
				updateOne: {
					filter: { _id: creationId, userId },
					update: { $set: { payload }, $unset: { untouched: 1 } },
				},
			})),
			{ session }
		);
	}
	const news = all.filter(
		(change) => !change.own && (change.worn || wearsAnything(change.payload))
	);
	const added = await service.addDrafts(
		userId,
		news.map(({ payload, preset }) => ({
			name: loadoutName(payload.class, presetIn(list, preset)),
			payload,
		})),
		session
	);
	return [
		...edits,
		...news.flatMap(({ payload, preset, savedId }, at) => {
			const record = added[at];
			return record
				? [{ creationId: record._id, payload, preset, savedId }]
				: [];
		}),
	];
}

/** The kept weapons to hold in some weapon slots of a class. */
export interface KeptPicks extends Pick<PresetChange, "kept" | "preset"> {
	class: TfClass;
}

/** The kept weapons the changes ask for, in their class slots. */
export async function storeKept(
	owner: Owner,
	changes: readonly KeptPicks[],
	session: ClientSession
): Promise<void> {
	const picks = changes.flatMap(({ class: tfClass, kept = [], preset }) => {
		const cls = WEAPON_CLASSES.find(({ id }) => id === tfClass);
		return cls
			? kept.map((pick) => ({ ...pick, classType: cls.classType, preset }))
			: [];
	});
	for (const { classType, inventoryId, preset, slot } of picks) {
		// biome-ignore lint/performance/noAwaitInLoops: a transaction runs one query at a time
		await setWeapon(owner, preset, classType, slot, inventoryId, session);
	}
}

/**
 * Saves the items of some classes in some presets and wears them: all of them
 * or, when one is refused, none.
 */
export async function savePresetLoadouts(
	service: CreationService,
	owner: Owner,
	asked: readonly PresetChange[]
): Promise<void> {
	const userId = String(owner.userId);
	const wanted = asked.map(({ payload }) => payload);
	await service.checkPayloads(wanted);
	const payloads = await withoutLostTaunts(userId, wanted);
	const changes = asked.map((change, at) => ({
		...change,
		payload: payloads[at] ?? change.payload,
	}));
	await retryOnDuplicate(() =>
		withTransaction(async (session) => {
			const stored = await storeItems(service, userId, changes, session);
			await storeKept(
				owner,
				changes.map(({ kept, payload, preset }) => ({
					class: payload.class,
					kept,
					preset,
				})),
				session
			);
			if (stored.length === 0) {
				return;
			}
			// The write the game servers are told of, also when only the items of a
			// worn loadout changed: it moves `updatedAt`.
			await Tf2ActiveLoadoutModel.bulkWrite(
				stored.map(({ creationId, payload, preset, savedId }) => ({
					updateOne: {
						filter: { class: payload.class, preset, userId },
						update:
							savedId === undefined
								? { $set: { creationId } }
								: wearsNow(creationId, savedId),
						upsert: true,
					},
				})),
				{ session }
			);
		})
	);
}
