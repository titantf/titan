// "Remove selected": the requests go out one after another (one reason for
// all), and the result says how many were removed and why the rest were not.
import { errorMessage } from "@hype/contracts/http-client";

const TRAILING_DOT_RE = /\.$/u;

export interface BulkResult {
	/** Why each failed one failed, in the order they were tried. */
	failures: string[];
	removed: number;
}

/**
 * Run `removeOne` for every id in turn. A failure does not stop the rest:
 * one row may be gone or protected while the others are fine.
 */
export async function removeInTurn(
	ids: readonly string[],
	removeOne: (id: string) => Promise<unknown>,
	onProgress?: (done: number, total: number) => void
): Promise<BulkResult> {
	const result: BulkResult = { failures: [], removed: 0 };
	let done = 0;
	for (const id of ids) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, in order
			await removeOne(id);
			result.removed += 1;
		} catch (error) {
			result.failures.push(errorMessage(error, "The request failed"));
		}
		done += 1;
		onProgress?.(done, ids.length);
	}
	return result;
}

const withoutDot = (text: string) => text.replace(TRAILING_DOT_RE, "");

/**
 * The distinct reasons, most frequent first: "A (2); B". One reason for all
 * of them is given without a count (the sentence already has the number).
 */
function reasons(failures: readonly string[]): string {
	const counts = new Map<string, number>();
	for (const failure of failures) {
		const key = withoutDot(failure.trim());
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const sorted = [...counts].sort((a, b) => b[1] - a[1]);
	if (sorted.length === 1) {
		return sorted[0]?.[0] ?? "";
	}
	return sorted
		.map(([text, n]) => (n > 1 ? `${text} (${n})` : text))
		.join("; ");
}

/** "Removed 7, 1 could not be removed: The author has an equal or higher role". */
export function bulkSummary({ failures, removed }: BulkResult): string {
	if (failures.length === 0) {
		return `Removed ${removed}`;
	}
	const why = reasons(failures);
	if (removed === 0) {
		return failures.length === 1
			? `Could not be removed: ${why}`
			: `None of the ${failures.length} could be removed: ${why}`;
	}
	return `Removed ${removed}, ${failures.length} could not be removed: ${why}`;
}
