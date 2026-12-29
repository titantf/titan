import { hasRole } from "@hype/auth/role-rank";
import type { BirthdayGiftList } from "@hype/contracts/birthday-gifts";
import type { BlockStatus } from "@hype/contracts/blocks";
import type { TrophyShelf } from "@hype/contracts/bounty-head";
import type { CoupleOfResponse } from "@hype/contracts/chat";
import type { FollowCounts } from "@hype/contracts/follows";
import { htmlToPlainText } from "@hype/contracts/html-text";
import type { MemberCardResponse } from "@hype/contracts/member-card";
import type { PlayerMissionTimes } from "@hype/contracts/mission-times";
import type { PlayerBanHistory } from "@hype/contracts/public-bans";
import type { Eligibility } from "@hype/contracts/staff-eligibility";
import type { WornLooks } from "@hype/contracts/worn-look";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { LockIcon } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { AchievementsBoardLazy } from "@/components/achievements/board-lazy";
import {
	PROGRESS_POSITION,
	showsStaffProgress,
} from "@/components/apply/staff-progress";
import { StaffProgressCard } from "@/components/apply/staff-progress-card";
import { ProfileBanHistory } from "@/components/bans/profile-ban-history";
import { BirthdayBanner } from "@/components/birthday/birthday-banner";
import { BirthdayVoucherSlot } from "@/components/birthday/birthday-voucher-slot";
import { ReceivedPresentsSlot } from "@/components/birthday/gifts/received-presents-slot";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { ActivityGraph } from "@/components/social/activity-graph/activity-graph";
import { buildGraph } from "@/components/social/activity-graph/graph-model";
import { CollectorWindowHost } from "@/components/social/collector-window-host";
import { PROFILE_READ } from "@/components/social/feed-posts";
import type { ProfileFirst } from "@/components/social/profile-first";
import { inTheme, ProfileFrame } from "@/components/social/profile-frame";
import { ProfileHeader } from "@/components/social/profile-header";
import { maniacTitlesOf } from "@/components/social/profile-maniac";
import {
	deathrunOf,
	featuredStatsOf,
	legendStatsOf,
	profileLateOf,
	STEAMID64_RE,
	sponsoredOf,
} from "@/components/social/profile-reads";
import { ProfileSidebar } from "@/components/social/profile-sidebar";
import { ProfileSponsoredSlot } from "@/components/social/profile-sponsored-slot";
import type { ProfileRecords } from "@/components/social/profile-statistics";
import { ProfileStatisticsLazy } from "@/components/social/profile-statistics-lazy";
import { ProfileTabs } from "@/components/social/profile-tabs";
import type { FeedPage, ProfileActivity } from "@/components/social/types";
import { StaffViewLazy } from "@/components/staff-profile/staff-view-lazy";
import { StaffViewSwitch } from "@/components/staff-profile/staff-view-switch";
import { MoreByButton } from "@/components/updates/more-by-button";
import {
	type ProfilePlace,
	placeTitle,
	profileAbout,
	profileHref,
	profileTitle,
} from "@/config/profile-pages";
import { apiGet, apiGetOrNull, apiGetPublicOrNull } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import {
	isFullProfile,
	type ProfileRead,
	profileNode,
	profileSeo,
} from "@/lib/seo-schema-social";
import { getMe } from "@/lib/session";
import { roleOf } from "@/lib/staff-role";

/** Request-cached so generateMetadata and the page share one profile build. */
const load = cache((steamId: string) =>
	STEAMID64_RE.test(steamId)
		? apiGetOrNull<ProfileRead>(`/api/social/profiles/${steamId}`)
		: Promise.resolve(null)
);

/** The bio as plain text (spoilers masked), "" for a private profile. */
const bioText = (data: ProfileRead) =>
	"bio" in data ? htmlToPlainText(data.bio.html) : "";

/**
 * The metadata of a profile, or of one of its pages. Only the profile itself
 * is for search results: its tabs say the same about the same player.
 */
export async function profileMetadata(
	steamId: string,
	place: ProfilePlace
): Promise<Metadata> {
	const data = await load(steamId);
	if (!data) {
		notFound();
	}
	const { name, steamId: id } = data.user;
	const own =
		place === "activity"
			? null
			: {
					description: profileAbout(name, place),
					noindex: true,
					title: profileTitle(name, place),
				};
	// Private and thin profiles stay out of search (profileSeo).
	return pageMetadata({
		...profileSeo(data, bioText(data)),
		...own,
		// The share picture is the player's Titan 3 card (opengraph-image.tsx
		// next to each page adds it).
		image: null,
		path: profileHref(id, place),
		type: "profile",
	});
}

/** ProfilePage (full public profiles only) and the crumbs Profiles > name > tab. */
function ProfileJsonLd({
	data,
	follows,
	place,
}: {
	data: ProfileRead;
	follows: FollowCounts | null;
	place: ProfilePlace;
}) {
	const { name, steamId } = data.user;
	const crumbs = breadcrumbList([
		{ name: "Profiles", path: "/profiles" },
		{ name, path: profileHref(steamId, "activity") },
		...(place === "activity"
			? []
			: [{ name: placeTitle(place), path: profileHref(steamId, place) }]),
	]);
	return (
		<JsonLd
			data={
				isFullProfile(data) && !data.isPrivate
					? [profileNode(data, bioText(data), follows), crumbs]
					: [crumbs]
			}
		/>
	);
}

/** Whether the viewer blocked this player: a notice replaces their posts. */
async function blockedOf(steamId: string): Promise<boolean> {
	const me = await getMe();
	if (!(me && STEAMID64_RE.test(steamId)) || me.user.steamId === steamId) {
		return false;
	}
	return apiGet<BlockStatus>(`/api/social/blocks/${steamId}`)
		.then((status) => status.blocked)
		.catch(() => false);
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

/**
 * How close the viewer is to the staff requirements (#1480), on their own
 * profile until they are staff. The API reads the signed-in account, so it
 * can't answer for anybody else.
 */
async function staffProgressOf(steamId: string): Promise<Eligibility | null> {
	const me = await getMe();
	const viewer = me && { role: roleOf(me), steamId: me.user.steamId };
	if (!showsStaffProgress(viewer, steamId)) {
		return null;
	}
	return apiGet<Eligibility>(
		`/api/support/applications/${PROGRESS_POSITION}/eligibility`
	).catch(() => null);
}

/** Their bans, old mutes and gags as the Ban Board has them (#433); null without an answer. */
function banHistoryOf(steamId: string): Promise<PlayerBanHistory | null> {
	return STEAMID64_RE.test(steamId)
		? apiGetPublicOrNull<PlayerBanHistory>(
				`/api/social/profiles/${steamId}/bans`,
				{ type: "all" }
			).catch(() => null)
		: Promise.resolve(null);
}

/**
 * The Player | Staff switch (#1333): on the profiles of staff (mod and up),
 * for staff viewers and the person themselves.
 */
async function showsStaffView(data: {
	user: { id: string; role: string };
}): Promise<boolean> {
	if (!hasRole(data.user.role, "mod")) {
		return false;
	}
	const me = await getMe();
	return Boolean(
		me && (hasRole(roleOf(me), "mod") || me.user.id === data.user.id)
	);
}

/**
 * The Staff view and the Chat tab are not for everybody: whoever may not see
 * them gets the profile itself.
 */
async function guardPlace(
	place: ProfilePlace,
	staffSwitch: boolean,
	steamId: string
): Promise<void> {
	if (place !== "chat" && place !== "staff") {
		return;
	}
	const me = await getMe();
	const allowed =
		place === "staff" ? staffSwitch : me && hasRole(roleOf(me), "mod");
	if (!allowed) {
		redirect(profileHref(steamId, "activity") as Route);
	}
}

/**
 * Everything the profile page reads, side by side. The activity tab's first
 * page renders with the profile, so the sidebar below it (phones) does not
 * jump when the feed arrives.
 */
function loadProfilePage(steamId: string, place: ProfilePlace) {
	return Promise.all([
		load(steamId),
		STEAMID64_RE.test(steamId)
			? apiGet<FollowCounts>(`/api/social/follows/${steamId}/counts`).catch(
					() => null
				)
			: null,
		place === "activity" && STEAMID64_RE.test(steamId)
			? apiGet<FeedPage>("/api/social/feed", {
					author: steamId,
					limit: PROFILE_READ,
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
		// The owner's presents from friends (birthday banner), first page.
		ownPresents(steamId),
		// What they last wore on our servers; no look, no card.
		STEAMID64_RE.test(steamId)
			? apiGet<WornLooks>(`/api/worn-look/players/${steamId}`).catch(() => null)
			: null,
		// The Titan 3 player card behind the hero's "#042" chip.
		STEAMID64_RE.test(steamId)
			? apiGetPublicOrNull<MemberCardResponse>(
					`/api/social/profiles/${steamId}/card`
				).catch(() => null)
			: null,
		// Only the Statistics tab shows these; opened later, it asks itself.
		place === "statistics" && STEAMID64_RE.test(steamId)
			? legendStatsOf(steamId)
			: null,
		featuredStatsOf(steamId),
		sponsoredOf(steamId),
		// Who they are married to (#764): the couples board's row.
		STEAMID64_RE.test(steamId)
			? apiGet<CoupleOfResponse>(`/api/chat/couples/${steamId}`)
					.then((r) => r.couple)
					.catch(() => null)
			: null,
		banHistoryOf(steamId),
		staffProgressOf(steamId),
		blockedOf(steamId),
		// The bounty heads they took (#52); none, no trophy shelf.
		STEAMID64_RE.test(steamId)
			? apiGet<TrophyShelf>(`/api/bounty-heads/players/${steamId}`).catch(
					() => null
				)
			: null,
		// Their best times on the MvM missions (#1443).
		STEAMID64_RE.test(steamId)
			? apiGet<PlayerMissionTimes>(
					`/api/social/profiles/${steamId}/missions`
				).catch(() => null)
			: null,
		place === "statistics" ? deathrunOf(steamId) : null,
		STEAMID64_RE.test(steamId) ? maniacTitlesOf(steamId) : null,
		// The chips that wrapped the header onto new rows when they came late.
		STEAMID64_RE.test(steamId) ? profileLateOf(steamId) : undefined,
	]);
}

/** The records for the Statistics tab, when the page opens on it. */
const openedWith = (place: ProfilePlace, records: ProfileRecords) =>
	place === "statistics" ? records : undefined;

/**
 * A public player profile (legacy profiles.php), open on one of its tabs or on
 * the Staff view: the body of every page under /u/[steamId].
 */
export async function ProfilePage({
	first,
	place,
	present,
	steamId,
	trying,
}: {
	/** What the page itself reads for its tab; it never fails. */
	first?: Promise<ProfileFirst>;
	place: ProfilePlace;
	/** The present a notification asks to open. */
	present?: string;
	steamId: string;
	/** The profile theme the owner tries on. */
	trying?: string;
}) {
	const [
		read,
		follows,
		feed,
		activity,
		received,
		worn,
		card,
		legends,
		featured,
		sponsored,
		couple,
		bans,
		staffProgress,
		blocked,
		trophies,
		missions,
		deathrun,
		maniac,
		late,
	] = await loadProfilePage(steamId, place);
	if (!read) {
		notFound();
	}
	const data = inTheme(read, trying);
	// The Ban Board is public, so a private profile shows its bans too.
	const banHistory = (
		<ProfileBanHistory history={bans} now={Date.now()} steamId={steamId} />
	);
	if (!("stats" in data)) {
		return (
			<ProfileFrame data={data} trying={trying}>
				<ProfileJsonLd data={data} follows={follows} place={place} />
				<ProfileHeader card={card} data={data} follows={follows} late={late} />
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
				{banHistory}
			</ProfileFrame>
		);
	}
	// Days played in a row, from the year of play the graph below draws.
	const streak = activity ? buildGraph(activity, "hours").currentStreak : 0;
	const staffSwitch = await showsStaffView(data);
	await guardPlace(place, staffSwitch, steamId);
	// The header's item and card collector stats open every collector badge
	// for this player (#1212), the open track in the address. Staff profiles
	// get the Player | Staff switch under it.
	const header = (
		<>
			<CollectorWindowHost name={data.user.name} steamId={data.user.steamId}>
				<ProfileHeader
					card={card}
					data={data}
					featured={featured}
					follows={follows}
					late={late}
					streak={streak}
				/>
			</CollectorWindowHost>
			{staffSwitch ? (
				<StaffViewSwitch
					steamId={data.user.steamId}
					view={place === "staff" ? "staff" : "player"}
				/>
			) : null}
		</>
	);
	if (place === "staff") {
		// Only the body changes: the header stays, the player sections give way.
		return (
			<ProfileFrame data={data} trying={trying}>
				<ProfileJsonLd data={data} follows={follows} place={place} />
				{header}
				<StaffViewLazy userId={data.user.id} />
			</ProfileFrame>
		);
	}
	const birthday = Boolean(data.user.birthday || data.birthdayToday);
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
		<ProfileFrame data={data} trying={trying}>
			<ProfileJsonLd data={data} follows={follows} place={place} />
			{header}
			{birthday ? (
				<BirthdayBanner
					name={data.user.name}
					own={data.isOwner}
					presents={presents}
					steamId={data.user.steamId}
					voucher={data.isOwner ? <BirthdayVoucherSlot /> : null}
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
			<ProfileSponsoredSlot initial={sponsored} steamId={steamId} />
			<div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
				<aside className="order-2 lg:order-1">
					<ProfileSidebar
						bans={bans && bans.total > 0 ? banHistory : null}
						couple={couple}
						maniac={maniac}
						profile={data}
						staffProgress={
							staffProgress ? (
								<StaffProgressCard eligibility={staffProgress} />
							) : null
						}
						trophies={trophies}
						worn={worn}
					/>
				</aside>
				<div className="order-1 min-w-0 lg:order-2">
					{/* On a phone the side column is below the open tab. */}
					<MoreByButton whenStacked>
						<ProfileTabs
							achievements={<AchievementsBoardLazy profile={data} />}
							avatar={data.user.avatar}
							first={await first}
							initialBlocked={blocked}
							initialFeed={feed}
							name={data.user.name}
							runs={missions?.runs ?? null}
							statistics={
								<ProfileStatisticsLazy
									first={openedWith(place, { deathrun, legends, missions })}
									profile={data}
								/>
							}
							steamId={steamId}
						/>
					</MoreByButton>
				</div>
			</div>
		</ProfileFrame>
	);
}
