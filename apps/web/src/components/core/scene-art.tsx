import { cn } from "@hype/ui/lib/utils";

/** A community picture in public/landing/scenes (960 x 540 WebP). */
export type SceneFile =
	| "engineer"
	| "heavy"
	| "kitchen"
	| "noticeboard"
	| "scout"
	| "veterans";

/**
 * One community picture on a page that has nothing else to show: an error, a
 * ban, the sign-in card, an ended invite. Decoration only. It leaves a window
 * too low for it (a phone on its side), so the text and the buttons stay in
 * view. A plain element, because the not-found screen travels with every page.
 */
export function SceneArt({
	className,
	file,
}: {
	className?: string;
	file: SceneFile;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: next/image is a client component and would join every page's first load with the not-found screen.
		<img
			alt=""
			className={cn(
				"aspect-video w-full object-cover [@media(max-height:34rem)]:hidden",
				className
			)}
			decoding="async"
			height={540}
			loading="lazy"
			src={`/landing/scenes/${file}.webp`}
			width={960}
		/>
	);
}
