// "Challenge now" (#1894). A press writes one row; an open page asks "check"
// every few seconds, and each check takes the request one step further:
//
//   waiting -> changing -> ready -> arrived
//
// A server is picked (./rules.ts, ./steps.ts) and kept by its id in `heldServerId`: the
// unique index lets one request have it. It is looked at once more right
// before the change, and the game server itself changes nothing unless it is
// empty at that moment (titan-server/challenge.sp). Every step counts `rev`
// up, so two open pages never take the same step twice. No job runs: a request
// nobody looks at gives its server back (`releaseLapsed`) and goes with the
// row's time limit.
import type {
	ChallengeInput,
	ChallengeState,
	ChallengeTarget,
} from "@hype/contracts/challenge-now";
import {
	interestedKey,
	parseInterested,
} from "@hype/contracts/interested-limits";
import { targetKey } from "@hype/contracts/law-fit";
import { PARTY_MAX, PARTY_MISSION_MAX } from "@hype/contracts/party-limits";
import { ChallengeNowModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { HttpError } from "../../../lib/http";
import { isFlagEnabled } from "../../core/flags";
import { tellAfter } from "../interested/fill";
import { findPlace } from "../interested/places";
import { missionNow } from "../map-pools/renames";
import { partyMembers, partyPlays, partyToPlay } from "../party/play";
import {
	dropCommand,
	IDLE,
	loadLine,
	logStep,
	type ObjectId,
	type Row,
	releaseLapsed,
	stateOf,
} from "./rows";
import { canRun, placeInLine } from "./rules";
import { advance, finish } from "./steps";
import { loadWorld } from "./world";

export interface Challenger {
	steamId: string;
	userId: ObjectId;
}

/** Where the player stands. Reads only. */
export async function readChallenge(
	{ userId }: Challenger,
	now = new Date()
): Promise<ChallengeState> {
	const row = await ChallengeNowModel.findOne({ userId }).lean<Row | null>();
	if (!row) {
		return IDLE;
	}
	const [world, waiting] = await Promise.all([
		loadWorld(now),
		row.state === "waiting" ? loadLine(row, now) : [],
	]);
	return stateOf(
		row,
		world,
		waiting.length > 0 ? placeInLine(waiting, row.joinedAt) : 0
	);
}

/** Who joined or left the party since the press: seats are for who goes now. */
async function countParty(row: Row, now: Date): Promise<Row> {
	if (!row.partyId || row.state !== "waiting") {
		return row;
	}
	const party = 1 + (await partyMembers(row.partyId, row.userId, now)).length;
	if (party !== row.party) {
		await ChallengeNowModel.updateOne({ _id: row._id }, { $set: { party } });
	}
	return { ...row, party };
}

/** The open page's question: takes the request further. */
export async function checkChallenge(
	{ userId }: Challenger,
	now = new Date()
): Promise<ChallengeState> {
	const row = await ChallengeNowModel.findOneAndUpdate(
		{ userId },
		{ $set: { seenAt: now } },
		{ returnDocument: "after" }
	).lean<Row | null>();
	if (!row) {
		return IDLE;
	}
	const [world, on] = await Promise.all([
		loadWorld(now),
		isFlagEnabled("challengeNow"),
		releaseLapsed(now),
	]);
	// Switched off: nothing is changed any more. Who has a server keeps it.
	if (!on && row.state !== "ready") {
		return await finish(row, "failed", undefined, now);
	}
	const fresh = await ChallengeNowModel.findById(row._id).lean<Row | null>();
	return fresh ? await advance(await countParty(fresh, now), world, now) : IDLE;
}

/** Ends the request and gives the server back ("Not now", or another one). */
export async function leaveChallenge({ userId }: Challenger): Promise<void> {
	const row = await ChallengeNowModel.findOneAndDelete({
		userId,
	}).lean<Row | null>();
	if (row) {
		await dropCommand(row);
		logStep(row, "left");
	}
}

/**
 * The party's leader picked `key` to play: a request for something else ends.
 * A server that is ready for them already stays.
 */
export async function dropOldChallenge(
	player: Challenger,
	key: string | null
): Promise<void> {
	const old = await ChallengeNowModel.exists({
		state: { $ne: "ready" },
		userId: player.userId,
		wants: { $ne: key },
	});
	if (old) {
		await leaveChallenge(player);
	}
}

const targetNow = (target: ChallengeTarget): ChallengeTarget =>
	target.kind === "mission"
		? { ...target, mission: missionNow(target.mission) }
		: target;

/** What they want by it, when it is started by exactly this; and its size. */
async function wantedBy(
	target: ChallengeTarget,
	wants: string | undefined,
	now: Date
): Promise<{ key: string | null; size: number }> {
	const wanted = parseInterested(wants ?? "");
	const place = wanted && (await findPlace(wanted, now));
	if (wanted && place?.play && targetKey(place.play) === targetKey(target)) {
		return { key: interestedKey(wanted), size: place.size };
	}
	return target.kind === "mission"
		? { key: interestedKey(target), size: PARTY_MISSION_MAX }
		: { key: null, size: PARTY_MAX };
}

/** "Challenge now": pressed twice for the same place it is one request. */
export async function startChallenge(
	player: Challenger,
	input: ChallengeInput,
	now = new Date()
): Promise<ChallengeState> {
	if (!(await isFlagEnabled("challengeNow"))) {
		throw new HttpError(
			409,
			"CHALLENGE_OFF",
			"Challenge now is switched off at the moment."
		);
	}
	const { userId } = player;
	const target = targetNow(input.target);
	const before = await ChallengeNowModel.findOne({
		userId,
	}).lean<Row | null>();
	if (before && targetKey(before.target) === targetKey(target)) {
		return await checkChallenge(player, now);
	}
	const [world, party] = await Promise.all([
		loadWorld(now),
		partyToPlay(player, now),
	]);
	if (!canRun(world, target)) {
		throw new HttpError(
			409,
			"CHALLENGE_NO_SERVER",
			"None of our servers that are up can run this."
		);
	}
	const people = party?.members.length ?? 1;
	const { key, size } = await wantedBy(target, input.wants, now);
	if (people > size) {
		throw new HttpError(
			409,
			"PARTY_TOO_BIG",
			`This is for ${size} players and your party has ${people}.`
		);
	}
	if (before) {
		await leaveChallenge(player);
	}
	try {
		await ChallengeNowModel.create({
			joinedAt: now,
			party: people,
			partyId: party?.id ?? null,
			pings: input.pings ?? {},
			seenAt: now,
			steamId: player.steamId,
			target,
			title: input.title,
			userId,
			wants: key,
		});
	} catch (error) {
		// A second press at the same moment: that request is the one.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
	await partyPlays(party, key, now);
	await tellAfter(key, now);
	return await checkChallenge(player, now);
}
