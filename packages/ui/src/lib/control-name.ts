/** The star of a required field. */
const REQUIRED_STAR = /\s*\*\s*$/;

/** What the page calls a control, for the title of the drawer it opens. */
export function controlName(button: HTMLButtonElement | null): string {
	return (
		button?.getAttribute("aria-label") ||
		button?.labels?.[0]?.textContent?.replace(REQUIRED_STAR, "").trim() ||
		"Choose"
	);
}
