import type { MercSpec } from "@hype/tf-stage";
import { cn } from "@hype/ui/lib/utils";

/** The size of the class pictures. */
const WIDTH = 320;
const HEIGHT = 400;

/** The top of each class's head in his picture, from the left and the top. */
const HEAD_TOP: Record<MercSpec["cls"], readonly [x: number, y: number]> = {
	demoman: [171, 27],
	engineer: [145, 76],
	heavy: [172, 11],
	medic: [167, 40],
	pyro: [170, 53],
	scout: [157, 35],
	sniper: [156, 25],
	soldier: [147, 18],
	spy: [167, 28],
};

/** An effect's picture on the class picture, and the part of it that is above
 * the top of the head. */
const EFFECT_WIDTH = 140;
const EFFECT_HEIGHT = 80;
const EFFECT_ABOVE = 52;

const percent = (part: number, whole: number): string =>
	`${((part / whole) * 100).toFixed(2)}%`;

/** The still of TF2's Unusual effect over the head of the class picture. */
function HeadEffect({ cls, effect }: { cls: MercSpec["cls"]; effect: number }) {
	const [x, y] = HEAD_TOP[cls];
	return (
		// biome-ignore lint/performance/noImgElement: a small static still, already sized
		<img
			alt=""
			className="absolute max-w-none [mask-image:radial-gradient(closest-side,#000_78%,transparent)]"
			decoding="async"
			draggable={false}
			height={128}
			src={`/art/unusual/${effect}.webp`}
			style={{
				height: percent(EFFECT_HEIGHT, HEIGHT),
				left: percent(x - EFFECT_WIDTH / 2, WIDTH),
				top: percent(y - EFFECT_ABOVE, HEIGHT),
				width: percent(EFFECT_WIDTH, WIDTH),
			}}
			width={224}
		/>
	);
}

/**
 * A merc's class in his team colour, as a picture: what a 3D merc shows in
 * low performance mode until somebody asks for the 3D one. Fills its box,
 * feet at the bottom. With an Unusual effect it plays over his head as a
 * still, and he stands a little smaller to leave it room (#2589).
 */
export function MercStill({
	className,
	cls,
	effect,
	fetchPriority,
	label = "",
	team = "red",
}: {
	className?: string;
	cls: MercSpec["cls"];
	/** TF2's number of the effect; one of our own drawings has no still. */
	effect?: MercSpec["unusual"];
	/** "low" for one in the page's HTML, so it waits for the styles; "high" for
	 * the page's largest picture, so it does not wait for the scripts. */
	fetchPriority?: "high" | "low";
	/** What it shows; decorative without one. */
	label?: string;
	team?: MercSpec["team"];
}) {
	const still = typeof effect === "number" ? effect : null;
	const merc = (
		// biome-ignore lint/performance/noImgElement: a small static cut-out, already sized
		<img
			alt={label}
			className={cn(
				"size-full object-contain object-bottom",
				still === null && className
			)}
			decoding="async"
			draggable={false}
			fetchPriority={fetchPriority}
			height={HEIGHT}
			src={`/art/classes/${cls}-${team}.webp`}
			width={WIDTH}
		/>
	);
	if (still === null) {
		return merc;
	}
	return (
		<span
			className={cn(
				"flex size-full items-end justify-center [container-type:size]",
				className
			)}
		>
			<span className="relative block aspect-[4/5] w-[min(100cqw,70cqh)]">
				{merc}
				<HeadEffect cls={cls} effect={still} />
			</span>
		</span>
	);
}
