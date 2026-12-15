// The one player behind every sound item preview: a page plays at most one
// item sound at a time, so pressing play on a second item stops the first.
// Sounds are fetched once, decoded with Web Audio (duration and waveform come
// from the decoded samples) and kept for the rest of the visit.

export interface LoadedSound {
	buffer: AudioBuffer;
	duration: number;
	/** 0..1 loudness of each waveform bar. */
	peaks: Float32Array;
}

export interface PlayerState {
	/** URL of the sound that plays now, else null. */
	playing: string | null;
	/** `AudioContext.currentTime` when it started. */
	startedAt: number;
}

export const WAVEFORM_BARS = 48;

let context: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let state: PlayerState = { playing: null, startedAt: 0 };
/** Bumped by every stop: a play that finishes loading late checks it. */
let ticket = 0;
const listeners = new Set<() => void>();
const loads = new Map<string, Promise<LoadedSound>>();

type AudioContextCtor = new () => AudioContext;

function audioContext(): AudioContext | null {
	if (context) {
		return context;
	}
	if (typeof window === "undefined") {
		return null;
	}
	const Ctor: AudioContextCtor | undefined =
		window.AudioContext ??
		(window as unknown as { webkitAudioContext?: AudioContextCtor })
			.webkitAudioContext;
	context = Ctor ? new Ctor() : null;
	return context;
}

function setState(next: PlayerState) {
	state = next;
	for (const listener of listeners) {
		listener();
	}
}

export function subscribePlayer(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

export const playerSnapshot = (): PlayerState => state;

const SERVER_STATE: PlayerState = { playing: null, startedAt: 0 };
export const playerServerSnapshot = (): PlayerState => SERVER_STATE;

/** Seconds into the sound that plays now. */
export const playerTime = (): number =>
	context && state.playing ? context.currentTime - state.startedAt : 0;

/** Loudest sample of each of `bars` equal slices, scaled so the top is 1. */
export function waveformPeaks(
	channels: readonly Float32Array[],
	bars = WAVEFORM_BARS
): Float32Array {
	const length = channels[0]?.length ?? 0;
	const peaks = new Float32Array(bars);
	if (length === 0) {
		return peaks;
	}
	const step = length / bars;
	// Every 4th sample is plenty for a 48 bar picture of a song.
	const stride = length > 400_000 ? 4 : 1;
	let top = 0;
	for (let bar = 0; bar < bars; bar += 1) {
		const from = Math.floor(bar * step);
		const to = Math.min(length, Math.floor((bar + 1) * step));
		let peak = 0;
		for (const channel of channels) {
			for (let i = from; i < to; i += stride) {
				const v = Math.abs(channel[i] ?? 0);
				if (v > peak) {
					peak = v;
				}
			}
		}
		peaks[bar] = peak;
		top = Math.max(top, peak);
	}
	if (top > 0) {
		for (let bar = 0; bar < bars; bar += 1) {
			peaks[bar] = (peaks[bar] ?? 0) / top;
		}
	}
	return peaks;
}

/** Fetches and decodes a sound once per visit. */
export function loadSound(url: string): Promise<LoadedSound> {
	const known = loads.get(url);
	if (known) {
		return known;
	}
	const load = (async () => {
		const ctx = audioContext();
		if (!ctx) {
			throw new Error("This browser cannot play sounds.");
		}
		const response = await fetch(url);
		if (!response.ok) {
			throw new Error("The sound could not be loaded.");
		}
		const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
		const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
			buffer.getChannelData(i)
		);
		return {
			buffer,
			duration: buffer.duration,
			peaks: waveformPeaks(channels),
		};
	})();
	loads.set(url, load);
	// A failed load may be tried again later.
	load.catch(() => loads.delete(url));
	return load;
}

/** Stops whatever item sound plays. */
export function stopSound(): void {
	ticket += 1;
	const playing = source;
	source = null;
	if (playing) {
		playing.onended = null;
		try {
			playing.stop();
		} catch {
			// Already stopped.
		}
		playing.disconnect();
	}
	if (state.playing) {
		setState({ playing: null, startedAt: 0 });
	}
}

/** Plays one item sound, stopping any other first. */
export async function playSound(url: string): Promise<void> {
	stopSound();
	const ctx = audioContext();
	if (!ctx) {
		throw new Error("This browser cannot play sounds.");
	}
	// Resume inside the click, before the load, so Safari allows it.
	const resumed = ctx.state === "suspended" ? ctx.resume() : null;
	const mine = ticket;
	const sound = await loadSound(url);
	await resumed;
	if (mine !== ticket) {
		return; // stopped, or another sound was asked for, while this loaded
	}
	const node = ctx.createBufferSource();
	node.buffer = sound.buffer;
	node.connect(ctx.destination);
	node.onended = () => {
		if (source === node) {
			source = null;
			setState({ playing: null, startedAt: 0 });
		}
	};
	source = node;
	node.start();
	setState({ playing: url, startedAt: ctx.currentTime });
}
