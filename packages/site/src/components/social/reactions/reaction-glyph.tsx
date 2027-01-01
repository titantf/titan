"use client";

import { isEmojiReaction } from "@hype/contracts/emoji";
import type { EmoteLite } from "@hype/contracts/forum";
import { cn } from "@hype/ui/lib/utils";
import { ReactionImage } from "./reaction-image";

/** In colour, also on Linux: its text fonts have outlines of the older smileys. */
export const EMOJI_FONT =
	"[font-family:'Apple_Color_Emoji','Segoe_UI_Emoji','Noto_Color_Emoji','Twemoji_Mozilla',sans-serif]";

/** A standard emoji in the device's own font, or the picture of an emote. */
export function ReactionGlyph({
	className,
	emote,
	imageClassName,
}: {
	/** The emoji's own: its size is a text size. */
	className?: string;
	emote: EmoteLite;
	imageClassName?: string;
}) {
	return isEmojiReaction(emote.id) ? (
		<span
			aria-label={emote.name}
			className={cn("leading-none", EMOJI_FONT, className)}
			role="img"
		>
			{emote.id}
		</span>
	) : (
		<ReactionImage
			className={imageClassName}
			name={emote.name}
			src={emote.image}
		/>
	);
}
