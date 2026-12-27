import {
	BookOpenIcon,
	CircleHelpIcon,
	CrownIcon,
	Gamepad2Icon,
	GiftIcon,
	HammerIcon,
	HandshakeIcon,
	HouseIcon,
	type LucideIcon,
	MessagesSquareIcon,
	SearchIcon,
	ShoppingBagIcon,
	StoreIcon,
	ZapIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { guideAddress } from "@/lib/guide-address";
import { siteHref } from "@/lib/shared";
import { TitanMark } from "./titan-mark";

interface RailItem {
	href: string;
	icon: LucideIcon;
	title: string;
}

/**
 * The site rail's first level as a signed-out visitor sees it, in the site's
 * order: Home, then Search right under it (nav-list.tsx, titan#545), the
 * main tabs (apps/web/src/config/main-tabs.ts: Community and Market; Stats,
 * Chat, Maps and Events sit under Community), then PRIMARY_NAV_HREFS in
 * apps/web/src/config/nav.ts, same icons as
 * nav-groups.ts. Every row leaves the docs for that page of the site.
 */
const SITE_ITEMS: readonly RailItem[] = [
	{ href: "/", icon: HouseIcon, title: "Home" },
	{ href: "/search", icon: SearchIcon, title: "Search" },
	{ href: "/forum", icon: MessagesSquareIcon, title: "Community" },
	{ href: "/market", icon: StoreIcon, title: "Market" },
	{ href: "/outpost", icon: HandshakeIcon, title: "Outpost" },
	{ href: "/arcade", icon: Gamepad2Icon, title: "Arcade" },
	{ href: "/arcade/giveaways", icon: GiftIcon, title: "Giveaways" },
	{ href: "/shop", icon: ShoppingBagIcon, title: "Shop" },
	{ href: "/plus", icon: CrownIcon, title: "Titan+" },
	{ href: "/workshop", icon: HammerIcon, title: "Workshop" },
];

function Row({
	active = false,
	children,
	href,
	icon: Icon,
	index,
}: {
	active?: boolean;
	children: ReactNode;
	href: string;
	icon: LucideIcon;
	index: number;
}) {
	return (
		<a
			aria-current={active ? "page" : undefined}
			className="rail-row text-fd-foreground/85 hover:text-fd-foreground"
			data-active={active ? "" : undefined}
			href={href}
		>
			<span className="grid size-12 shrink-0 place-items-center">
				<Icon
					aria-hidden="true"
					className={active ? "size-6 text-fd-foreground" : "size-6"}
				/>
			</span>
			<span
				className="rail-label font-semibold text-[15px]"
				style={{ "--i": index } as CSSProperties}
			>
				{children}
			</span>
		</a>
	);
}

/**
 * The site's left rail, so the docs sit inside titan.tf instead of beside it:
 * the logo home, the site's sections, Docs lit as the page you are on, and
 * Play. From `md` up it is an icon column fixed to the left edge that widens
 * over the page on hover or keyboard focus (the `.rail` rules in global.css,
 * after apps/web/src/rail.css). Phones keep the docs' own top bar and menu.
 */
export function SiteRail() {
	return (
		<nav
			aria-label="titan.tf"
			className="rail fixed inset-y-0 left-0 z-40 hidden flex-col md:flex"
		>
			<div aria-hidden="true" className="rail-backdrop" />
			<div className="flex h-20 shrink-0 items-center">
				<a
					aria-label="Titan home"
					className="flex items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-fd-ring"
					href={siteHref("/")}
				>
					<span className="grid size-12 shrink-0 place-items-center text-fd-foreground">
						<TitanMark className="size-11 p-[4%]" />
					</span>
					<span
						aria-hidden="true"
						className="rail-label pr-2 pl-2.5 font-black font-display text-[1.4rem] text-fd-foreground uppercase leading-none"
					>
						Titan
					</span>
				</a>
			</div>
			<div className="rail-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain">
				<div className="my-auto flex flex-col gap-0.5">
					{SITE_ITEMS.map((item, index) => (
						<Row
							href={siteHref(item.href)}
							icon={item.icon}
							index={index}
							key={item.href}
						>
							{item.title}
						</Row>
					))}
					<Row
						active
						href={guideAddress("/docs")}
						icon={BookOpenIcon}
						index={SITE_ITEMS.length}
					>
						Docs
					</Row>
				</div>
			</div>
			<div className="flex shrink-0 flex-col gap-2 py-3">
				<a
					className="group flex h-12 w-full items-center rounded-full bg-fd-brand font-bold text-[17px] text-fd-brand-foreground outline-none transition-colors hover:bg-fd-brand/90 focus-visible:ring-2 focus-visible:ring-fd-ring"
					href={siteHref("/servers")}
				>
					<span className="grid size-12 shrink-0 place-items-center">
						<ZapIcon aria-hidden="true" className="size-6 fill-current" />
					</span>
					<span className="rail-label" style={{ "--i": 6 } as CSSProperties}>
						Play
					</span>
				</a>
				<Row href={guideAddress("/docs/help")} icon={CircleHelpIcon} index={7}>
					Help
				</Row>
			</div>
		</nav>
	);
}
