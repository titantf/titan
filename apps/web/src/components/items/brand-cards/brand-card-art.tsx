import { type ReactNode, useId } from "react";

import {
	ACCENT_2026,
	Bevel,
	BRUSH,
	CARD_H,
	CARD_W,
	FONT,
	INK,
	LiveLayers,
	MATERIALS,
	Mark,
	RADIUS,
	ROSETTE,
	STUB_X,
	TICKET_PATH,
	TITAN_BLUE,
} from "./parts";
import type { BrandCardSpec, BrandMaterial } from "./spec";
import { valueLabel } from "./spec";

/**
 * The faces of titan.tf's own cards, drawn as one SVG each so the same art
 * serves the shop tile, the inspect dialog, the reveal and the still PNG and
 * SVG exports (public/art/brand-cards). Motion (tilt, sheen, foil drift)
 * lives in brand-card.tsx and brand-cards.css, never in here.
 *
 * Gift cards are bank-card shaped (1000 x 630), one material per value: a
 * guilloche rosette under enamel, brushed lines under metal. The Titan+
 * Access Pass is a ticket with a foil stub, so it never reads as a gift card.
 */

function GiftFace({
	material,
	value,
	id,
	live,
}: {
	material: BrandMaterial;
	value: number | null;
	id: string;
	live: boolean;
}) {
	const m = MATERIALS[material];
	const card = <rect height={CARD_H} rx={RADIUS} width={CARD_W} x="0" y="0" />;
	const ink = m.leaf ? `url(#${id}-leaf)` : m.ink;
	return (
		<>
			<defs>
				<linearGradient id={`${id}-face`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={m.stops[0]} />
					<stop offset="0.5" stopColor={m.stops[1]} />
					<stop offset="1" stopColor={m.stops[2]} />
				</linearGradient>
				<linearGradient id={`${id}-leaf`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor="#FFF0BF" />
					<stop offset="0.45" stopColor="#E9BE5C" />
					<stop offset="1" stopColor="#B4842C" />
				</linearGradient>
				<linearGradient id={`${id}-holo`} x1="0" x2="1" y1="0.2" y2="0.8">
					<stop offset="0" stopColor={ACCENT_2026[0]} />
					<stop offset="0.5" stopColor={ACCENT_2026[4]} />
					<stop offset="1" stopColor={ACCENT_2026[5]} />
				</linearGradient>
				<clipPath id={`${id}-clip`}>{card}</clipPath>
				<pattern
					height="66"
					id={`${id}-brush`}
					patternUnits="userSpaceOnUse"
					width={CARD_W}
				>
					{BRUSH.map((line) => (
						<rect
							fill={m.ink}
							height="1.2"
							key={line.y}
							opacity={line.o * 0.22}
							width={CARD_W}
							y={line.y}
						/>
					))}
				</pattern>
			</defs>
			<rect
				fill={`url(#${id}-face)`}
				height={CARD_H}
				rx={RADIUS}
				width={CARD_W}
			/>
			<g clipPath={`url(#${id}-clip)`}>
				{material === "holo" ? (
					<rect
						fill={`url(#${id}-holo)`}
						height={CARD_H}
						opacity="0.5"
						width={CARD_W}
					/>
				) : null}
				{m.texture === "brushed" ? (
					<rect fill={`url(#${id}-brush)`} height={CARD_H} width={CARD_W} />
				) : (
					<g
						fill="none"
						opacity={material === "holo" ? 0.3 : 0.2}
						stroke={m.ink}
						strokeWidth="1.6"
					>
						{ROSETTE.map((d) => (
							<path d={d} key={d} />
						))}
					</g>
				)}
				{/* The mark, larger than the card, cut off at its right edge. */}
				<Mark
					color={m.ink}
					height={900}
					opacity={material === "holo" ? 0.16 : 0.11}
					x={590}
					y={-150}
				/>
			</g>
			<Mark
				color={ink}
				cut="tiny"
				height={96}
				maskId={m.leaf ? `${id}-lockup` : undefined}
				x={66}
				y={58}
			/>
			<text
				fill={ink}
				fontFamily={FONT}
				fontSize="60"
				fontStretch="120%"
				fontWeight="800"
				x="150"
				y="128"
			>
				TITAN
			</text>
			<text
				fill={ink}
				fontFamily={FONT}
				fontSize="30"
				fontWeight="700"
				letterSpacing="7"
				opacity="0.82"
				x="70"
				y="560"
			>
				GIFT CARD
			</text>
			{/* The value; a card with no fixed value (the digital card) shows the sign. */}
			<text
				fill={ink}
				fontFamily={FONT}
				fontSize={value !== null && value >= 1000 ? 168 : 196}
				fontStretch="112%"
				fontWeight="800"
				letterSpacing="-4"
				textAnchor="end"
				x="934"
				y="566"
			>
				{value === null ? "$" : valueLabel(value)}
			</text>
			{live ? (
				<LiveLayers
					drift={material === "holo" ? "card" : "none"}
					glint={m.texture === "brushed" || material === "holo"}
					id={id}
					shape={card}
				/>
			) : null}
			<Bevel id={id} shape={card} />
		</>
	);
}

function PlusFace({ id, live }: { id: string; live: boolean }) {
	const ticket = <path d={TICKET_PATH} />;
	return (
		<>
			<defs>
				<linearGradient id={`${id}-face`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor="#22384C" />
					<stop offset="0.55" stopColor={INK} />
					<stop offset="1" stopColor="#05080C" />
				</linearGradient>
				<linearGradient id={`${id}-stub`} x1="0" x2="0.4" y1="0" y2="1">
					<stop offset="0" stopColor={ACCENT_2026[4]} />
					<stop offset="0.55" stopColor={ACCENT_2026[5]} />
					<stop offset="1" stopColor={ACCENT_2026[6]} />
				</linearGradient>
				<linearGradient id={`${id}-blade`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#B8F4FF" />
					<stop offset="1" stopColor={TITAN_BLUE} />
				</linearGradient>
				<clipPath id={`${id}-clip`}>{ticket}</clipPath>
			</defs>
			<path d={TICKET_PATH} fill={`url(#${id}-face)`} />
			<g clipPath={`url(#${id}-clip)`}>
				<g fill="none" opacity="0.13" stroke={TITAN_BLUE} strokeWidth="1.6">
					{ROSETTE.map((d) => (
						<path d={d} key={d} transform="translate(-440 40)" />
					))}
				</g>
				<rect
					fill={`url(#${id}-stub)`}
					height={CARD_H}
					width={CARD_W - STUB_X}
					x={STUB_X}
				/>
				<Mark color={INK} height={720} opacity="0.12" x={STUB_X + 40} y={-40} />
			</g>
			<Mark
				color={`url(#${id}-blade)`}
				cut="small"
				height={380}
				maskId={`${id}-mark`}
				x={40}
				y={125}
			/>
			<text
				fill="#FFFFFF"
				fontFamily={FONT}
				fontSize="86"
				fontStretch="120%"
				fontWeight="800"
				x="338"
				y="310"
			>
				TITAN
				<tspan fill={TITAN_BLUE}>+</tspan>
			</text>
			<text
				fill={TITAN_BLUE}
				fontFamily={FONT}
				fontSize="30"
				fontWeight="700"
				letterSpacing="8"
				x="342"
				y="366"
			>
				ACCESS PASS
			</text>
			<text
				fill="#FFFFFF"
				fontFamily={FONT}
				fontSize="26"
				fontWeight="600"
				letterSpacing="3"
				opacity="0.6"
				x="342"
				y="520"
			>
				ADMIT ONE PLAYER
			</text>
			<text
				fill={INK}
				fontFamily={FONT}
				fontSize="190"
				fontStretch="112%"
				fontWeight="800"
				textAnchor="middle"
				x={(STUB_X + CARD_W) / 2}
				y="352"
			>
				31
			</text>
			<text
				fill={INK}
				fontFamily={FONT}
				fontSize="40"
				fontWeight="800"
				letterSpacing="10"
				textAnchor="middle"
				x={(STUB_X + CARD_W) / 2 + 5}
				y="418"
			>
				DAYS
			</text>
			{live ? <LiveLayers drift="stub" glint id={id} shape={ticket} /> : null}
			<Bevel id={id} shape={ticket} />
		</>
	);
}

/** The back every card shares: the mark on Titan blue stock. */
function BackFace({ id }: { id: string }) {
	const card = <rect height={CARD_H} rx={RADIUS} width={CARD_W} />;
	return (
		<>
			<defs>
				<linearGradient id={`${id}-face`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor="#22384C" />
					<stop offset="0.55" stopColor={INK} />
					<stop offset="1" stopColor="#05080C" />
				</linearGradient>
				<clipPath id={`${id}-clip`}>{card}</clipPath>
			</defs>
			<rect
				fill={`url(#${id}-face)`}
				height={CARD_H}
				rx={RADIUS}
				width={CARD_W}
			/>
			<g clipPath={`url(#${id}-clip)`}>
				<g fill="none" opacity="0.16" stroke={TITAN_BLUE} strokeWidth="1.6">
					{ROSETTE.map((d) => (
						<path d={d} key={d} transform="translate(-270 15)" />
					))}
				</g>
			</g>
			<Mark color={TITAN_BLUE} cut="small" height={360} x={368} y={135} />
			<Bevel id={id} shape={card} />
		</>
	);
}

/**
 * One card face as a standalone SVG sized by its container. `label` names
 * it for screen readers; pass none where the element around it is labelled.
 */
export function BrandCardArt({
	spec,
	label,
	face = "front",
	className,
	live = false,
}: {
	spec: BrandCardSpec;
	label?: string;
	face?: "front" | "back";
	className?: string;
	/** Adds the sheen, glint and foil layers that brand-cards.css moves. */
	live?: boolean;
}) {
	const id = `bc${useId().replaceAll(":", "")}`;
	let body: ReactNode;
	if (face === "back") {
		body = <BackFace id={id} />;
	} else if (spec.kind === "plus") {
		body = <PlusFace id={id} live={live} />;
	} else {
		body = (
			<GiftFace
				id={id}
				live={live}
				material={spec.material}
				value={spec.value}
			/>
		);
	}
	return (
		<svg
			aria-hidden={label ? undefined : true}
			aria-label={label}
			className={className}
			role={label ? "img" : undefined}
			viewBox={`0 0 ${CARD_W} ${CARD_H}`}
			xmlns="http://www.w3.org/2000/svg"
		>
			{body}
		</svg>
	);
}
