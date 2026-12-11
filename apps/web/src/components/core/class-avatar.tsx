import { AvatarFallback } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { classAvatar } from "@/lib/class-avatar";

function look(seed: string | null | undefined): {
	href: string;
	style: CSSProperties;
} {
	const { tfClass, tones } = classAvatar(seed);
	return {
		href: `/avatars/class/${tfClass}.svg#s`,
		style: {
			"--lit": tones.lit,
			background: `radial-gradient(72% 72% at 50% 36%, ${tones.glow}, ${tones.base} 55%, ${tones.edge})`,
			color: tones.ink,
		} as CSSProperties,
	};
}

/**
 * A TF2 class silhouette that fills its box: the placeholder for a player
 * with no picture. Give it the player's name as the seed.
 */
export function ClassSilhouette({
	seed,
	className,
}: {
	seed: string | null | undefined;
	className?: string;
}) {
	const { href, style } = look(seed);
	return (
		<span
			aria-hidden="true"
			className={cn("block overflow-hidden rounded-full", className)}
			style={style}
		>
			<svg aria-hidden="true" className="block size-full" focusable="false">
				<use href={href} />
			</svg>
		</span>
	);
}

/** The same silhouette as the fallback of an `Avatar`. */
export function ClassAvatarFallback({
	seed,
	className,
}: {
	seed: string | null | undefined;
	className?: string;
}) {
	const { href, style } = look(seed);
	return (
		<AvatarFallback className={cn("overflow-hidden", className)} style={style}>
			<svg aria-hidden="true" className="block size-full" focusable="false">
				<use href={href} />
			</svg>
		</AvatarFallback>
	);
}
