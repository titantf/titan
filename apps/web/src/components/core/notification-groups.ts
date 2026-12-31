// Folds notifications of the same kind on the same thing into one row:
// "Ana and 3 others liked your post." Used by the popover and the page.
import { PARTY_INVITE_TYPE } from "@hype/contracts/party-limits";
import type {
	CoreNotification,
	NotificationActor,
} from "@/components/core/types";

/** A player who acted and can be linked (their account still exists). */
export type KnownActor = NotificationActor & { steamId: string };

export interface NotificationEntry {
	/**
	 * Distinct players, newest first. Empty for system notifications and for
	 * rows whose player is gone.
	 */
	actors: KnownActor[];
	/**
	 * Several things of one kind by one player (notification-bundles.ts): what
	 * they did in total, and the row of each one.
	 */
	bundle?: { action: string; parts: NotificationEntry[] };
	/** Every notification in the row, so opening it marks them all read. */
	ids: string[];
	/** The newest notification: its title, link, time and category lead. */
	item: CoreNotification;
	/** Read only when every notification in the row is read. */
	read: boolean;
	/**
	 * The message after the lead player's name (" liked your post."), or null
	 * when the message does not start with that name (then it shows as is).
	 */
	rest: string | null;
}

/**
 * These are about the whole post or thread the row links to. Its quote is no
 * part of the wording: older ones were stored without it.
 */
const ON_THE_WHOLE_RE = /^ (?:liked your post|reacted to your thread)\b/u;

/** What may follow a name: "Ana liked" yes, "Anabel liked" (name "Ana") no. */
const AFTER_NAME_RE = /^[\s,.:;!?']/u;

const isKnown = (
	actor: NotificationActor | null | undefined
): actor is KnownActor => Boolean(actor?.steamId);

/** The most ids `POST /api/core/notifications/read` takes at once. */
const READ_MAX = 200;

/** The ids of a row in parts the server takes. */
export const readParts = (ids: readonly string[]): string[][] =>
	Array.from({ length: Math.ceil(ids.length / READ_MAX) }, (_, i) =>
		ids.slice(i * READ_MAX, (i + 1) * READ_MAX)
	);

/** The message split after the player's name, when it starts with it. */
export function messageRest(n: CoreNotification): string | null {
	const name = isKnown(n.actor) ? n.actor.name : null;
	if (!(name && n.message.startsWith(name))) {
		return null;
	}
	const rest = n.message.slice(name.length);
	return rest === "" || AFTER_NAME_RE.test(rest) ? rest : null;
}

/**
 * What the buttons on a row answer: the player who asks to join the guild, or
 * the party of an invite. Two different ones never share a row: its buttons
 * answer only the newest, and answering marks the whole row read.
 */
function questionOf(n: CoreNotification, actor: KnownActor): string {
	if (n.type === "guild.request") {
		return actor.steamId;
	}
	return n.type === PARTY_INVITE_TYPE ? (n.partyId ?? n.id) : "";
}

/**
 * One entry per notification, except that notifications with the same type,
 * title, link, question and wording after the player's name join the newest
 * of them.
 * List order is kept (by each entry's newest notification).
 */
export function groupNotifications(
	items: CoreNotification[]
): NotificationEntry[] {
	const entries: NotificationEntry[] = [];
	const byKey = new Map<string, NotificationEntry>();
	for (const n of items) {
		const rest = messageRest(n);
		const actor = isKnown(n.actor) ? n.actor : null;
		const key =
			actor && rest !== null && n.href
				? [
						n.type,
						n.title,
						n.href,
						ON_THE_WHOLE_RE.exec(rest)?.[0] ?? rest,
						questionOf(n, actor),
					].join("\u0000")
				: null;
		const into = key ? byKey.get(key) : undefined;
		if (into && actor) {
			into.ids.push(n.id);
			into.read &&= n.read;
			if (!into.actors.some((a) => a.steamId === actor.steamId)) {
				into.actors.push(actor);
			}
			continue;
		}
		const entry: NotificationEntry = {
			actors: actor ? [actor] : [],
			ids: [n.id],
			item: n,
			read: n.read,
			rest,
		};
		entries.push(entry);
		if (key) {
			byKey.set(key, entry);
		}
	}
	return entries;
}
