"use client";

import {
	CLIMB_TEAMS,
	type ClimbClass,
	type ClimbLook,
} from "@hype/contracts/climb";
import { cn } from "@hype/ui/lib/utils";

import { ClassIcon } from "@/components/servers/player-faces";
import { CLASSES, classTitle } from "@/components/tf2/classes";
import { CLIMB_TEAM_COLOR } from "./team-colors";

const RING =
	"focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-white/60";

/**
 * Who the player climbs as: RED or BLU, and one of the nine classes with
 * TF2's own class emblems (Scout to Spy, in TF2's order). The climber
 * behind the panel changes as soon as one is picked.
 */
export function LookPicker({
	look,
	onPick,
}: {
	look: ClimbLook;
	onPick: (change: Partial<ClimbLook>) => void;
}) {
	return (
		<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:block sm:space-y-2">
			<p className="text-sm text-white/80">
				Climb as{" "}
				<span className="font-semibold text-white">
					{classTitle(look.cls)}, {look.team.toUpperCase()}
				</span>
			</p>
			{/* On a phone: the teams beside the line above, then all nine classes
			    in one row. */}
			<div className="contents flex-wrap items-center gap-1.5 sm:flex">
				<fieldset aria-label="Team" className="flex gap-1.5">
					{CLIMB_TEAMS.map((t) => (
						<button
							aria-pressed={look.team === t}
							className={cn(
								"h-11 min-w-11 rounded-xl px-3 font-display font-extrabold text-xs uppercase tracking-wider transition-opacity",
								RING,
								look.team === t
									? "opacity-100 ring-2 ring-white"
									: "opacity-55 hover:opacity-80"
							)}
							key={t}
							onClick={() => onPick({ team: t })}
							style={{ backgroundColor: CLIMB_TEAM_COLOR[t] }}
							type="button"
						>
							{t}
						</button>
					))}
				</fieldset>
				<fieldset
					aria-label="Class"
					className="col-span-2 grid min-w-0 grid-cols-9 gap-1 sm:ml-2 sm:flex sm:flex-wrap sm:gap-1.5"
				>
					{CLASSES.map((entry) => (
						<ClassButton
							cls={entry.id}
							key={entry.id}
							name={entry.name}
							on={entry.id === look.cls}
							onPick={(cls) => onPick({ cls })}
							team={look.team}
						/>
					))}
				</fieldset>
			</div>
		</div>
	);
}

function ClassButton({
	cls,
	name,
	on,
	onPick,
	team,
}: {
	cls: ClimbClass;
	name: string;
	on: boolean;
	onPick: (cls: ClimbClass) => void;
	team: ClimbLook["team"];
}) {
	return (
		<button
			aria-label={name}
			aria-pressed={on}
			className={cn(
				"grid h-11 place-items-center rounded-lg transition-[opacity,background-color] sm:w-11 sm:rounded-xl",
				RING,
				on
					? "text-white ring-2 ring-white"
					: "bg-black/35 text-white/70 hover:bg-black/50 hover:text-white"
			)}
			onClick={() => onPick(cls)}
			style={on ? { backgroundColor: CLIMB_TEAM_COLOR[team] } : undefined}
			title={name}
			type="button"
		>
			<ClassIcon className="size-6 sm:size-7" tfClass={cls} />
		</button>
	);
}
