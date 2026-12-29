import type { ComponentType } from "react";

/**
 * A part the page works without, whose code loads by itself after the page
 * (`next/dynamic`): when its file does not load, `without` is drawn in its
 * place. Without this the error goes up to the page's error screen, so one
 * missing extra took the whole page away (#3456).
 *
 *   const Menu = dynamic(
 *   	() => optionalPart(import("./menu").then((m) => m.Menu)),
 *   	{ ssr: false }
 *   );
 *
 * Not for what a page is about, or for a dialog the player asked for: those
 * have to say that they failed (`AskedPart`, components/core/asked-part.tsx).
 */
export const optionalPart = <C extends ComponentType<never>>(
	part: Promise<C>,
	without: ComponentType<never> = Nothing
): Promise<C> =>
	part.catch((error: unknown) => {
		if (!goWithout(error)) {
			throw error;
		}
		return without as C;
	});

function Nothing() {
	return null;
}

/** Tells whether the page may go without the part that failed with `error`. */
type GoWithout = (error: unknown) => boolean;

// Until the app says so, a failure stays the page's own.
let goWithout: GoWithout = () => false;

/**
 * The same question for a part the player asked for (`AskedPart`). The app
 * reports the error, or reloads for a new build while no text would be lost.
 */
export const canStayWithout: GoWithout = (error) => goWithout(error);

/** Once, before the first part loads: the website's is lib/missing-part.ts. */
export function setGoWithout(next: GoWithout) {
	goWithout = next;
}
