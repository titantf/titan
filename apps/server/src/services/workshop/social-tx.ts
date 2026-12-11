// Transaction helpers shared by workshop votes and favourites.
import { isDuplicateKeyError } from "@hype/db/lib/errors";

/**
 * Votes and favourites of many players meet on one counter document, so
 * their transactions conflict and retry. More retries than the default 5:
 * a popular submission must not answer 503 because a dozen players voted in
 * the same instant (each attempt is two or three small writes).
 */
export const SOCIAL_TX_RETRIES = 12;

/**
 * Run `fn` again once when it lost a unique-index race (the same player's
 * double click inserting the same row twice): the second run sees the row.
 */
export async function retryOnDuplicate<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return fn();
		}
		throw error;
	}
}
