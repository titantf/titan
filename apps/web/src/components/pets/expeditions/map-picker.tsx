import {
	EXPEDITION_LEVEL_RULES,
	EXPEDITION_PLACES,
	type ExpeditionPlaceKey,
} from "@hype/contracts/pets/expeditions";
import { PET_MOOD_NAMES } from "@hype/contracts/pets/words";
import { cn } from "@hype/ui/lib/utils";

const LEVEL_LOOK = {
	easy: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
	hard: "bg-red-500/15 text-red-800 dark:text-red-300",
	medium: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
} as const;

/** The maps, each with how hard it is and which pets do well there. */
export function MapPicker({
	onPick,
	picked,
}: {
	onPick: (place: ExpeditionPlaceKey) => void;
	picked: ExpeditionPlaceKey;
}) {
	return (
		<fieldset className="space-y-2">
			<legend className="font-semibold">Map</legend>
			<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
				{EXPEDITION_PLACES.map(({ key, level, moods, name }) => (
					<label
						className={cn(
							"flex cursor-pointer flex-col gap-1.5 rounded-xl bg-tint p-3 text-sm ring-2 ring-transparent hover:bg-tint-strong has-focus-visible:ring-ring",
							picked === key && "ring-brand-text"
						)}
						key={key}
					>
						<input
							checked={picked === key}
							className="sr-only"
							name="expedition-map"
							onChange={() => onPick(key)}
							type="radio"
							value={key}
						/>
						<span className="font-semibold leading-tight">{name}</span>
						<span
							className={cn(
								"w-fit rounded-md px-1.5 py-0.5 font-medium text-xs",
								LEVEL_LOOK[level]
							)}
						>
							{EXPEDITION_LEVEL_RULES[level].name}
						</span>
						<span className="text-muted-foreground text-xs">
							Suits {moods.map((mood) => PET_MOOD_NAMES[mood]).join(" and ")}
						</span>
					</label>
				))}
			</div>
		</fieldset>
	);
}
