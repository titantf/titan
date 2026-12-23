// A tab opened before a deploy asks for code files of the old build, which
// the new build no longer serves: Next.js throws a ChunkLoadError on the next
// click. That is not a bug in our code, and only a reload fixes it, so the
// error boundaries reload the page once (with the same URL) instead of
// showing the error screen, and do not report it as a client error. While
// text typed elsewhere on the page (a message in the shell) would be lost,
// the error screen stays instead, and its "Try again" button reloads. An
// error that did not lead to a reload is reported: one that is back right
// after a reload is a broken build.

const STALE_BUILD = [
	/ChunkLoadError/,
	/Failed to load chunk/i,
	/Loading (CSS )?chunk [\w-]+ failed/i,
	/Failed to fetch dynamically imported module/i,
	/error loading dynamically imported module/i,
	/Importing a module script failed/i,
	// Turbopack: a code file that is there needs one that is not.
	/module factory is not available/i,
];

/** The error means this tab runs an old build (a code file is gone). */
export function isStaleBuildError(error: unknown): boolean {
	if (!(error instanceof Error)) {
		return false;
	}
	const text = `${error.name} ${error.message}`;
	return STALE_BUILD.some((pattern) => pattern.test(text));
}

/** When the last reload for a stale build happened (ms), per tab. */
export const STALE_RELOAD_KEY = "titan:stale-build-reload";

/** No second reload within this time: a build that is really broken stops. */
export const STALE_RELOAD_GAP_MS = 60_000;

/** A field with text in it: a text box's `value`, or an editable element. */
interface TextField {
	textContent: string | null;
	value?: string;
}

const TEXT_FIELDS = "textarea, [contenteditable=true]";

/**
 * Text on the page that a reload would lose. A box does not tell whether its
 * text was typed or loaded with the page, so every filled text box counts.
 * One-line inputs do not: they are mostly searches and filters.
 */
export function hasUnsavedText(
	fields: Iterable<TextField> = document.querySelectorAll<
		HTMLElement & { value?: string }
	>(TEXT_FIELDS)
): boolean {
	return [...fields].some(
		(field) => (field.value ?? field.textContent ?? "").trim() !== ""
	);
}

interface Reloader {
	now?: number;
	reload?: () => void;
	storage?: Pick<Storage, "getItem" | "setItem">;
	/** The page holds text a reload would lose. */
	unsaved?: () => boolean;
}

/**
 * Reload the page for `error` when it means an old build, once a minute at
 * most and never over unsaved text. True when it reloads (the caller shows
 * nothing more).
 */
export function reloadForNewBuild(
	error: unknown,
	{
		now = Date.now(),
		reload = () => window.location.reload(),
		storage,
		unsaved = hasUnsavedText,
	}: Reloader = {}
): boolean {
	if (!isStaleBuildError(error) || unsaved()) {
		return false;
	}
	try {
		const store = storage ?? window.sessionStorage;
		const last = Number(store.getItem(STALE_RELOAD_KEY) ?? 0);
		if (now - last < STALE_RELOAD_GAP_MS) {
			return false;
		}
		store.setItem(STALE_RELOAD_KEY, String(now));
	} catch {
		// No storage (private mode): no guard against a loop, so no reload.
		return false;
	}
	reload();
	return true;
}
