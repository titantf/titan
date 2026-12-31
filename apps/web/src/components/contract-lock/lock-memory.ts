// Which locked contracts this browser has shown, so that the lock opens in
// front of the player once: the first time one of them is open to take.
// `key` is the player's own (`useAccountKey`).
/** The oldest drop out first. */
const MAX = 100;

function read(key: string): string[] {
	try {
		const ids: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
		return Array.isArray(ids)
			? ids.filter((id): id is string => typeof id === "string")
			: [];
	} catch {
		return [];
	}
}

function write(key: string, ids: readonly string[]): void {
	try {
		localStorage.setItem(key, JSON.stringify(ids));
	} catch {
		// Storage is blocked or full: the lock then opens without the animation.
	}
}

/** The player has seen this contract locked. */
export function seenLocked(key: string, id: string): void {
	const ids = read(key);
	if (!ids.includes(id)) {
		write(key, [...ids, id].slice(-MAX));
	}
}

/** Was it locked the last time they saw it? True once, then forgotten. */
export function takeUnlocked(key: string, id: string): boolean {
	const ids = read(key);
	if (!ids.includes(id)) {
		return false;
	}
	write(
		key,
		ids.filter((known) => known !== id)
	);
	return true;
}
