"use client";

import {
	PLUS_HEART,
	ROLE_MARKS,
	type RoleMarkKind,
	type RoleMarkShape,
	roleMarksOf,
	type StaffBadge,
} from "@hype/contracts/role-marks";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { DiamondIcon, StarIcon } from "lucide-react";
import {
	type MouseEvent,
	type PointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";

/** How long a tapped mark keeps its tooltip open on a touch screen (ms). */
const TAP_TIP_MS = 2500;

function Glyph({ shape }: { shape: RoleMarkShape }) {
	if (shape === "heart") {
		// A character, in a font of its own (heart.css) that fills this box as
		// the icons fill theirs: the same height and baseline on every device.
		return (
			<svg
				aria-hidden="true"
				className="size-full select-none overflow-visible"
				viewBox="0 0 24 24"
			>
				<text
					className="font-normal not-italic tracking-normal [font-family:Titan_Heart,sans-serif] [font-variant-emoji:text]"
					fill="currentColor"
					fontSize="24"
					textAnchor="middle"
					x="12"
					y="21.75"
				>
					{PLUS_HEART}
				</text>
			</svg>
		);
	}
	if (shape === "diamond") {
		return (
			<DiamondIcon
				aria-hidden="true"
				className="size-full"
				fill="currentColor"
				strokeWidth={1.5}
			/>
		);
	}
	return (
		<StarIcon
			aria-hidden="true"
			className="size-full"
			fill="currentColor"
			strokeWidth={1.5}
		/>
	);
}

/**
 * One role mark (#766, #767, #1342): the coloured symbol of a staff role,
 * Titan+ (a pink text heart) or Contributor (a teal diamond) next to a
 * player's name, the same marks game chat draws.
 * The role's name is only in the tooltip: on hover with a mouse, on a tap on
 * a touch screen (the tap opens the tooltip instead of following a link the
 * mark sits in). `tip` replaces the tooltip text, such as the Contributor's
 * list of repositories. A screen reader always gets the role's name alone: the
 * mark sits in the link of nearly every player's name, and a long tip would
 * be read each time. The one place every role mark is drawn.
 */
export function RoleMark({
	className,
	kind,
	tip,
}: {
	className?: string;
	kind: RoleMarkKind;
	/** The tooltip, when it says more than the role's name. */
	tip?: string;
}) {
	const look = ROLE_MARKS[kind];
	const [open, setOpen] = useState(false);
	const mark = useRef<HTMLSpanElement>(null);
	// The last press came from a finger or pen (hover tooltips ignore those).
	const touch = useRef<boolean>(false);
	const openAtPress = useRef<boolean>(false);

	useEffect(() => {
		if (!(open && touch.current)) {
			return;
		}
		const close = () => setOpen(false);
		const outside = (event: globalThis.PointerEvent) => {
			if (!mark.current?.contains(event.target as Node)) {
				close();
			}
		};
		const timer = window.setTimeout(close, TAP_TIP_MS);
		document.addEventListener("pointerdown", outside, true);
		window.addEventListener("scroll", close, { capture: true, once: true });
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("pointerdown", outside, true);
			window.removeEventListener("scroll", close, true);
		};
	}, [open]);

	const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
		touch.current = event.pointerType !== "mouse";
		openAtPress.current = open;
	};
	const onPointerEnter = (event: PointerEvent<HTMLSpanElement>) => {
		if (event.pointerType === "mouse") {
			touch.current = false;
		}
	};
	const onClick = (event: MouseEvent<HTMLSpanElement>) => {
		if (!touch.current) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		setOpen(!openAtPress.current);
	};

	return (
		<Tooltip
			onOpenChange={(next) => {
				// A tapped tooltip closes on its own timer or the next tap.
				if (!touch.current) {
					setOpen(next);
				}
			}}
			open={open}
		>
			<TooltipTrigger
				render={
					// biome-ignore lint/a11y/noNoninteractiveElementInteractions: a touch-only tap that shows the tooltip; mouse hover shows it without a tap and screen readers get the role's name
					// biome-ignore lint/a11y/useKeyWithClickEvents: same; the mark takes no focus, keyboards and screen readers read its aria-label
					<span
						aria-label={look.label}
						className={cn(
							"inline-flex size-3.5 shrink-0 items-center justify-center",
							className
						)}
						data-role-mark={kind}
						onClick={onClick}
						onPointerDown={onPointerDown}
						onPointerEnter={onPointerEnter}
						ref={mark}
						role="img"
						style={{ color: look.color }}
					/>
				}
			>
				<Glyph shape={look.shape} />
			</TooltipTrigger>
			<TooltipContent>{tip ?? look.label}</TooltipContent>
		</Tooltip>
	);
}

/** The badge as the APIs send it: the role, or the role with its label. */
type MarkBadge = StaffBadge | { kind: StaffBadge };

interface RoleMarkPlayer {
	badge?: MarkBadge | null;
	/** Titan+ of their own: the heart beside a staff star. */
	plus?: boolean;
}

/**
 * Every role mark beside a player's name (#1502): the staff star, then the
 * Titan+ heart. PlayerMarks draws the Contributor diamond and the guild tag
 * after them. The one place a name takes its role marks from.
 */
export function RoleMarks({
	className,
	player,
}: {
	className?: string;
	player: RoleMarkPlayer | null | undefined;
}) {
	const badge = player?.badge;
	return roleMarksOf(
		typeof badge === "object" ? badge?.kind : badge,
		player?.plus
	).map((kind) => <RoleMark className={className} key={kind} kind={kind} />);
}
