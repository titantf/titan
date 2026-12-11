"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { cn } from "@hype/ui/lib/utils";
import { GlobeIcon, ServerIcon } from "lucide-react";

import { Flag } from "@/components/core/flag";

import { channelMark } from "./channel-identity";

export type ChannelAvatarSize = "lg" | "md" | "sm";

/** Circle, and the size of a letter or icon in it. */
const SIZES: Record<
	ChannelAvatarSize,
	{ circle: string; letter: string; icon: string }
> = {
	lg: {
		circle: "size-11",
		icon: "size-5",
		letter: "text-base",
	},
	md: {
		circle: "size-10",
		icon: "size-5",
		letter: "text-[15px]",
	},
	sm: {
		circle: "size-7",
		icon: "size-3.5",
		letter: "text-xs",
	},
};

const TEAM_FILL = {
	blue: "bg-accent-blue text-white",
	red: "bg-accent-red text-white",
} as const;

/**
 * A channel's round avatar (X's conversation picture): the globe on the
 * brand fill for Global; a server's flag picture cropped round (public/flags,
 * so it fills the circle on every device: flag emoji sit low in their line
 * box and Windows has none); the map's game mode initial on a
 * team colour when the server has no country. Decorative: the name is
 * always written beside it.
 */
export function ChannelAvatar({
	channel,
	size = "lg",
	className,
}: {
	channel: ChatChannel;
	size?: ChannelAvatarSize;
	className?: string;
}) {
	const mark = channelMark(channel);
	const s = SIZES[size];
	const base = cn(
		"font-display grid shrink-0 place-items-center overflow-hidden rounded-full leading-none font-bold",
		s.circle,
		className
	);
	if (mark.kind === "global") {
		return (
			<span
				aria-hidden="true"
				className={cn(base, "bg-brand text-brand-foreground")}
			>
				<GlobeIcon className={s.icon} />
			</span>
		);
	}
	if (mark.kind === "flag") {
		return (
			<span aria-hidden="true" className={cn(base, "bg-tint-strong")}>
				<Flag
					className="h-full w-full rounded-none align-top ring-0"
					code={mark.code}
				/>
			</span>
		);
	}
	if (mark.kind === "mode") {
		return (
			<span
				aria-hidden="true"
				className={cn(base, TEAM_FILL[mark.team], s.letter)}
			>
				{mark.letter}
			</span>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={cn(base, "bg-tint-strong text-muted-foreground")}
		>
			<ServerIcon className={s.icon} />
		</span>
	);
}
