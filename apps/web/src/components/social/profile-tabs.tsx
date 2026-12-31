"use client";

import { hasRole } from "@hype/auth/role-rank";
import type { PlayerRunsSummary } from "@hype/contracts/mission-runs";
import { Tabs, TabsContent } from "@hype/ui/components/tabs";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { type ReactNode, useRef } from "react";

import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { SubNav } from "@/components/site/sub-nav";
import { SubNavMore } from "@/components/site/sub-nav-more";
import { useBlockedProfile } from "@/components/social/block-queries";
import {
	PullToRefresh,
	RefreshingCircle,
} from "@/components/social/pull-to-refresh";
import type { FeedPage } from "@/components/social/types";
import { useReached } from "@/components/worn-look/use-reached";
import { collectionPageOf, collectionTitle } from "@/config/collection-views";
import {
	PROFILE_PAGES,
	PROFILE_TABS_ID,
	profileHref,
	profileTabOf,
	profileTitle,
} from "@/config/profile-pages";
import { useMe } from "@/hooks/use-me";
import { usePageTitle } from "@/hooks/use-page-title";
import { roleOf } from "@/lib/staff-role";
import { ActivityFeedChunk } from "./feed-chunk";
import { useOfferGuestbook } from "./guestbook-target";
import { LateFeed, useRuns } from "./late-tabs";
import { ProfileBlocked } from "./profile-blocked";
import type { ProfileFirst } from "./profile-first";
import { useTabRefresh } from "./use-tab-refresh";

// Only the open tab mounts, so the other tabs load as their own chunks when
// they are opened (a linked tab still renders on the server).
/**
 * A tab's place while its chunk downloads. On a phone it is a whole screen
 * high: the side column stands under it, and jumped into view and out again
 * (a layout shift of 0.89, #5262).
 */
function TabLoading() {
	return (
		<LoadingPart label="Loading this tab" loading>
			<div className="h-40 rounded-md max-lg:h-svh" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}
const InventoryBrowser = dynamic(
	() =>
		import("@/components/inventory/inventory-browser").then(
			(m) => m.InventoryBrowser
		),
	{ loading: TabLoading }
);
const ProfileCollection = dynamic(
	() => import("./profile-collection").then((m) => m.ProfileCollection),
	{ loading: TabLoading }
);
const ProfileContracts = dynamic(
	() => import("./profile-contracts").then((m) => m.ProfileContracts),
	{ loading: TabLoading }
);
const ProfileWishlist = dynamic(
	() =>
		import("@/components/wishlist/profile-wishlist").then(
			(m) => m.ProfileWishlist
		),
	{ loading: TabLoading }
);
const ProfileAnalysisTab = dynamic(
	() => import("./profile-analysis").then((m) => m.ProfileAnalysisTab),
	{ loading: TabLoading }
);
const ProfileChat = dynamic(
	() => import("./profile-chat").then((m) => m.ProfileChat),
	{ loading: TabLoading }
);
const ProfileReplies = dynamic(
	() => import("./profile-replies").then((m) => m.ProfileReplies),
	{ loading: TabLoading }
);
const ProfileRuns = dynamic(
	() => import("./profile-runs").then((m) => m.ProfileRuns),
	{ loading: TabLoading }
);
const ProfileSessions = dynamic(
	() => import("./profile-sessions").then((m) => m.ProfileSessions),
	{ loading: TabLoading }
);
const ProfileThreads = dynamic(
	() => import("./profile-threads").then((m) => m.ProfileThreads),
	{ loading: TabLoading }
);
const ProfileTrades = dynamic(
	() => import("./profile-trades").then((m) => m.ProfileTrades),
	{ loading: TabLoading }
);
const ProfileWall = dynamic(
	() => import("./profile-wall").then((m) => m.ProfileWall),
	{ loading: TabLoading }
);

/**
 * Profile tabs (config/profile-pages.ts); each has a page of its own below the
 * profile (#1637). A tab switch changes the address in place (the History API,
 * no server round trip), and the open tab follows the address, so Back and
 * Forward walk the tabs too. The open tab pressed again loads its list again,
 * as a pull from the top of the page does on a phone.
 */
export function ProfileTabs({
	steamId,
	avatar,
	name,
	initialBlocked,
	achievements,
	late,
	runs: readRuns,
	statistics,
	first,
	initialFeed,
}: {
	steamId: string;
	avatar: string;
	name: string;
	/** The viewer blocked this player: a notice stands in for their posts. */
	initialBlocked: boolean;
	/** The Achievements tab: years of service and the coins. */
	achievements: ReactNode;
	/** The posts and the runs did not come with the page (./late-tabs). */
	late: boolean;
	/** Their finished MvM runs added up; `null` when it could not be read. */
	runs: PlayerRunsSummary | null;
	statistics: ReactNode;
	/** What the server read for the Inventory or Collection tab it opened on. */
	first?: ProfileFirst;
	/** First page of the activity feed, when the page opened on that tab. */
	initialFeed?: FeedPage;
}) {
	const me = useMe();
	const pathname = usePathname();
	const tab = profileTabOf(pathname);
	usePageTitle(
		tab === "collection"
			? `${name} · ${collectionTitle(collectionPageOf(pathname))}`
			: profileTitle(name, tab)
	);
	const blocked = useBlockedProfile(steamId, initialBlocked);
	const notice = blocked ? (
		<ProfileBlocked name={name} steamId={steamId} />
	) : null;
	const staff = hasRole(roleOf(me.data), "mod");
	const own = me.data?.profile?.steamId === steamId;
	useOfferGuestbook(name, steamId, !(own || blocked));
	const refresh = useTabRefresh(steamId, tab);
	const top = useRef<HTMLDivElement>(null);
	const near = useReached(top);
	const runs = useRuns(steamId, readRuns, late && near);
	const hasRuns = runs !== null && runs.runs > 0;
	const shown = PROFILE_PAGES.filter(({ id }) => {
		if (id === "runs") {
			// Without a run only its own address shows it.
			return hasRuns || tab === "runs";
		}
		return staff || id !== "chat";
	});
	return (
		<Tabs
			// The header's Message button links here (#profile-tabs).
			className="scroll-mt-20"
			id={PROFILE_TABS_ID}
			value={tab}
		>
			<SubNav
				items={shown.map(({ id, title }) => {
					const href = profileHref(steamId, id);
					return {
						active: tab === id,
						href,
						onSelect: () =>
							tab === id
								? refresh.press()
								: window.history.pushState(null, "", href),
						title,
					};
				})}
				label="Profile"
				more={SubNavMore}
				scroll={false}
			/>
			<PullToRefresh atScreenTop onRefresh={refresh.reload} />
			{/* No height, and none of the gap between the parts. */}
			<div className="relative -mb-2" ref={top}>
				<RefreshingCircle refreshing={refresh.refreshing} />
			</div>
			<TabsContent value="activity">
				{notice ??
					(late ? (
						<LateFeed near={near} steamId={steamId} />
					) : (
						<ActivityFeedChunk
							author={steamId}
							// Read while blocked, it is empty: after Unblock it loads.
							initial={initialBlocked ? undefined : initialFeed}
						/>
					))}
			</TabsContent>
			<TabsContent value="inventory">
				{tab === "inventory" ? (
					<InventoryBrowser
						initialPage={first?.inventory}
						inProfile
						user={steamId}
					/>
				) : null}
			</TabsContent>
			<TabsContent value="collection">
				{tab === "collection" ? (
					<ProfileCollection first={first?.collection} steamId={steamId} />
				) : null}
			</TabsContent>
			<TabsContent value="wishlist">
				{tab === "wishlist" ? (
					<ProfileWishlist avatar={avatar} name={name} steamId={steamId} />
				) : null}
			</TabsContent>
			<TabsContent value="contracts">
				{tab === "contracts" ? (
					<ProfileContracts name={name} steamId={steamId} />
				) : null}
			</TabsContent>
			<TabsContent value="replies">
				{notice ?? <ProfileReplies steamId={steamId} />}
			</TabsContent>
			<TabsContent value="forum">
				{notice ?? <ProfileThreads steamId={steamId} />}
			</TabsContent>
			<TabsContent value="achievements">{achievements}</TabsContent>
			<TabsContent value="statistics">{statistics}</TabsContent>
			<TabsContent value="analysis">
				{tab === "analysis" ? <ProfileAnalysisTab steamId={steamId} /> : null}
			</TabsContent>
			<TabsContent value="sessions">
				{tab === "sessions" ? <ProfileSessions steamId={steamId} /> : null}
			</TabsContent>
			<TabsContent value="runs">
				{tab === "runs" ? (
					<ProfileRuns key={steamId} runs={runs} steamId={steamId} />
				) : null}
			</TabsContent>
			<TabsContent value="trades">
				{tab === "trades" ? <ProfileTrades steamId={steamId} /> : null}
			</TabsContent>
			<TabsContent value="comments">
				<ProfileWall name={name} steamId={steamId} />
			</TabsContent>
			{staff ? (
				<TabsContent value="chat">
					<ProfileChat steamId={steamId} />
				</TabsContent>
			) : null}
		</Tabs>
	);
}
