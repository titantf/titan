"use client";

import { Sidebar } from "@hype/ui/components/sidebar/panel";
import { useSidebar } from "@hype/ui/components/sidebar/provider";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { ModeToggle } from "@/components/mode-toggle";
import { useMe } from "@/hooks/use-me";
import { useCustomising } from "@/hooks/use-nav-layout";
import { IntentLink } from "./intent-link";
import { Logo, LogoMark } from "./logo";
import { NavList } from "./nav-list";
import { RailPlay } from "./rail-play";
import { LoadingPart, SKULLET_BLOCK } from "./skullet";
import { SteamSignInButton } from "./steam-sign-in-button";
import { TeamPicker } from "./team-picker";

/** The account button's circle while the viewer or its chunk loads. */
function AccountLoading() {
	return (
		<LoadingPart label="Loading your account" loading>
			<div className="size-12 rounded-full" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

// The account block is a separate chunk: signed-out pages never download the
// wallet, menu and avatar code (webperf-shell-first-load-js).
const RailAccount = dynamic(
	() => import("./rail-account").then((m) => m.RailAccount),
	{ loading: AccountLoading }
);

// The signed-out help menu is a dropdown too: its menu code loads on demand.
const HelpMenu = dynamic(
	() => import("./account-links").then((m) => m.HelpMenu),
	{ loading: () => <div aria-hidden="true" className="h-12" /> }
);

// Customise mode (drag, eyes, the phone's sheet) loads when it is opened.
const CustomiseRail = dynamic(
	() => import("./customise-sidebar").then((m) => m.CustomiseRail),
	{ loading: () => <div className="flex-1" /> }
);
const CustomiseSheet = dynamic(() =>
	import("./customise-sidebar").then((m) => m.CustomiseSheet)
);

/** The footer's labels fade in with the last rows of the menu. */
const LATE = { "--i": 6 } as CSSProperties;

function RailFooter({ onNavigate }: { onNavigate?: () => void }) {
	const { data: me, isPending } = useMe();
	if (isPending) {
		return <AccountLoading />;
	}
	if (me) {
		return <RailAccount me={me} onNavigate={onNavigate} />;
	}
	// Signed out, the blue button is still Play: the server list is public.
	// Sign-in takes the avatar's place below it, an ink circle with the Steam
	// mark that opens into "Sign in with Steam", so both states keep the same
	// two buttons in the same two spots.
	return (
		<div className="flex flex-col gap-2">
			<RailPlay onNavigate={onNavigate} />
			<SteamSignInButton
				className="h-12 w-full justify-start gap-0 rounded-full bg-foreground p-0 font-bold text-[15px] text-background hover:bg-foreground/85 [&>svg]:mx-3.5 [&>svg]:size-5"
				label="Sign in with Steam"
				labelClassName="rail-label"
				size="lg"
			/>
			<span
				className="rail-label -mt-0.5 px-3.5 text-muted-foreground text-xs"
				style={LATE}
			>
				Free. Uses your Steam account.
			</span>
			<div className="flex items-center">
				<span className="grid size-12 shrink-0 place-items-center">
					<ModeToggle />
				</span>
				<span className="rail-label" style={LATE}>
					<TeamPicker />
				</span>
			</div>
			{/* No account menu yet: help, rules and legal open from here. */}
			<HelpMenu style={LATE} />
		</div>
	);
}

/**
 * Site navigation. From `md` up it is the rail: an icon column fixed to the
 * left edge that widens and fades its labels in on hover or keyboard focus,
 * over the page instead of pushing it (the `.rail` rules in src/rail.css).
 * Below `md` the same links, wallet and account open as a drawer from the
 * last button of the bottom bar (bottom-tabs.tsx), on that button's side.
 */
export function AppSidebar() {
	const { isMobile, setOpenMobile } = useSidebar();
	const pathname = usePathname();
	const customising = useCustomising();
	const rail = useRef<HTMLDivElement>(null);
	// The drawer closes on every page change, also one made from the account menu.
	const drawerPath = useRef(pathname);
	useEffect(() => {
		if (drawerPath.current !== pathname) {
			drawerPath.current = pathname;
			setOpenMobile(false);
		}
	}, [pathname, setOpenMobile]);
	// No hover on a touch screen: opening "More" there holds the rail open, until
	// a tap outside it or the next page. It is the page the pin was set on.
	const [pinnedOn, setPinnedOn] = useState<string | null>(null);
	const pinned = pinnedOn === pathname;

	useEffect(() => {
		if (!pinned) {
			return;
		}
		const close = (event: PointerEvent) => {
			if (!rail.current?.contains(event.target as Node)) {
				setPinnedOn(null);
			}
		};
		document.addEventListener("pointerdown", close);
		return () => document.removeEventListener("pointerdown", close);
	}, [pinned]);

	if (isMobile) {
		return (
			<>
				<Sidebar collapsible="offcanvas" side="right">
					<div className="flex h-16 shrink-0 items-center px-4 pt-[env(safe-area-inset-top)]">
						<IntentLink
							aria-label="Titan home"
							href="/"
							onClick={() => setOpenMobile(false)}
						>
							<Logo className="text-[2.5rem]" />
						</IntentLink>
					</div>
					<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
						<NavList mode="drawer" onNavigate={() => setOpenMobile(false)} />
					</div>
					{/* The rail's footer (wallet, Play, account or sign-in), labels shown. */}
					<div className="shrink-0 px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] [--rail-open:1]">
						<RailFooter onNavigate={() => setOpenMobile(false)} />
					</div>
				</Sidebar>
				{customising ? <CustomiseSheet /> : null}
			</>
		);
	}

	return (
		<div
			className="rail fixed inset-y-0 left-0 z-30 hidden flex-col md:flex"
			data-customise={customising || undefined}
			// The nav colour from Settings paints this column (src/navbar.css).
			data-navbar-surface="rail"
			data-pinned={pinned}
			ref={rail}
		>
			<div aria-hidden="true" className="rail-backdrop" />
			<div className="flex h-20 shrink-0 items-center">
				<IntentLink
					aria-label="Titan home"
					className="flex items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
					href="/"
				>
					<span className="grid size-12 shrink-0 place-items-center">
						<LogoMark className="size-11" small />
					</span>
					<span
						aria-hidden="true"
						className="rail-label pr-2 pl-2.5 font-black font-display text-[1.4rem] text-foreground uppercase leading-none"
					>
						titan
					</span>
				</IntentLink>
			</div>
			{customising ? (
				<CustomiseRail />
			) : (
				<>
					{/* The menu sits in the middle of the rail; `my-auto` (not
					    justify-center) keeps its top reachable when a short window makes
					    it scroll. The Quiet look is a plain list and stays at the top.
					    `rail-scroll` fades the edge that has more rows past it, so a cut
					    row reads as "scroll". */}
					<div className="rail-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain">
						<div className="my-auto [[data-quiet]_&]:my-0">
							<NavList
								mode="rail"
								onMoreChange={(open) =>
									setPinnedOn(
										open && !window.matchMedia("(hover: hover)").matches
											? pathname
											: null
									)
								}
							/>
						</div>
					</div>
					<div className="shrink-0 py-3">
						<RailFooter />
					</div>
				</>
			)}
		</div>
	);
}
