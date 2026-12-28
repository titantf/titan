// How a page treats an API answer that says "nothing for you here": a 401,
// 403 or 404 (FEATURE_OFF included) or a malformed id is a null, or on a page
// a notFound(), never a 500. A page passes two refusals on, so that the error
// boundary offers the way on instead of a page that says it does not exist: the
// in-game sign-in's (403 SCOPE, #1561) gets "Continue with Steam", a missing
// 16+ answer (#3455) gets the question. The reads themselves
// live in ./api; these take any read, so a page's data loader can be tested
// with its reads passed in.
import { notFound } from "next/navigation";

import { needsAgeAnswer } from "@/lib/age-required";
import { ApiError } from "@/lib/api-client";
import { needsFullSignIn } from "@/lib/full-sign-in";

/**
 * A 400 `VALIDATION_ERROR` on a page-data GET: the URL's id/slug is not even
 * well-formed (`/blog/abc` where the API wants an ObjectId), so nothing can
 * exist there. Pages treat it like a 404 instead of a 500. So is a place in a
 * list (`?cursor=`) that the API did not hand out.
 */
export const isMalformedRef = (error: ApiError) =>
	error.status === 400 &&
	(error.code === "VALIDATION_ERROR" || error.code === "INVALID_CURSOR");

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
 * `notFound()`; what needs the normal Steam sign-in or the 16+ answer is
 * thrown on.
 */
export async function orNotFound<T>(read: Promise<T>): Promise<T> {
	const data = await nullWhen(
		(error) =>
			isMissing(error) && !(needsFullSignIn(error) || needsAgeAnswer(error)),
		read
	);
	if (data === null) {
		notFound();
	}
	return data;
}
