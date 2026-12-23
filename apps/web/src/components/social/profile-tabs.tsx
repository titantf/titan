"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Tabs, TabsContent } from "@hype/ui/components/tabs";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";

import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { SubNav } from "@/components/site/sub-nav";
import type { FeedPage } from "@/components/social/types";
import { useMe } from "@/hooks/use-me";
import { roleOf } from "@/lib/staff-role";
import { useBlockedProfile } from "./block-queries";
import { ActivityFeedChunk } from "./feed-chunk";
import { useOfferGuestbook } from "./guestbook-target";
import { ProfileBlocked } from "./profile-blocked";
import type { ProfileTab } from "./profile-tab";

// Only the open tab mounts, so the other tabs load as their own chunks when
// they are opened (a linked ?tab= still renders on the server).
/** A tab's place while its chunk downloads. */
function TabLoading() {
	return (
		<LoadingPart label="Loading this tab" loading>
			<div className="h-40 rounded-md" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}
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
 * The profile's tabs in order; Chat is for staff only. The Guestbook keeps
 * its old `?tab=comments` (links in notifications).
 */
const TAB_TITLES: [ProfileTab, string][] = [
	["activity", "Activity"],
	["replies", "Replies"],
	["forum", "Forum"],
	["achievements", "Achievements"],
	["statistics", "Statistics"],
	["analysis", "Analysis"],
	["sessions", "Sessions"],
	["trades", "Trades"],
	["comments", "Guestbook"],
	["chat", "Chat"],
];

/**
 * Profile tabs; the active tab lives in ?tab= so it can be linked
 * (notifications). The page passes the parsed tab (`initialTab`) instead of
 * this component reading `useSearchParams()`, which needs a Suspense boundary
 * that React reveals late (the sidebar below jumped down on phones). A tab
 * switch updates the URL in place (`history.replaceState`, no server round
 * trip); a navigation to another `?tab=` re-renders the page with a new
 * `initialTab`.
 */
export function ProfileTabs({
	steamId,
	name,
	initialBlocked,
	achievements,
	statistics,
	initialTab,
	initialFeed,
}: {
	steamId: string;
	name: string;
	/** The viewer blocked this player: a notice stands in for their posts. */
	initialBlocked: boolean;
	/** The Achievements tab: years of service and the coins. */
	achievements: ReactNode;
	statistics: ReactNode;
	initialTab: ProfileTab;
	/** First page of the activity feed, rendered on the server. */
	initialFeed?: FeedPage;
}) {
	const me = useMe();
	const [tab, setTab] = useState<ProfileTab>(initialTab);
	const [seenInitial, setSeenInitial] = useState(initialTab);
	if (seenInitial !== initialTab) {
		setSeenInitial(initialTab);
		setTab(initialTab);
	}
	const blocked = useBlockedProfile(steamId, initialBlocked);
	const notice = blocked ? (
		<ProfileBlocked name={name} steamId={steamId} />
	) : null;
	const staff = hasRole(roleOf(me.data), "mod");
	const own = me.data?.profile?.steamId === steamId;
	useOfferGuestbook(name, steamId, !(own || blocked));
	const pathname = usePathname();
	const select = (next: ProfileTab) => {
		setTab(next);
		const url = new URL(window.location.href);
		url.searchParams.set("tab", next);
		window.history.replaceState(window.history.state, "", url);
	};
	const shown = staff ? TAB_TITLES : TAB_TITLES.filter(([v]) => v !== "chat");
	return (
		<Tabs
			// The header's Message button links here (#profile-tabs).
			className="scroll-mt-20"
			id="profile-tabs"
			value={tab}
		>
			<SubNav
				items={shown.map(([value, title]) => ({
					active: tab === value,
					href: `${pathname}?tab=${value}`,
					onSelect: () => select(value),
					title,
				}))}
				label="Profile"
				scroll={false}
			/>
			<TabsContent value="activity">
				{notice ?? (
					<ActivityFeedChunk
						author={steamId}
						// Read while blocked, it is empty: after Unblock it loads.
						initial={initialBlocked ? undefined : initialFeed}
					/>
				)}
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
