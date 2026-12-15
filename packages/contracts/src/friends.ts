/**
 * Friends: two players who follow each other (@hype/contracts/follows).
 * Anything that moves value between friends (Titan Farm watering, birthday
 * gifts) also needs the friendship to be settled: both follows at least
 * `FRIEND_MIN_AGE_DAYS` old, so a fresh second account cannot be used to
 * move items or currency. Zod free: client bundles import it.
 */

/** Age of the later of the two follows before friends may give each other anything. */
export const FRIEND_MIN_AGE_DAYS = 3;
export const FRIEND_MIN_AGE_MS = FRIEND_MIN_AGE_DAYS * 86_400_000;

/** True when a friendship that started at `since` (null: not friends) is settled at `now`. */
export const isSettledFriendship = (since: Date | null, now: Date): boolean =>
	since !== null && now.getTime() - since.getTime() >= FRIEND_MIN_AGE_MS;
