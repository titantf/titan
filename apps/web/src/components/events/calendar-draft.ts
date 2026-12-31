// What the calendar post form holds while staff type, and what is checked
// before it is sent.

export const CALENDAR_CONTENT_MAX = 50_000;

/** A saved post, as the form gets it and as the API takes it. */
export interface CalendarFormValues {
	banner: string;
	content: string;
	patchId: string | null;
	pinned: boolean;
	title: string;
	visible: boolean;
}

/** `patchId` is as typed: empty for none. */
export interface CalendarDraft extends CalendarFormValues {
	patchId: string;
}

export const calendarDraftOf = (post?: CalendarFormValues): CalendarDraft => ({
	banner: post?.banner ?? "",
	content: post?.content ?? "",
	patchId: post?.patchId ?? "",
	pinned: post?.pinned ?? false,
	title: post?.title ?? "",
	visible: post?.visible ?? true,
});

export const calendarBody = (draft: CalendarDraft): CalendarFormValues => ({
	...draft,
	patchId: draft.patchId.trim() || null,
});

const HTTPS_RE = /^https:\/\//i;
const PATCH_ID_RE = /^[a-f0-9]{24}$/i;

function contentError(content: string): string | null {
	if (!content.trim()) {
		return "Write the text of the post.";
	}
	return content.length > CALENDAR_CONTENT_MAX
		? `Use at most ${CALENDAR_CONTENT_MAX.toLocaleString("en-US")} characters.`
		: null;
}

/** What the server would refuse, by the field. */
export function calendarErrors(draft: CalendarDraft) {
	const { patchId } = calendarBody(draft);
	return {
		banner:
			draft.banner.trim() && !HTTPS_RE.test(draft.banner.trim())
				? "Use a full link that starts with https://"
				: null,
		content: contentError(draft.content),
		patchId:
			patchId && !PATCH_ID_RE.test(patchId)
				? "Use the patch's ID of 24 letters and digits, not its number."
				: null,
		title: draft.title.trim() ? null : "Enter a title.",
	};
}
