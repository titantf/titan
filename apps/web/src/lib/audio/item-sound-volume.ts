// How loud sound item previews play (issue #974): one level and a mute for
// every preview on the site, the full player and the tile chips alike. Kept
// on this device (local storage), like the holiday music switch
// (components/seasonal/music/music-setting.ts): the account's settings list
// (#668) has no website-only sound keys, and the level only matters to the
// browser that plays it. React-free; item-sound-player.ts applies it.

export interface SoundVolume {
	/** 0..100, in steps of whole percents. */
	level: number;
	muted: boolean;
}

export const SOUND_VOLUME_KEY = "titan-item-sound-volume";

/** As loud as the previews always played. */
export const DEFAULT_SOUND_VOLUME: SoundVolume = { level: 100, muted: false };

const clampLevel = (level: number): number =>
	Math.min(100, Math.max(0, Math.round(level)));

/** A saved value as the player takes it; the default when it is not one. */
export function parseSoundVolume(raw: string | null): SoundVolume {
	if (!raw) {
		return DEFAULT_SOUND_VOLUME;
	}
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch {
		return DEFAULT_SOUND_VOLUME;
	}
	if (!value || typeof value !== "object") {
		return DEFAULT_SOUND_VOLUME;
	}
	const { level, muted } = value as { level?: unknown; muted?: unknown };
	return {
		level:
			typeof level === "number" && Number.isFinite(level)
				? clampLevel(level)
				: DEFAULT_SOUND_VOLUME.level,
		muted: typeof muted === "boolean" ? muted : DEFAULT_SOUND_VOLUME.muted,
	};
}

/**
 * The gain of a volume, 0..1. Squared, so the slider's middle sounds like
 * half as loud rather than barely quieter than the top.
 */
export function gainOf(volume: SoundVolume): number {
	if (volume.muted) {
		return 0;
	}
	const share = clampLevel(volume.level) / 100;
	return share * share;
}

const listeners = new Set<() => void>();
/** The value for this page when storage is blocked. */
let memory: string | null = null;
/** The last raw value read and what it parsed to, so reads stay the same object. */
let lastRaw: string | null = null;
let last: SoundVolume = DEFAULT_SOUND_VOLUME;

function readRaw(): string | null {
	try {
		return localStorage.getItem(SOUND_VOLUME_KEY) ?? memory;
	} catch {
		return memory;
	}
}

/** The saved volume (the same object until it changes). */
export function soundVolume(): SoundVolume {
	const raw = readRaw();
	if (raw !== lastRaw) {
		lastRaw = raw;
		last = parseSoundVolume(raw);
	}
	return last;
}

/** The volume a server render draws. */
export const serverSoundVolume = (): SoundVolume => DEFAULT_SOUND_VOLUME;

/** Called on every change, here or in another tab. */
export function subscribeSoundVolume(listener: () => void): () => void {
	listeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === SOUND_VOLUME_KEY) {
			listener();
		}
	};
	if (typeof window !== "undefined") {
		window.addEventListener("storage", onStorage);
	}
	return () => {
		listeners.delete(listener);
		if (typeof window !== "undefined") {
			window.removeEventListener("storage", onStorage);
		}
	};
}

/** Saves the volume on this device and applies it at once. */
export function saveSoundVolume(next: SoundVolume): void {
	const raw = JSON.stringify({
		level: clampLevel(next.level),
		muted: next.muted,
	});
	try {
		localStorage.setItem(SOUND_VOLUME_KEY, raw);
	} catch {
		// Storage blocked: the level still holds until the page reloads.
		memory = raw;
	}
	for (const listener of listeners) {
		listener();
	}
}
