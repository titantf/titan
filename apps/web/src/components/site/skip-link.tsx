import { MAIN_CONTENT_ID } from "@/lib/a11y";

/** Id of the shell's single <main>; the skip link targets it. */
export { MAIN_CONTENT_ID } from "@/lib/a11y";

/**
 * "Skip to content": the first focusable element of the site and admin
 * shells, visually hidden until focused, so keyboard users can jump past the
 * sidebar nav and the top bar.
 */
export function SkipLink() {
	return (
		<a
			className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:font-medium focus:text-sm focus:shadow-md focus:outline-2 focus:outline-ring"
			href={`#${MAIN_CONTENT_ID}`}
		>
			Skip to content
		</a>
	);
}
