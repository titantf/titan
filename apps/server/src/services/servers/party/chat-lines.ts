// What happened in a party, as lines of its chat (titantf/titan#2202). Every
// saved change of a party passes ./store.ts, which writes them.
import { type mongoose, type PartyMessage, PartyMessageModel } from "@hype/db";

import type { PartyPlayer, PartyRow } from "./rules";

type ObjectId = mongoose.Types.ObjectId;
export type Line = Pick<PartyMessage, "kind" | "text"> & PartyPlayer;

const has = (list: readonly ObjectId[], id: ObjectId) =>
	list.some((one) => String(one) === String(id));
const ids = (party: PartyRow) => party.members.map(({ userId }) => userId);

/** The lines one change makes, in the order they are read. */
export function changeLines(before: PartyRow, after: PartyRow): Line[] {
	const line = (
		{ steamId, userId }: PartyPlayer,
		kind: Line["kind"],
		text = ""
	): Line => ({ kind, steamId, text, userId });
	const leader: PartyPlayer = {
		steamId: after.leaderSteamId,
		userId: after.leaderId,
	};
	const gone = before.members
		.filter(({ userId }) => !has(ids(after), userId))
		.map((member) =>
			line(member, has(after.removed, member.userId) ? "remove" : "leave")
		);
	const come = after.members
		.filter(({ userId }) => !has(ids(before), userId))
		.map((member) => line(member, "join"));
	return [
		...gone,
		...come,
		...(before.leaderSteamId === after.leaderSteamId
			? []
			: [line(leader, "lead")]),
		...(after.target && after.target !== before.target
			? [line(leader, "pick", after.title)]
			: []),
	];
}

export async function writeLines(
	partyId: ObjectId,
	lines: readonly Line[],
	now: Date,
	session: mongoose.ClientSession | null = null
): Promise<void> {
	if (lines.length > 0) {
		await PartyMessageModel.insertMany(
			// A millisecond apart: that keeps their order.
			lines.map((line, n) => ({
				...line,
				at: new Date(now.getTime() + n),
				partyId,
			})),
			session ? { session } : {}
		);
	}
}
