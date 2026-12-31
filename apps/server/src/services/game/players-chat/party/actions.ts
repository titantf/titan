// One press in the game's party menu (titantf/titan#2202). The rules are the
// website's (services/servers/party, interested, queue, challenge-now); this
// file picks the service and says in words what happened.
import { parseInterested } from "@hype/contracts/interested-limits";
import type { mongoose } from "@hype/db";
import type {
	GamePartyAction,
	GamePartyActionBody,
	GamePartyActionResult,
} from "@hype/game-contract";

import { HttpError } from "../../../../lib/http";
import {
	leaveChallenge,
	startChallenge,
} from "../../../servers/challenge-now/service";
import { addInterest, dropInterest } from "../../../servers/interested/service";
import {
	answerRequest,
	declineInvite,
	invitePlayer,
} from "../../../servers/party/invites";
import {
	changeSettings,
	handOverLead,
	joinParty,
	leaveParty,
	removeMember,
	setReady,
	startParty,
} from "../../../servers/party/service";
import { readPartyState } from "../../../servers/party/view";
import { joinQueue, leaveQueue } from "../../../servers/queue/service";
import { presentOnServer } from "../../core/presence";
import {
	BANNED,
	isBanned,
	NOT_LINKED,
	type PartyActor,
	partyActor,
	refusalOf,
} from "./actor";
import { gamePartyState, NO_ACCOUNT } from "./state";

/** A banned player can only get out. */
const ALWAYS: ReadonlySet<GamePartyAction> = new Set([
	"decline",
	"leave",
	"stop",
	"unready",
	"unwant",
]);

interface Press {
	actor: PartyActor;
	body: GamePartyActionBody;
	now: Date;
	serverId: mongoose.Types.ObjectId;
}

const refuse = (message: string) =>
	new HttpError(409, "PARTY_REFUSED_HERE", message);

function targetOf({ target }: GamePartyActionBody) {
	const wanted = parseInterested(target ?? "");
	if (!wanted) {
		throw refuse("That is not on our servers any more.");
	}
	return wanted;
}

async function invite({ actor, body, now, serverId }: Press) {
	const guest = body.steamId ?? "";
	if (!(await presentOnServer(serverId, [guest], now)).has(guest)) {
		throw refuse("That player left this server.");
	}
	await invitePlayer(actor, guest, now);
	return "Invite sent.";
}

async function join({ actor, body, now }: Press) {
	const { party } = await joinParty(
		actor,
		{ id: body.partyId, leave: body.leave },
		now
	);
	return party && party.id === body.partyId
		? "You are in the party."
		: "You asked to join. The party's leader answers.";
}

async function pick({ actor, body, now }: Press) {
	const { party } = await changeSettings(
		actor,
		{ target: body.target ?? null },
		now
	);
	return party?.title
		? `Your party plays ${party.title}.`
		: "Your party has nothing picked now.";
}

/** Challenge now where that can start it, else the queue: as on the website. */
async function play({ actor, now }: Press) {
	const { party } = await readPartyState(actor.userId, now);
	if (!party) {
		throw refuse("You are not in a party.");
	}
	if (!party.target) {
		throw refuse("Pick what your party plays first.");
	}
	if (party.challenge) {
		await startChallenge(
			actor,
			{ target: party.challenge, title: party.title, wants: party.target },
			now
		);
		// One way to a server at a time (#1894).
		await leaveQueue(actor);
		return "A server for your party is on its way.";
	}
	await joinQueue(
		actor,
		{ serverIds: [], target: party.target, title: "" },
		now
	);
	// One way to a server at a time (#1894).
	await leaveChallenge(actor);
	return "Your party is in the queue.";
}

async function stop({ actor }: Press) {
	await leaveChallenge(actor);
	await leaveQueue(actor);
	return "You wait for no server now.";
}

const DO: Record<GamePartyAction, (press: Press) => Promise<string>> = {
	accept: async ({ actor, body, now }) => {
		await answerRequest(
			actor,
			{ accept: true, steamId: body.steamId ?? "" },
			now
		);
		return "They are in your party now.";
	},
	decline: async ({ actor, body, now }) => {
		await declineInvite(actor, body.partyId ?? "", now);
		return "Invite declined.";
	},
	invite,
	join,
	lead: async ({ actor, body, now }) => {
		await handOverLead(actor, body.steamId ?? "", now);
		return "Your party has a new leader.";
	},
	leave: async ({ actor, now }) => {
		await leaveParty(actor, now);
		return "You left the party.";
	},
	pick,
	play,
	ready: async ({ actor, now }) => {
		await setReady(actor, true, now);
		return "You are ready.";
	},
	refuse: async ({ actor, body, now }) => {
		await answerRequest(
			actor,
			{ accept: false, steamId: body.steamId ?? "" },
			now
		);
		return "You said no. They are not told.";
	},
	remove: async ({ actor, body, now }) => {
		await removeMember(actor, body.steamId ?? "", now);
		return "They are out of your party.";
	},
	start: async ({ actor, now }) => {
		await startParty(actor, {}, now);
		return "Your party is ready for players.";
	},
	stop,
	unready: async ({ actor, now }) => {
		await setReady(actor, false, now);
		return "You are not ready. Your party waits for you.";
	},
	unwant: async ({ actor, body }) => {
		await dropInterest(targetOf(body), actor);
		return "You are off the list.";
	},
	want: async ({ actor, body, now }) => {
		await addInterest(targetOf(body), actor, now);
		return "You are on the list. We tell you when enough players want it.";
	},
};

/** `POST /players/:steamId64/party`. */
export async function pressInParty(
	steamId: string,
	body: GamePartyActionBody,
	serverId: mongoose.Types.ObjectId,
	now = new Date()
): Promise<GamePartyActionResult> {
	const actor = await partyActor(steamId);
	if (!actor) {
		return { message: NOT_LINKED, state: NO_ACCOUNT, status: "not_linked" };
	}
	const answer = async (
		status: GamePartyActionResult["status"],
		message: string
	): Promise<GamePartyActionResult> => ({
		message,
		state: await gamePartyState(actor, String(serverId), now),
		status,
	});
	if (!ALWAYS.has(body.action) && (await isBanned(steamId))) {
		return await answer("banned", BANNED);
	}
	try {
		return await answer(
			"ok",
			await DO[body.action]({ actor, body, now, serverId })
		);
	} catch (error) {
		const { code, message } = refusalOf(error);
		return await answer(
			code === "PARTY_SWITCH" ? "switch" : "refused",
			message
		);
	}
}
