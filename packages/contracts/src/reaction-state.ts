/*
 * Reactions as the page shows them before the server has answered (#1235,
 * #6345). Plain functions, for posts, comments, forum threads and replies
 * (unit-tested).
 */
import { plainPlayerName } from "./colour-codes";
import { HEART_REACTION, isEmojiReaction, QUICK_REACTIONS } from "./emoji";
import type { EmoteLite, ReactionGroup } from "./forum";

export interface OwnReaction {
	emote: EmoteLite;
	reacted: boolean;
}

/** The reactions with the viewer's own one added or taken back. */
export function withReaction(
	groups: ReactionGroup[],
	{ emote, reacted }: OwnReaction
): ReactionGroup[] {
	const found = groups.find((g) => g.emote.id === emote.id);
	if (!found) {
		return reacted
			? [...groups, { count: 1, emote, mine: true, reactors: ["You"] }]
			: groups;
	}
	if (found.mine === reacted) {
		return groups;
	}
	const count = found.count + (reacted ? 1 : -1);
	return groups.flatMap((g) => {
		if (g !== found) {
			return [g];
		}
		return count > 0 ? [{ ...g, count, mine: reacted }] : [];
	});
}

const NAMES = 15;

/** What a reaction is called: the emoji itself, or the emote's `:name:`. */
export const reactionName = ({ id, name }: EmoteLite): string =>
	isEmojiReaction(id) ? id : `:${name}:`;

/** "Ana, Ben and 3 more reacted with 👍". */
export function whoReacted({ emote, reactors }: ReactionGroup): string {
	const names = reactors.slice(0, NAMES).map(plainPlayerName).join(", ");
	const more = reactors.length - NAMES;
	return `${names}${more > 0 ? ` and ${more} more` : ""} reacted with ${reactionName(emote)}`;
}

/** An emoji the way the API sends one: it has no picture. */
const emojiReaction = (id: string, name: string): EmoteLite => ({
	id,
	image: "",
	mine: false,
	name,
});

/** What a screen reader says for the ones in the tray. */
const QUICK_NAMES: Record<(typeof QUICK_REACTIONS)[number], string> = {
	"👍": "Thumbs up",
	"👏": "Clapping",
	"😂": "Laughing",
	"😮": "Surprised",
	"🔥": "Fire",
};

/** The reaction tray, in order: the heart, then the five quick ones. */
export const TRAY_REACTIONS: readonly EmoteLite[] = [
	emojiReaction(HEART_REACTION, "Heart"),
	...QUICK_REACTIONS.map((id) => emojiReaction(id, QUICK_NAMES[id])),
];

/** The viewer's reaction, and when the server had it (null: not yet). */
export interface Mark extends OwnReaction {
	at: number | null;
}
export type Marks = Readonly<Record<string, Mark>>;

/**
 * `groups`, which the server said at `saidAt`, with what the viewer did since.
 * Once a later answer is in, the server's word is enough.
 */
export const withMarks = (
	groups: ReactionGroup[],
	marks: Marks,
	saidAt: number
): ReactionGroup[] =>
	Object.values(marks)
		.filter(({ at }) => at === null || at > saidAt)
		.reduce(withReaction, groups);
