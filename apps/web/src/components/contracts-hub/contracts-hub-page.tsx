"use client";

import type { ContractsHub } from "@hype/contracts/contracts-hub";
import type { NewsSection } from "@hype/contracts/whats-new";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSectionVisit } from "@/hooks/use-news";
import { api } from "@/lib/api-client";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import { ContractsHubView } from "./contracts-hub-view";
import { useHubAddress } from "./hub-address";
import { type ContractsTab, savedView } from "./hub-tabs";
import { viewToQuery } from "./hub-url";
import type { HubView } from "./types";
import { HUB, useHubActions } from "./use-hub-actions";

const QUERY_KEY = CONTRACTS_HUB_KEY;
/** How long the view rests before it is saved for the player. */
const SAVE_DELAY_MS = 800;

/** The counter each tab clears (#1559). */
const SECTION: Record<ContractsTab, NewsSection> = {
	campaign: "campaign",
	daily: "daily",
	elite: "contract-market",
	market: "contract-market",
	side: "contract-market",
};

/**
 * One tab of the Contracts page on live data: the first answer comes with
 * the page, then the hub refetches every minute and on focus (progress
 * arrives from the game servers). Every action answers with the hub after the
 * change, so the page shows what the server decided, never a guess. The
 * filters and sort stay in the tab's URL and are saved per player with the
 * tab's kinds, so a bare `/contracts` opens the last tab and view.
 */
export function ContractsHubPage({
	initial,
	initialView,
	saved,
	still,
	tab,
}: {
	initial: ContractsHub;
	/** The view the page opened with (from the URL, else the saved one). */
	initialView: HubView;
	/**
	 * The view saved for the player, when the page opened without one in the
	 * URL. Opening a tab bare then remembers that tab; a shared link opened
	 * as is never overwrites what was saved.
	 */
	saved?: HubView | null;
	/** The loading page, drawn from a sample: no Handler to load for it. */
	still?: boolean;
	tab: ContractsTab;
}) {
	const newIds = useSectionVisit(SECTION[tab]);
	const [view, setView] = useState(initialView);
	const viewRef = useRef(initialView);
	const savedRef = useRef(viewToQuery(saved ?? savedView(initialView, tab)));
	const { data: hub, refetch } = useQuery({
		initialData: initial,
		queryFn: () => {
			const qs = viewToQuery(savedView(viewRef.current, tab));
			return api.get<ContractsHub>(qs ? `${HUB}?${qs}` : HUB);
		},
		queryKey: QUERY_KEY,
		refetchInterval: livePoll(60_000),
		refetchOnWindowFocus: true,
	});
	const signedIn = Boolean(hub.viewer);

	const show = useCallback((next: HubView) => {
		viewRef.current = next;
		setView(next);
	}, []);
	const writeAddress = useHubAddress({
		initialView,
		off: still,
		onView: show,
		tab,
	});

	// Remember the view for the player once it rests. A shared link opened
	// as is does not overwrite it; only a change made here does.
	useEffect(() => {
		const keep = savedView(view, tab);
		const qs = viewToQuery(keep);
		if (!signedIn || qs === savedRef.current) {
			return;
		}
		const timer = window.setTimeout(() => {
			savedRef.current = qs;
			api.put(`${HUB}/view`, keep).catch(() => {
				// Saving is a nicety; the URL still holds the view.
				savedRef.current = "";
			});
		}, SAVE_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [view, signedIn, tab]);

	function changeView(next: HubView) {
		show(next);
		writeAddress(next);
		refetch().catch(() => undefined);
	}

	const actions = useHubActions(hub);

	return (
		<ContractsHubView
			actions={actions}
			hub={hub}
			newIds={newIds}
			onViewChange={changeView}
			still={still}
			tab={tab}
			view={view}
		/>
	);
}
