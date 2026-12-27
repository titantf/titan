// The party's chat in game (titantf/titan#2202): `!pc` writes a line, and
// reads the last ones. Every rule is the website's (services/servers/party/chat).
import type { PartyChatLine } from "@hype/contracts/party-chat";
import {
	GAME_PARTY_LINES_MAX,
	type GamePartyChatResponse,
	type GamePartyLine,
	type GamePartyLineResult,
} from "@hype/game-contract";

import {
	readPartyChat,
	readUpTo,
	writeToParty,
} from "../../../servers/party/chat";
import { BANNED, isBanned, NOT_LINKED, partyActor, refusalOf } from "./actor";

/** After the name, or after "You": as on the website (web: party-chat-model.ts). */
function wordsOf({ kind, mine, text }: PartyChatLine): string {
	switch (kind) {
		case "join":
			return "joined";
		case "lead":
			return mine ? "lead the party now" : "leads the party now";
		case "leave":
			return "left";
		case "pick":
			return `picked ${text || "something else to play"}`;
		case "remove":
			return mine ? "were removed" : "was removed";
		default:
			return text;
	}
}

const lineOf = (line: PartyChatLine): GamePartyLine => ({
	event: line.kind !== "text",
	mine: line.mine,
	name: line.author.name,
	text: wordsOf(line),
});

/** `GET /players/:steamId64/party/chat`: what they read is not new any more. */
export async function readGamePartyChat(
	steamId: string
): Promise<GamePartyChatResponse> {
	const actor = await partyActor(steamId);
	if (!actor) {
		return { items: [], message: NOT_LINKED };
	}
	try {
		const { items } = await readPartyChat(actor);
		const last = items.at(-1);
		if (last) {
			await readUpTo(actor, last.id);
		}
		return {
			items: items.slice(-GAME_PARTY_LINES_MAX).map(lineOf),
			message: "",
		};
	} catch (error) {
		return { items: [], message: refusalOf(error).message };
	}
}

/** `POST /players/:steamId64/party/chat/:id`. */
export async function writeGamePartyLine(
	steamId: string,
	text: string
): Promise<GamePartyLineResult> {
	const actor = await partyActor(steamId);
	if (!actor) {
		return { message: NOT_LINKED, status: "not_linked" };
	}
	if (await isBanned(steamId)) {
		return { message: BANNED, status: "banned" };
	}
	try {
		await writeToParty(actor, text);
		return { message: "", status: "sent" };
	} catch (error) {
		return { message: refusalOf(error).message, status: "refused" };
	}
}
