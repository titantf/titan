// Making a GameBanana sound TF2's hit sound or kill sound, and going back.
// The download goes on when the player leaves the page, so what it asks waits
// here for the window at the root of the app (components/sound-window.tsx).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import { keys, useCommand } from "./queries";
import {
	backText,
	type SoundKind,
	type SoundQuestion,
	toPutBack,
	toTurnOn,
	usedText,
	winnerText,
} from "./sounds";
import { call } from "./tauri";
import { useSetGameSetting, useUndoGameSettings } from "./use-game-settings";

export interface NamedSound {
	id: number;
	name: string;
}

export type SoundAsk =
	/** TF2 is running: go on once it is closed. */
	| { kind: SoundKind; sound: NamedSound; what: "use" }
	| { kind: SoundKind; what: "back" }
	| {
			kind: SoundKind;
			question: SoundQuestion;
			sound: NamedSound;
			what: "pick";
	  };

interface Now {
	asks: readonly SoundAsk[];
	/** The sound that is on its way in. */
	busy: Partial<Record<SoundKind, number>>;
}

let now: Now = { asks: [], busy: {} };
const watchers = new Set<() => void>();

function setNow(patch: Partial<Now>) {
	now = { ...now, ...patch };
	for (const notify of watchers) {
		notify();
	}
}

const subscribe = (notify: () => void) => {
	watchers.add(notify);
	return () => {
		watchers.delete(notify);
	};
};

/** The first question that waits for an answer. */
export const useSoundAsk = () =>
	useSyncExternalStore(subscribe, () => now.asks[0] ?? null);

export const useSoundsBusy = () =>
	useSyncExternalStore(subscribe, () => now.busy);

const ask = (next: SoundAsk) => setNow({ asks: [...now.asks, next] });

/** Which of its sounds; a newer question takes an old one's place. */
export const askSound = (
	kind: SoundKind,
	sound: NamedSound,
	question: SoundQuestion
) =>
	setNow({
		asks: [
			...now.asks.filter(
				(other) => !(other.what === "pick" && other.kind === kind)
			),
			{ kind, question, sound, what: "pick" },
		],
	});

export const answered = (done: SoundAsk) =>
	setNow({ asks: now.asks.filter((other) => other !== done) });

/* What TF2's settings were before a sound turned them on. */
const STORAGE_KEY = "sounds-settings-before";
type Remembered = Record<string, string | null>;

function remembered(): Remembered {
	try {
		return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") ?? {};
	} catch {
		return {};
	}
}

function remember(next: Remembered) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
	} catch {
		// Without storage the settings stay on, which the page shows.
	}
}

const soundsInUse = {
	queryFn: () => call("gamebanana_sounds_in_use"),
	queryKey: keys.sounds,
	retry: false,
	staleTime: 0,
};

/** What TF2 plays now, for both kinds. */
export const useSoundsInUse = () =>
	useQuery({ ...soundsInUse, refetchOnWindowFocus: true });

export function useSoundUse() {
	const client = useQueryClient();
	const run = useCommand("gamebanana_sound_use", [keys.custom]);
	const remove = useCommand("gamebanana_sound_remove", [keys.custom]);
	const set = useSetGameSetting();
	const undo = useUndoGameSettings();

	const settings = () => call("get_game_settings").catch(() => null);
	const status = async (kind: SoundKind) =>
		(await client.fetchQuery(soundsInUse).catch(() => [])).find(
			(one) => one.kind === kind
		);

	/** Has TF2's own settings play the file; false when nothing had to change. */
	const turnOn = async (kind: SoundKind): Promise<boolean> => {
		const all = await settings();
		const wrong = all ? toTurnOn(kind, all) : [];
		for (const { id, value, was } of wrong) {
			// useCommand says what went wrong, and the page keeps its note.
			// biome-ignore lint/performance/noAwaitInLoops: one writer of the file at a time
			const done = await set.mutateAsync({ id, value }).catch(() => null);
			if (!done) {
				return false;
			}
			remember({ [id]: was, ...remembered() });
		}
		return wrong.length > 0;
	};

	const putBack = async (kind: SoundKind) => {
		const all = await settings();
		if (!all) {
			return;
		}
		const old = remembered();
		for (const { id, value } of toPutBack(kind, all, old)) {
			// biome-ignore lint/performance/noAwaitInLoops: one writer of the file at a time
			await (value === null
				? undo.mutateAsync({ id })
				: set.mutateAsync({ id, value })
			).catch(() => null);
		}
		const mine = (id: string) => id.startsWith(kind);
		remember(
			Object.fromEntries(Object.entries(old).filter(([id]) => !mine(id)))
		);
	};

	/** Its file is in: has TF2 play it, and says so. */
	const finish = async (kind: SoundKind, sound: NamedSound) => {
		const turnedOn = await turnOn(kind);
		const after = await status(kind);
		const loses = after?.entries[0]?.mine === false && winnerText(after);
		if (loses) {
			toast.warning(loses);
		} else {
			toast.success(usedText({ kind, name: sound.name }, turnedOn));
		}
	};

	const use = async (kind: SoundKind, sound: NamedSound, pick?: string) => {
		if (now.busy[kind] !== undefined) {
			return;
		}
		setNow({ busy: { ...now.busy, [kind]: sound.id } });
		// useCommand has already said what went wrong.
		const done = await run
			.mutateAsync({ id: sound.id, kind, pick })
			.catch(() => null);
		setNow({ busy: { ...now.busy, [kind]: undefined } });
		if (done?.kind === "choose") {
			askSound(kind, sound, done);
		} else if (done) {
			await finish(kind, sound);
		}
	};

	const back = async (kind: SoundKind) => {
		const before = await status(kind);
		const done = await remove.mutateAsync({ kind }).then(
			() => true,
			() => false
		);
		if (done) {
			await putBack(kind);
			toast.success(backText(before, kind));
		}
	};

	const isRunning = () => call("tf2_running").catch(() => null);
	return {
		back,
		backBusy: remove.isPending,
		finish,
		/** Both wait in a window while Steam says TF2 is running. */
		startBack: async (kind: SoundKind) => {
			if (await isRunning()) {
				ask({ kind, what: "back" });
			} else {
				await back(kind);
			}
		},
		startUse: async (kind: SoundKind, sound: NamedSound) => {
			if (await isRunning()) {
				ask({ kind, sound, what: "use" });
			} else {
				await use(kind, sound);
			}
		},
		turnOn,
		turningOn: set.isPending,
		use,
	};
}
