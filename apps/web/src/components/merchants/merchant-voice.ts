// When a merchant speaks: hello once a day, then the page's top news, a new
// line only when the news changes and never on top of the last one (another
// page under him is worth a word at once); answers to a click, a hover and his easter egg. No React: the scene calls it.

import type { Merchant } from "@hype/contracts/merchants";

import type { MerchantNews } from "./merchant-events";
import {
	type MerchantMemory,
	readMemory,
	utcDay,
	writeMemory,
} from "./merchant-memory";
import {
	clickLine,
	greetingLine,
	interactionLine,
	newsLine,
} from "./merchant-talk";

/** Quiet time between two lines he says unasked. */
export const GAP_MS = 7000;
/** A hover line no more often than this. */
const HOVER_GAP_MS = 12_000;
/** A hover says nothing this soon after another line. */
const HOVER_QUIET_MS = 4000;
/** Greeted already today and no news yet: hello anyway after this. */
const FALLBACK_MS = 2500;

export interface MerchantVoice {
	click: (news: readonly MerchantNews[]) => void;
	dispose: () => void;
	/** His easter egg turned on or off. */
	egg: (on: boolean) => void;
	greet: () => void;
	/** The page's news; `topic` is the page, when he stands above several. */
	hear: (news: readonly MerchantNews[] | null, topic?: string) => void;
	hover: () => void;
}

export function createVoice(
	merchant: Merchant,
	show: (text: string) => void,
	random: () => number = Math.random
): MerchantVoice {
	let memory: MerchantMemory = readMemory(merchant.id);
	let saidAt = 0;
	let hoverAt = 0;
	let last = "";
	let told = "";
	let waiting = "";
	let timer = 0;
	let fallback = 0;
	let about = "";
	/** On to another page, and he has not said a word about it yet. */
	let moved = false;

	const remember = (patch: Partial<MerchantMemory>) => {
		memory = { ...memory, ...patch };
		writeMemory(merchant.id, memory);
	};
	const say = (text: string) => {
		saidAt = Date.now();
		moved = false;
		last = text;
		show(text);
	};
	const hello = () => say(greetingLine(merchant, last, random));
	const tell = (news: MerchantNews) => {
		told = news.key;
		waiting = "";
		const text = newsLine(merchant, news, last, random);
		if (!text) {
			return;
		}
		say(text);
		if (news.seen && !memory.seen.includes(news.seen)) {
			remember({ seen: [...memory.seen, news.seen] });
		}
	};
	/** The page under him changed: what he said was about the last one. */
	const turnTo = (topic: string) => {
		moved = about !== "";
		about = topic;
		told = "";
		waiting = "";
		window.clearTimeout(timer);
		if (moved) {
			window.clearTimeout(fallback);
			fallback = window.setTimeout(() => {
				if (moved) {
					hello();
				}
			}, FALLBACK_MS);
		}
	};

	return {
		click: (news) => say(clickLine(merchant, news, last, random)),
		dispose: () => {
			window.clearTimeout(timer);
			window.clearTimeout(fallback);
		},
		egg: (on) => {
			remember({ egg: on, found: true });
			say(
				interactionLine(merchant, on ? "hidden" : "hiddenUndo", last, random)
			);
		},
		greet: () => {
			const today = utcDay(Date.now());
			if (memory.greetedDay !== today) {
				remember({ greetedDay: today });
				hello();
				return;
			}
			fallback = window.setTimeout(() => {
				if (saidAt === 0) {
					hello();
				}
			}, FALLBACK_MS);
		},
		hear: (news, topic = "") => {
			if (topic !== about) {
				turnTo(topic);
			}
			const top = news?.[0];
			if (!top || top.key === told || top.key === waiting) {
				return;
			}
			window.clearTimeout(timer);
			waiting = top.key;
			const wait = moved ? 0 : Math.max(0, saidAt + GAP_MS - Date.now());
			timer = window.setTimeout(() => tell(top), wait);
		},
		hover: () => {
			const now = Date.now();
			if (now - hoverAt < HOVER_GAP_MS || now - saidAt < HOVER_QUIET_MS) {
				return;
			}
			hoverAt = now;
			say(interactionLine(merchant, "hover", last, random));
		},
	};
}
