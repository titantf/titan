import {
	parseTitleGradient,
	titleGradientStyle,
} from "@hype/contracts/title-gradient-spec";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { specSolid } from "./paint-look";

/**
 * A paint's colour chip (#1357): the solid colour, or the gradient flowing
 * the way the painted title shows it (still under reduced motion and in a
 * list until hovered, by `.flair-anim`). Size and shape come from
 * `className`; a thin ring keeps a dark paint visible on the dark theme.
 * Decoration: the paint's name is always written beside it.
 */
export function PaintSwatch({
	spec,
	className,
}: {
	spec: string;
	className?: string;
}) {
	const gradient = parseTitleGradient(spec);
	const look = gradient ? titleGradientStyle(gradient) : null;
	return (
		<span
			aria-hidden
			className={cn(
				"inline-block size-4 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14),0_0_0_1px_rgb(0_0_0/0.18)]",
				gradient &&
					cn(
						"paint-swatch-flow flair-anim",
						gradient.mode === "pulse" && "paint-swatch-flow--pulse"
					),
				className
			)}
			style={
				look
					? (look.style as CSSProperties)
					: { backgroundColor: specSolid(spec) ?? "transparent" }
			}
		/>
	);
}

/**
 * Words in a paint, as a painted name tag or title shows them: the solid
 * colour, or the gradient clipped to the letters (titles.css, the same look
 * as a worn gradient title).
 */
export function PaintedText({
	spec,
	children,
	className,
}: {
	spec: string;
	children: ReactNode;
	className?: string;
}) {
	const gradient = parseTitleGradient(spec);
	if (!gradient) {
		return (
			<span
				className={className}
				style={{ color: specSolid(spec) ?? undefined }}
			>
				{children}
			</span>
		);
	}
	const look = titleGradientStyle(gradient);
	return (
		<span
			className={cn(
				"flair-name--spectrum flair-anim",
				look.className,
				className
			)}
			data-title-gradient={gradient.mode}
			style={look.style as CSSProperties}
		>
			{children}
		</span>
	);
}
