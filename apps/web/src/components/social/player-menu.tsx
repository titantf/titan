"use client";

// The menu on a right-click on any player (avatar or name): their profile,
// its link, their inventory, an invite to your party (#2202), for guild
// officers a guild invite, Send trade offer (#1738), Report player (#2061),
// and Block / Unblock (#216), so the author of a comment or chat line can be
// reported or blocked where they are. One menu is mounted for the whole site (in the providers); every
// `PlayerLink` opens it.
// Shift and right-click keeps the browser's own menu.
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
} from "@hype/ui/components/dropdown-menu";
import {
	BackpackIcon,
	ExternalLinkIcon,
	LinkIcon,
	UserRoundIcon,
	UserXIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { PartyInviteMenuItem } from "@/components/chat/party-invite-menu-item";
import { InviteMenuItem } from "@/components/guilds/invite-menu-item";
import { useViewerSteamId } from "@/components/social/follow-queries";
import {
	onPlayerMenu,
	type PlayerMenuTarget,
} from "@/components/social/player-menu-store";
import { profileTabHref } from "@/config/profile-pages";
import { reportPlayerHref } from "@/config/report-pages";
import { toast } from "@/lib/toast";

import { BlockConfirmDialog, BlockMenuItem } from "./block-menu";
import { TradeOfferMenuItems } from "./trade-offer-menu";

async function copyProfileLink(steamId: string) {
	try {
		await navigator.clipboard.writeText(
			`${window.location.origin}/u/${steamId}`
		);
		toast.success("Link copied");
	} catch {
		toast.error("Could not copy the link");
	}
}

export function PlayerMenu() {
	const [target, setTarget] = useState<PlayerMenuTarget | null>(null);
	const anchor = useMemo(
		() => ({
			getBoundingClientRect: () =>
				new DOMRect(target?.x ?? 0, target?.y ?? 0, 0, 0),
		}),
		[target]
	);
	const [open, setOpen] = useState(false);
	const viewer = useViewerSteamId();
	/** The player a block is asked for; the dialog outlives the menu. */
	const [blocking, setBlocking] = useState<string | null>(null);
	const [confirming, setConfirming] = useState(false);
	useEffect(
		() =>
			onPlayerMenu((next) => {
				setTarget(next);
				setOpen(true);
			}),
		[]
	);
	if (!target) {
		return null;
	}
	const { steamId } = target;
	const profile = `/u/${steamId}` as Route;
	return (
		<>
			<DropdownMenu onOpenChange={setOpen} open={open}>
				<DropdownMenuContent
					align="start"
					anchor={anchor}
					aria-label="Player menu"
					className="w-52"
					sideOffset={2}
				>
					<DropdownMenuItem render={<Link href={profile} prefetch={false} />}>
						<UserRoundIcon /> Open profile
					</DropdownMenuItem>
					<DropdownMenuItem
						render={<a href={target.href} rel="noopener" target="_blank" />}
					>
						<ExternalLinkIcon /> Open in new tab
					</DropdownMenuItem>
					<DropdownMenuItem onClick={() => copyProfileLink(steamId)}>
						<LinkIcon /> Copy profile link
					</DropdownMenuItem>
					<DropdownMenuItem
						render={
							<Link
								href={profileTabHref(steamId, "inventory") as Route}
								prefetch={false}
							/>
						}
					>
						<BackpackIcon /> Inventory
					</DropdownMenuItem>
					<PartyInviteMenuItem steamId={steamId} />
					<InviteMenuItem steamId={steamId} />
					<TradeOfferMenuItems steamId={steamId} />
					{/* Signed out too: the form's page asks to sign in first. */}
					{viewer === steamId ? null : (
						<DropdownMenuItem
							render={
								<Link href={reportPlayerHref(steamId)} prefetch={false} />
							}
						>
							<UserXIcon /> Report player
						</DropdownMenuItem>
					)}
					<BlockMenuItem
						onBlock={() => {
							setBlocking(steamId);
							setConfirming(true);
						}}
						steamId={steamId}
					/>
				</DropdownMenuContent>
			</DropdownMenu>
			{blocking ? (
				<BlockConfirmDialog
					key={blocking}
					onOpenChange={setConfirming}
					open={confirming}
					steamId={blocking}
				/>
			) : null}
		</>
	);
}
