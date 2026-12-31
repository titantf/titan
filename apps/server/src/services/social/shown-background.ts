const HTTP = /^http:\/\//i;
const SITE_PATH = /^\/(?!\/)/;

/**
 * The picture address of a stored profile background, or "" for none. The old
 * site saved any text, such as the path of a file on the player's own PC: that
 * shows no picture, tells every visitor the PC's user name, and stopped the
 * player from saving the other Titan+ settings (#5182).
 */
export function shownBackground(stored: string | null | undefined): string {
	const text = stored?.trim() ?? "";
	if (SITE_PATH.test(text)) {
		return text;
	}
	// Browsers ask for a picture over https on an https page anyway.
	const address = text.replace(HTTP, "https://");
	return address.startsWith("https://") && URL.canParse(address) ? address : "";
}
