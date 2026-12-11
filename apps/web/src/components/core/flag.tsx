import { cn } from "@hype/ui/lib/utils";

import { flagFile } from "@/lib/flags";

/**
 * A country flag as a small picture (public/flags, 3:2, 18 × 12 px unless
 * `className` sizes it). Flag emoji are not used: Windows has no glyphs for
 * them and shows the two letters instead.
 *
 * Decorative by default (the country's name stands next to it); pass `label`
 * where the flag stands alone. A code without a picture draws an empty box of
 * the same size, so rows stay aligned.
 */
export function Flag({
	className,
	code,
	label,
}: {
	className?: string;
	code: string | null | undefined;
	label?: string;
}) {
	const file = flagFile(code);
	const box = cn(
		"ring-foreground/10 inline-block h-3 w-[18px] shrink-0 rounded-[2px] align-[-1px] ring-1",
		className
	);
	if (!file) {
		return (
			<span
				aria-hidden="true"
				className={cn(box, "bg-muted")}
				data-flag="none"
			/>
		);
	}
	return (
		// biome-ignore lint/performance/noImgElement: a 1 to 5 kB static SVG; the image optimizer would add nothing
		<img
			alt={label ?? ""}
			aria-hidden={label ? undefined : true}
			className={cn(box, "object-cover")}
			data-flag={file}
			decoding="async"
			height={12}
			loading="lazy"
			src={`/flags/${file}.svg`}
			width={18}
		/>
	);
}
