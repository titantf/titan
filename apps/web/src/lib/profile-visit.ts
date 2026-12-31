import { readsWholePage } from "./crawl-limit";

/**
 * Whether a profile comes without the parts below the first screen; the
 * browser then reads them when they are near it. So it is for the first page
 * of a signed-out visit: a crawler with a current browser opens a profile a
 * second, each one once, and looks like anybody who follows a link from a chat
 * (#4196). Nobody is refused, and who scrolls sees all of it.
 *
 * A move inside the site is a `fetch` (`sec-fetch-dest: empty`) and gets the
 * whole page, like search engines, link previews and the game.
 */
export const isLateProfile = (
	request: Pick<Headers, "get">,
	signedIn: boolean
): boolean =>
	!(
		signedIn ||
		request.get("sec-fetch-dest") === "empty" ||
		readsWholePage(request.get("user-agent"))
	);
