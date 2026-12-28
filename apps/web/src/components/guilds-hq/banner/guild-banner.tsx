import { isEmblem } from "@hype/contracts/guild-emblem-art";
import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import type { BannerPattern, GuildFlag } from "../types";
import {
	type BannerPaints,
	bannerPaints,
	bannerPattern,
	bannerTrim,
	CLOTH,
	GOLD,
	PATTERN_ART,
} from "./banner-model";
import { EMBLEM_LABELS, EmblemArt } from "./emblems";

export const PATTERN_LABELS: Record<BannerPattern, string> = {
	border: "bordered",
	chevron: "chevron",
	plain: "plain",
	quarter: "quartered",
	saltire: "saltire",
	split: "split",
	stripes: "striped",
};

/** The second tone of the field. Drawn inside the cloth's clip. */
function Pattern({
	pattern,
	shade,
}: {
	pattern: BannerPattern;
	shade: string;
}) {
	const art = PATTERN_ART[pattern];
	return art ? (
		<path
			d={art.d}
			fill={art.stroke ? "none" : shade}
			stroke={art.stroke ? shade : undefined}
			strokeWidth={art.stroke}
		/>
	) : null;
}

function Cloth({
	flag,
	paints,
	shaded,
	uid,
}: {
	flag: GuildFlag;
	paints: BannerPaints;
	/** A darker foot, as cloth hangs: the two larger sizes only. */
	shaded: boolean;
	uid: string;
}) {
	return (
		<>
			<defs>
				<clipPath id={`${uid}c`}>
					<path d={CLOTH} />
				</clipPath>
				{shaded ? (
					<linearGradient id={`${uid}s`} x1="0" x2="0" y1="0" y2="1">
						<stop offset="0" stopColor="#000" stopOpacity="0" />
						<stop offset="1" stopColor="#000" stopOpacity="0.22" />
					</linearGradient>
				) : null}
			</defs>
			<g clipPath={`url(#${uid}c)`}>
				<path d={CLOTH} fill={paints.field} />
				<Pattern pattern={bannerPattern(flag)} shade={paints.shade} />
				{shaded ? <path d={CLOTH} fill={`url(#${uid}s)`} /> : null}
				{bannerTrim(flag) === "gold" ? (
					<path
						d="M0 84L28 72L56 84"
						fill="none"
						stroke={GOLD}
						strokeWidth={5}
					/>
				) : null}
			</g>
			<path
				d={CLOTH}
				fill="none"
				opacity="0.55"
				stroke={paints.deep}
				strokeLinejoin="round"
				strokeWidth={shaded ? 1 : 2.4}
			/>
		</>
	);
}

const SIZES = {
	lg: "w-36 sm:w-44",
	md: "w-16",
	sm: "w-5",
};

/**
 * A guild's flag: its colour as the field, a pattern, and its emblem as a
 * white charge. One drawing at three sizes: `lg` hangs at the top of the
 * guild's page, `md` stands on cards and the podium, `sm` is the pennant
 * next to a name. Give `label` where the banner stands alone; next to the
 * guild's name it is decoration and stays silent.
 */
export function GuildBanner({
	className,
	flag,
	label = false,
	size = "md",
}: {
	className?: string;
	flag: GuildFlag;
	/** Read the banner out ("Banner of Night Owls: sword, striped"). */
	label?: boolean;
	size?: keyof typeof SIZES;
}) {
	const uid = useId();
	const paints = bannerPaints(flag.color);
	const small = size === "sm";
	const words = `Banner of ${flag.name}: ${
		isEmblem(flag.emblem) ? EMBLEM_LABELS[flag.emblem].toLowerCase() : "shield"
	}, ${PATTERN_LABELS[bannerPattern(flag)]}`;
	// Without `label` the drawing is decoration next to the guild's name.
	const hidden = label ? undefined : true;

	if (small) {
		return (
			<svg
				aria-hidden={hidden}
				aria-label={words}
				className={cn("inline-block shrink-0", SIZES.sm, className)}
				focusable="false"
				role="img"
				viewBox="-2 -2 60 88"
			>
				<Cloth flag={flag} paints={paints} shaded={false} uid={uid} />
				<g transform="translate(4.5 9) scale(0.98)">
					<EmblemArt emblem={flag.emblem} outline={3} paints={paints} />
				</g>
			</svg>
		);
	}
	const gold = bannerTrim(flag) === "gold";
	return (
		<svg
			aria-hidden={hidden}
			aria-label={words}
			className={cn("block shrink-0", SIZES[size], className)}
			focusable="false"
			role="img"
			viewBox="0 0 64 94"
		>
			{/* The rod the banner hangs from, with a knob at each end. */}
			<g className={gold ? undefined : "text-foreground/75"}>
				<rect
					fill={gold ? GOLD : "currentColor"}
					height="3.4"
					rx="1.7"
					width="60"
					x="2"
					y="2.3"
				/>
				<circle cx="3.2" cy="4" fill={gold ? GOLD : "currentColor"} r="3.2" />
				<circle cx="60.8" cy="4" fill={gold ? GOLD : "currentColor"} r="3.2" />
			</g>
			<g transform="translate(4 6.5)">
				<Cloth flag={flag} paints={paints} shaded uid={uid} />
				<g transform="translate(9 12) scale(0.79)">
					<EmblemArt
						emblem={flag.emblem}
						outline={size === "lg" ? 1.3 : 2}
						paints={paints}
					/>
				</g>
			</g>
		</svg>
	);
}
