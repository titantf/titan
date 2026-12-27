// Next answers a plain 500 when a page address holds a percent code that is no
// text (`/docs/%E0`, `/maps/%FF`): it cannot read the part of the address the
// page asks for. The proxies of the site and the docs send such an address on
// in a form that can be read, so the visitor gets the Not found page (#2996).

/** "�", the sign for a character that cannot be read. */
const UNREADABLE = "%EF%BF%BD";
const PERCENT_CODES = /(?:%[\da-f]{2})+|%/gi;
const LEADING_SLASHES = /^\/{2,}/;

function isReadable(text: string): boolean {
	try {
		decodeURIComponent(text);
		return true;
	} catch {
		return false;
	}
}

/**
 * The path with every percent code that is no text replaced by "�", or null
 * when the whole path can be read as it is.
 */
export function readablePath(pathname: string): string | null {
	if (isReadable(pathname)) {
		return null;
	}
	return (
		pathname
			.replace(PERCENT_CODES, (codes) =>
				isReadable(codes) ? codes : UNREADABLE
			)
			// Never "//host/…", which a redirect would take for another site.
			.replace(LEADING_SLASHES, "/")
	);
}
