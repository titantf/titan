"use client";

// The player card (#1834): the popover on a player's name or picture, the
// drawer of a phone, and the previews of the shop and the Loadout. It shows
// the whole look at a size where it can be seen: the banner, the effect over
// the card, the frame, hat and backdrop, in the colours of the theme. The
// layout and the effect's entrance are in player-card.css.
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { ownerAttr, wornDesign, wornId } from "@/components/flair/flair-model";
import { ProfileBanner } from "@/components/flair/profile-banner";
import { ProfileEffect } from "@/components/flair/profile-effect";
import { DesignScene } from "@/components/flair/theme-scene";
import { ThemeScope } from "@/components/flair/theme-scope";

/**
 * Behind the top of the card: the banner worn, else the scene of the theme,
 * else the Titan+ background of the profile, else the headquarters.
 */
function CardArt({
	background,
	flair,
	steamId,
}: {
	background?: string | null;
	flair: FlairLoadout | null | undefined;
	steamId: string;
}) {
	// A shop theme brings a banner of its own; a member's design may not.
	const design = wornId(flair, "banner") ? undefined : wornDesign(flair);
	return (
		<div className="player-card-art">
			<ProfileBanner
				background={background}
				className="h-full md:h-full"
				effectOver
				flair={flair}
				small
				steamId={steamId}
			/>
			{design ? (
				<div data-flair-owner={ownerAttr(steamId)}>
					<DesignScene look={design.look} />
				</div>
			) : null}
		</div>
	);
}

export function PlayerCard({
	actions,
	avatar,
	background,
	children,
	className,
	flair,
	own,
	steamId,
}: {
	/** Right of the picture: Follow. */
	actions?: ReactNode;
	/** The picture, `size-20`, with its flair around it. */
	avatar: ReactNode;
	/** The player's Titan+ profile background. */
	background?: string | null;
	children: ReactNode;
	className?: string;
	flair: FlairLoadout | null | undefined;
	/** The viewer's own card: it stays when others' flair is hidden. */
	own: boolean;
	steamId: string;
}) {
	const effect = wornId(flair, "effect");
	return (
		<ThemeScope
			className={cn("player-card text-sm", className)}
			flair={flair}
			own={own}
		>
			<CardArt background={background} flair={flair} steamId={steamId} />
			{effect ? (
				<span
					className="player-card-effect"
					data-flair-context="profile"
					data-flair-owner={ownerAttr(steamId)}
				>
					<ProfileEffect id={effect} />
				</span>
			) : null}
			<div className="relative px-4 pb-4">
				<div className="flex items-end justify-between gap-3">
					<div className="player-card-face">{avatar}</div>
					{actions}
				</div>
				{children}
			</div>
		</ThemeScope>
	);
}
