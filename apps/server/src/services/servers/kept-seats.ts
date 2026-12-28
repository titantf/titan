// Places kept for people who are still on their way. The server queue (#510)
// and "Challenge now" (#1894) each look here for the ones the other gave out,
// so that no seat is promised twice (#4041).
import { ChallengeNowModel, ServerQueueModel } from "@hype/db";

export interface KeptPlace {
	/** The whole server is kept for this player, not only a seat. */
	held: boolean;
	steamId: string;
}

/** By server id. */
export type KeptPlaces = ReadonlyMap<string, readonly KeptPlace[]>;

function byServer(
	rows: readonly (KeptPlace & { serverId: string })[]
): KeptPlaces {
	const places = new Map<string, KeptPlace[]>();
	for (const { held, serverId, steamId } of rows) {
		const list = places.get(serverId) ?? [];
		list.push({ held, steamId });
		places.set(serverId, list);
	}
	return places;
}

/** What the queue gave out, the party of somebody with a ready server included. */
export async function queuePlaces(now: Date): Promise<KeptPlaces> {
	const [rows, asking] = await Promise.all([
		ServerQueueModel.find({
			reservedUntil: { $gt: now },
			serverId: { $type: "objectId" },
		})
			.select("partyLeader serverId steamId")
			.lean(),
		ChallengeNowModel.find().select("state steamId").lean(),
	]);
	const asks = new Map(asking.map(({ state, steamId }) => [steamId, state]));
	return byServer(
		rows
			// Who asks for a challenge goes there instead, and so does their party
			// as long as they have no server.
			.filter(({ partyLeader, steamId }) => {
				const leads = asks.get(partyLeader ?? "");
				return !asks.has(steamId) && (!leads || leads === "ready");
			})
			.map(({ serverId, steamId }) => ({
				held: false,
				serverId: String(serverId),
				steamId,
			}))
	);
}

/** What "Challenge now" gave out: a server that changes, or a place. */
export async function challengePlaces(now: Date): Promise<KeptPlaces> {
	const rows = await ChallengeNowModel.find({
		$or: [
			{ heldServerId: { $type: "objectId" }, holdUntil: { $gt: now } },
			{ reservedUntil: { $gt: now }, state: "ready" },
		],
		serverId: { $type: "objectId" },
	})
		.select("heldServerId serverId steamId")
		.lean();
	return byServer(
		rows.map(({ heldServerId, serverId, steamId }) => ({
			held: Boolean(heldServerId),
			serverId: String(serverId),
			steamId,
		}))
	);
}

/** Those for `serverId` of people who are not on it yet. */
export const stillComing = (
	places: KeptPlaces,
	serverId: string,
	playing: ReadonlySet<string>
): KeptPlace[] =>
	(places.get(serverId) ?? []).filter(({ steamId }) => !playing.has(steamId));
