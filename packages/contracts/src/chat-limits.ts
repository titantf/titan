/**
 * Chat limits and ids without zod, for client bundles (`@hype/contracts/chat`
 * re-exports them next to its schemas).
 */

/** Channel id of the network-wide chat. */
export const GLOBAL_CHANNEL = "global";
const SERVER_CHANNEL_RE = /^[A-Za-z0-9.-]{1,253}:\d{1,5}$/;
/** "global" or a server "host:port". */
export const isValidChannel = (channel: string): boolean =>
	channel === GLOBAL_CHANNEL || SERVER_CHANNEL_RE.test(channel);
/** Max length of a web chat message (legacy had none). */
export const CHAT_MESSAGE_MAX = 500;
/** Seconds a typing notice stays on screen after the last signal. */
export const CHAT_TYPING_VISIBLE_SECONDS = 6;
/** Minimum seconds between two typing signals of one client. */
export const CHAT_TYPING_SEND_SECONDS = 3;
/** Valid emote names (legacy `ctype_alnum`). */
export const EMOTE_NAME_RE = /^[A-Za-z0-9]+$/;
export const EMOTE_NAME_MAX = 32;
export const EMOTE_DESCRIPTION_MAX = 500;
/** Players one chat line can mention; further ones stay plain text. */
export const CHAT_MENTION_MAX = 5;
/** Length of the last-message preview in the chat channel list. */
export const CHAT_PREVIEW_MAX = 120;
/** Channels one save of read marks may move. */
export const CHAT_READS_MAX = 50;

/** Goes with the channel list and with an opened channel. */
export interface ChatReadMarks<D = string> {
	/** Channel id to when the account last read it, on any device (#2155).
	 * Missing for a visitor who is signed out. */
	reads?: Record<string, D>;
}
