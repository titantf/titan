import type { ChatAuthor, ChatBadge } from "@hype/contracts/chat";
import { roleMarkOf } from "@hype/contracts/role-marks";
import { PlayerPicture } from "@hype/site/components/player/player-picture";
import { RoleMark } from "@hype/site/components/social/role-mark";
import { AvatarFallback } from "@hype/ui/components/avatar";
import { cn } from "cn";
import type { CSSProperties } from "react";

import { shownImage } from "../lib/images";
import { openSitePage } from "../lib/site-pages";
import type { Account } from "../lib/types";
import { classLook } from "../lib/web-assets";

// The author pieces of the website's chat (apps/web/src/components/chat/
// author.tsx) for the launcher: the website's own player picture (hat, frame,
// backdrop and streak fire, #1604), the name in the player's colour linking
// to their profile on titan.tf, and the website's own role mark.

/** Whose picture it is. No `flair` (an older server): read by `steamId`. */
type PictureAuthor = Pick<ChatAuthor, "avatar" | "flair" | "name"> & {
	steamId: string | null;
};

/** The signed-in player, for their own picture. */
export const authorOf = ({ flair, user }: Account): PictureAuthor => ({
	avatar: user.image ?? "",
	flair,
	name: user.name,
	steamId: user.steamId,
});

/** The one player picture of the launcher; the level stands beside the name. */
export function AuthorAvatar({
	author,
	className,
}: {
	author: PictureAuthor;
	className?: string;
}) {
	const look = classLook(author.name);
	return (
		<PlayerPicture
			className={className}
			// The launcher brings its own class silhouettes: they show offline too.
			fallback={
				<AvatarFallback className="overflow-hidden" style={look.style}>
					{look.href ? (
						<svg
							aria-hidden="true"
							className="block size-full"
							focusable="false"
						>
							<use href={look.href} />
						</svg>
					) : null}
				</AvatarFallback>
			}
			player={{
				avatar: shownImage(author.avatar),
				flair: author.flair,
				name: author.name,
				steamId: author.steamId,
			}}
		/>
	);
}

/**
 * Staff / Titan+ mark (#767): the website's role symbol, with the role's name
 * in the tooltip. The owner wears Admin's mark and name.
 */
export function RoleBadge({ badge }: { badge: ChatBadge }) {
	return badge ? <RoleMark kind={roleMarkOf(badge)} /> : null;
}

/** Opens a player's titan.tf profile. */
export function openProfile(steamId: string) {
	openSitePage(`/u/${steamId}`);
}

/** The player's name in their site colour; opens their profile. */
export function AuthorName({
	author,
	className,
}: {
	author: ChatAuthor;
	className?: string;
}) {
	return (
		<button
			className={cn(
				"ln-name rounded-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
				className
			)}
			onClick={() => openProfile(author.steamId)}
			style={
				author.nameColor
					? ({ "--name": `#${author.nameColor}` } as CSSProperties)
					: undefined
			}
			title={`${author.name}'s profile`}
			type="button"
		>
			{author.name}
		</button>
	);
}
