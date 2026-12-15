// How every notification row reads, X style: who (bold), what they did,
// then the quoted or extra text as a muted second line. One reading for
// every type, worked out from the stored message, so a new type needs no
// markup of its own.
import type { NotificationEntry } from "./notification-groups";

/**
 * What players do, as stored after their name. Finds where a name ends when
 * the message does not start with the player's current name (renamed or
 * deleted accounts, old site rows). Longer phrases first.
 */
export const ACTION_PHRASES = [
	"accepted your trade offer",
	"asked to join",
	"commented on your post",
	"commented",
	"declined your trade offer",
	"followed you",
	"invited you to join",
	"liked your comment",
	"liked your forum comment",
	"liked your post",
	"made you the owner of",
	"mentioned you",
	"posted a comment on your profile",
	"reacted to your thread",
	"replied to your comment",
	"replied",
	"sent you",
].sort((a, b) => b.length - a.length);

/** "<name> [has ]<action>..." (the phrases are plain words). */
const NAME_THEN_ACTION_RE = new RegExp(
	`^(.+?) (?=(?:has )?(?:${ACTION_PHRASES.join("|")})\\b)`,
	"u"
);
const HAS_RE = /^has /u;
/** "liked your comment: "Nice one"" or "sent you a supply order: Keys. It is in your inventory." */
const COLON_RE = /^([^:]+?):\s+([\s\S]+)$/u;
/** "followed you back. You are now friends." */
const SENTENCES_RE = /^([\s\S]+?[^.\s])\.\s+(\S[\s\S]*)$/u;
const QUOTED_RE = /^["“]([\s\S]*?)["”]?$/u;
const TRAILING_DOT_RE = /\.$/u;

export interface NotificationText {
	/** What happened, after the lead: "liked your forum comment". */
	action: string;
	/** The quote or extra text for the muted second line. */
	detail: string | null;
	/**
	 * Who leads the line: the row's players (linked), a gone player's stored
	 * name (plain), or for rows with no player, the title.
	 */
	lead:
		| { kind: "players" }
		| { kind: "name"; name: string }
		| { kind: "title"; title: string };
}

/** Splits what someone did into the action and the second line. */
export function splitAction(body: string): {
	action: string;
	detail: string | null;
} {
	const text = body.trim().replace(HAS_RE, "");
	const colon = COLON_RE.exec(text);
	if (colon?.[1] && colon[2]) {
		const detail = colon[2].trim();
		return {
			action: colon[1],
			detail: QUOTED_RE.exec(detail)?.[1]?.trim() || detail,
		};
	}
	const sentences = SENTENCES_RE.exec(text);
	if (sentences?.[1] && sentences[2]) {
		return { action: sentences[1], detail: sentences[2].trim() };
	}
	return { action: text.replace(TRAILING_DOT_RE, ""), detail: null };
}

export function notificationText(entry: NotificationEntry): NotificationText {
	const n = entry.item;
	const message = n.message.trim();
	const title = n.title || n.type;
	if (entry.actors.length > 0 && entry.rest !== null) {
		return { lead: { kind: "players" }, ...splitAction(entry.rest) };
	}
	if (n.actor) {
		const name = NAME_THEN_ACTION_RE.exec(message)?.[1];
		if (name) {
			const body = splitAction(message.slice(name.length));
			return entry.actors.length > 0
				? { lead: { kind: "players" }, ...body }
				: { lead: { kind: "name", name }, ...body };
		}
	}
	// No player, or a message that does not say who: the title leads and
	// the message is the second line.
	return {
		action: "",
		detail: message || null,
		lead: { kind: "title", title },
	};
}
