// The Campaign's challenges, sets and LAW modules, once in memory for every
// player (titantf/titan#4613). They are the same for all of them and change a
// few times a day, but each list read a player's up to 750 of them again, and
// a map change asks for the lists of the whole server at once.
//
// Every call still asks the database whether one of them changed since: one
// small answer over their full content, so a change is seen at once however
// it was written.
import {
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
	type mongoose,
} from "@hype/db";
import { outsideTransaction } from "@hype/db/lib/tx";

import { type ActiveRow, CHALLENGE_FIELDS, SET_FIELDS } from "./active-row";

type Challenge = ActiveRow["challenge"];
type CampaignSet = ActiveRow["set"];

export interface Definitions {
	/** By id. Shared by all players: read them, never change them. */
	challenges: ReadonlyMap<string, Challenge>;
	/** LAW module codes by module id. */
	modules: Map<string, string>;
	/** A challenge's place by name; the same for equal names. */
	places: ReadonlyMap<Challenge, number>;
	sets: ReadonlyMap<string, CampaignSet>;
}

/** Keeps a sum of the hashes a whole number (at most 2^31 each). */
const HASH_MAX = 2_147_483_647;

/** How many documents a collection has and the sum of their hashes. */
const contentOf = (kind: string) =>
	({
		$group: {
			_id: kind,
			count: { $sum: 1 },
			sum: { $sum: { $mod: [{ $toHashedIndexKey: "$$ROOT" }, HASH_MAX] } },
		},
	}) as mongoose.PipelineStage.Group;

/** Another text whenever a challenge, a set or a module is another one. */
async function contentNow(): Promise<string> {
	const found = await ChallengeModel.aggregate<{
		_id: string;
		count: number;
		sum: number;
	}>([
		contentOf("challenges"),
		{
			$unionWith: {
				coll: ChallengeSetModel.collection.name,
				pipeline: [contentOf("sets")],
			},
		},
		{
			$unionWith: {
				coll: LawModuleModel.collection.name,
				pipeline: [contentOf("modules")],
			},
		},
	]);
	return found
		.map(({ _id, count, sum }) => `${_id}:${count}:${sum}`)
		.sort()
		.join(" ");
}

/** The place of each challenge in a list by name. */
function placesOf(challenges: readonly Challenge[]): Map<Challenge, number> {
	const byName = (a: Challenge, b: Challenge) =>
		(a.name ?? "").localeCompare(b.name ?? "");
	const places = new Map<Challenge, number>();
	let place = 0;
	let before: Challenge | undefined;
	for (const challenge of [...challenges].sort(byName)) {
		if (before && byName(before, challenge) !== 0) {
			place += 1;
		}
		places.set(challenge, place);
		before = challenge;
	}
	return places;
}

async function readAll(): Promise<Definitions> {
	const [challenges, sets, modules] = await Promise.all([
		ChallengeModel.find({}, CHALLENGE_FIELDS).lean(),
		ChallengeSetModel.find({}, SET_FIELDS).lean(),
		LawModuleModel.find({}, { code: 1 }).lean(),
	]);
	const shared = challenges.map((c) => Object.freeze(c as Challenge));
	return {
		challenges: new Map(shared.map((c) => [String(c._id), c])),
		modules: new Map(modules.map((m) => [String(m._id), m.code])),
		places: placesOf(shared),
		sets: new Map(
			sets.map((s) => [String(s._id), Object.freeze(s as CampaignSet)])
		),
	};
}

let kept: { content: string; definitions: Definitions } | null = null;

async function check(): Promise<Definitions> {
	// First what is there, then the documents: one saved in between shows as a
	// change the next time.
	const content = await contentNow();
	if (kept?.content !== content) {
		kept = { content, definitions: await readAll() };
	}
	return kept.definitions;
}

let running: Promise<Definitions> | null = null;
let next: Promise<Definitions> | null = null;

/**
 * The definitions as they are now. Calls that come in during a check share the
 * one after it, never the one that began before them: it can have missed what
 * was saved just before the call.
 *
 * Read outside the transaction of an event that asks: the copy is for every
 * player, so it holds only what is committed, and the reads run side by side,
 * which those of one transaction may not.
 */
export function campaignDefinitions(): Promise<Definitions> {
	if (!running) {
		running = outsideTransaction(check).finally(() => {
			running = null;
		});
		return running;
	}
	next ??= running
		.catch(() => null)
		.then(() => {
			next = null;
			return campaignDefinitions();
		});
	return next;
}
