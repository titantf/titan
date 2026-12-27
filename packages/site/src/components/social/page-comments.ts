import {
	hasFloatingComposer,
	requestComposerReply,
} from "@/components/composer/composer-events";
import { scrollBehavior } from "@/lib/a11y";
import { POST_COMMENTS_ID } from "./post-href";

/**
 * Moves to the comments section of a post's own page and into its composer
 * (the floating one at the bottom of the page, when the page has it).
 */
export function goToPageComments() {
	const section = document.querySelector<HTMLElement>(`#${POST_COMMENTS_ID}`);
	if (!section) {
		return;
	}
	section.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
	if (hasFloatingComposer()) {
		requestComposerReply();
		return;
	}
	section
		.querySelector<HTMLElement>(
			"[data-comment-composer] :is([contenteditable], textarea)"
		)
		?.focus({ preventScroll: true });
}
