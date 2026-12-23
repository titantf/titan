/** What the choice needs of a docs page (lib/source). */
interface PrerenderPage {
	slugs: string[];
	type?: string;
}

/**
 * The pages `next build` renders: every guide, and one API reference page per
 * folder, so a broken reference page still fails the build. The other
 * thousand reference pages are rendered on their first visit and kept; all of
 * them at build time took minutes and made the image 2.5 GB (#991).
 */
export function pagesToPrerender<T extends PrerenderPage>(
	pages: readonly T[]
): T[] {
	const folders = new Set<string>();
	return pages.filter((page) => {
		if (page.type !== "openapi") {
			return true;
		}
		const folder = page.slugs.slice(0, -1).join("/");
		if (folders.has(folder)) {
			return false;
		}
		folders.add(folder);
		return true;
	});
}
