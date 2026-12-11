import { ApiError, isUnauthorized } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/** Plain words for the refusals of votes, favourites and collections. */
const COPY: Record<string, string> = {
	COLLECTION_CHANGED:
		"This collection changed in another tab. Reload the page and try again.",
	RATE_LIMITED: "That was a lot at once. Wait a moment and try again.",
};

/**
 * Toast for a failed vote, favourite or collection change. A 401 is left to
 * the app-wide "You are signed out" toast (one message, with a Sign in action).
 */
export function socialErrorToast(error: unknown): void {
	if (isUnauthorized(error)) {
		return;
	}
	if (error instanceof ApiError) {
		toast.error(COPY[error.code] ?? error.message);
		return;
	}
	toast.error("That did not go through. Check your connection and try again.");
}
