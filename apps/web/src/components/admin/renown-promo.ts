import type { SitePromos } from "@hype/contracts/admin";

/*
 * The Renown cross-promotion (pure: copy, link, dismissal and visibility).
 * Renown is Titan's sister community and runs the PvE side (Mann vs.
 * Machine); Titan is PvP, fun gamemodes and hangout. Renown's site shows the
 * mirror card. The copy is fixed here; staff only switch the card on or off
 * on /admin/alerts (`promos.renown`, off by default). Owner rule: no em
 * dashes in the copy (renown-promo.test.ts checks it).
 */

export const RENOWN_PROMO_COPY = {
	body: "Titan's sister community for Mann vs. Machine: missions, expeditions, seasons and contracts.",
	cta: "Play Renown",
	eyebrow: "Sister community",
	title: "Looking for PvE? Play Renown",
} as const;

export const RENOWN_URL = "https://renown.tf/";

/** Campaign parameters, in the order they appear in the link. */
export const RENOWN_UTM: readonly (readonly [string, string])[] = [
	["utm_source", "titan"],
	["utm_medium", "banner"],
	["utm_campaign", "sister-community"],
];

/** The card's link: Renown's home page with the campaign parameters. */
export function renownPromoHref(base: string = RENOWN_URL): string {
	const url = new URL(base);
	for (const [name, value] of RENOWN_UTM) {
		url.searchParams.set(name, value);
	}
	return url.toString();
}

/**
 * The copy's version: the wording and the link themselves (a couple of
 * hundred characters in localStorage), so any edit to either shows the card
 * again, once, to a viewer who closed the old one. No number to forget to bump.
 */
export function renownPromoVersion(
	copy: Record<string, string> = RENOWN_PROMO_COPY,
	href: string = renownPromoHref()
): string {
	const text = Object.keys(copy)
		.sort()
		.map((key) => copy[key])
		.join("|");
	return `v1|${text}|${href}`;
}

/** localStorage key holding the version of the card the viewer closed. */
export const RENOWN_PROMO_STORAGE_KEY = "hype.promo.dismissed.renown";

/**
 * Show the card when staff turned it on and the viewer has not closed this
 * version of it. A payload without `promos` (older API) means off.
 */
export function showRenownPromo(
	promos: Partial<SitePromos> | null | undefined,
	dismissedVersion: string,
	version: string = renownPromoVersion()
): boolean {
	return promos?.renown?.enabled === true && dismissedVersion !== version;
}
