import { rebirthMark } from "@hype/contracts/rebirth";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { SiteAlertRail } from "@/components/admin/site-alert-rail";
import { DOCS_URL } from "@/components/core/docs-link";
import { Num } from "@/components/core/num";
import type { HomeResponse } from "@/components/core/types";
import { WidgetList } from "@/components/home-widgets/widget-list";
import type { WidgetSeed } from "@/components/home-widgets/widget-seed";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";
import { formatNumberFull } from "@/lib/format";
import { CommunityStats } from "./community-stats";
import { DailyCard, PlusUpsell, RebirthReadyCard } from "./home-cards-lazy";

/** A block of the right column: filled, borderless, with a display heading. */
export function RailBlock({
	title,
	action,
	children,
	className,
}: {
	title: ReactNode;
	action?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className={cn("relative rounded-2xl bg-muted/60 p-4", className)}>
			<SnowCap />
			<div className="mb-3 flex items-baseline justify-between gap-3">
				<h2 className="font-display font-extrabold text-[22px] uppercase leading-none">
					{title}
				</h2>
				{action}
			</div>
			{children}
		</section>
	);
}

const FOOTER_LINKS = [
	{ href: "/terms", title: "Terms" },
	{ href: "/privacy", title: "Privacy" },
	{ href: "/rules", title: "Rules" },
	{ href: "/help", title: "Help" },
] as const;

/**
 * Right column of the timeline: announcements first, then the player's
 * widgets (#927, components/home-widgets, the mini chat, Secret Santa, the
 * season, the legend hunt and the advent calendar among them; `seed` is
 * their first data), then the community numbers. All figures come from the
 * API. `announcements` is the page: `/` also shows its own one. Below `xl`
 * a floating button opens the same rail in a drawer (#760, #1383), `roomy`
 * there: Customise widgets gets finger-sized controls, and the chat widget
 * is a short card that opens /chat (#1334).
 */
export function HomeRail({
	announcements,
	home,
	roomy = false,
	seed,
	signedIn,
}: {
	announcements: "home" | "activity";
	home: HomeResponse | null;
	roomy?: boolean;
	seed: WidgetSeed;
	signedIn: boolean;
}) {
	const online = home?.online.users ?? [];

	return (
		<div className="space-y-4">
			<SiteAlertRail home={announcements === "home"} />
			<WidgetList roomy={roomy} seed={seed} />

			{signedIn ? (
				<>
					<RebirthReadyCard />
					<DailyCard />
					<PlusUpsell />
				</>
			) : null}

			{home ? (
				<RailBlock title="The community">
					<CommunityStats
						newToday={home.stats.newUsers.day}
						players={home.stats.totalUsers}
						visitorsToday={home.stats.webUsers.day}
					/>
					{online.length > 0 ? (
						<div className="mt-5">
							<p className="mb-2 text-muted-foreground text-xs">
								<Num value={home.online.count} /> on the website right now
							</p>
							<div className="flex flex-wrap gap-1.5">
								{online.slice(0, 18).map((u) => (
									<PlayerLink
										aria-label={u.name}
										key={u.steamId}
										steamId={u.steamId}
										title={[
											u.name,
											rebirthMark(u.rebirths),
											`Level ${formatNumberFull(u.level)}`,
										]
											.filter(Boolean)
											.join(" · ")}
									>
										<AuthorAvatar author={{ ...u, plus: false }} />
									</PlayerLink>
								))}
							</div>
						</div>
					) : null}
					<Link
						className="mt-3 inline-flex items-center gap-1 font-semibold text-brand-text text-xs hover:underline"
						href="/stats"
					>
						More statistics{" "}
						<ArrowRightIcon aria-hidden="true" className="size-3" />
					</Link>
				</RailBlock>
			) : null}

			<nav
				aria-label="Legal"
				className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-6 text-muted-foreground text-xs"
			>
				{signedIn ? (
					// Signed in, `/` is the feed: the landing lives at /about.
					<Link className="hover:text-foreground hover:underline" href="/about">
						About Titan
					</Link>
				) : null}
				{FOOTER_LINKS.map((link) => (
					<Link
						className="hover:text-foreground hover:underline"
						href={link.href}
						key={link.href}
					>
						{link.title}
					</Link>
				))}
				<Link className="hover:text-foreground hover:underline" href={DOCS_URL}>
					Docs
				</Link>
				<span className="font-semibold text-foreground">
					© {new Date().getFullYear()} Titan
				</span>
			</nav>
		</div>
	);
}
