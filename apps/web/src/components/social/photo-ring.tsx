"use client";

// Two or more photos of a feed post on a turning ring that drifts at rest,
// gives under the pointer and swipes round (post-photos.tsx). Tapping the
// front card opens the viewer; tapping a card at the side brings it to the
// front. Dots under the ring show which card is in front and turn to the one
// tapped; "+N" opens the photos past the ring in the viewer.
import { cn } from "@hype/ui/lib/utils";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { KeyboardEvent, PointerEvent } from "react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";

import { RingCard } from "./photo-ring-card";
import {
	ANGLE,
	BASE_MS,
	clamp,
	FLOAT,
	geometryFor,
	MOST,
	mix,
	PERIOD,
	PULL,
	place,
	quartOut,
	ratioOf,
	SETTLE,
	spotOf,
	stillness,
	TAP,
	TOSS,
	wrap,
} from "./photo-ring-math";
import type { PostAttachment } from "./types";

const SIDE_BUTTON =
	"bg-background/85 text-foreground hover:bg-background absolute top-1/2 z-[200] hidden size-9 -translate-y-1/2 items-center justify-center rounded-full shadow-md outline-none transition-[opacity,background-color] focus-visible:ring-2 focus-visible:ring-ring sm:flex sm:opacity-0 sm:group-hover/ring:opacity-100 sm:focus-visible:opacity-100";

export function PhotoRing({
	photos,
	onOpen,
	closedOn,
	more = 0,
}: {
	photos: PostAttachment[];
	/** Opens the viewer at this photo (of all the post's photos). */
	onOpen: (index: number) => void;
	/** The photo the viewer closed on: the ring turns to it. */
	closedOn?: number;
	/** Photos past the ring, opened from "+N". */
	more?: number;
}) {
	const n = photos.length;
	const still = useMemo(stillness, []);
	const ratio = useMemo(() => ratioOf(photos), [photos]);
	const frame = useRef<HTMLDivElement | null>(null);
	const [width, setWidth] = useState(0);
	const g = useMemo(() => geometryFor(width || 520, ratio), [width, ratio]);

	const slots = useRef<(HTMLDivElement | null)[]>([]);
	/* where the ring is, in card steps; never clamped, never wrapped */
	const turn = useRef(0);
	const raf = useRef(0);
	const drag = useRef<{
		from: number | null;
		last: number;
		moved: boolean;
		t: number;
		turn0: number;
		vx: number;
		x0: number;
	} | null>(null);
	const [held, setHeld] = useState(false);
	const [front, setFront] = useState(0);

	useLayoutEffect(() => {
		const el = frame.current;
		if (!el) {
			return;
		}
		setWidth(el.clientWidth);
		const ro = new ResizeObserver(([entry]) => {
			if (entry) {
				setWidth(Math.round(entry.contentRect.width));
			}
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	const paint = useCallback(() => {
		slots.current.forEach((el, i) => {
			if (el) {
				place(el, spotOf(i, turn.current, n, g), ANGLE[i % ANGLE.length] ?? 0);
			}
		});
		setFront(wrap(Math.round(turn.current), n));
	}, [g, n]);

	useLayoutEffect(paint, [paint]);
	useEffect(() => () => cancelAnimationFrame(raf.current), []);

	/* Quart-out from wherever the ring is now to a whole place, so a second
	   swipe mid-turn carries on instead of snapping back. */
	const glide = (to: number) => {
		cancelAnimationFrame(raf.current);
		const from = turn.current;
		if (still || from === to) {
			turn.current = to;
			paint();
			return;
		}
		const ms = BASE_MS * (1.6 - (SETTLE / 100) * 1.2);
		const t0 = performance.now();
		const tick = (now: number) => {
			const p = Math.min(1, (now - t0) / ms);
			turn.current = mix(from, to, quartOut(p));
			paint();
			if (p < 1) {
				raf.current = requestAnimationFrame(tick);
			}
		};
		raf.current = requestAnimationFrame(tick);
	};

	/** Turns the ring the shortest way so card `i` comes to the front. */
	const bringToFront = (i: number) => {
		const at = Math.round(turn.current);
		let d = wrap(i - at, n);
		if (d > n / 2) {
			d -= n;
		}
		glide(at + d);
	};
	const step = (d: number) => glide(Math.round(turn.current) + d);

	// Back from the viewer on another photo: the ring turns to it.
	const follow = useRef(bringToFront);
	follow.current = bringToFront;
	useEffect(() => {
		if (
			closedOn !== undefined &&
			closedOn < n &&
			closedOn !== wrap(Math.round(turn.current), n)
		) {
			follow.current(closedOn);
		}
	}, [closedOn, n]);

	const down = (e: PointerEvent<HTMLDivElement>) => {
		if (e.button !== 0) {
			return;
		}
		cancelAnimationFrame(raf.current);
		const hit = (e.target as HTMLElement).closest<HTMLElement>("[data-photo]");
		drag.current = {
			from: hit ? Number(hit.dataset.photo) : null,
			last: e.clientX,
			moved: false,
			t: e.timeStamp,
			turn0: turn.current,
			vx: 0,
			x0: e.clientX,
		};
		setHeld(true);
		try {
			e.currentTarget.setPointerCapture(e.pointerId);
		} catch {
			/* not a live pointer */
		}
	};

	const move = (e: PointerEvent<HTMLDivElement>) => {
		const d = drag.current;
		if (!d) {
			return;
		}
		const dx = e.clientX - d.x0;
		if (!d.moved && Math.abs(dx) > TAP) {
			d.moved = true;
		}
		if (!d.moved) {
			return;
		}
		// Speed at release says how far a swipe meant to go: measured from the
		// last reading, smoothed so one jittery frame cannot fake a flick.
		const dt = Math.max(1, e.timeStamp - d.t);
		d.vx = (d.vx + (e.clientX - d.last) / dt) / 2;
		d.last = e.clientX;
		d.t = e.timeStamp;
		turn.current = d.turn0 - (dx - Math.sign(dx) * TAP) / PULL;
		paint();
	};

	const up = () => {
		const d = drag.current;
		if (!d) {
			return;
		}
		drag.current = null;
		setHeld(false);
		if (!d.moved) {
			// A tap: the front card opens, a side card comes forward.
			if (d.from === null) {
				return;
			}
			if (d.from === wrap(Math.round(turn.current), n)) {
				onOpen(d.from);
			} else {
				bringToFront(d.from);
			}
			return;
		}
		const carry = clamp((-d.vx * TOSS) / PULL, -MOST, MOST);
		glide(Math.round(turn.current + carry));
	};

	const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
		if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
			e.preventDefault();
			step(e.key === "ArrowRight" ? 1 : -1);
		} else if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			onOpen(wrap(Math.round(turn.current), n));
		}
	};

	return (
		<div>
			<div
				className="group/ring relative isolate"
				ref={frame}
				style={{ height: g.stageH }}
			>
				{/* biome-ignore lint/a11y/useSemanticElements: a carousel group (WAI-ARIA pattern), not a form fieldset */}
				{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: drag to turn; the keys, dots and side buttons do the same */}
				<div
					aria-label={`${n} photos, ${front + 1} in front. Arrow keys turn, Enter opens.`}
					aria-roledescription="carousel"
					className="pp-track select-none"
					data-held={held}
					onKeyDown={onKey}
					onPointerCancel={up}
					onPointerDown={down}
					onPointerMove={move}
					onPointerUp={up}
					role="group"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: the ring turns with the arrow keys, so it takes focus
					tabIndex={0}
				>
					{photos.map((photo, i) => (
						<div
							className="pp-slot"
							data-photo={i}
							key={photo.id}
							ref={(el) => {
								slots.current[i] = el;
							}}
							style={{ height: g.cardH, width: g.cardW }}
						>
							<div
								className="pp-float"
								style={{
									animationDuration: `${PERIOD[i % PERIOD.length]}s`,
									animationName: still ? "none" : undefined,
									["--lift" as string]: `${((FLOAT / 100) * 16).toFixed(2)}px`,
									["--sway" as string]: `${((FLOAT / 100) * 1.4).toFixed(2)}deg`,
								}}
							>
								<RingCard
									alt={photo.alt ?? ""}
									color={photo.color}
									height={photo.height}
									off={held || still}
									src={photo.thumbUrl ?? photo.url}
									width={photo.width}
								/>
							</div>
						</div>
					))}
				</div>
				<button
					aria-label="Previous photo"
					className={cn(SIDE_BUTTON, "left-0")}
					onClick={() => step(-1)}
					tabIndex={-1}
					type="button"
				>
					<ChevronLeftIcon aria-hidden="true" className="size-5" />
				</button>
				<button
					aria-label="Next photo"
					className={cn(SIDE_BUTTON, "right-0")}
					onClick={() => step(1)}
					tabIndex={-1}
					type="button"
				>
					<ChevronRightIcon aria-hidden="true" className="size-5" />
				</button>
			</div>
			<div className="flex items-center justify-center" data-ring-dots="">
				{photos.map((photo, i) => (
					<button
						aria-current={i === front ? "true" : undefined}
						aria-label={`Photo ${i + 1} of ${n + more}`}
						className="group/dot focus-visible:ring-ring flex h-7 w-5 items-center justify-center outline-none focus-visible:rounded-full focus-visible:ring-2"
						key={photo.id}
						onClick={() => bringToFront(i)}
						tabIndex={-1}
						type="button"
					>
						<span
							className={cn(
								"block h-1.5 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none",
								i === front
									? "bg-foreground w-4"
									: "bg-foreground/25 group-hover/dot:bg-foreground/50 w-1.5"
							)}
						/>
					</button>
				))}
				{more > 0 ? (
					<button
						aria-label={`Open all ${n + more} photos`}
						className="text-muted-foreground hover:text-foreground focus-visible:ring-ring ml-1 flex h-7 items-center rounded-full px-1.5 text-xs font-semibold tabular-nums outline-none focus-visible:ring-2"
						onClick={() => onOpen(n)}
						type="button"
					>
						+{more}
					</button>
				) : null}
			</div>
		</div>
	);
}
