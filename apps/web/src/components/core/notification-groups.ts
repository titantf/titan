// Folds notifications of the same kind on the same thing into one row:
// "Ana and 3 others liked your post." Used by the popover and the page.
import type { CoreNotification, NotificationActor } from "./types";

/** A player who acted and can be linked (their account still exists). */
export type KnownActor = NotificationActor & { steamId: string };

export interface NotificationEntry {
	/**
	 * Distinct players, newest first. Empty for system notifications and for
	 * rows whose player is gone.
	 */
	actors: KnownActor[];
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

/** What may follow a name: "Ana liked" yes, "Anabel liked" (name "Ana") no. */
const AFTER_NAME_RE = /^[\s,.:;!?']/u;

const isKnown = (
	actor: NotificationActor | null | undefined
): actor is KnownActor => Boolean(actor?.steamId);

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
 * One entry per notification, except that notifications with the same type,
 * title, link and wording after the player's name join the newest of them.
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
				? [n.type, n.title, n.href, rest].join("\u0000")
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
