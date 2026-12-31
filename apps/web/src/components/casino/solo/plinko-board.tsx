// From beUI's Plinko (https://beui.dev/casino/plinko), MIT licence:
// ../../beui/LICENSE. Kept: the board, the hops, the pegs that light up and the
// clicks. Changed for titan (#6313): the server says where a ball goes, the
// slots are big enough to read on a phone, and a timer ends the fall, so a
// hidden tab can't hold a result back.
"use client";

import { PLINKO_ROWS } from "@hype/contracts/plinko-rules";
import { cn } from "@hype/ui/lib/utils";
import { AnimatePresence, motion, useAnimate } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { EASE_IN, EASE_OUT } from "@/components/beui/ease";
import { EXIT, HEAT_PILL, heat, useStable } from "@/components/beui/game-parts";
import { createGameSounds } from "@/components/beui/game-sounds";
import { createTickPlayer } from "@/components/beui/tick-sound";
import { useStaysStill } from "../crash/use-crash";
import {
	BALL,
	BOARD_HEIGHT,
	BOARD_WIDTH,
	PEG,
	PEGS,
	planDrop,
	rowAt,
	SLOT_INSET,
	slotText,
} from "./plinko-drop";

/** The mirror of a fall: a hop slows down until it turns. */
const RISE = [0, 0.55, 0.45, 1] as const;
/** The thud of a landing: low in the middle, brighter at the rare edges. */
const LANDING_RATE = 0.55;
const LANDING_SPREAD = 0.4;
/** From this pay on a landing sounds like a win. */
const BIG_PAY = 200;
const SLOTS = Array.from({ length: PLINKO_ROWS + 1 }, (_, slot) => slot);

interface PlinkoBall {
	id: number;
	/** 1 is right and 0 is left, one step for each row. */
	path: readonly number[];
}

export interface PlinkoBoardProps {
	/** A ball falls for each new id; several may fall at once. */
	balls: readonly PlinkoBall[];
	/** Once per id, when the ball lies in its slot. */
	onLand: (id: number) => void;
	/** Hundredths of the bet, from left to right. */
	pays: readonly number[];
}

function FallingBall({
	ball,
	onHit,
	onLand,
	still,
}: {
	ball: PlinkoBall;
	onHit: (peg: string) => void;
	onLand: (id: number, slot: number) => void;
	still: boolean;
}) {
	// Planned once: a new array with the same path must not start it again.
	const [drop] = useState(() => planDrop(ball.path));
	const last = useRef({ rising: false, row: -1, y: 0 });
	const { id } = ball;

	useEffect(() => {
		const now = still || document.hidden;
		const timer = setTimeout(
			() => onLand(id, drop.slot),
			now ? 0 : drop.duration * 1000
		);
		return () => clearTimeout(timer);
	}, [drop, id, onLand, still]);

	// A peg lights up in the frame in which the ball turns back up from it, so
	// light and click keep the ball's own time.
	const follow = (y: number) => {
		const before = last.current;
		const rising = y < before.y;
		const row = rowAt(Math.max(before.y, y));
		const peg = drop.pegs[row];
		const hit = rising && !before.rising && row > before.row && peg;
		last.current = { rising, row: hit ? row : before.row, y };
		if (hit) {
			onHit(peg);
		}
	};

	if (still) {
		return null;
	}
	return (
		<motion.g
			animate={{ opacity: 1, x: drop.xs, y: drop.ys }}
			exit={{ opacity: 0, transition: EXIT }}
			initial={{ opacity: 0, x: drop.xs[0], y: drop.ys[0] }}
			onUpdate={(latest) => {
				if (typeof latest.y === "number") {
					follow(latest.y);
				}
			}}
			transition={{
				opacity: { duration: 0.15, ease: EASE_OUT },
				x: { duration: drop.duration, ease: "linear", times: drop.times },
				y: {
					duration: drop.duration,
					// Down to the first peg, then up and down once for each row.
					ease: drop.times
						.slice(1)
						.map((_, i) => (i % 2 === 1 ? RISE : EASE_IN)),
					times: drop.times,
				},
			}}
		>
			<circle className="fill-brand" r={BALL} />
			{/* The light on the ball. */}
			<circle className="fill-white/60" cx={-2.4} cy={-2.6} r={2} />
		</motion.g>
	);
}

/** What the slots pay. The one that was hit last stays marked. */
function Slots({ hit, pays }: { hit: number | null; pays: readonly number[] }) {
	return (
		<>
			<p className="sr-only">
				The slots pay, from left to right:{" "}
				{pays.map((pay) => `${slotText(pay)}x`).join(", ")}.
			</p>
			<div
				aria-hidden="true"
				className="flex"
				style={{ paddingInline: `${SLOT_INSET * 100}%` }}
			>
				{SLOTS.map((slot) => {
					const pay = pays[slot] ?? 0;
					return (
						<div className="min-w-0 flex-1 px-px sm:px-0.5" key={slot}>
							<div
								className={cn(
									"relative grid h-8 place-items-center overflow-hidden rounded-md font-semibold text-[0.6875rem] tabular-nums tracking-tight shadow-[inset_0_1px_0_rgb(255_255_255/0.18),inset_0_-2px_0_rgb(0_0_0/0.12)] sm:h-9 sm:text-xs",
									HEAT_PILL[pay >= 1000 ? "jackpot" : heat(pay / 100)],
									slot === hit && "bg-foreground text-background"
								)}
								data-slot-box={slot}
							>
								<span
									className="absolute inset-0 bg-brand opacity-0"
									data-slot-flash={slot}
								/>
								<span className="relative">{slotText(pay)}</span>
							</div>
						</div>
					);
				})}
			</div>
		</>
	);
}

/** Balls fall through twelve rows of pegs into one of thirteen slots. */
export function PlinkoBoard({ balls, onLand, pays }: PlinkoBoardProps) {
	const still = useStaysStill();
	const [scope, animate] = useAnimate<HTMLDivElement>();
	const [landed, setLanded] = useState<ReadonlySet<number>>(new Set());
	const [hit, setHit] = useState<number | null>(null);
	const told = useRef(new Set<number>());
	// A player cuts its own last tick: a landing must not be cut by a peg.
	const [sounds] = useState(() => ({
		game: createGameSounds(),
		landing: createTickPlayer(),
		peg: createTickPlayer(),
	}));

	const land = useStable((id: number, slot: number) => {
		if (told.current.has(id)) {
			return;
		}
		told.current.add(id);
		setLanded((before) => new Set(before).add(id));
		setHit(slot);
		const middle = (pays.length - 1) / 2;
		const edge = Math.abs(slot - middle) / middle;
		sounds.landing.play(LANDING_RATE + LANDING_SPREAD * edge);
		if ((pays[slot] ?? 0) >= BIG_PAY) {
			sounds.game.cashOut();
		}
		if (!still) {
			animate(
				`[data-slot-flash="${slot}"]`,
				{ opacity: [0.9, 0] },
				{ duration: 0.4, ease: EASE_OUT }
			);
			animate(
				`[data-slot-box="${slot}"]`,
				{ y: [0, 6, 0] },
				{ duration: 0.3, ease: EASE_OUT }
			);
		}
		onLand(id);
	});

	const hitPeg = useStable((peg: string) => {
		sounds.peg.play();
		animate(
			`[data-peg="${peg}"]`,
			{ opacity: [0.35, 1, 0.35], scale: [1, 1.8, 1] },
			{ duration: 0.3, ease: EASE_OUT, times: [0, 0.3, 1] }
		);
	});

	return (
		<div
			className="mx-auto w-full max-w-xl rounded-xl bg-linear-to-t from-brand/15 to-60% to-transparent bg-tint px-1 pt-1 pb-3 sm:px-4 sm:pb-4"
			ref={scope}
		>
			{/* Over the slots: a ball comes to rest a little inside its slot. */}
			<svg
				aria-hidden="true"
				className="relative z-10 block w-full overflow-visible"
				viewBox={`0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`}
			>
				{PEGS.map((peg) => (
					<circle
						className="origin-center fill-foreground opacity-35 [transform-box:fill-box]"
						cx={peg.x}
						cy={peg.y}
						data-peg={peg.id}
						key={peg.id}
						r={PEG}
					/>
				))}
				<AnimatePresence>
					{balls
						.filter((ball) => !landed.has(ball.id))
						.map((ball) => (
							<FallingBall
								ball={ball}
								key={ball.id}
								onHit={hitPeg}
								onLand={land}
								still={still}
							/>
						))}
				</AnimatePresence>
			</svg>
			<Slots hit={hit} pays={pays} />
		</div>
	);
}
