// The emotes of the picker in the browser mock (site/mock-messages.ts): one of
// the player's own, one favourite and one more, all with the inline picture.
import type { ChatAuthor, EmoteItem } from "@hype/contracts/chat";

const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

/** A small inline emote, so the preview needs no network. */
export const EMOTE_SVG = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#e7b53b"/><circle cx="5.5" cy="6.5" r="1" fill="#1c1a17"/><circle cx="10.5" cy="6.5" r="1" fill="#1c1a17"/><path d="M4.5 9.5q3.5 3.5 7 0" stroke="#1c1a17" fill="none"/></svg>'
)}`;

const creator = (n: number, name: string): ChatAuthor => ({
	avatar: "",
	badge: null,
	level: 42,
	levelBucket: 4,
	name,
	nameColor: "",
	steamId: `7656119800000000${n}`,
	userId: `user-${n}`,
});

const item = (
	n: number,
	name: string,
	by: ChatAuthor,
	extra: Partial<EmoteItem> = {}
): EmoteItem => ({
	createdAt: ago(n * DAY),
	creator: by,
	deletableUntil: null,
	description: "",
	favouritedAt: null,
	favourites: n,
	id: `6ade8b36${(800 + n).toString(16).padStart(16, "0")}`,
	image: EMOTE_SVG,
	isFavourite: false,
	mine: false,
	name,
	...extra,
});

export const mockEmoteItems = (): EmoteItem[] => [
	item(1, "happy", creator(0, "mockplayer"), { mine: true }),
	item(2, "gg", creator(1, "kiwi.mock"), {
		favouritedAt: ago(DAY),
		isFavourite: true,
	}),
	item(3, "tank", creator(2, "rivet.mock")),
];
