/**
 * The Feed (#677): the website's own feed, composer and comments
 * (packages/site), drawn by the launcher and signed in as the launcher's
 * account. Every call goes through the launcher (site/platform.ts); likes,
 * comments and posts are that account's. A page of its own chunk: the editor
 * and the post cards load only when Feed opens.
 */
import { ActivityFeed } from "@hype/site/components/social/feed";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";

import { PageBody, PageHeader } from "../components/page";
import { useBackOnline, useConnection } from "../lib/connection";
import { useEvent, useSettings } from "../lib/queries";
import { setSiteOrigin } from "../site/links";
import "../site/site.css";

/**
 * The website's queries keep their own cache: their keys ("game", "servers")
 * would meet the launcher's, and a new account must not see the last one's.
 */
const siteQueries = new QueryClient({
	defaultOptions: {
		mutations: { networkMode: "always" },
		queries: {
			networkMode: "always",
			refetchOnWindowFocus: false,
			retry: 1,
			staleTime: 15_000,
		},
	},
});

export function FeedPage() {
	const siteUrl = useSettings().data?.siteUrl;
	// Out of reach, who is signed in is unknown to the feed: its composer would
	// ask a signed-in player to sign in.
	const online = useConnection().state === "online";
	useEffect(() => {
		if (siteUrl) {
			setSiteOrigin(siteUrl);
		}
	}, [siteUrl]);
	// Signed in or out (here, in Account or on a site page): read it all again.
	const onAuthChanged = useCallback(() => {
		siteQueries.clear();
		siteQueries.invalidateQueries().catch(() => undefined);
	}, []);
	useEvent("auth://changed", onAuthChanged);
	const onBack = useCallback(() => {
		siteQueries.invalidateQueries().catch(() => undefined);
	}, []);
	useBackOnline(onBack);

	return (
		<>
			<PageHeader title="Feed" />
			<PageBody className="site-feed">
				<div className="mx-auto w-full max-w-2xl">
					<QueryClientProvider client={siteQueries}>
						<ActivityFeed showComposer={online} showScope />
					</QueryClientProvider>
				</div>
			</PageBody>
		</>
	);
}
