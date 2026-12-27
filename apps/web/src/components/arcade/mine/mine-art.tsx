/**
 * The mine's pictures: Team Fortress 2's own models, rendered to WebP
 * (sources in apps/web/ART-CREDITS.md). All of them are decoration: the words
 * beside them say what they are. Only the rock loads at once; the rest waits
 * for the layout, so it does not hold up the site's styles on a slow line
 * (#1459).
 */
import type { MineHelperId } from "@hype/contracts/mine-rules";
import { cn } from "@hype/ui/lib/utils";

const PICTURES = {
	dispenser: { file: "dispenser", h: 302, w: 222 },
	mineCart: { file: "mine-cart", h: 282, w: 198 },
	miniSentry: { file: "mini-sentry", h: 302, w: 264 },
	payload: { file: "payload", h: 340, w: 328 },
	pickaxe: { file: "pickaxe", h: 46, w: 340 },
	sentryGun: { file: "sentry-gun", h: 302, w: 260 },
	teleporter: { file: "teleporter", h: 160, w: 302 },
} as const satisfies Record<
	MineHelperId | "mineCart",
	{ file: string; h: number; w: number }
>;

function Picture({
	className,
	h,
	loading = "lazy",
	src,
	w,
}: {
	className?: string;
	h: number;
	loading?: "eager" | "lazy";
	src: string;
	w: number;
}) {
	return (
		// biome-ignore lint/performance/noImgElement: static WebP of 1 to 45 KB; next/image adds nothing here.
		<img
			alt=""
			aria-hidden="true"
			className={cn("object-contain", className)}
			decoding="async"
			draggable={false}
			height={h}
			loading={loading}
			src={src}
			width={w}
		/>
	);
}

export function MineArt({
	className,
	of,
}: {
	className?: string;
	of: keyof typeof PICTURES;
}) {
	const { file, h, w } = PICTURES[of];
	return (
		<Picture
			className={className}
			h={h}
			src={`/arcade/mine/tf2/${file}.webp`}
			w={w}
		/>
	);
}

/** The rock, dug open from 0 (bare stone) to 5 (more gold than stone). */
export function RockArt({
	className,
	stage,
}: {
	className?: string;
	stage: number;
}) {
	return (
		<Picture
			className={className}
			h={640}
			loading="eager"
			src={`/arcade/mine/tf2/rock-${stage}.webp`}
			w={640}
		/>
	);
}

/** TF2's Australium coin: a smelted bar's worth. */
export function GoldArt({ className }: { className?: string }) {
	return (
		<Picture
			className={className}
			h={256}
			src="/arcade/fortune/symbols/australium.webp"
			w={256}
		/>
	);
}

/** A small rock with gold in it, in front of an amount of ore. */
export function OreIcon() {
	return <RockArt className="mn-ore-icon" stage={3} />;
}

/** The mine itself: the lit rock wall, the floor and what stands on it. */
export function MineLand() {
	return (
		<div aria-hidden="true" className="mn-land">
			<div className="mn-wall" />
			<div className="mn-floor" />
			<div className="mn-light" />
			<Picture
				className="mn-prop mn-prop-barrel"
				h={349}
				src="/arcade/farm/tf2/props/barrel.webp"
				w={231}
			/>
			<MineArt className="mn-prop mn-prop-cart" of="mineCart" />
		</div>
	);
}
