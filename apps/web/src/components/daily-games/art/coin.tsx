import { cn } from "@hype/ui/lib/utils";

import type { GameId } from "../types";

/** The brass of the daily coin. It carries its own colours in both themes. */
export const BRASS = {
	deep: "#7a4e12",
	edge: "#a9731c",
	face: "#e0ad3b",
	ink: "#5c3a0b",
	light: "#f6da84",
} as const;

export type CoinEmblem = GameId | "one";

/** A crate, seen from the front. */
const CRATE = (
	<g fill="none" stroke={BRASS.ink} strokeLinejoin="round" strokeWidth="4">
		<path d="M38 46h44v36H38z" fill={BRASS.light} />
		<path d="M34 38h52v9H34zM38 82l44-36M38 46l44 36" />
	</g>
);

/** The bomb cart, from the side. */
const CART = (
	<g stroke={BRASS.ink} strokeLinejoin="round" strokeWidth="4">
		<circle cx="60" cy="50" fill={BRASS.ink} r="14" />
		<path d="M60 36v-7h8" fill="none" strokeLinecap="round" />
		<path d="M34 58h52l-7 16H41z" fill={BRASS.light} />
		<circle cx="46" cy="80" fill={BRASS.light} r="6" />
		<circle cx="74" cy="80" fill={BRASS.light} r="6" />
	</g>
);

/** A locker door with its vents and handle. */
const LOCKER = (
	<g fill="none" stroke={BRASS.ink} strokeLinecap="round" strokeWidth="4">
		<path d="M42 32h36v54H42z" fill={BRASS.light} strokeLinejoin="round" />
		<path d="M51 42h18M51 50h18M51 58h18M70 70v6" />
	</g>
);

/** The numeral 1 between two rivets. */
const ONE = (
	<g fill={BRASS.ink}>
		<path d="M53 33h14v42h9v10H44V75h9V49l-9 4V42z" />
		<circle cx="29" cy="58" r="3.2" />
		<circle cx="91" cy="58" r="3.2" />
	</g>
);

const EMBLEMS: Record<CoinEmblem, React.ReactNode> = {
	"locker-match": LOCKER,
	one: ONE,
	"payload-push": CART,
	"supply-drop": CRATE,
};

/** Twelve beads inside the rim, like the dots on a struck coin. */
const BEADS = Array.from({ length: 12 }, (_, i) => {
	const angle = (i * Math.PI) / 6;
	return {
		cx: Math.round((60 + Math.sin(angle) * 40) * 10) / 10,
		cy: Math.round((58 - Math.cos(angle) * 40) * 10) / 10,
	};
});

/**
 * The daily coin: a brass coin with a milled edge. `emblem` is what is struck
 * on this side: the "1" of one play, or the mark of a game. Decorative unless
 * `label` is given.
 */
export function DailyCoin({
	emblem = "one",
	className,
	label,
	plain = false,
}: {
	emblem?: CoinEmblem;
	className?: string;
	/** Read out by screen readers; without it the coin is hidden from them. */
	label?: string;
	/** Under about 40px: leave out the beads, they turn to noise. */
	plain?: boolean;
}) {
	return (
		<svg
			aria-hidden={label ? undefined : true}
			aria-label={label}
			className={cn("block size-full", className)}
			role={label ? "img" : undefined}
			viewBox="0 0 120 120"
		>
			<circle cx="60" cy="62" fill={BRASS.deep} r="57" />
			<circle cx="60" cy="58" fill={BRASS.edge} r="57" />
			<circle
				cx="60"
				cy="58"
				fill="none"
				opacity="0.6"
				r="54.5"
				stroke={BRASS.deep}
				strokeDasharray="1.8 3.1"
				strokeWidth="5"
			/>
			<circle cx="60" cy="58" fill={BRASS.light} r="50" />
			<circle cx="60" cy="59" fill={BRASS.face} r="45.5" />
			<path
				d="M23 40a41 41 0 0 1 30-22"
				fill="none"
				opacity="0.7"
				stroke="#fff"
				strokeLinecap="round"
				strokeWidth="3"
			/>
			{plain
				? null
				: BEADS.map((bead) => (
						<circle
							cx={bead.cx}
							cy={bead.cy}
							fill={BRASS.edge}
							key={`${bead.cx}-${bead.cy}`}
							r="1.6"
						/>
					))}
			{EMBLEMS[emblem]}
		</svg>
	);
}

/**
 * The coin on its axle: `flipped` turns it two and a half times, so it lands
 * on the back, which shows the game it was spent on. With reduced motion it
 * simply shows the back.
 */
export function CoinFlip({
	back,
	flipped,
	className,
}: {
	back: CoinEmblem;
	flipped: boolean;
	className?: string;
}) {
	const face = "absolute inset-0 [backface-visibility:hidden]";
	return (
		<div className={cn("[perspective:600px]", className)}>
			<div
				className="relative size-full transition-transform duration-[900ms] ease-[cubic-bezier(0.3,0.1,0.2,1)] [transform-style:preserve-3d] motion-reduce:transition-none"
				style={{ transform: flipped ? "rotateY(900deg)" : "rotateY(0deg)" }}
			>
				<div className={face}>
					<DailyCoin />
				</div>
				<div className={cn(face, "[transform:rotateY(180deg)]")}>
					<DailyCoin emblem={back} />
				</div>
			</div>
		</div>
	);
}
