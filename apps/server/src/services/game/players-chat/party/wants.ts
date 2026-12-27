// "Who wants to play what" in game (titantf/titan#2202): the website's list,
// in its order.
import { mongoose } from "@hype/db";
import {
	GAME_PARTY_WANTS_MAX,
	type GamePartyWantsResponse,
} from "@hype/game-contract";

import { listInterest } from "../../../servers/interested/service";
import { leads } from "../../../servers/party/rules";
import { findPartyOf } from "../../../servers/party/store";
import { partyActor } from "./actor";

/** `GET /players/:steamId64/party/wants`. */
export async function readGameWants(
	steamId: string
): Promise<GamePartyWantsResponse> {
	const actor = await partyActor(steamId);
	const [{ items }, party] = await Promise.all([
		listInterest(actor && { steamId, userId: String(actor.userId) }),
		actor && findPartyOf(new mongoose.Types.ObjectId(actor.userId)),
	]);
	return {
		items: items.slice(0, GAME_PARTY_WANTS_MAX).map((item) => ({
			count: item.count,
			mine: item.mine,
			needed: item.needed,
			note: item.note,
			on: item.on,
			party: item.party && {
				asked: item.party.asked,
				count: item.party.count,
				id: item.party.id,
				joinMode: item.party.joinMode,
				size: item.party.size,
			},
			target: item.target,
			title: item.title,
		})),
		leading: Boolean(actor && party && leads(party, actor.userId)),
		linked: actor !== null,
	};
}
