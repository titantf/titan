"use client";

// Design preview of the achievements with sample players. Development only:
// page.tsx 404s in production.

import { useEffect, useState } from "react";
import { AchievementsBoard } from "@/components/achievements/board";
import { ACHIEVEMENTS } from "@/components/achievements/catalog";
import { AchievementCoin } from "@/components/achievements/coin";
import { ServicePatch } from "@/components/achievements/service-patch";
import { BadgeShelf } from "@/components/achievements/shelf";
import {
	CoinStruckCard,
	ServiceYearCard,
} from "@/components/achievements/struck";
import { PageContainer } from "@/components/site/page-header";
import type { ProfileView } from "@/components/social/types";

const yearsAgo = (years: number, days = 0) =>
	new Date(Date.now() - (years * 365.25 + days) * 86_400_000).toISOString();

function sample(
	name: string,
	enlistedAt: string | null,
	scale: number
): ProfileView {
	const n = (value: number) => Math.floor(value * scale);
	return {
		activity: {
			commentLiked: n(310),
			commentLikes: n(420),
			comments: n(380),
			forumCommentLiked: n(90),
			forumCommentLikes: n(160),
			forumComments: n(240),
			forumThreadReactions: n(75),
			postLiked: n(900),
			postLikes: n(1310),
			posts: n(140),
			score: n(5200),
			subscribed: n(12),
			threads: n(22),
			threadsReacted: n(60),
			threadsSubscribed: n(9),
		},
		background: "",
		badgeShowcase: null,
		bio: { html: "", markdown: "" },
		canComment: false,
		canEdit: false,
		casino: {
			coinflipLosses: n(120),
			coinflipTotal: n(250),
			coinflipWinRate: 52,
			coinflipWins: n(130),
			jackpotWins: n(6),
			lotteriesWon: n(2),
			safesOpened: n(31),
		},
		country: "Singapore",
		countryCode: "SG",
		customUrl: null,
		enlisted: { at: enlistedAt, generation: enlistedAt ? 2 : 1 },
		featuredItems: [],
		isOwner: false,
		isPrivate: false,
		presence: {
			lastSeenGameAt: null,
			lastSeenWebAt: null,
			serverIp: "",
			state: "offline",
		},
		ranking: {
			country: null,
			overall: { rank: 12, total: 48_000 },
			region: null,
		},
		stats: {
			credits: 0,
			deaths: n(61_000),
			dodgeball: {
				s1: { rating: 0, topSpeed: 0 },
				s2: { rating: 0, seasonHigh: 0, topSpeed: 0 },
			},
			events: { killingCamp: 0, summerChallenge: 0, tourOfDestruction: 0 },
			gems: 0,
			hoursPlayed: n(1240),
			kdr: 2.1,
			kills: n(128_400),
			level: n(64),
			questsCompleted: n(88),
			robotAssists: n(3100),
			robotDeaths: n(900),
			robotKills: n(12_600),
			roundsWon: n(1480),
			xp: n(805_000),
		},
		statusText: "",
		user: {
			avatar: "/demo/avatars/00.svg",
			badge: null,
			id: name,
			legacyId: null,
			level: n(64),
			name,
			nameColor: "",
			plus: false,
			role: "user",
			steamId: "76561198000000000",
			username: null,
		},
		viewable: true,
	};
}

const veteran = sample("Kazotsky Kid", yearsAgo(7, 120), 1);
const regular = sample("sentry_mom", yearsAgo(3, 300), 0.12);
const recruit = sample("bonk.exe", yearsAgo(0, 96), 0.004);
const firstGen = sample("Mann Co. Intern", null, 0.5);

const [kills] = ACHIEVEMENTS;
const safe = ACHIEVEMENTS.find((a) => a.id === "safecracker") ?? kills;

export function AchievementsPreview() {
	// The toasts' confetti is random, so they render after hydration (as real
	// toasts do).
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	if (!kills) {
		return null;
	}
	return (
		<PageContainer className="space-y-10">
			<section className="space-y-4" data-shot="shelves">
				<h2 className="font-bold text-lg">Profile header shelf</h2>
				<div className="flex flex-wrap items-center gap-4">
					{[veteran, regular, recruit, firstGen].map((p) => (
						<div className="flex items-center gap-3" key={p.user.name}>
							<span className="font-semibold text-sm">{p.user.name}</span>
							<BadgeShelf profile={p} steamId={p.user.steamId} />
						</div>
					))}
				</div>
			</section>

			<section className="space-y-4" data-shot="veteran">
				<h2 className="font-bold text-lg">Veteran, 7 years</h2>
				<AchievementsBoard profile={veteran} />
			</section>

			<section className="space-y-4" data-shot="kit">
				<h2 className="font-bold text-lg">Coins and patches</h2>
				<div className="flex flex-wrap items-end gap-4">
					{[-1, 0, 1, 2, 3].map((t) => (
						<AchievementCoin achievement={kills} key={t} size="xl" tier={t} />
					))}
					{(["lg", "md", "sm", "xs"] as const).map((s) => (
						<AchievementCoin achievement={safe} key={s} size={s} tier={2} />
					))}
				</div>
				<div className="flex flex-wrap items-end gap-4 rounded-3xl bg-[#101016] p-6">
					{[1, 2, 3, 5, 8, 10, 12].map((y) => (
						<ServicePatch
							key={y}
							service={{ kind: "years", years: y }}
							size="lg"
						/>
					))}
					<ServicePatch service={{ kind: "first-gen" }} size="lg" />
					<ServicePatch ghost service={{ kind: "years", years: 4 }} size="lg" />
					{(["md", "sm", "xs"] as const).map((s) => (
						<ServicePatch
							key={s}
							service={{ kind: "years", years: 5 }}
							size={s}
						/>
					))}
				</div>
				<div className="flex flex-wrap items-end gap-4">
					{[1, 3, 5, 10].map((y) => (
						<ServicePatch
							key={y}
							service={{ kind: "years", years: y }}
							size="lg"
						/>
					))}
					<ServicePatch service={{ kind: "first-gen" }} size="lg" />
				</div>
			</section>

			<section className="space-y-4" data-shot="toasts">
				<h2 className="font-bold text-lg">Toasts</h2>
				<div className="flex flex-wrap gap-4">
					{mounted ? (
						<>
							<CoinStruckCard achievement={kills} tier={2} />
							<ServiceYearCard years={3} />
						</>
					) : null}
				</div>
			</section>

			<section className="space-y-4" data-shot="regular">
				<h2 className="font-bold text-lg">Regular, 3 years</h2>
				<AchievementsBoard profile={regular} />
			</section>

			<section className="space-y-4" data-shot="recruit">
				<h2 className="font-bold text-lg">New recruit</h2>
				<AchievementsBoard profile={recruit} />
			</section>

			<section className="space-y-4" data-shot="firstgen">
				<h2 className="font-bold text-lg">First Generation</h2>
				<AchievementsBoard profile={firstGen} />
			</section>
		</PageContainer>
	);
}
