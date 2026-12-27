/**
 * When something is "New" to a player: the one rule of the website (titan#2914),
 * the launcher (titan#2999) and the settings menu in game (titan#3001). Without
 * imports, because every page of the site loads it with the menu.
 */

/** How long something is new. */
export const NEW_FOR_DAYS = 30;
const NEW_FOR_MS = NEW_FOR_DAYS * 24 * 60 * 60 * 1000;

/**
 * When an account was made, in milliseconds. One from the old site has no date:
 * it is older than anything here, so it is here since 0.
 */
export function joinedSince(createdAt: string | null | undefined): number {
	const made = Date.parse(createdAt ?? "");
	return Number.isNaN(made) ? 0 : made;
}

/**
 * Whether what went live on the day `since` is new at `now` to somebody who is
 * here since `start`: at most 30 days old, and from a later day than their
 * first one, so a new account starts without any. Not before its day.
 */
export function isNewSince(since: string, start: number, now: number): boolean {
	const live = Date.parse(since);
	return live > start && live <= now && now - live < NEW_FOR_MS;
}

/** What the account's seen list has for a setting. It is saved, so it never changes. */
export const settingMarkId = (key: string): string => `s-${key.toLowerCase()}`;
