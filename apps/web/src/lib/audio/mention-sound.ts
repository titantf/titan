/**
 * The sound of a mention while the site is open (#2013). The server says
 * whether a new notification is a mention and which sound the player hears
 * for it; this file plays it: once for all open tabs, at most one every
 * MENTION_SOUND_EVERY_MS, and never before the player pressed something on
 * the page (browsers keep a page silent until then). It has its own output, so
 * a mention does not stop an item preview.
 */
import { type LiveHint, ME_PROFILE_HINT } from "@hype/contracts/live";
import {
	MENTION_SOUND_EVERY_MS,
	MENTION_SOUND_FOLDER,
} from "@hype/contracts/mention-sounds";

import { api } from "@/lib/api-client";
import { LIVE_CHANNEL_NAME, readRelayMessage } from "@/lib/live/relay";

/** `GET /api/core/notifications/mention-sound` */
export interface MentionAnswer {
	/** The newest mention, null without a new one. */
	mention: string | null;
	/** Null when the player switched mention sounds off. */
	sound: { file: string; volume: number } | null;
}

/** What the tabs of one browser share about the last mention. */
export interface MentionState {
	/** When the server was last asked. */
	at: number;
	/** The last mention it told of. */
	id: string | null;
	/** When a sound last played. */
	played: number;
}

export interface MentionTools {
	ask: () => Promise<MentionAnswer>;
	now: () => number;
	play: (sound: NonNullable<MentionAnswer["sound"]>) => void;
	read: () => MentionState;
	/** Runs `work` in one tab at a time. */
	turn: (work: () => Promise<void>) => Promise<void>;
	write: (state: MentionState) => void;
}

const NEVER: MentionState = { at: 0, id: null, played: 0 };

/**
 * Asks for a new mention and plays its sound. The tabs take turns: the first
 * one plays it, and the others see that it was told already. `quietFor`: do
 * nothing when a tab asked within this many milliseconds.
 */
export function checkMention(
	{ ask, now, play, read, turn, write }: MentionTools,
	quietFor = 0
): Promise<void> {
	const heardAt = now();
	return turn(async () => {
		const last = read();
		if (last.at >= heardAt - quietFor) {
			return;
		}
		const at = now();
		const { mention, sound } = await ask();
		const isNew = mention !== null && mention !== last.id;
		const plays =
			isNew && sound !== null && at - last.played >= MENTION_SOUND_EVERY_MS;
		write({
			at,
			id: mention ?? last.id,
			played: plays ? at : last.played,
		});
		if (plays) {
			play(sound);
		}
	});
}

const STORE_KEY = "titan-mention-sound";
const LOCK = "hype-mention-sound";
/** The unread count follows the live hint: no second question for one notice. */
const COUNT_QUIET_MS = 5000;

let memory = NEVER;

function readState(): MentionState {
	try {
		const raw = localStorage.getItem(STORE_KEY);
		return raw ? { ...NEVER, ...(JSON.parse(raw) as MentionState) } : memory;
	} catch {
		return memory;
	}
}

function writeState(state: MentionState): void {
	memory = state;
	try {
		localStorage.setItem(STORE_KEY, JSON.stringify(state));
	} catch {
		// Storage blocked: this tab still remembers.
	}
}

const inTurn = async (work: () => Promise<void>): Promise<void> => {
	if ("locks" in navigator) {
		await navigator.locks.request(LOCK, work);
	} else {
		await work();
	}
};

let context: AudioContext | null = null;
const files = new Map<string, Promise<AudioBuffer>>();

/** The sound's samples, loaded once per visit. */
function load(ctx: AudioContext, file: string): Promise<AudioBuffer> {
	const known = files.get(file);
	if (known) {
		return known;
	}
	const loading = (async () => {
		const response = await fetch(
			`/item-sounds/${MENTION_SOUND_FOLDER}/${file}.mp3`
		);
		if (!response.ok) {
			throw new Error("The sound could not be loaded.");
		}
		return await ctx.decodeAudioData(await response.arrayBuffer());
	})();
	files.set(file, loading);
	// A failed load may be tried again at the next mention.
	loading.catch(() => files.delete(file));
	return loading;
}

async function start(
	ctx: AudioContext,
	{ file, volume }: { file: string; volume: number }
): Promise<void> {
	const buffer = await load(ctx, file);
	await ctx.resume();
	const gain = ctx.createGain();
	gain.gain.value = volume / 100;
	gain.connect(ctx.destination);
	const source = ctx.createBufferSource();
	source.buffer = buffer;
	source.connect(gain);
	source.onended = () => {
		gain.disconnect();
		// Lets the device's audio sleep until the next one.
		ctx.suspend().catch(() => undefined);
	};
	source.start();
}

/** Without the sound when its file does not load. */
const playFile = (
	ctx: AudioContext,
	sound: { file: string; volume: number }
): void => {
	start(ctx, sound).catch(() => undefined);
};

/**
 * How long after the first press the audio output is made. Starting it holds
 * the page for a fifth of a second on a phone, so the press shows its result
 * first (#2533). Browsers let a page start sound any time after a press.
 */
export const WAKE_AFTER_MS = 300;

/** Makes the audio output, once the player pressed something on the page. */
function wake(): void {
	if (context || typeof AudioContext === "undefined") {
		return;
	}
	const ctx = new AudioContext();
	context = ctx;
	ctx
		.resume()
		.then(() => ctx.suspend())
		.catch(() => undefined);
}

/** Looks for a mention, once the player has pressed something on the page. */
function check(quietFor?: number): void {
	const ctx = context;
	if (!ctx) {
		return;
	}
	checkMention(
		{
			ask: () =>
				api.get<MentionAnswer>("/api/core/notifications/mention-sound"),
			now: Date.now,
			play: (sound) => playFile(ctx, sound),
			read: readState,
			turn: inTurn,
			write: writeState,
		},
		quietFor
	).catch(() => undefined);
}

/**
 * Whether hints may tell of a new mention. A mention is a notification, so a
 * change of the player's own profile (a balance, the score) is none.
 */
export const mayTellOfMention = (hints: readonly LiveHint[]): boolean =>
	hints.some(({ id, topic }) => topic === "me" && id !== ME_PROFILE_HINT);

/** The unread count went up. Also works without the live connection. */
export const checkAfterCount = (): void => check(COUNT_QUIET_MS);

/**
 * Listens for the player's first press and for the live hint of a new
 * notification, which also reaches hidden tabs. Returns what stops it.
 */
export function listenForMentions(): () => void {
	const stop = new AbortController();
	const { signal } = stop;
	let waking: ReturnType<typeof setTimeout> | undefined;
	const pressed = () => {
		waking ??= setTimeout(wake, WAKE_AFTER_MS);
	};
	signal.addEventListener("abort", () => clearTimeout(waking));
	window.addEventListener("click", pressed, { capture: true, signal });
	window.addEventListener("keydown", pressed, { capture: true, signal });
	if (typeof BroadcastChannel !== "undefined") {
		const channel = new BroadcastChannel(LIVE_CHANNEL_NAME);
		channel.addEventListener("message", ({ data }) => {
			const message = readRelayMessage(data);
			if (message?.kind === "hints" && mayTellOfMention(message.hints)) {
				check();
			}
		});
		signal.addEventListener("abort", () => channel.close());
	}
	return () => stop.abort();
}
