import { cn } from "@hype/ui/lib/utils";

import { backdropById, backdropSlug } from "./backdrops";

/**
 * A player's in-game look as their avatar: the team wall, the backdrop they
 * wear (if any) and the saved picture of the look on top. The picture is
 * see-through and never changes with the backdrop, so a new backdrop costs
 * no new render and no call to Steam.
 *
 * `context` "list" keeps a moving backdrop still until its row is hovered;
 * "profile" plays it. `shape` "tile" is the rounded square of item tiles.
 */
export function WornAvatar({
	backdrop,
	className,
	context = "list",
	name,
	shape = "circle",
	size = 40,
	still,
	team = "red",
}: {
	/** Id of the worn backdrop item; none or unknown shows the team wall. */
	backdrop?: string | null;
	className?: string;
	context?: "list" | "profile";
	/** The player's name, for the picture's description. Empty: decorative. */
	name?: string;
	shape?: "circle" | "tile";
	/** Width and height in px; leave to `className` with 0. */
	size?: number;
	/** The saved picture of the look (see-through). */
	still: string;
	team?: "red" | "blu";
}) {
	const item = backdropById(backdrop);
	return (
		<span
			className={cn("worn-avatar", className)}
			data-flair-context={context}
			data-shape={shape}
			data-team={team}
			style={size ? { height: size, width: size } : undefined}
		>
			{item ? (
				<span
					aria-hidden="true"
					className={cn(
						"flair-backdrop",
						`flair-backdrop--${backdropSlug(item.id)}`,
						item.animated && "flair-anim"
					)}
					data-flair-art=""
				/>
			) : null}
			{/* biome-ignore lint/performance/noImgElement: a saved render at a fixed size from the asset store. */}
			<img
				alt={name ? `${name}'s in-game look` : ""}
				decoding="async"
				draggable={false}
				height={320}
				loading="lazy"
				src={still}
				width={320}
			/>
		</span>
	);
}
