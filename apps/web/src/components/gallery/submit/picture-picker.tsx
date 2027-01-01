"use client";

import { GALLERY_VIDEO_TYPE } from "@hype/contracts/gallery-videos";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ImageUpIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { formatBytes } from "@/lib/format";

import { SCREENSHOT_ACCEPT } from "./submissions";
import { isVideo, type PickedPicture } from "./use-screenshot-draft";
import { VideoPreview } from "./video-preview";

/** A picture pasted anywhere on the page while the form is open. */
function usePastedPicture(onPick: (file: File) => void, off: boolean) {
	useEffect(() => {
		if (off) {
			return;
		}
		const onPaste = (event: ClipboardEvent) => {
			const file = Array.from(event.clipboardData?.files ?? []).find((f) =>
				f.type.startsWith("image/")
			);
			// Text goes where it was pasted, as usual.
			if (file) {
				event.preventDefault();
				onPick(file);
			}
		};
		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, [onPick, off]);
}

/**
 * The picture of the form: a place to choose, drop or paste a file, then the
 * picture itself with its size and "Replace". The rules stay under it.
 */
export function PicturePicker({
	disabled,
	onMeasured,
	onPick,
	onStill,
	onUnreadable,
	picture,
	problem,
	rules,
	videos = false,
}: {
	disabled: boolean;
	onMeasured: (width: number, height: number) => void;
	onPick: (file: File) => void;
	/** The picture a chosen video stands at. */
	onStill: (still: File, at: number) => void;
	onUnreadable: () => void;
	picture: PickedPicture | null;
	problem: string | null;
	/** What a picture must be, from the server's limits. */
	rules: readonly string[];
	/** An mp4 may be chosen too. */
	videos?: boolean;
}) {
	const id = useId();
	const [over, setOver] = useState(false);
	const shown = cn(
		"max-h-[14dvh] w-full rounded-lg bg-tint object-contain md:max-h-80",
		over && "opacity-50"
	);
	usePastedPicture(onPick, disabled);
	const input = (
		<input
			accept={
				videos
					? `${SCREENSHOT_ACCEPT},${GALLERY_VIDEO_TYPE}`
					: SCREENSHOT_ACCEPT
			}
			aria-describedby={problem ? `${id}-problem` : undefined}
			aria-invalid={problem ? true : undefined}
			className="peer sr-only"
			disabled={disabled}
			id={id}
			onChange={(event) => {
				const file = event.target.files?.[0];
				// The same file can be picked again after a failure.
				event.target.value = "";
				if (file) {
					onPick(file);
				}
			}}
			type="file"
		/>
	);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: dropping a file is an extra; the file input inside does the same with a keyboard
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: same as above
		<div
			className="space-y-3"
			onDragLeave={() => setOver(false)}
			onDragOver={(event) => {
				event.preventDefault();
				setOver(!disabled);
			}}
			onDrop={(event) => {
				event.preventDefault();
				setOver(false);
				const [file] = event.dataTransfer.files;
				if (file && !disabled) {
					onPick(file);
				}
			}}
		>
			{picture ? (
				<>
					{isVideo(picture) ? (
						<VideoPreview
							at={picture.stillAt}
							className={shown}
							key={picture.url}
							onMeasured={onMeasured}
							onStill={onStill}
							onUnreadable={onUnreadable}
							url={picture.url}
						/>
					) : (
						// biome-ignore lint/correctness/useImageSize: its size is read from this very load
						// biome-ignore lint/performance/noImgElement: a file of this device, shown from memory
						// biome-ignore lint/a11y/noNoninteractiveElementInteractions: load and error, not an interaction
						<img
							alt="Your screenshot"
							className={shown}
							onError={onUnreadable}
							onLoad={(event) =>
								onMeasured(
									event.currentTarget.naturalWidth,
									event.currentTarget.naturalHeight
								)
							}
							src={picture.url}
						/>
					)}
					<div className="flex items-center justify-between gap-3">
						<p className="min-w-0 text-muted-foreground text-xs tabular-nums">
							<span className="block truncate text-foreground text-sm">
								{picture.file.name}
							</span>
							{picture.size
								? `${picture.size[0]} × ${picture.size[1]} · `
								: null}
							{formatBytes(picture.file.size)}
						</p>
						<div className="shrink-0">
							{input}
							<label
								className={cn(
									buttonVariants({ size: "sm", variant: "secondary" }),
									"cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
									disabled && "pointer-events-none opacity-50"
								)}
								htmlFor={id}
							>
								Replace
							</label>
						</div>
					</div>
				</>
			) : (
				<div>
					{input}
					<label
						className={cn(
							"flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg bg-tint p-5 text-center transition-colors hover:bg-tint-strong peer-focus-visible:ring-2 peer-focus-visible:ring-ring md:min-h-60",
							over && "bg-brand/15"
						)}
						htmlFor={id}
					>
						<ImageUpIcon aria-hidden className="size-7 text-muted-foreground" />
						<span className="font-medium text-sm">
							{videos ? "Choose a screenshot or video" : "Choose a screenshot"}
						</span>
						<span className="pointer-coarse:hidden text-muted-foreground text-xs">
							or drop or paste it here
						</span>
					</label>
				</div>
			)}
			{problem ? (
				<p
					className="text-destructive text-sm"
					id={`${id}-problem`}
					role="alert"
				>
					{problem}
				</p>
			) : null}
			<ul
				className={cn(
					"space-y-1.5 text-muted-foreground text-xs",
					picture && "max-md:hidden"
				)}
			>
				{rules.map((rule) => (
					<li className="flex items-start gap-2" key={rule}>
						<CheckIcon
							aria-hidden
							className="mt-px size-3.5 shrink-0 text-success"
						/>
						{rule}
					</li>
				))}
			</ul>
		</div>
	);
}
