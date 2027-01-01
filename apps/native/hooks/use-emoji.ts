import {
	addRecent,
	type EmojiGroup,
	readEmoji,
	readRecent,
	SKIN_TONES,
} from "@hype/contracts/emoji-picker";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState, useSyncExternalStore } from "react";

let list: EmojiGroup[] | null = null;

/** The standard emoji: part of the app, read when a picker opens (#6344). */
export function useEmojiList() {
	const [groups, setGroups] = useState(list);
	const [error, setError] = useState<Error | null>(null);
	const [tries, setTries] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tries` reads it again
	useEffect(() => {
		if (list) {
			return;
		}
		let active = true;
		import("@hype/contracts/emoji-list")
			.then(({ EMOJI_GROUPS }) => {
				list ??= readEmoji(EMOJI_GROUPS);
				if (active) {
					setGroups(list);
				}
			})
			.catch((reason: unknown) => {
				if (active) {
					setError(reason instanceof Error ? reason : new Error("Not loaded"));
				}
			});
		return () => {
			active = false;
		};
	}, [tries]);
	return {
		error,
		groups,
		retry: () => {
			setError(null);
			setTries((times) => times + 1);
		},
	};
}

// The keys of the website.
const RECENT_KEY = "titan:emoji-recent";
const TONE_KEY = "titan:emoji-tone";

interface Habits {
	/** The emoji used last, as stored. */
	recent: string | null;
	tone: string;
}

let habits: Habits = { recent: null, tone: "" };
let reading = false;
const listeners = new Set<() => void>();

function setHabits(next: Partial<Habits>) {
	habits = { ...habits, ...next };
	for (const listener of listeners) {
		listener();
	}
}

/** Without storage the choice still holds until the app closes. */
const store = (key: string, value: string) => {
	AsyncStorage.setItem(key, value).catch(() => undefined);
};

/** What an earlier start of the app saved; a choice made since is newer. */
async function readHabits() {
	if (reading) {
		return;
	}
	reading = true;
	const [recent, tone] = await Promise.all(
		[RECENT_KEY, TONE_KEY].map((key) =>
			AsyncStorage.getItem(key).catch(() => null)
		)
	);
	const known = SKIN_TONES.some((one) => one.tone === tone);
	setHabits({
		recent: habits.recent ?? recent ?? null,
		tone: habits.tone || (known ? (tone ?? "") : ""),
	});
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	readHabits();
	return () => {
		listeners.delete(listener);
	};
};
const current = () => habits;

/** The player's skin tone and the emoji they used last, on this phone. */
export function useEmojiHabits() {
	const { recent, tone } = useSyncExternalStore(subscribe, current, current);
	return {
		recent: readRecent(recent),
		setTone: (next: string) => {
			setHabits({ tone: next });
			store(TONE_KEY, next);
		},
		tone,
		used: (emoji: string) => {
			const next = addRecent(habits.recent, emoji);
			setHabits({ recent: next });
			store(RECENT_KEY, next);
		},
	};
}
