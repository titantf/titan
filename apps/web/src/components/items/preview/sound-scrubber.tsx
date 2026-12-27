"use client";

// The sound player's waveform as its timeline (issue #974): the played part
// in the item's colour, and a slider to jump with (use-scrub.ts).
import { WAVEFORM_BARS } from "@/lib/audio/item-sound-player";

import { type ScrubOptions, useScrub } from "./use-scrub";
import "@/item-sound.css";

export function SoundScrubber({
	accent,
	peaks,
	...options
}: ScrubOptions & {
	accent: string;
	/** 0..1 loudness of each bar. */
	peaks: Float32Array;
}) {
	const { at, disabled, dragAt, props } = useScrub(options);
	const share = disabled ? 0 : Math.min(1, at / options.duration);
	const played = Math.round(share * WAVEFORM_BARS);
	const showHead = dragAt !== null || options.position !== null;

	return (
		<div
			className="item-sound-scrub"
			data-dragging={dragAt === null ? undefined : ""}
			{...props}
		>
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
			{showHead ? (
				<span
					aria-hidden
					className="item-sound-head"
					style={{ left: `${share * 100}%` }}
				/>
			) : null}
		</div>
	);
}
