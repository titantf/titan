// "Interested" (#1922, #2202): where the Join button goes. Everybody is sent
// to the same server. What no server has on is started with "Challenge now"
// (#1894) by the first who presses; the others wait for that server.
import type { ChallengeTarget } from "@hype/contracts/challenge-now";
import {
	type InterestedJoin,
	type InterestedTarget,
	interestedKey,
} from "@hype/contracts/interested";
import { type PlaceTarget, targetKey } from "@hype/contracts/law-fit";
import { ChallengeNowModel, ServerInterestModel } from "@hype/db";

import { isFlagEnabled } from "../../core/flags";
import { findPlace, isPlaying, type JoinServer } from "./places";

/** A request whose page was closed this long ago goes nowhere. */
const ASKED_MS = 30_000;

const NONE: InterestedJoin = {
	connectUrl: "",
	play: null,
	server: "",
	state: "none",
	title: "",
};

/** The fullest server with a free place; one order, so all meet on it. */
const fullest = (servers: readonly JoinServer[]): JoinServer | undefined =>
	servers
		.filter((server) => server.free > 0)
		.sort(
			(a, b) => b.playing.size - a.playing.size || a.id.localeCompare(b.id)
		)[0];

/** What "Challenge now" does for it right now. */
async function askedFor(
	key: string,
	play: PlaceTarget,
	now: Date
): Promise<{ byUs: boolean; kept: ReadonlySet<string> }> {
	const [asked, interested] = await Promise.all([
		ChallengeNowModel.find({
			$or: [
				{ heldServerId: { $type: "objectId" }, holdUntil: { $gte: now } },
				{ seenAt: { $gte: new Date(now.getTime() - ASKED_MS) } },
			],
		})
			.select("heldServerId target userId wants")
			.lean(),
		ServerInterestModel.find({ expiresAt: { $gt: now }, target: key })
			.select("userId")
			.lean(),
	]);
	const pressed = new Set(interested.map((row) => String(row.userId)));
	const rows = asked.map((row) => ({
		held: row.heldServerId ? String(row.heldServerId) : null,
		ours: row.wants === key || pressed.has(String(row.userId)),
		target: targetKey(row.target as ChallengeTarget),
	}));
	const wanted = targetKey(play);
	return {
		byUs: rows.some(({ ours, target }) => ours && target === wanted),
		// Kept for somebody who is not one of them.
		kept: new Set(
			rows.flatMap(({ held, ours }) => (held && !ours ? held : []))
		),
	};
}

export async function readJoin(
	target: InterestedTarget,
	steamId: string,
	now = new Date()
): Promise<InterestedJoin> {
	const place = await findPlace(target, now);
	if (!place || isPlaying(place, steamId)) {
		return NONE;
	}
	const { play, servers, title } = place;
	const ready = ({ connectUrl, name }: JoinServer): InterestedJoin => ({
		connectUrl,
		play: null,
		server: name,
		state: "ready",
		title,
	});
	if (!play) {
		const server = fullest(servers);
		return server ? ready(server) : { ...NONE, state: "full", title };
	}
	const [{ byUs, kept }, on] = await Promise.all([
		askedFor(interestedKey(target), play, now),
		isFlagEnabled("challengeNow"),
	]);
	const server = fullest(servers.filter(({ id }) => !kept.has(id)));
	if (server) {
		return ready(server);
	}
	if (byUs) {
		return { ...NONE, state: "starting", title };
	}
	if (on) {
		return { ...NONE, play, state: "start", title };
	}
	return servers.length > 0 ? { ...NONE, state: "full", title } : NONE;
}
