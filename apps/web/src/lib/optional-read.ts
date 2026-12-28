// A part a page can do without (star times, the servers with a map, pictures)
// never takes the page down and never holds it up (#3478).
import { answerWithin } from "./api-restart";

/** A page waits this long for a part it can do without. */
export const OPTIONAL_READ_MS = 3000;

/** The read's answer, or null when it fails or takes longer than `ms`. */
export async function optionalRead<T>(
	read: Promise<T>,
	ms: number = OPTIONAL_READ_MS
): Promise<T | null> {
	try {
		return await answerWithin(read, ms);
	} catch {
		return null;
	}
}
