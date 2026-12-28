import { ApiError } from "@/lib/api-client";

/** What the API says when nobody knows if Discord took the post, else null. */
export const unclearPost = (error: unknown): string | null =>
	error instanceof ApiError && error.code === "DISCORD_UNCLEAR"
		? error.message
		: null;
