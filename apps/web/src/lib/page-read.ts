// How a page treats an API answer that says "nothing for you here": a 401,
// 403 or 404 (FEATURE_OFF included) or a malformed id is a null, or on a page
// a notFound(), never a 500. The one refusal a page passes on is the in-game
// sign-in's (403 SCOPE, #1561): the error boundary then offers "Continue with
// Steam" instead of a page that says it does not exist. The reads themselves
// live in ./api; these take any read, so a page's data loader can be tested
// with its reads passed in.
import { notFound } from "next/navigation";

import { ApiError } from "@/lib/api-client";
import { needsFullSignIn } from "@/lib/full-sign-in";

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

async function nullWhen<T>(
	missing: (error: unknown) => boolean,
	read: Promise<T>
): Promise<T | null> {
	try {
		return await read;
	} catch (error) {
		if (missing(error)) {
			return null;
		}
		throw error;
	}
}

/** The read's answer, or null for 401/403/404 and a malformed id (400). */
export const orNull = <T>(read: Promise<T>): Promise<T | null> =>
	nullWhen(isMissing, read);

/**
 * The read's answer for page data: 401/403/404 and a malformed id →
 * `notFound()`; what needs the normal Steam sign-in is thrown on.
 */
export async function orNotFound<T>(read: Promise<T>): Promise<T> {
	const data = await nullWhen(
		(error) => isMissing(error) && !needsFullSignIn(error),
		read
	);
	if (data === null) {
		notFound();
	}
	return data;
}
