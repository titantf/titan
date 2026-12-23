// Where a staff member goes after the setup or the check (#484). The link in
// the setup email opens a new tab without it, so this browser remembers it.
import { ADMIN_HOME, adminPathOf } from "@/lib/admin-path";

export const SETUP_PATH = "/two-step";
/** Opened from a staff button or the launcher: ends with "go back there". */
export const ACTION_PATH = `${SETUP_PATH}?for=action`;
export const SECURITY_PATH = "/settings/security";

const KEY = "two-step-next";

/** One of our own places; everything else is the staff console's home. */
export const destinationOf = (raw: unknown): string =>
	raw === ACTION_PATH || raw === SECURITY_PATH ? raw : adminPathOf(raw);

/** The setup page that goes on to `destination`, or to the remembered one. */
export function setupPathTo(destination: string | null): string {
	if (destination === null || destination === ACTION_PATH) {
		return destination ?? SETUP_PATH;
	}
	return `${SETUP_PATH}?next=${encodeURIComponent(destination)}`;
}

export function rememberDestination(destination: string) {
	try {
		window.localStorage.setItem(KEY, destination);
	} catch {
		// Storage is off: the other tab ends on the staff console's home.
	}
}

export function rememberedDestination(): string {
	try {
		return destinationOf(window.localStorage.getItem(KEY));
	} catch {
		return ADMIN_HOME;
	}
}
