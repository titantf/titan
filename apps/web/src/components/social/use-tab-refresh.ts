"use client";

import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { ProfileTab } from "@/config/profile-pages";

/**
 * The name of each tab's list in its query key, `["social", <name>, steamId]`.
 * Achievements and Statistics draw the profile the page came with and have
 * none; the items and the books are the inventory's own (`itemKeys`).
 */
const TAB_LIST: Partial<Record<ProfileTab, string>> = {
	activity: "feed",
	analysis: "profile-analysis",
	chat: "profile-chat",
	comments: "wall",
	contracts: "profile-contracts",
	forum: "profile-threads",
	replies: "profile-replies",
	runs: "profile-runs",
	sessions: "profile-sessions",
	trades: "profile-trades",
};

/**
 * The Outpost's own lists in the Trades tab. Their keys come with that tab's
 * chunk, which has loaded by the time it can be pressed again.
 */
async function outpostKeys(steamId: string): Promise<QueryKey[]> {
	const [{ TRADES_KEY }, { POSTS_KEY }] = await Promise.all([
		import("@/components/tf2/outpost/use-trades"),
		import("@/components/market/posts/types"),
	]);
	return [
		[...TRADES_KEY, "owner"],
		[...POSTS_KEY, "profile", steamId],
	];
}

/** The lists of the Inventory and Collection tabs, from those tabs' chunks. */
async function itemKeys(
	steamId: string,
	tab: "collection" | "inventory"
): Promise<QueryKey[]> {
	const [{ INVENTORY_KEY }, { PETS_KEY }] = await Promise.all([
		import("@/components/inventory/hooks"),
		import("@/components/pets/pet-api"),
	]);
	return tab === "inventory"
		? [[...INVENTORY_KEY, "items", steamId]]
		: [
				[...INVENTORY_KEY, "collection", steamId],
				[...PETS_KEY, "book", steamId],
				// The MvM Book (stats/mission-list/mission-list.tsx).
				["stats", "mission-list", steamId],
			];
}

/** Everything the open tab lists; empty for a tab that came with the page. */
export async function keysOf(
	steamId: string,
	tab: ProfileTab
): Promise<QueryKey[]> {
	if (tab === "inventory" || tab === "collection") {
		return itemKeys(steamId, tab);
	}
	if (tab === "wishlist") {
		const { WISHLIST_KEY } = await import("@/components/wishlist/use-wishlist");
		return [WISHLIST_KEY];
	}
	const list = TAB_LIST[tab];
	const keys: QueryKey[] = list ? [["social", list, steamId]] : [];
	if (tab === "trades") {
		keys.push(...(await outpostKeys(steamId)));
	}
	return keys;
}

/**
 * Loads the open tab of a profile again (#1638): its tab pressed once more,
 * or the page pulled down on a phone. Only what is on screen is read; what
 * was there stays until the answer is in.
 */
export function useTabRefresh(steamId: string, tab: ProfileTab) {
	const queryClient = useQueryClient();
	const [refreshing, setRefreshing] = useState(false);

	const reload = async () => {
		const keys = await keysOf(steamId, tab);
		await Promise.all(
			keys.map((queryKey) =>
				queryClient.refetchQueries({ queryKey, type: "active" })
			)
		);
	};

	const press = () => {
		if (refreshing || tab === "achievements" || tab === "statistics") {
			return;
		}
		setRefreshing(true);
		reload().finally(() => setRefreshing(false));
	};

	return { press, refreshing, reload };
}
