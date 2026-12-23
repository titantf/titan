"use client";

import { Button } from "@hype/ui/components/button";
import { Sidebar } from "@hype/ui/components/sidebar/panel";
import { useSidebar } from "@hype/ui/components/sidebar/provider";
import { XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { ModeToggle } from "@/components/mode-toggle";
import { Logo, LogoMark } from "@/components/site/logo";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { useCustomising } from "@/hooks/use-nav-layout";
import { useRailKeptOpen } from "@/hooks/use-rail-kept-open";
import { IntentLink } from "./intent-link";
import { NavList } from "./nav-list";
import { RailPlay } from "./rail-play";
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
 * left edge that widens and fades its labels in on hover or keyboard focus.
 * It has no fill of its own, so the page gives way to it: `rail-room` holds
 * its place in the shell row and widens with it (src/rail.css).
 * Below `md` the same links, wallet and account open as a drawer from the
 * last button of the bottom bar (bottom-tabs.tsx), on that button's side.
 */
export function AppSidebar({ keptOpen = false }: { keptOpen?: boolean }) {
	const { isMobile, setOpenMobile } = useSidebar();
	// "Keep sidebar open" is a switch in the account and help menus now (#1218):
	// a touch screen (an iPad) has no hover, so without it the rail stayed an
	// icon column whose page names never showed (#858). The cookie keeps it.
	const kept = useRailKeptOpen(keptOpen);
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
					{/* The drawer comes up from the bottom, so no top safe-area pad:
					    the logo row holds the logo and the close button (#784). */}
					<div className="flex h-14 shrink-0 items-center justify-between gap-2 border-sidebar-border border-b pr-2 pl-4">
						<IntentLink
							aria-label="Titan home"
							href="/"
							onClick={() => setOpenMobile(false)}
						>
							<Logo className="text-[2.25rem]" />
						</IntentLink>
						<Button
							aria-label="Close menu"
							onClick={() => setOpenMobile(false)}
							size="icon"
							variant="ghost"
						>
							<XIcon />
						</Button>
					</div>
					{/* One scroll area for the links and the footer (wallet, Play,
					    account or sign-in, labels shown): the drawer is at most half
					    the screen, so a pinned footer would leave the list a sliver
					    and hide everything below it (#784). */}
					<div
						className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
						data-testid="mobile-nav-scroll"
					>
						<NavList mode="drawer" onNavigate={() => setOpenMobile(false)} />
						<div className="px-1 pt-3 [--rail-open:1]">
							<RailFooter onNavigate={() => setOpenMobile(false)} />
						</div>
					</div>
				</Sidebar>
				{customising ? <CustomiseSheet /> : null}
			</>
		);
	}

	return (
		<div className="rail-room hidden md:block">
			<div
				className="rail fixed inset-y-0 left-0 z-30 flex flex-col"
				data-customise={customising || undefined}
				data-kept-open={kept || undefined}
				// The nav colour from Settings paints this column (src/navbar.css).
				data-navbar-surface="rail"
				data-pinned={pinned}
				ref={rail}
			>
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
							Titan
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
		</div>
	);
}
