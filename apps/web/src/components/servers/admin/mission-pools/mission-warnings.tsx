import type {
	MissionWarning,
	MissionWarningKind,
} from "@hype/contracts/staff-mission-pools";
import { cn } from "@hype/ui/lib/utils";

const KIND_LABELS: Record<MissionWarningKind, string> = {
	empty: "Nothing on for a map",
	file: "Mission file missing",
	gone: "No longer on the list",
	map: "Map not played",
	nav: "No nav file",
	rafmod: "Needs rafmod",
};

/** What will not play as meant, each with its kind. Scrolls when it is long. */
export function MissionWarnings({
	className,
	warnings,
}: {
	className?: string;
	warnings: readonly MissionWarning[];
}) {
	return (
		<ul
			className={cn(
				"max-h-[min(18rem,26dvh)] space-y-2 overflow-y-auto overscroll-contain rounded-lg bg-warning/10 px-3 py-2 text-left text-sm",
				className
			)}
		>
			{warnings.map(({ kind, map, text }) => (
				<li key={`${kind} ${map} ${text}`}>
					<span className="block font-medium">{KIND_LABELS[kind]}</span>
					<span className="block break-words text-muted-foreground">
						{text}.
					</span>
				</li>
			))}
		</ul>
	);
}
