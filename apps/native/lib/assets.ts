import { itemImageUrl } from "@hype/contracts/items";

/**
 * Site-relative asset path → absolute URL on `origin` (the website). Absolute
 * http(s) URLs are kept; empty → null.
 */
export function resolveAssetUrl(
	path: string | null | undefined,
	origin: string
): string | null {
	if (!path) {
		return null;
	}
	if (path.startsWith("http://") || path.startsWith("https://")) {
		return path;
	}
	return new URL(path, origin).toString();
}

/**
 * Item image → absolute URL. APIs return either the stored legacy path
 * (`images/items/x.png`, market) or the resolved `/assets/…` URL (inventory);
 * `itemImageUrl` maps both onto `/assets/…` like the web app does.
 */
export function itemThumbUrl(
	image: string | null | undefined,
	origin: string
): string | null {
	if (!image) {
		return null;
	}
	return resolveAssetUrl(itemImageUrl(image), origin);
}
