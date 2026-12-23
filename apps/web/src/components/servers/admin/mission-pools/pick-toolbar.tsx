"use client";

import type { MissionPoolEntry } from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { OptionSelect } from "@hype/ui/components/option-select";
import { useId } from "react";

import { countLabel } from "@/lib/format";

import { WEIGHT_OPTIONS } from "./mission-words";

/** Pick every mission that is shown, and change the picked ones at once. */
export function PickToolbar({
	onChange,
	onPickAll,
	onRemove,
	picked,
	shown,
}: {
	onChange: (patch: Partial<Pick<MissionPoolEntry, "on" | "weight">>) => void;
	onPickAll: (on: boolean) => void;
	onRemove: () => void;
	/** Picked missions among the shown ones. */
	picked: number;
	shown: number;
}) {
	const id = useId();
	return (
		<div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-tint px-3 py-1.5">
			<div className="flex items-center gap-3">
				<Checkbox
					checked={shown > 0 && picked === shown}
					disabled={shown === 0}
					id={id}
					onCheckedChange={onPickAll}
				/>
				<label
					className="cursor-pointer py-1.5 text-sm tabular-nums"
					htmlFor={id}
				>
					{picked > 0
						? `${countLabel(picked, "mission")} picked`
						: `Pick all ${countLabel(shown, "mission")} shown`}
				</label>
			</div>
			{picked > 0 ? (
				<div className="flex flex-wrap items-center gap-2 sm:ml-auto">
					<Button
						onClick={() => onChange({ on: true })}
						size="sm"
						variant="outline"
					>
						Turn on
					</Button>
					<Button
						onClick={() => onChange({ on: false })}
						size="sm"
						variant="outline"
					>
						Turn off
					</Button>
					<div className="w-32">
						<OptionSelect
							aria-label="How often the picked missions come up"
							onValueChange={(value) => onChange({ weight: Number(value) })}
							options={WEIGHT_OPTIONS}
							placeholder="How often"
							value=""
						/>
					</div>
					<Button onClick={onRemove} size="sm" variant="outline">
						Remove
					</Button>
				</div>
			) : null}
		</div>
	);
}
