"use client";

// The sound of a sound item (Battle Call, Death Cry, REM...): play and pause,
// its waveform filling as it plays (press or drag it to jump, sound-scrubber
// .tsx), its length, and the volume of every preview (sound-volume.tsx). Plays the real file the
// game plays (lib/item-sounds.ts). One sound at a time on the whole page
// (lib/audio/item-sound-player.ts). Drawn on the game's dark panel. A voice
// pack shows its classes: picking one plays that class's line, and each
// press of play moves on to the class's next line, as the game picks one.
import { cn } from "@hype/ui/lib/utils";
import { LoaderCircleIcon, PauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import {
	type LoadedSound,
	loadSound,
	playerServerSnapshot,
	playerSnapshot,
	playerTime,
	playSound,
	seekSound,
	stopSound,
	subscribePlayer,
	WAVEFORM_BARS,
} from "@/lib/audio/item-sound-player";
import {
	type ItemSound,
	itemSoundUrls,
	type SoundClipUrls,
} from "@/lib/item-sounds";

import { SoundScrubber } from "./sound-scrubber";
import { SoundVolumeControl } from "./sound-volume";
import { useMissingSound } from "./use-missing-sound";
import { usePlayhead } from "./use-playhead";
import { clock } from "./use-scrub";
import "@/item-sound.css";

/** Where a paused line stopped, to go on from there. */
interface Cursor {
	at: number;
	url: string;
}

const FLAT_PEAKS = new Float32Array(WAVEFORM_BARS).fill(0.12);

function soundStatus(
	failed: boolean,
	loaded: LoadedSound | null,
	position: number | null
): string {
	if (failed) {
		return "Could not load the sound";
	}
	if (!loaded) {
		return "Loading";
	}
	return position === null
		? clock(loaded.duration)
		: `${clock(position)} / ${clock(loaded.duration)}`;
}

function SoundIcon({
	starting,
	playing,
}: {
	starting: boolean;
	playing: boolean;
}) {
	if (starting) {
		return <LoaderCircleIcon aria-hidden className="size-4 animate-spin" />;
	}
	if (playing) {
		return <PauseIcon aria-hidden className="size-4 fill-current" />;
	}
	return <PlayIcon aria-hidden className="ml-0.5 size-4 fill-current" />;
}

/** A pack's class buttons and which of the class's lines plays next. */
function PackLines({
	groups,
	group,
	line,
	lines,
	onPick,
}: {
	groups: SoundClipUrls[];
	group: number;
	line: number;
	lines: number;
	onPick: (index: number) => void;
}) {
	if (groups.length < 2 && lines < 2) {
		return null;
	}
	return (
		<div className="item-sound-lines">
			{groups.length > 1 ? (
				// biome-ignore lint/a11y/useSemanticElements: a row of toggle buttons, not a form field set
				<div aria-label="Class" className="item-sound-classes" role="group">
					{groups.map((g, i) => (
						<button
							aria-pressed={i === group}
							className="item-sound-class"
							key={g.label}
							onClick={() => onPick(i)}
							type="button"
						>
							{g.label}
						</button>
					))}
				</div>
			) : null}
			{lines > 1 ? (
				<span className="item-sound-line">
					Line {line + 1} of {lines}
				</span>
			) : null}
		</div>
	);
}

interface SoundPreviewProps {
	/** Colour of the part already played (the item's quality colour). */
	accent: string;
	className?: string;
	/** Item name, for the button's label. */
	name: string;
	sound: ItemSound;
}

/** The sound player, or nothing once the sound turns out to have no file. */
export function SoundPreview(props: SoundPreviewProps) {
	return useMissingSound(props.sound) ? null : <SoundPlayer {...props} />;
}

function SoundPlayer({ sound, name, accent, className }: SoundPreviewProps) {
	const player = useSyncExternalStore(
		subscribePlayer,
		playerSnapshot,
		playerServerSnapshot
	);
	const [loaded, setLoaded] = useState<LoadedSound | null>(null);
	const [failed, setFailed] = useState(false);
	const [starting, setStarting] = useState(false);
	const [group, setGroup] = useState(0);
	const [line, setLine] = useState(0);
	/** Whether the current line was played: the next press moves on. */
	const [heard, setHeard] = useState(false);
	/** A paused line: play goes on from there instead of moving on. */
	const [cursor, setCursor] = useState<Cursor | null>(null);
	const groups = sound.clips;
	const urls = groups?.[group]?.urls ?? [sound.url];
	const url = urls[line] ?? sound.url;
	const allUrls = itemSoundUrls(sound);
	const playing = player.playing !== null && allUrls.includes(player.playing);

	// Another item: back to its first line.
	// biome-ignore lint/correctness/useExhaustiveDependencies: reset when the item changes
	useEffect(() => {
		setGroup(0);
		setLine(0);
		setHeard(false);
		setCursor(null);
	}, [sound.url]);

	useEffect(() => {
		let live = true;
		setFailed(false);
		loadSound(url)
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
	}, [url]);

	// The card closing (or moving on to another item) stops its sound: with
	// the card gone there would be no button left to stop it.
	const urlsKey = allUrls.join(" ");
	useEffect(
		() => () => {
			const now = playerSnapshot().playing;
			if (now && urlsKey.split(" ").includes(now)) {
				stopSound();
			}
		},
		[urlsKey]
	);

	const duration = loaded?.duration ?? 0;
	const playhead = usePlayhead(playing, duration);
	const peaks = loaded?.peaks ?? FLAT_PEAKS;
	const paused = cursor?.url === url ? cursor.at : null;
	const position = playing ? playhead : paused;

	const start = async (next: string, from = 0) => {
		setStarting(true);
		setCursor(null);
		try {
			setHeard(true);
			await playSound(next, from);
			setFailed(false);
		} catch {
			setFailed(true);
		} finally {
			setStarting(false);
		}
	};

	const toggle = () => {
		if (playing) {
			const now = playerSnapshot().playing;
			const at = playerTime();
			stopSound();
			if (now) {
				setCursor({ at, url: now });
			}
			return;
		}
		if (paused !== null) {
			start(url, paused);
			return;
		}
		let next = line;
		if (heard && urls.length > 1) {
			next = (line + 1) % urls.length;
			setLine(next);
		}
		start(urls[next] ?? url);
	};

	/** A press or drag plays from there; a key while paused moves the pause. */
	const seek = (seconds: number, via: "key" | "pointer") => {
		if (playing) {
			seekSound(seconds);
			return;
		}
		if (via === "pointer") {
			start(url, seconds);
			return;
		}
		setCursor({ at: seconds, url });
	};

	const pick = (index: number) => {
		setGroup(index);
		setLine(0);
		const first = groups?.[index]?.urls[0];
		if (first) {
			start(first);
		}
	};

	const status = soundStatus(failed, loaded, position);

	const controls = (
		<div className="flex items-center gap-2.5">
			<button
				aria-label={playing ? `Pause ${name}` : `Play ${name}`}
				className="item-sound-button"
				disabled={failed && !loaded}
				onClick={toggle}
				type="button"
			>
				<SoundIcon playing={playing} starting={starting} />
			</button>
			<SoundScrubber
				accent={accent}
				duration={duration}
				label={`Position in ${name}`}
				onSeek={seek}
				onTogglePlay={toggle}
				peaks={peaks}
				position={position}
			/>
			<span className="item-sound-time">{status}</span>
			{sound.loopSeconds ? (
				<span className="sr-only">
					Loops every {sound.loopSeconds} seconds in game.
				</span>
			) : null}
		</div>
	);

	return (
		<div
			className={cn("item-sound", className)}
			data-playing={playing ? "" : undefined}
		>
			{controls}
			{groups ? (
				<PackLines
					group={group}
					groups={groups}
					line={line}
					lines={urls.length}
					onPick={pick}
				/>
			) : null}
			<SoundVolumeControl />
		</div>
	);
}
