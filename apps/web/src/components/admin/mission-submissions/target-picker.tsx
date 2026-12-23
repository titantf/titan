"use client";

// Where a mission plays: every server, a template or single servers, as tick
// boxes in groups. Each place says which mission pool it goes into.
import {
	type MissionTargetRow,
	missionTargetKey,
} from "@hype/contracts/staff-mission-pools";
import { Checkbox } from "@hype/ui/components/checkbox";
import { useId } from "react";

import { poolNote, targetGroups } from "./submission-text";

export function TargetPicker({
	onChange,
	picked,
	rows,
}: {
	onChange: (picked: ReadonlySet<string>) => void;
	/** Keys of `missionTargetKey`. */
	picked: ReadonlySet<string>;
	rows: readonly MissionTargetRow[];
}) {
	const base = useId();
	const toggle = (key: string, on: boolean) => {
		const next = new Set(picked);
		if (on) {
			next.add(key);
		} else {
			next.delete(key);
		}
		onChange(next);
	};
	return (
		<div className="grid max-h-[40dvh] gap-4 overflow-y-auto rounded-lg bg-muted/50 p-3">
			{targetGroups(rows).map((group) => (
				<fieldset className="grid gap-1" key={group.label}>
					<legend className="mb-1 text-muted-foreground text-xs">
						{group.label}
					</legend>
					{group.rows.map((row) => {
						const key = missionTargetKey(row.target);
						const id = `${base}-${key}`;
						return (
							<div className="flex items-start gap-3 py-1.5" key={key}>
								<Checkbox
									checked={picked.has(key)}
									className="mt-0.5"
									id={id}
									onCheckedChange={(on) => toggle(key, on)}
								/>
								<label className="grid min-w-0 flex-1 text-sm" htmlFor={id}>
									<span className="wrap-anywhere">{row.name}</span>
									<span className="wrap-anywhere text-muted-foreground text-xs">
										{poolNote(row)}
									</span>
								</label>
							</div>
						);
					})}
				</fieldset>
			))}
		</div>
	);
}
