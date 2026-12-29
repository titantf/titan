// An event that starts is told in the chat of every game server too (#402).
// reportLiveNow (reports.ts) claims the event first, so each one is told once.
import { queueInGameBroadcast, rconSafe } from "../casino/common";
import { stripGameMarkup } from "../game/players-chat/util";

/** Titles named in one line; the rest is counted. */
const NAMED_MAX = 2;
/** Bytes the titles may take together: a chat line of TF2 ends at about 250. */
const TITLES_BYTES = 120;

function cut(text: string, bytes: number): string {
	if (Buffer.byteLength(text) <= bytes) {
		return text;
	}
	const letters = [...text];
	while (Buffer.byteLength(letters.join("")) > bytes - 3) {
		letters.pop();
	}
	return `${letters.join("").trimEnd()}...`;
}

/** The titles as one list in a chat line; the text after it is titanwhite. */
export function titleList(items: readonly { title: string }[]): string {
	const named = items.slice(0, NAMED_MAX);
	const names = named.map(({ title }) => {
		const text = rconSafe(stripGameMarkup(title, 128));
		return `{titanpink}${cut(text, Math.floor(TITLES_BYTES / named.length))}{titanwhite}`;
	});
	const more = items.length - named.length;
	const list = more > 0 ? [...names, `${more} more`] : names;
	const last = list.pop() ?? "";
	return list.length > 0 ? `${list.join(", ")} and ${last}` : last;
}

/** The chat line for events that start now, as `sm_ga_chat` takes it. */
export const eventStartLine = (events: readonly { title: string }[]): string =>
	`{titanwhite}Starting now: ${titleList(events)}. Type {titanblue}!events{titanwhite} or open {titanblue}titan.tf/events`;

/** Tell every game server that these events start now. */
export const tellGameServers = (events: readonly { title: string }[]) =>
	queueInGameBroadcast({ chat: eventStartLine(events) });
