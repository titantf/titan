"use client";

import { cn } from "@hype/ui/lib/utils";

import { useLook } from "@/hooks/use-look";
import { ACCENTS, type Accent, TEAM_ACCENTS } from "@/lib/accent";

import { useSetAccent } from "./use-set-look";

/**
 * Accent swatches. `teams` (the rail and the drawer): the four TF2 team
 * colours. `all` (Settings): all twelve accents, with their names. Picking
 * one recolours the brand colour (buttons, links, badges) at once and saves
 * it to the account when signed in.
 */
export function TeamPicker({
	className,
	nameOf,
	set = "teams",
}: {
	className?: string;
	/** The names to show, in place of ours. */
	nameOf?: (accent: Accent) => string;
	set?: "teams" | "all";
}) {
	const { look } = useLook();
	const { setAccent } = useSetAccent();
	const all = set === "all";
	const options = all ? ACCENTS : TEAM_ACCENTS;
	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box and legend layout into a menu row.
		<div
			aria-label="Accent colour"
			className={cn(
				all
					? "grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4"
					: "flex items-center gap-1.5",
				className
			)}
			role="group"
		>
			{options.map((option) => {
				const active = option.id === look.accent;
				const name = nameOf?.(option.id) ?? option.name;
				return (
					<button
						// With its words on it, those are the name.
						aria-label={all ? undefined : name}
						aria-pressed={active}
						className={cn(
							"group/accent flex items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
							all
								? "h-11 gap-2.5 pr-4 pl-2 text-left font-semibold text-muted-foreground text-sm hover:bg-muted aria-pressed:bg-muted aria-pressed:text-foreground"
								: "size-7 justify-center"
						)}
						key={option.id}
						onClick={() => setAccent(option.id)}
						title={option.team ? `${name} (${option.team})` : name}
						type="button"
					>
						<span
							aria-hidden="true"
							className={cn(
								"block shrink-0 rounded-full transition-transform group-hover/accent:scale-110",
								all ? "size-7" : "size-5",
								active &&
									"ring-2 ring-foreground ring-offset-2 ring-offset-background",
								all && active && "ring-offset-muted",
								option.swatch
							)}
						/>
						{all ? (
							<span className="flex min-w-0 flex-wrap items-baseline gap-x-2 leading-tight">
								<span className="min-w-0 truncate">{name}</span>
								{option.team ? (
									<span className="font-bold text-[10px] text-muted-foreground tracking-wider">
										{option.team}
									</span>
								) : null}
							</span>
						) : null}
					</button>
				);
			})}
		</div>
	);
}
