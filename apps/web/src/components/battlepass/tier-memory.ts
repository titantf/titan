const KEY = "titan-campaign-tier";

/** A player's tier on a pass. */
export interface SeenTier {
	/** The user id: a browser can be shared. */
	player: string;
	/** The pass. */
	slug: string;
	tier: number;
}

/**
 * Remembers the tier in this browser, and tells whether this player went up
 * since it last saw them. The first sighting is no climb, and without storage
 * (private mode) there is none to tell.
 */
export function tierClimbed({ player, slug, tier }: SeenTier): boolean {
	const key = `${KEY}:${slug}:${player}`;
	try {
		const seen = localStorage.getItem(key);
		localStorage.setItem(key, String(tier));
		return seen !== null && tier > Number(seen);
	} catch {
		return false;
	}
}
