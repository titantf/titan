"use client";

// The sound of a sound item (Battle Call, Death Cry, REM...): play and stop,
// its waveform filling as it plays, and its length. Plays the real file the
// game plays (lib/item-sounds.ts). One sound at a time on the whole page
// (lib/audio/item-sound-player.ts). Drawn on the game's dark panel.
import { cn } from "@hype/ui/lib/utils";
import { LoaderCircleIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import {
	type LoadedSound,
	loadSound,
	playerServerSnapshot,
	playerSnapshot,
	playerTime,
	playSound,
	stopSound,
	subscribePlayer,
	WAVEFORM_BARS,
} from "@/lib/audio/item-sound-player";
import type { ItemSound } from "@/lib/item-sounds";

const clock = (seconds: number) => {
	const s = Math.max(0, Math.round(seconds));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Progress 0..1 of the sound that plays now, redrawn every frame. */
function useProgress(playing: boolean, duration: number): number {
	const [progress, setProgress] = useState(0);
	useEffect(() => {
		if (!(playing && duration > 0)) {
			setProgress(0);
			return;
		}
		let frame = 0;
		const tick = () => {
			setProgress(Math.min(1, playerTime() / duration));
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	}, [playing, duration]);
	return progress;
}

const FLAT_PEAKS = new Float32Array(WAVEFORM_BARS).fill(0.12);

export function SoundPreview({
	sound,
	name,
	accent,
	className,
}: {
	sound: ItemSound;
	/** Item name, for the button's label. */
	name: string;
	/** Colour of the part already played (the item's quality colour). */
	accent: string;
	className?: string;
}) {
	const player = useSyncExternalStore(
		subscribePlayer,
		playerSnapshot,
		playerServerSnapshot
	);
	const [loaded, setLoaded] = useState<LoadedSound | null>(null);
	const [failed, setFailed] = useState(false);
	const [starting, setStarting] = useState(false);
	const playing = player.playing === sound.url;

	useEffect(() => {
		let live = true;
		setFailed(false);
		loadSound(sound.url)
			.then((next) => {
				if (live) {
					setLoaded(next);
				}
			})
			.catch(() => {
				if (live) {
					setFailed(true);
				}
			});
		return () => {
			live = false;
		};
	}, [sound.url]);

	// The card closing (or moving on to another item) stops its sound: with
	// the card gone there would be no button left to stop it.
	useEffect(
		() => () => {
			if (playerSnapshot().playing === sound.url) {
				stopSound();
			}
		},
		[sound.url]
	);

	const duration = loaded?.duration ?? 0;
	const progress = useProgress(playing, duration);
	const peaks = loaded?.peaks ?? FLAT_PEAKS;
	const played = Math.round(progress * WAVEFORM_BARS);

	const toggle = async () => {
		if (playing) {
			stopSound();
			return;
		}
		setStarting(true);
		try {
			await playSound(sound.url);
			setFailed(false);
		} catch {
			setFailed(true);
		} finally {
			setStarting(false);
		}
	};

	let status: string;
	if (failed) {
		status = "Could not load the sound";
	} else if (loaded) {
		status = playing
			? `${clock(progress * duration)} / ${clock(duration)}`
			: clock(duration);
	} else {
		status = "Loading";
	}

	let icon = <PlayIcon aria-hidden className="ml-0.5 size-4 fill-current" />;
	if (starting) {
		icon = <LoaderCircleIcon aria-hidden className="size-4 animate-spin" />;
	} else if (playing) {
		icon = <SquareIcon aria-hidden className="size-3.5 fill-current" />;
	}

	return (
		<div
			className={cn("item-sound flex items-center gap-2.5", className)}
			data-playing={playing ? "" : undefined}
		>
			<button
				aria-label={playing ? `Stop ${name}` : `Play ${name}`}
				className="item-sound-button"
				disabled={failed && !loaded}
				onClick={toggle}
				type="button"
			>
				{icon}
			</button>
			<span aria-hidden className="item-sound-wave">
				{Array.from(peaks, (peak, i) => (
					<span
						data-played={i < played ? "" : undefined}
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed bars of one waveform
						key={i}
						style={{
							backgroundColor: i < played ? accent : undefined,
							height: `${Math.max(10, Math.round(peak * 100))}%`,
						}}
					/>
				))}
			</span>
			<span className="item-sound-time">{status}</span>
			{sound.loopSeconds ? (
				<span className="sr-only">
					Loops every {sound.loopSeconds} seconds in game.
				</span>
			) : null}
		</div>
	);
}
