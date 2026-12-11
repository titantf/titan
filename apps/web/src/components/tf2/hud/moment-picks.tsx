"use client";

// The moment of the match the game screen shows: the class you play (it
// decides the meters TF2 shows), the game mode, and the health, ammo and
// Über states that light the HUD's state colours.

import type { TfClass } from "@hype/tf-stage";
import { TF_CLASSES } from "@hype/tf-stage";
import { NativeSelect } from "@hype/ui/components/native-select";
import type { PreviewState } from "@/lib/tf2/hud/moment";
import { STATE_PICKS } from "@/lib/tf2/hud/moment";

import { Choice } from "../choice";

type Pickable = keyof typeof STATE_PICKS;

const ROWS: readonly Pickable[] = ["objective", "health", "ammo", "uber"];

const ROW_NAMES: Readonly<Record<Pickable, string>> = {
	ammo: "Ammo",
	health: "Health",
	objective: "Game mode",
	uber: "ÜberCharge",
};

function className(cls: TfClass): string {
	return cls.charAt(0).toUpperCase() + cls.slice(1);
}

export function MomentPicks({
	onChange,
	value,
}: {
	onChange: (next: PreviewState) => void;
	value: PreviewState;
}) {
	return (
		<div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-1.5 text-sm">
			<NativeSelect
				aria-label="Class you play"
				className="h-8 w-32"
				onChange={(event) =>
					onChange({ ...value, cls: event.target.value as TfClass })
				}
				value={value.cls}
			>
				{TF_CLASSES.map((cls) => (
					<option key={cls} value={cls}>
						{className(cls)}
					</option>
				))}
			</NativeSelect>
			{ROWS.map((row) => (
				<fieldset aria-label={ROW_NAMES[row]} className="flex gap-1" key={row}>
					{STATE_PICKS[row].map((pick) => (
						<Choice
							className="h-8 px-2.5 font-medium"
							key={pick.id}
							on={value[row] === pick.id}
							onClick={() => onChange({ ...value, [row]: pick.id })}
						>
							{pick.name}
						</Choice>
					))}
				</fieldset>
			))}
		</div>
	);
}
