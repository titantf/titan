import type { ChatAuthor, ChatBadge } from "@hype/contracts/chat";
import { roleMarkOf } from "@hype/contracts/role-marks";
import { RoleMark } from "@hype/site/components/social/role-mark";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { cn } from "cn";
import type { CSSProperties } from "react";

import { shownImage } from "../lib/images";
import { openSitePage } from "../lib/site-pages";
import { classLook } from "../lib/web-assets";

// The author pieces of the website's chat (apps/web/src/components/chat/
// author.tsx) for the launcher: the avatar with the class silhouette when a
// player has no picture, the name in the player's colour linking to their
// profile on titan.tf, and the role mark (the website's own, from
// packages/site).

export function AuthorAvatar({
	author,
	className,
}: {
	author: Pick<ChatAuthor, "avatar" | "name">;
	className?: string;
}) {
	const avatar = shownImage(author.avatar);
	const look = classLook(author.name);
	return (
		<Avatar className={className}>
			{avatar ? (
				<AvatarImage alt="" referrerPolicy="no-referrer" src={avatar} />
			) : null}
			<AvatarFallback className="overflow-hidden" style={look.style}>
				{look.href ? (
					<svg aria-hidden="true" className="block size-full" focusable="false">
						<use href={look.href} />
					</svg>
				) : null}
			</AvatarFallback>
		</Avatar>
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
