"use client";

import { useRef } from "react";

/** The still is a picture of the wall: more pixels than this add nothing. */
const STILL_WIDTH = 2560;
const STILL_HEIGHT = 720;
const STILL_QUALITY = 0.92;

/** The size a still is drawn at: a 4K video is made smaller, never below 720p. */
export function stillSize(width: number, height: number): [number, number] {
	const scale = Math.min(
		1,
		Math.max(STILL_WIDTH / width, STILL_HEIGHT / height)
	);
	return [Math.round(width * scale), Math.round(height * scale)];
}

/** What the video shows right now, as a file; null when it can't be drawn. */
async function takeStill(video: HTMLVideoElement): Promise<File | null> {
	const [width, height] = stillSize(video.videoWidth, video.videoHeight);
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context) {
		return null;
	}
	context.drawImage(video, 0, 0, width, height);
	const blob = await new Promise<Blob | null>((resolve) => {
		canvas.toBlob(resolve, "image/jpeg", STILL_QUALITY);
	});
	return blob ? new File([blob], "still.jpg", { type: "image/jpeg" }) : null;
}

/**
 * The chosen video in the form. The picture it stops at is its still, the one
 * the wall shows. `at` is the second it stood at when the form was closed.
 */
export function VideoPreview({
	at,
	className,
	onMeasured,
	onStill,
	onUnreadable,
	url,
}: {
	at?: number;
	className?: string;
	onMeasured: (width: number, height: number) => void;
	onStill: (still: File, at: number) => void;
	onUnreadable: () => void;
	url: string;
}) {
	const latest = useRef(0);
	const take = async (video: HTMLVideoElement) => {
		// Played to its end, the last picture is mostly black: keep the old one.
		if (video.ended || !video.videoWidth) {
			return;
		}
		latest.current += 1;
		const mine = latest.current;
		const moment = video.currentTime;
		const still = await takeStill(video).catch(() => null);
		// Moved on since, or another file was chosen.
		if (mine !== latest.current || !video.isConnected) {
			return;
		}
		if (still) {
			onStill(still, moment);
		} else {
			onUnreadable();
		}
	};
	return (
		<>
			<video
				aria-label="Your video"
				className={className}
				controls
				muted
				onError={onUnreadable}
				onLoadedMetadata={({ currentTarget: video }) => {
					// Sound only: this browser can't show its picture.
					if (!video.videoWidth) {
						onUnreadable();
						return;
					}
					onMeasured(video.videoWidth, video.videoHeight);
					// The first picture is often black.
					const start = Number.isFinite(video.duration)
						? Math.min(1, video.duration / 2)
						: 0;
					video.currentTime = at ?? start;
				}}
				onPause={(event) => take(event.currentTarget)}
				onSeeked={(event) => take(event.currentTarget)}
				playsInline
				preload="auto"
				src={url}
			/>
			<p className="text-muted-foreground text-xs">
				Pause the video at the picture the wall should show.
			</p>
		</>
	);
}
