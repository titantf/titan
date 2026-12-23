// Cuts a chat line into plain text and the players it mentions, for the
// website and the launcher (titantf/titan#1568). The places come with the
// message (`ChatMessage.mentions`): no client works out a player from a name.
import type { ChatMention } from "./chat";

export interface MentionPart {
	/** The player `text` stands for. */
	mention?: ChatMention;
	text: string;
}

/**
 * The parts of `message` in order. A place that does not hold an "@name"
 * there, or lies inside another one, stays text.
 */
export function splitMentions(
	message: string,
	mentions: readonly ChatMention[] | undefined
): MentionPart[] {
	const parts: MentionPart[] = [];
	let end = 0;
	const inOrder = [...(mentions ?? [])].sort((a, b) => a.start - b.start);
	for (const mention of inOrder) {
		const { length, start } = mention;
		const fits =
			start >= end &&
			length > 1 &&
			start + length <= message.length &&
			message[start] === "@";
		if (!fits) {
			continue;
		}
		if (start > end) {
			parts.push({ text: message.slice(end, start) });
		}
		end = start + length;
		parts.push({ mention, text: message.slice(start, end) });
	}
	if (end < message.length) {
		parts.push({ text: message.slice(end) });
	}
	return parts;
}
