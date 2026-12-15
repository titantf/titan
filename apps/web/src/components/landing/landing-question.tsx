"use client";

import {
	type AnimationPlaybackControls,
	animate,
	motion,
	type Transition,
	useMotionValue,
	useReducedMotion,
	useTransform,
} from "motion/react";
import {
	type MouseEvent,
	type ReactNode,
	type SyntheticEvent,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

// The springs of beui's bouncy accordion (beui.dev/components/motion/bouncy-accordion).
// Only the motion is borrowed: the row keeps the landing page's own look.
const OPEN_SPRING: Transition = {
	bounce: 0.32,
	duration: 0.58,
	type: "spring",
};
const CLOSE_SPRING: Transition = {
	bounce: 0.38,
	duration: 0.55,
	type: "spring",
};
const FADE: Transition = { duration: 0.18, ease: [0.16, 1, 0.3, 1] };
const INSTANT: Transition = { duration: 0 };

// A spring to 0 swings below it. The panel cannot be shorter than 0, so that
// swing pulls the rows below up a little instead, capped well inside the
// question's own bottom padding so it never covers text.
const MAX_UNDERSHOOT = 10;

function springFor(open: boolean, reduce: boolean | null): Transition {
	if (reduce) {
		return INSTANT;
	}
	return open ? OPEN_SPRING : CLOSE_SPRING;
}

/**
 * One question of the landing page's "Asked a lot." list: a native
 * details/summary row whose answer springs open and shut.
 */
export function LandingQuestion({
	children,
	question,
}: {
	children: ReactNode;
	question: string;
}) {
	const reduce = useReducedMotion();
	// What the reader asked for. Drives the plus and minus sign at once.
	const [open, setOpen] = useState(false);
	// The details element's own open attribute. It stays set until the close
	// spring ends, so the answer is still there to animate away.
	const [shown, setShown] = useState(false);
	const openRef = useRef(open);
	// Which spring is current, so a stopped one never closes the row.
	const springRun = useRef(0);
	const spring = useRef<AnimationPlaybackControls | null>(null);
	const settling = useRef(false);
	const bodyRef = useRef<HTMLDivElement>(null);
	const travel = useMotionValue(0);
	const height = useTransform(travel, (value) => Math.max(0, value));
	const marginBottom = useTransform(travel, (value) =>
		Math.max(-MAX_UNDERSHOOT, Math.min(0, value))
	);

	useLayoutEffect(() => {
		const wasOpen = openRef.current;
		openRef.current = open;
		const body = bodyRef.current;
		if (!body || open === wasOpen) {
			return;
		}
		springRun.current += 1;
		const run = springRun.current;
		settling.current = true;
		const target = open ? body.offsetHeight : 0;
		const transition = springFor(open, reduce);
		spring.current?.stop();
		spring.current = animate(travel, target, {
			...transition,
			onComplete: () => {
				if (run !== springRun.current) {
					return;
				}
				settling.current = false;
				if (!openRef.current) {
					setShown(false);
				}
			},
		});
	}, [open, reduce, travel]);

	useEffect(() => () => spring.current?.stop(), []);

	// Keep an open answer at its full height when the page reflows.
	useEffect(() => {
		const body = bodyRef.current;
		if (!body) {
			return;
		}
		const observer = new ResizeObserver(() => {
			if (openRef.current && !settling.current) {
				travel.set(body.offsetHeight);
			}
		});
		observer.observe(body);
		return () => observer.disconnect();
	}, [travel]);

	const onSummaryClick = (event: MouseEvent<HTMLElement>) => {
		event.preventDefault();
		if (open) {
			setOpen(false);
			return;
		}
		setShown(true);
		setOpen(true);
	};

	// The browser can open a details element on its own, for example to show
	// a find-in-page match in the answer. Follow it.
	const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
		if (event.currentTarget.open && !openRef.current) {
			setShown(true);
			setOpen(true);
		}
	};

	return (
		<details
			className="group border-foreground border-t-4"
			data-state={open ? "open" : "closed"}
			onToggle={onToggle}
			open={shown}
		>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: summary is the details element's native toggle, focusable and run by Enter and Space; the handler only delays the close for the spring. */}
			<summary
				className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-display font-extrabold text-2xl uppercase leading-tight outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
				onClick={onSummaryClick}
			>
				{question}
				<span
					aria-hidden="true"
					className="relative size-5 shrink-0 before:absolute before:inset-x-0 before:top-1/2 before:h-1 before:-translate-y-1/2 before:bg-current after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 after:bg-current after:transition-transform group-data-[state=open]:after:scale-y-0"
				/>
			</summary>
			<motion.div className="overflow-hidden" style={{ height, marginBottom }}>
				<motion.div
					animate={{ opacity: open ? 1 : 0 }}
					initial={false}
					ref={bodyRef}
					transition={reduce ? INSTANT : FADE}
				>
					<p className="max-w-2xl pb-5 text-muted-foreground leading-relaxed">
						{children}
					</p>
				</motion.div>
			</motion.div>
		</details>
	);
}
