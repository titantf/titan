/**
 * Favourite servers on the server list, the pure part (bun-tested): the
 * star's words, the instant change to the cached list while the account
 * saves it, and the Favourites filter in the address bar. The favourites
 * live on the account (`GET /api/servers/favorites`), so a star set here
 * shows in Titan Desktop too and the other way round.
 */
import type {
	FavoriteServerDto,
	FavoriteServerList,
	SetFavoriteServerRequest,
} from "@hype/contracts/push";

/** `?favourites=1`: the Favourites filter is on (a link keeps it). */
export const FAVORITES_PARAM = "favourites";

/** What the star says to a screen reader and in its tooltip. */
export function starLabel(on: boolean, signedIn: boolean): string {
	if (!signedIn) {
		return "Sign in to add to favourites";
	}
	return on ? "Remove from favourites" : "Add to favourites";
}

/** What the list needs to show one star before the account answers. */
export interface FavoriteSeed {
	address: string;
	name: string;
}

/**
 * The favourites list as it will be once the account has saved `body`: a
 * new favourite goes first (the list is newest first) with alerts on unless
 * asked otherwise, a removed one leaves, a kept one only changes its alert.
 */
export function applyFavorite(
	list: FavoriteServerList,
	serverId: string,
	body: SetFavoriteServerRequest,
	seed: FavoriteSeed,
	now: Date
): FavoriteServerList {
	const current = list.items.find((f) => f.serverId === serverId);
	if (!body.favorited) {
		return current
			? { ...list, items: list.items.filter((f) => f !== current) }
			: list;
	}
	if (current) {
		const alerts = body.seedingAlerts;
		return alerts === undefined
			? list
			: {
					...list,
					items: list.items.map((f) =>
						f === current ? { ...f, seedingAlerts: alerts } : f
					),
				};
	}
	const added: FavoriteServerDto = {
		address: seed.address,
		createdAt: now.toISOString(),
		live: null,
		name: seed.name,
		seedingAlerts: body.seedingAlerts ?? true,
		serverId,
	};
	return { ...list, items: [added, ...list.items] };
}

/** Whether a query string (`location.search`) asks for the Favourites filter. */
export function favoritesInSearch(search: string): boolean {
	return new URLSearchParams(search).get(FAVORITES_PARAM) === "1";
}

/**
 * The same address with the Favourites filter on or off, every other part
 * kept (`?connect=`, the region page, the hash).
 */
export function withFavoritesParam(href: string, on: boolean): string {
	const url = new URL(href, "https://titan.tf");
	if (on) {
		url.searchParams.set(FAVORITES_PARAM, "1");
	} else {
		url.searchParams.delete(FAVORITES_PARAM);
	}
	return `${url.pathname}${url.search}${url.hash}`;
}
