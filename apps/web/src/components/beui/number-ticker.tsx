"use client";

// From beUI (https://beui.dev), MIT licence: ./LICENSE. Stands still in the
// site's low performance mode too, not only for "reduce motion".

import { cn } from "@hype/ui/lib/utils";
import { animate, motion, useInView } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";
import { EASE_OUT } from "./ease";
import { useLocale } from "./i18n";

const A_DIGIT = /\d/;

export interface NumberTickerProps {
	/**
	 * Play the roll on first mount. Set false to show the first value as is and
	 * roll only on later changes, such as a slider-driven price. Default: true
	 */
	animateOnMount?: boolean;
	/** Add a small blur during digit rolls. */
	blur?: boolean;
	/** Classes merged onto the root element. */
	className?: string;
	/**
	 * Fraction digits to keep. The value is rounded to this many places before
	 * `format` runs (default 0, whole numbers).
	 */
	decimals?: number;
	/** Classes merged onto each rolling digit. */
	digitClassName?: string;
	/** Per-digit roll duration in seconds. */
	duration?: number;
	/** Custom formatter. Client-only - server components must use `locale` instead. */
	format?: (value: number) => string;
	/**
	 * Insert locale group separators. `true` uses the `LocaleProvider` locale
	 * (or the runtime default without one); a BCP 47 tag such as `"de-DE"` pins it.
	 */
	locale?: boolean | string;
	/** Digits to pad to (left). */
	pad?: number;
	/** Static text before the number, such as "$". */
	prefix?: string;
	/** Stagger between digits. */
	stagger?: number;
	/** Render only after the element enters the viewport. */
	startOnView?: boolean;
	/** Static text after the number, such as "%". */
	suffix?: string;
	/** Number to show. Digits roll to it when it changes. */
	value: number;
}

const DIGIT_HEIGHT_EM = 1.1;
const DIGITS = Array.from({ length: 10 }, (_, n) => n);

export function NumberTicker({
	value,
	pad,
	decimals = 0,
	duration = 0.9,
	stagger = 0.04,
	startOnView = true,
	animateOnMount = true,
	prefix,
	suffix,
	blur = false,
	className,
	digitClassName,
	locale,
	format,
}: NumberTickerProps) {
	const containerRef = useRef<HTMLSpanElement>(null);
	const inView = useInView(containerRef, { once: true, amount: 0.6 });
	const [armed, setArmed] = useState(!(startOnView && animateOnMount));
	const { locale: contextLocale } = useLocale();

	useEffect(() => {
		if (startOnView && inView) {
			setArmed(true);
		}
	}, [startOnView, inView]);

	const text = useMemo(() => {
		const places = Math.max(0, Math.floor(decimals));
		const factor = 10 ** places;
		const rounded = Math.round(value * factor) / factor;
		const grouped = locale
			? rounded.toLocaleString(
					typeof locale === "string" ? locale : contextLocale,
					{ maximumFractionDigits: places, minimumFractionDigits: places }
				)
			: rounded.toFixed(places);
		const formatted = format ? format(rounded) : grouped;
		return pad ? formatted.padStart(pad, "0") : formatted;
	}, [value, pad, decimals, format, locale, contextLocale]);
	const glyphs = useMemo(() => {
		const chars = text.split("");
		// Key by place value (position from the right): a changing digit keeps its
		// identity and rolls to the new value instead of remounting and replaying
		// from 0. Growing numbers add glyphs on the left without re-keying the
		// ones, tens, hundreds already on screen.
		return chars.map((char, i) => ({ char, id: `g-${chars.length - 1 - i}` }));
	}, [text]);
	const readableText = `${prefix ?? ""}${text}${suffix ?? ""}`;

	// Stagger is an entrance flourish. Once the reveal has played, value
	// changes roll every digit immediately - a per-digit delay on live updates
	// reads as lag.
	const [entered, setEntered] = useState(!animateOnMount);
	useEffect(() => {
		if (!armed || entered) {
			return;
		}
		const total = (duration + glyphs.length * stagger) * 1000;
		const t = window.setTimeout(() => setEntered(true), total);
		return () => window.clearTimeout(t);
	}, [armed, entered, duration, stagger, glyphs.length]);

	return (
		<span
			className={cn("inline-flex items-baseline tabular-nums", className)}
			ref={containerRef}
		>
			<span className="sr-only">{readableText}</span>
			<span aria-hidden="true" className="inline-flex items-baseline">
				{/* whitespace-pre: a flex row drops the leading space of " people",
            and a lone space between digits would collapse to nothing. */}
				{prefix ? <span className="whitespace-pre">{prefix}</span> : null}
				{glyphs.map(({ char, id }, i) => {
					const isDigit = A_DIGIT.test(char);
					if (!isDigit) {
						return (
							<span className="inline-block whitespace-pre" key={id}>
								{char}
							</span>
						);
					}
					const digit = Number(char);
					return (
						<Digit
							animateOnMount={animateOnMount}
							blur={blur}
							className={digitClassName}
							delay={entered ? 0 : i * stagger}
							digit={armed ? digit : 0}
							duration={duration}
							key={id}
						/>
					);
				})}
				{suffix ? <span className="whitespace-pre">{suffix}</span> : null}
			</span>
		</span>
	);
}

function Digit({
	digit,
	delay,
	duration,
	blur,
	animateOnMount,
	className,
}: {
	digit: number;
	delay: number;
	duration: number;
	blur: boolean;
	animateOnMount: boolean;
	className?: string;
}) {
	const reduce = usePrefersReducedMotion();
	const columnRef = useRef<HTMLSpanElement>(null);
	// Skip the blur on the first paint when mounting without the roll.
	const settled = useRef(animateOnMount);
	const previousDigit = useRef(digit);

	useEffect(() => {
		const digitChanged = previousDigit.current !== digit;
		previousDigit.current = digit;
		if (!settled.current) {
			settled.current = true;
			return;
		}
		if (!digitChanged) {
			return;
		}
		if (reduce || !blur || !columnRef.current || !Number.isFinite(digit)) {
			return;
		}

		const node = columnRef.current;
		const controls = animate(
			node,
			{ filter: ["blur(10px)", "blur(0px)"] },
			{
				duration: Math.min(duration * 0.75, 0.32),
				delay,
				ease: EASE_OUT,
			}
		);

		return () => {
			controls.stop();
			node.style.filter = "blur(0px)";
		};
	}, [blur, delay, digit, duration, reduce]);

	return (
		// The invisible in-flow digit gives the slot a real text baseline so it
		// lines up with surrounding text; clip-path clips the rolling column
		// without moving that baseline the way overflow: hidden would.
		<span
			className={cn(
				"relative inline-block text-center [clip-path:inset(0)]",
				className
			)}
			style={{
				height: `${DIGIT_HEIGHT_EM}em`,
				lineHeight: `${DIGIT_HEIGHT_EM}em`,
				width: "1ch",
			}}
		>
			<span className="invisible">{digit}</span>
			<motion.span
				animate={{ y: `-${digit * DIGIT_HEIGHT_EM}em` }}
				className="absolute inset-x-0 top-0 flex flex-col items-center will-change-[transform,filter]"
				initial={{ y: animateOnMount ? 0 : `-${digit * DIGIT_HEIGHT_EM}em` }}
				ref={columnRef}
				transition={
					reduce ? { duration: 0 } : { duration, delay, ease: EASE_OUT }
				}
			>
				{DIGITS.map((n) => (
					<span
						className="flex h-[1.1em] items-center justify-center leading-none"
						key={n}
					>
						{n}
					</span>
				))}
			</motion.span>
		</span>
	);
}
