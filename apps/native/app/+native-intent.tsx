// Incoming deep links (`hype://…`) are website paths: map them onto screens
// before expo-router resolves them. A site page without a screen opens Home
// and queues the page for AppBridge to open in the in-app browser.
// `hype://auth?code=…` belongs to the Steam auth session, which reads the
// code itself; the `/auth` screen only steps back to where sign-in started.
import { incomingLinks, systemLinkTarget } from "@/lib/deep-links";

export function redirectSystemPath({
	path,
}: {
	initial: boolean;
	path: string;
}): string {
	try {
		const target = systemLinkTarget(path);
		if (target.open) {
			incomingLinks.push(target.open);
		}
		return target.path;
	} catch {
		return "/";
	}
}
