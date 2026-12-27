"use client";

// The sound player's volume (issue #974): a mute button and a slider. The
// level is one for every sound item preview on the site, tile chips and the
// Workshop's sounds (#2018) too, and is kept on this device (lib/audio/item-sound-volume.ts).
import { Slider } from "@hype/ui/components/slider";
import { Volume1Icon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import {
	DEFAULT_SOUND_VOLUME,
	type SoundVolume,
	saveSoundVolume,
	serverSoundVolume,
	soundVolume,
	subscribeSoundVolume,
} from "@/lib/audio/item-sound-volume";
import "@/item-sound.css";

const thumbValue = (next: number | readonly number[], fallback: number) =>
	typeof next === "number" ? next : (next[0] ?? fallback);

function VolumeIcon({ volume }: { volume: SoundVolume }) {
	if (volume.muted || volume.level === 0) {
		return <VolumeXIcon aria-hidden className="size-4" />;
	}
	if (volume.level < 50) {
		return <Volume1Icon aria-hidden className="size-4" />;
	}
	return <Volume2Icon aria-hidden className="size-4" />;
}

export function SoundVolumeControl() {
	const volume = useSyncExternalStore(
		subscribeSoundVolume,
		soundVolume,
		serverSoundVolume
	);
	const shown = volume.muted ? 0 : volume.level;

	const toggleMute = () => {
		if (volume.muted || volume.level === 0) {
			// Unmuting a slider left at 0 brings the sound back.
			saveSoundVolume({
				level: volume.level === 0 ? DEFAULT_SOUND_VOLUME.level : volume.level,
				muted: false,
			});
			return;
		}
		saveSoundVolume({ level: volume.level, muted: true });
	};

	return (
		<div className="item-sound-volume">
			<button
				aria-label="Mute sound previews"
				aria-pressed={volume.muted}
				className="item-sound-mute"
				onClick={toggleMute}
				title={volume.muted ? "Unmute" : "Mute"}
				type="button"
			>
				<VolumeIcon volume={volume} />
			</button>
			<Slider
				className="item-sound-slider py-2"
				max={100}
				min={0}
				onValueChange={(next) =>
					saveSoundVolume({ level: thumbValue(next, shown), muted: false })
				}
				step={5}
				thumbLabel="Sound preview volume"
				value={[shown]}
			/>
			<span aria-hidden className="item-sound-level">
				{shown}%
			</span>
		</div>
	);
}
