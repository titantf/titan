import type { BlogTextValues } from "@/components/social/blog-text-fields";
import { draftVersion } from "@/lib/form-draft";

/** What a writer typed and did not save, as the tab keeps it. */
export interface KeptText {
	/** The saved version it was typed over (`draftVersion`). */
	over: string;
	values: BlogTextValues;
}

/**
 * The text to show for a kept one: never over a version that was saved since,
 * and never what another account still had on the screen.
 */
export const keptText = (
	{ over, values }: KeptText,
	saved: BlogTextValues
): BlogTextValues => (over === draftVersion(saved) ? values : saved);
