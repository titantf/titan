/**
 * The pond's pictures: Team Fortress 2's own models and skies, rendered to
 * WebP (sources in apps/web/ART-CREDITS.md). All of them are decoration: the
 * words beside them say what they are. Only the water loads at once; the rest
 * waits for the layout, so it does not hold up the site's styles on a slow
 * line (#1459).
 */
import type { FishingCatchId } from "@hype/contracts/fishing-catches";
import { cn } from "@hype/ui/lib/utils";
import { Settled } from "@/components/site/settled";
import type { PondLight } from "./fishing-text";

const ART = "/arcade/fishing/tf2";

function Picture({
	className,
	file,
	h,
	w,
}: {
	className?: string;
	file: string;
	h: number;
	w: number;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: static WebP of 3 to 66 KB; next/image adds nothing here.
		<img
			alt=""
			aria-hidden="true"
			className={className}
			decoding="async"
			draggable={false}
			height={h}
			loading="lazy"
			src={`${ART}/${file}.webp`}
			width={w}
		/>
	);
}

/** One catch, in a square of the size the class gives it. */
export function CatchArt({
	className,
	of,
}: {
	className?: string;
	of: FishingCatchId;
}) {
	return (
		<Picture
			className={cn("object-contain", className)}
			file={`catch-${of}`}
			h={302}
			w={302}
		/>
	);
}

export const FloatArt = () => (
	<Picture className="op-float-art" file="float" h={208} w={102} />
);

/** One picture of the water by day or by night, for wide and narrow screens. */
function Water({ time }: { time: "day" | "night" }) {
	const file = `${ART}/pond-${time}`;
	return (
		<Settled>
			{/* biome-ignore lint/performance/noImgElement: srcSet picks one of two static WebP files. */}
			<img
				alt=""
				aria-hidden="true"
				className="op-water"
				decoding="async"
				draggable={false}
				fetchPriority="high"
				height={1200}
				sizes="(max-width: 48rem) 100vw, 70vw"
				src={`${file}-1920.webp`}
				srcSet={`${file}-1280.webp 1280w, ${file}-1920.webp 1920w`}
				width={1920}
			/>
		</Settled>
	);
}

const FLIES = ["a", "b", "c", "d", "e", "f", "g"] as const;
const GLINTS = ["a", "b", "c", "d", "e"] as const;

/** The pond itself: water and trees far off, plants and the boat before them. */
export function PondLand({ light }: { light: PondLight }) {
	const night = light === "night";
	return (
		<div aria-hidden="true" className="op-land" data-light={light}>
			<Water time={night ? "night" : "day"} />
			<div className="op-glints">
				{GLINTS.map((id) => (
					<i key={id} />
				))}
			</div>
			<div className="op-mist" />
			<Picture className="op-prop op-pad-a" file="lilypad" h={86} w={246} />
			<Picture className="op-prop op-pad-b" file="lilypad-2" h={86} w={246} />
			<Picture className="op-prop op-boat" file="boat" h={246} w={490} />
			<div className="op-tint" />
			{night ? (
				<div className="op-flies">
					{FLIES.map((id) => (
						<i key={id} />
					))}
				</div>
			) : null}
		</div>
	);
}

/** What stands closest: the dock you sit on, reeds left and cattails right. */
export function PondShore({ light }: { light: PondLight }) {
	return (
		<div aria-hidden="true" className="op-shore" data-light={light}>
			<Picture className="op-prop op-dock" file="dock" h={674} w={698} />
			<Picture className="op-prop op-reeds" file="reeds" h={283} w={391} />
			<Picture
				className="op-prop op-cattails"
				file="cattails"
				h={432}
				w={384}
			/>
		</div>
	);
}
