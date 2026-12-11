"use client";

import { cn } from "@hype/ui/lib/utils";

import { useLook } from "@/hooks/use-look";
import { ACCENTS, TEAM_ACCENTS } from "@/lib/accent";

import { useSetAccent } from "./look-sync";

/**
 * Accent swatches. `teams` (the rail and the drawer): the four TF2 team
 * colours. `all` (Settings): all twelve accents, with their names. Picking
 * one recolours the brand colour (buttons, links, badges) at once and saves
 * it to the account when signed in.
 */
export function TeamPicker({
	className,
	set = "teams",
}: {
	className?: string;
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
				return (
					<button
						aria-label={option.name}
						aria-pressed={active}
						className={cn(
							"group/accent focus-visible:ring-ring focus-visible:ring-offset-background flex items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
							all
								? "text-muted-foreground hover:bg-muted aria-pressed:bg-muted aria-pressed:text-foreground h-11 gap-2.5 pr-4 pl-2 text-left text-sm font-semibold"
								: "size-7 justify-center"
						)}
						key={option.id}
						onClick={() => setAccent(option.id)}
						title={
							option.team ? `${option.name} (${option.team})` : option.name
						}
						type="button"
					>
						<span
							aria-hidden="true"
							className={cn(
								"block shrink-0 rounded-full transition-transform group-hover/accent:scale-110",
								all ? "size-7" : "size-5",
								active &&
									"ring-foreground ring-offset-background ring-2 ring-offset-2",
								all && active && "ring-offset-muted",
								option.swatch
							)}
						/>
						{all ? (
							<span className="min-w-0 truncate">
								{option.name}
								{option.team ? (
									<span className="text-muted-foreground ml-1.5 text-[10px] font-bold tracking-wider">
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
