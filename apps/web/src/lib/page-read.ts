// How a page treats an API answer that says "nothing for you here": a 401,
// 403 or 404 (FEATURE_OFF included) or a malformed id is a null, or on a page
// a notFound(), never a 500. The reads themselves live in ./api; these take
// any read, so a page's data loader can be tested with its reads passed in.
import { notFound } from "next/navigation";

import { ApiError } from "./api-client";

/**
 * A 400 `VALIDATION_ERROR` on a page-data GET: the URL's id/slug is not even
 * well-formed (`/blog/abc` where the API wants an ObjectId), so nothing can
 * exist there. Pages treat it like a 404 instead of a 500.
 */
export const isMalformedRef = (error: ApiError) =>
	error.status === 400 && error.code === "VALIDATION_ERROR";

const isMissing = (error: unknown) =>
	error instanceof ApiError &&
	([401, 403, 404].includes(error.status) || isMalformedRef(error));

/** The read's answer, or null for 401/403/404 and a malformed id (400). */
export async function orNull<T>(read: Promise<T>): Promise<T | null> {
	try {
		return await read;
	} catch (error) {
		if (isMissing(error)) {
			return null;
		}
		throw error;
	}
}

/** The read's answer for page data: 401/403/404 and a malformed id → `notFound()`. */
export async function orNotFound<T>(read: Promise<T>): Promise<T> {
	const data = await orNull(read);
	if (data === null) {
		notFound();
	}
	return data;
}
