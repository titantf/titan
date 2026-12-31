// Keeps Queue and Challenge now going for players in game (titantf/titan#2202).
// Neither has a job: an open page asks every few seconds (queue/service.ts),
// and somebody in game has no page. Their server asks for all of them at once.
import {
	ChallengeNowModel,
	GamePresenceModel,
	type mongoose,
	ServerQueueModel,
} from "@hype/db";
import type { GamePartyCheckResponse } from "@hype/game-contract";

import { logEvent } from "../../../../lib/request-log";
import { checkChallenge } from "../../../servers/challenge-now/service";
import { noteOnServer } from "../../../servers/party/seen";
import { checkQueue } from "../../../servers/queue/service";
import type { PartyActor } from "./actor";

type ObjectId = mongoose.Types.ObjectId;

/** While somebody waits: as often as it takes to notice a server is ready. */
const WAITING_SECONDS = 10;
/** While nobody does: a press on the website is seen this soon. */
const IDLE_SECONDS = 60;

interface QueueRow extends PartyActor {
	matchId: string | null;
	partyId?: ObjectId | null;
}

/** What the queue says once, in words; null: nothing to say. */
async function queueLine(row: QueueRow, now: Date): Promise<string | null> {
	const { match, state } = await checkQueue(row, now);
	return state === "expired"
		? `Your place on ${match?.server} is gone: it was kept for a few minutes.`
		: null;
}

async function challengeLine(
	row: PartyActor,
	now: Date
): Promise<string | null> {
	const { match, state, title } = await checkChallenge(row, now);
	if (state === "expired") {
		return `${match?.server} is not kept for you any more: nobody came in time.`;
	}
	return state === "failed"
		? `No server could start ${title}. Try again in a few minutes.`
		: null;
}

/** One question keeps a waiting party's places; a kept place is each one's own. */
function askFor(rows: readonly QueueRow[]): QueueRow[] {
	const parties = new Set<string>();
	return rows.filter(({ matchId, partyId }) => {
		if (matchId || !partyId) {
			return true;
		}
		const first = !parties.has(String(partyId));
		parties.add(String(partyId));
		return first;
	});
}

/** `POST /party/check`: everybody who is on the calling server. */
export async function checkPartiesHere(
	serverId: ObjectId,
	now = new Date()
): Promise<GamePartyCheckResponse> {
	const steamIds = await GamePresenceModel.distinct("steamId", {
		endedAt: null,
		serverId,
	});
	const mine = { steamId: { $in: steamIds } };
	const [queued, challenges] = await Promise.all([
		ServerQueueModel.find(mine)
			.select("matchId partyId steamId userId")
			.lean<QueueRow[]>(),
		ChallengeNowModel.find(mine).select("steamId userId").lean<PartyActor[]>(),
		noteOnServer(steamIds, now),
	]);
	const questions = [
		...askFor(queued).map((row) => ({ ask: queueLine(row, now), row })),
		...challenges.map((row) => ({ ask: challengeLine(row, now), row })),
	];
	const lines: GamePartyCheckResponse["lines"] = [];
	const answers = await Promise.allSettled(questions.map(({ ask }) => ask));
	for (const [n, answer] of answers.entries()) {
		const steamId = questions[n]?.row.steamId ?? "";
		if (answer.status === "rejected") {
			logEvent("warn", { action: "game.party.check_failed" }, answer.reason);
		} else if (answer.value) {
			lines.push({ steamId, text: answer.value });
		}
	}
	return {
		checkInSeconds: questions.length > 0 ? WAITING_SECONDS : IDLE_SECONDS,
		lines,
	};
}
