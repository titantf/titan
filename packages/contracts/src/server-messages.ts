// One message from staff to every game server at once, from the live console
// (titantf/titan#2906): how it shows, how long it may be, and what became of
// it on each server.

/** `chat`: a chat line; `center`: the middle of the screen; `menu`: a panel. */
export const SERVER_MESSAGE_SHOWS = ["chat", "center", "menu"] as const;
export type ServerMessageShow = (typeof SERVER_MESSAGE_SHOWS)[number];

export const SERVER_MESSAGE_SHOW_LABELS: Record<ServerMessageShow, string> = {
	center: "Middle of the screen",
	chat: "Chat",
	menu: "Menu",
};

/** Longest message in bytes: the game cuts these lines at 192. */
export const SERVER_MESSAGE_MAX = 180;
/** Servers one message can go to when they are picked one by one. */
export const SERVER_MESSAGE_SERVERS_MAX = 200;
/** A server that did not take the message within this time never gets it. */
export const SERVER_MESSAGE_MAX_AGE_MS = 3 * 60_000;
/** The last messages the page shows. */
export const SERVER_MESSAGES_SHOWN = 5;

/**
 * `waiting`: on its way; `got`: the server took it; `missed`: it did not in
 * time; `offline`: the server was off, so it was not sent there.
 */
export const SERVER_MESSAGE_STATES = [
	"waiting",
	"got",
	"missed",
	"offline",
] as const;
export type ServerMessageState = (typeof SERVER_MESSAGE_STATES)[number];

export interface ServerMessage {
	at: string;
	/** Name of the staff member who sent it. */
	by: string;
	id: string;
	/** Only servers the viewer's staff role covers. */
	servers: { id: string; state: ServerMessageState }[];
	show: ServerMessageShow;
	text: string;
}
export interface ServerMessageList {
	messages: ServerMessage[];
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it takes out
const CONTROL_RE = /[\u0000-\u001f\u007f\u2028\u2029]+/g;
const LINK_START_RE = /https?:\/\//gi;
const encoder = new TextEncoder();

/**
 * The text as the game prints it: one line, without the signs that end a
 * console command (`;`), its words (`"`) or start a comment (`//`).
 */
export const cleanServerMessage = (text: string): string =>
	text
		.replace(CONTROL_RE, " ")
		.replace(LINK_START_RE, "")
		.replace(/\/{2,}/g, "/")
		.replaceAll(";", ",")
		.replaceAll('"', "'")
		.replace(/\s+/g, " ")
		.trim();

/** Why this text can not be sent; null when it can. */
export function serverMessageProblem(text: string): string | null {
	const line = cleanServerMessage(text);
	if (!line) {
		return "Type a message first.";
	}
	return encoder.encode(line).length > SERVER_MESSAGE_MAX
		? "This message is too long for the game. Make it shorter."
		: null;
}
