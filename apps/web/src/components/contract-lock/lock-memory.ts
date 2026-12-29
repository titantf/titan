// Which locked contracts this browser has shown, so that the lock opens in
// front of the player once: the first time one of them is open to take.
const KEY = "titan-locked-contracts";
/** The oldest drop out first. */
const MAX = 100;

function read(): string[] {
	try {
		const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(ids)
			? ids.filter((id): id is string => typeof id === "string")
			: [];
	} catch {
		return [];
	}
}

function write(ids: readonly string[]): void {
	try {
		localStorage.setItem(KEY, JSON.stringify(ids));
	} catch {
		// Storage is blocked or full: the lock then opens without the animation.
	}
}

/** The player has seen this contract locked. */
export function seenLocked(id: string): void {
	const ids = read();
	if (!ids.includes(id)) {
		write([...ids, id].slice(-MAX));
	}
}

/** Was it locked the last time they saw it? True once, then forgotten. */
export function takeUnlocked(id: string): boolean {
	const ids = read();
	if (!ids.includes(id)) {
		return false;
	}
	write(ids.filter((known) => known !== id));
	return true;
}
