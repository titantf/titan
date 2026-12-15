import { opensNewTab } from "@hype/contracts/own-site";

/**
 * Follow a menu entry that is not a route of this app (a command palette or
 * dropdown item): a third party opens in a new tab, ours loads in this tab.
 */
export function openNavHref(href: string): void {
	if (opensNewTab(href)) {
		window.open(href, "_blank", "noopener");
		return;
	}
	window.location.assign(href);
}
