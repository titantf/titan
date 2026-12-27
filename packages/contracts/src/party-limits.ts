// Numbers and names of parties (titantf/titan#2202) without zod: the party
// bar reads them on every page (./party.ts has the shapes).
import {
	type InterestedTarget,
	MVM_TEAM,
	parseInterested,
} from "./interested-limits";

/** The most players of a party. */
export const PARTY_MAX = 12;
/** A full MvM team: the most for a mission. */
export const PARTY_MISSION_MAX = MVM_TEAM;
/** An invite or a question to join waits this long. */
export const PARTY_ASK_MINUTES = 10;
export const PARTY_ASK_MS = PARTY_ASK_MINUTES * 60_000;
/** No open page for this long and on no server of ours: away. */
export const PARTY_AWAY_MS = 60_000;
/** After this long they are out of the party. */
export const PARTY_GONE_MINUTES = 15;
export const PARTY_GONE_MS = PARTY_GONE_MINUTES * 60_000;
/** Most invites and most questions that wait at once. */
export const PARTY_WAITING_MAX = 20;

/** Longest message to the party. */
export const PARTY_CHAT_MAX = 300;

/** No 0, O, 1 and I: a code is read out loud. */
export const PARTY_CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const PARTY_CODE_LENGTH = 8;
const CODE = new RegExp(`^[${PARTY_CODE_LETTERS}]{${PARTY_CODE_LENGTH}}$`);

/** What somebody typed or pasted (a code or its link) as a code, else null. */
export function readPartyCode(text: string): string | null {
	const last = text.trim().split("/").at(-1) ?? "";
	const code = last.replace(/[\s-]/g, "").toUpperCase();
	return CODE.test(code) ? code : null;
}

/** The page of an invite link. */
export const partyPath = (code: string) => `/party/${code}`;

/** open: anybody joins. ask: the leader says yes first. invite: link or invite only. */
export const PARTY_JOIN_MODES = ["open", "ask", "invite"] as const;
export type PartyJoinMode = (typeof PARTY_JOIN_MODES)[number];

/** Notifications: an invite, a question to the leader, and the leader's yes. */
export const PARTY_INVITE_TYPE = "party.invite";
export const PARTY_REQUEST_TYPE = "party.request";
export const PARTY_ACCEPT_TYPE = "party.accept";

const MVM_PLAYLIST = /(?:^|-)mvm(?:-|$)/;
const MVM_MAP = /^(?:mvm|ma)_/;

/** Is this played by one MvM team? A contract's place says it on the server. */
export function isTeamTarget(target: InterestedTarget | null): boolean {
	switch (target?.kind) {
		case "mission":
		case "record":
			return true;
		case "map":
			return MVM_MAP.test(target.map);
		case "mode":
			return MVM_PLAYLIST.test(target.playlist);
		default:
			return false;
	}
}

/** How many players a party for this can have. */
export function partySize(target: InterestedTarget | string | null): number {
	const what = typeof target === "string" ? parseInterested(target) : target;
	return isTeamTarget(what) ? PARTY_MISSION_MAX : PARTY_MAX;
}
