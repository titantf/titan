import type { ChatMention } from "@hype/contracts/chat";
import { splitMentions } from "@hype/contracts/chat-mentions";
import type { CSSProperties } from "react";

import { PlayerLink } from "@/components/social/profile-hover";

import { EmoteText } from "./emote-text";

/** On the viewer's own bubble the pill takes the colour of its text. */
const OWN_STYLE = { "--mention-color": "currentColor" } as CSSProperties;

/**
 * A chat message (titantf/titan#1568): the players it mentions as the pills of
 * posts (mention.css), which open the player's card (a sheet on a phone), the
 * rest as text with emotes. A name is React text, never markup.
 */
export function MessageText({
	emotes,
	mentions,
	own = false,
	text,
}: {
	emotes: Record<string, string>;
	mentions?: ChatMention[];
	/** On the viewer's own bubble (accent fill). */
	own?: boolean;
	text: string;
}) {
	let offset = 0;
	return splitMentions(text, mentions).map(({ mention, text: part }) => {
		const key = offset;
		offset += part.length;
		return mention ? (
			<PlayerLink
				className="mention whitespace-normal!"
				key={key}
				steamId={mention.steamId}
				style={own ? OWN_STYLE : undefined}
				tapOpensCard
			>
				@{mention.name}
			</PlayerLink>
		) : (
			<EmoteText emotes={emotes} key={key} text={part} />
		);
	});
}
