"use client";

import { cn } from "@hype/ui/lib/utils";

import { TAP_TALL } from "@/lib/tap-area";

import type { Team } from "./lines";

const TEAMS: { dot: string; id: Team; label: string }[] = [
	{ dot: "bg-[#b8383b]", id: "red", label: "RED" },
	{ dot: "bg-[#5885a2]", id: "blu", label: "BLU" },
];

/** RED or BLU for a preview: the team colours of the name in chat. */
export function TeamToggle({
	className,
	onChange,
	team,
}: {
	className?: string;
	onChange: (team: Team) => void;
	team: Team;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: two toggle buttons, not a form field
		<div
			aria-label="Team shown in the preview"
			className={cn("flex gap-1", className)}
			role="group"
		>
			{TEAMS.map((option) => (
				<button
					aria-pressed={team === option.id}
					className={cn(
						"inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-medium text-muted-foreground text-xs hover:bg-muted aria-pressed:bg-muted aria-pressed:text-foreground",
						TAP_TALL
					)}
					key={option.id}
					onClick={() => onChange(option.id)}
					type="button"
				>
					<span aria-hidden className={cn("size-2 rounded-full", option.dot)} />
					{option.label}
				</button>
			))}
		</div>
	);
}
