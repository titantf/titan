/**
 * The standard emoji of the picker (#6344), without React (unit-tested): the
 * list as the picker reads it, skin tones, search and the recently used ones.
 */

export interface Emoji {
	emoji: string;
	name: string;
	/** Takes a skin tone. */
	toned: boolean;
	/** Its name and the words to find it by, in small letters. */
	words: string;
}

export interface EmojiGroup {
	items: Emoji[];
	name: string;
}

/** As the emoji take them; the first one is the plain yellow. */
export const SKIN_TONES = [
	{ name: "Default", tone: "" },
	{ name: "Light", tone: "🏻" },
	{ name: "Medium-light", tone: "🏼" },
	{ name: "Medium", tone: "🏽" },
	{ name: "Medium-dark", tone: "🏾" },
	{ name: "Dark", tone: "🏿" },
] as const;

/** How many recently used emoji are kept: three rows. */
export const RECENT_MAX = 27;

const HANDSHAKE = "🤝";
const TAKES_TONE = /\p{Emoji_Modifier_Base}\uFE0F?/gu;
const TONES = /[\u{1F3FB}-\u{1F3FF}]/gu;
const LOOKS = /\uFE0F/g;
const SPACES = /\s+/;

/** The groups of `@hype/contracts/emoji-list`, one line per emoji. */
export const readEmoji = (
	groups: readonly { list: string; name: string }[]
): EmojiGroup[] =>
	groups.map(({ list, name }) => ({
		items: list
			.trim()
			.split("\n")
			.map((line) => {
				const [emoji = "", title = "", words = "", tone] = line.split("|");
				return {
					emoji,
					name: title,
					toned: tone === "t",
					words: `${title} ${words}`.toLowerCase(),
				};
			}),
		name,
	}));

/** `emoji`, one that takes a skin tone, in `tone`: every person in it. */
export const withTone = (emoji: string, tone: string): string =>
	tone
		? emoji.replace(TAKES_TONE, (base) =>
				// Between two people the hands take none of their own.
				base.startsWith(HANDSHAKE) && emoji !== HANDSHAKE
					? base
					: `${base.replace(LOOKS, "")}${tone}`
			)
		: emoji;

/** The same for an emoji in every skin tone. */
export const plainEmoji = (emoji: string): string =>
	emoji.replace(TONES, "").replace(LOOKS, "");

/** The names of all emoji, by `plainEmoji`. */
export const emojiNames = (
	groups: readonly EmojiGroup[]
): ReadonlyMap<string, string> =>
	new Map(
		groups.flatMap(({ items }) =>
			items.map(({ emoji, name }) => [plainEmoji(emoji), name] as const)
		)
	);

/** Lower is a better match; null is none. Every word starts one of `words`. */
function rank(words: string, name: string, asked: readonly string[]) {
	const text = ` ${words}`;
	if (!asked.every((word) => text.includes(` ${word}`))) {
		return null;
	}
	const first = asked[0] ?? "";
	if (name.startsWith(first)) {
		return 0;
	}
	return ` ${name}`.includes(` ${first}`) ? 1 : 2;
}

/** The emoji `q` asks for, the closest names first. */
export function findEmoji(
	groups: readonly EmojiGroup[],
	q: string,
	max: number
): Emoji[] {
	const asked = q.toLowerCase().split(SPACES).filter(Boolean);
	if (asked.length === 0) {
		return [];
	}
	const found: Emoji[][] = [[], [], []];
	for (const { items } of groups) {
		for (const item of items) {
			const at = rank(item.words, item.name.toLowerCase(), asked);
			if (at !== null) {
				found[at]?.push(item);
			}
		}
	}
	return found.flat().slice(0, max);
}

/** The stored list of recently used emoji; anything else is an empty one. */
export function readRecent(stored: string | null): string[] {
	try {
		const list: unknown = JSON.parse(stored ?? "[]");
		return Array.isArray(list)
			? list
					.filter((emoji): emoji is string => typeof emoji === "string")
					.slice(0, RECENT_MAX)
			: [];
	} catch {
		return [];
	}
}

/** The list to store once `emoji` was used: it comes first, and once. */
export const addRecent = (stored: string | null, emoji: string): string =>
	JSON.stringify(
		[emoji, ...readRecent(stored).filter((old) => old !== emoji)].slice(
			0,
			RECENT_MAX
		)
	);
