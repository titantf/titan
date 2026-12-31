"use client";

import { useSidebar } from "@hype/ui/components/sidebar";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";

import { ModeToggle } from "@/components/mode-toggle";
import { LogoMark } from "@/components/site/logo";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";
import { TAP_AREA } from "@/lib/tap-area";
import { CommandMenu } from "./command-menu";
import { IntentLink } from "./intent-link";

/** The account widgets' place while the viewer or their chunk loads. */
function ActionsLoading() {
	return (
		<LoadingPart label="Loading your account" loading>
			<div className="h-7 w-24 rounded-md" {...SKULLET_BLOCK} />
		</LoadingPart>
	);
}

// Signed-in widgets are a separate chunk: rendered (and preloaded) only when
// there is a viewer, never part of a signed-out page's first-load JS.
const SignedInActions = dynamic(
	() => import("./signed-in-actions").then((m) => m.SignedInActions),
	{ loading: ActionsLoading }
);

/**
 * Phone top bar of the admin console (below `md`): logo, the console's
 * search, account.
 * The console's sections are in its bottom tab bar (admin/admin-bottom-
 * tabs.tsx). The site itself has no header on a phone, only the bottom bar
 * (bottom-tabs.tsx). The widgets only mount on a phone: one search shortcut
 * listener and one wallet per page.
 */
export function TopBar() {
	const { data: me, isPending } = useMe();
	const { isMobile } = useSidebar();

	return (
		<header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 bg-background/85 px-3 backdrop-blur md:hidden">
			<IntentLink
				aria-label="Titan home"
				className={cn(TAP_AREA, "max-md:after:min-w-[44px]")}
				href="/"
			>
				<LogoMark className="size-8" small />
			</IntentLink>
			<div className="flex flex-1 items-center">
				{isMobile ? <CommandMenu scope="console" /> : null}
			</div>
			{isMobile ? (
				<div className="flex items-center gap-1.5">
					{isPending ? <ActionsLoading /> : null}
					{me ? <SignedInActions me={me} /> : null}
					{isPending || me ? null : (
						<>
							<ModeToggle />
							<SteamSignInButton
								className="rounded-full bg-brand font-bold text-brand-foreground hover:bg-brand/90"
								shortLabel="Sign in"
							/>
						</>
					)}
				</div>
			) : null}
		</header>
	);
}
