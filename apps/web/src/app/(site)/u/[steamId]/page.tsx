import type { BirthdayGiftList } from "@hype/contracts/birthday-gifts";
import type { FollowCounts } from "@hype/contracts/follows";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { LockIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { AchievementsBoardLazy } from "@/components/achievements/board-lazy";
import { BirthdayBanner } from "@/components/birthday/birthday-banner";
import { ReceivedPresentsSlot } from "@/components/birthday/gifts/received-presents-slot";
import { PageContainer } from "@/components/site/page-header";
import { ActivityGraph } from "@/components/social/activity-graph/activity-graph";
import { buildGraph } from "@/components/social/activity-graph/graph-model";
import { ProfileHeader } from "@/components/social/profile-header";
import { ProfileSidebar } from "@/components/social/profile-sidebar";
import { ProfileStats } from "@/components/social/profile-stats";
import { parseProfileTab } from "@/components/social/profile-tab";
import { ProfileTabs } from "@/components/social/profile-tabs";
import type {
	FeedPage,
	PrivateProfile,
	ProfileActivity,
	ProfileView,
} from "@/components/social/types";
import { apiGet, apiGetOrNull } from "@/lib/api";
import { getFeatureSwitches } from "@/lib/feature-switches";
import { getMe } from "@/lib/session";

const STEAMID64_RE = /^\d{17}$/u;
/** `?present=<gift id>` from a "You have a present" notification. */
const GIFT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/u;

interface Props {
	params: Promise<{ steamId: string }>;
}

interface PageProps extends Props {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Same first page the client feed asks for (`FIRST_PAGE` in social/feed.tsx). */
const FEED_FIRST_PAGE = 25;

/** Request-cached so generateMetadata and the page share one profile build. */
const load = cache(async (steamId: string) => {
	if (!STEAMID64_RE.test(steamId)) {
		return null;
	}
	return apiGetOrNull<ProfileView | PrivateProfile>(
		`/api/social/profiles/${steamId}`
	);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await load((await params).steamId);
	if (!data) {
		return { title: "Profile not found" };
	}
	const bio = "bio" in data ? data.bio.markdown.slice(0, 500) : undefined;
	return {
		description: bio || `${data.user.name}'s profile`,
		openGraph: data.user.avatar ? { images: [data.user.avatar] } : undefined,
		title: `${data.user.name}'s Profile`,
	};
}

/** The viewer's presents from friends when this is their own profile. */
async function ownPresents(
	steamId: string
): Promise<BirthdayGiftList | undefined> {
	const me = await getMe();
	if (me?.user.steamId !== steamId) {
		return;
	}
	return apiGet<BirthdayGiftList>("/api/birthday-gifts/received").catch(
		() => undefined
	);
}

/** Legacy profiles.php: public player profile. */
export default async function UserProfilePage({
	params,
	searchParams,
}: PageProps) {
	const [{ steamId }, query] = await Promise.all([params, searchParams]);
	const tab = parseProfileTab(query.tab);
	// The activity tab's first page renders with the profile, so the sidebar
	// below it (phones) does not jump when the feed arrives.
	const [data, follows, feed, activity, switches, received] = await Promise.all(
		[
			load(steamId),
			STEAMID64_RE.test(steamId)
				? apiGet<FollowCounts>(`/api/social/follows/${steamId}/counts`).catch(
						() => null
					)
				: null,
			tab === "activity" && STEAMID64_RE.test(steamId)
				? apiGet<FeedPage>("/api/social/feed", {
						author: steamId,
						limit: FEED_FIRST_PAGE,
						scope: "all",
					}).catch(() => undefined)
				: undefined,
			// The year of play under the header. A private profile answers 403
			// here, and the page shows its own notice instead.
			STEAMID64_RE.test(steamId)
				? apiGet<ProfileActivity>(
						`/api/social/profiles/${steamId}/activity`
					).catch(() => null)
				: null,
			getFeatureSwitches(),
			// The owner's presents from friends (birthday banner), first page.
			ownPresents(steamId),
		]
	);
	if (!data) {
		notFound();
	}
	if (!("stats" in data)) {
		return (
			<PageContainer className="space-y-4">
				<ProfileHeader
					data={data}
					follows={follows}
					guildLink={switches.guilds}
				/>
				<div className="flex flex-col items-center gap-2 rounded-2xl bg-card px-6 py-14 text-center">
					<LockIcon className="size-8 text-muted-foreground" />
					<p className="font-medium">
						{data.user.name}'s profile is set to private.
					</p>
					<p className="max-w-sm text-muted-foreground text-sm">
						Their stats, items and activity are hidden. You can still follow
						them.
					</p>
				</div>
			</PageContainer>
		);
	}
	// Days played in a row, from the year of play the graph below draws.
	const streak = activity ? buildGraph(activity, "hours").currentStreak : 0;
	const birthday = Boolean(data.user.birthday || data.birthdayToday);
	const present =
		typeof query.present === "string" && GIFT_ID_RE.test(query.present)
			? query.present
			: undefined;
	// Presents from friends are the owner's alone; they never expire, so
	// wrapped ones also show on other days. The slot loads the presents code
	// only when there is a present to show (first-load budget).
	const presents = data.isOwner ? (
		<ReceivedPresentsSlot
			initial={received}
			presentId={present}
			standalone={!birthday}
		/>
	) : null;
	return (
		<PageContainer className="space-y-4">
			<ProfileHeader
				data={data}
				follows={follows}
				guildLink={switches.guilds}
				streak={streak}
			/>
			{birthday ? (
				<BirthdayBanner
					name={data.user.name}
					own={data.isOwner}
					pack={data.isOwner ? data.birthdayPackage : null}
					presents={presents}
					steamId={data.user.steamId}
				/>
			) : (
				presents
			)}
			{data.isPrivate ? (
				<Alert>
					<LockIcon />
					<AlertDescription>
						{data.isOwner
							? "Your profile is private. Others won't be able to see this page."
							: "This profile is private. Others won't be able to see this page."}
					</AlertDescription>
				</Alert>
			) : null}
			{activity ? (
				<ActivityGraph activity={activity} author={data.user} />
			) : null}
			<div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
				<aside className="order-2 lg:order-1">
					<ProfileSidebar profile={data} />
				</aside>
				<div className="order-1 min-w-0 lg:order-2">
					<ProfileTabs
						achievements={<AchievementsBoardLazy profile={data} />}
						initialFeed={feed}
						initialTab={tab}
						statistics={<ProfileStats profile={data} />}
						steamId={steamId}
					/>
				</div>
			</div>
		</PageContainer>
	);
}
