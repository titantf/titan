/*
 * Back from a comment's page returns to the same place (#1416). Comments that
 * were open under a post in a list (or in the phone's sheet) are not in the
 * address, so the history entry keeps which ones and at which comment.
 */
interface CommentPlace {
	commentId: string;
	postId: string;
}

const KEY = "openComments";

/** Said as a comment's page is opened from comments that are open here. */
export function keepPlace(place: CommentPlace) {
	window.history.replaceState({ ...window.history.state, [KEY]: place }, "");
}

/** The comment to return to under this post, if it was left from there. */
export function placeUnder(postId: string): string | null {
	const place: Partial<CommentPlace> | undefined = window.history.state?.[KEY];
	return place?.postId === postId ? (place.commentId ?? null) : null;
}

/** The comments were closed: nothing to return to. */
export function dropPlace(postId: string) {
	if (placeUnder(postId) !== null) {
		const { [KEY]: _gone, ...rest } = window.history.state;
		window.history.replaceState(rest, "");
	}
}
