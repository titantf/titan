import { cn } from "@hype/ui/lib/utils";

const PER_ROW = 25;
const STEP = 9;
const ROW = 14;
const BODY = "M0.6 12C0.6 8.5 2 6.6 4 6.6C6 6.6 7.4 8.5 7.4 12Z";

/** One member as a glyph, 8 by 12; coloured by the text colour. */
export function Figure({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("h-9 w-6 shrink-0", className)}
			fill="currentColor"
			focusable="false"
			viewBox="0 0 8 12"
		>
			<circle cx="4" cy="3" r="2.5" />
			<path d={BODY} />
		</svg>
	);
}

/**
 * The fair-score rule as a drawing: one small figure per member, the ones
 * whose points count lit in the guild colour. Fifty members, fifteen lit.
 */
export function CountedFigures({
	className,
	counted,
	showText = true,
	total,
}: {
	className?: string;
	counted: number;
	showText?: boolean;
	total: number;
}) {
	const columns = Math.min(total, PER_ROW);
	const rows = Math.ceil(total / PER_ROW);
	return (
		<span className={cn("inline-flex items-center gap-2", className)}>
			<svg
				aria-hidden="true"
				className="shrink-0"
				focusable="false"
				height={rows * ROW - 2}
				viewBox={`0 0 ${columns * STEP - 1} ${rows * ROW - 2}`}
				width={columns * STEP - 1}
			>
				{Array.from({ length: total }, (_, i) => (
					<g
						className={i < counted ? "text-(--guild)" : "text-foreground/25"}
						fill="currentColor"
						// biome-ignore lint/suspicious/noArrayIndexKey: identical figures in a fixed row.
						key={i}
						transform={`translate(${(i % PER_ROW) * STEP} ${Math.floor(i / PER_ROW) * ROW})`}
					>
						<circle cx="4" cy="3" r="2.5" />
						<path d={BODY} />
					</g>
				))}
			</svg>
			{showText ? (
				<span className="whitespace-nowrap tabular-nums">
					<span className="text-foreground font-semibold">{counted}</span> of{" "}
					{total} count
				</span>
			) : (
				<span className="sr-only">
					{counted} of {total} members count
				</span>
			)}
		</span>
	);
}
