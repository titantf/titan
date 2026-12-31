// What a refused blog post says: which field, and what to write in it.
import { BLOG_CONTENT_MAX, BLOG_TITLE_MAX } from "@hype/contracts/blog-drafts";

import { errorToast } from "@/components/social/feedback";
import { ApiError } from "@/lib/api-client";
import { toast } from "@/lib/toast";

const WORDS: Record<string, string> = {
	banner: "Banner: use a full link that starts with https://",
	content: `Content: use 1 to ${BLOG_CONTENT_MAX.toLocaleString("en-US")} characters.`,
	patchNumber:
		"Linked patch number: use letters, digits, dots and dashes, such as 2.5.",
	title: `Title: use 1 to ${BLOG_TITLE_MAX} characters.`,
};

/** The first refused field in words the writer can act on; null for another error. */
export function blogProblem(error: unknown): string | null {
	const details =
		error instanceof ApiError
			? (error.details as
					| { fieldErrors?: Record<string, string[]> }
					| undefined)
			: undefined;
	const field = Object.keys(details?.fieldErrors ?? {}).find((name) =>
		Object.hasOwn(WORDS, name)
	);
	return field ? (WORDS[field] ?? null) : null;
}

/** The toast of a blog post that could not be saved. */
export function blogErrorToast(error: unknown) {
	const problem = blogProblem(error);
	if (problem) {
		toast.error(problem);
	} else {
		errorToast(error);
	}
}
