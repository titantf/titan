/**
 * The line over the title of a docs card: the folder the page is in. 40 docs
 * pages share their title with a page of another folder ("Commands" and
 * "Config" both have "Profile, settings and stats"), so without it their
 * cards look the same. Pure (docs-section.test.ts).
 */
export function docsSection({
	folder,
	menu,
	slug,
	title,
}: {
	/** Title of the page one level up, when there is one. */
	folder?: string;
	/** Title of the menu section the page is in ("Casino"). */
	menu?: string;
	/** The page's address below /docs, in parts. */
	slug: readonly string[];
	title: string;
}): string | null {
	// A section's own first page is the section.
	if (slug.length < 2) {
		return null;
	}
	// Two levels down the menu only knows the outer section.
	const over = (slug.length > 2 && folder) || menu || folder;
	return over && over !== title ? over : null;
}
