"use client";

// The picked panel's place and size as TF2's .res files spell them: xpos
// and ypos ("12", "c-100", "r50"), wide and tall (also "f0", "p0.5"). A
// typed value the file cannot hold says why next to the field.

import { Input } from "@hype/ui/components/input";
import { useId, useState } from "react";

import type { BoardPanel } from "@/lib/tf2/hud/frames";
import type { PlacementKey } from "@/lib/tf2/hud/geometry";
import { parsePlacement, placementText } from "@/lib/tf2/hud/geometry";
import { setPlacement } from "@/lib/tf2/hud/layout";

import { useDraft } from "./fields";
import type { Edit } from "./use-builder-state";

const KEYS: readonly { key: PlacementKey; name: string }[] = [
	{ key: "xpos", name: "X" },
	{ key: "ypos", name: "Y" },
	{ key: "wide", name: "Wide" },
	{ key: "tall", name: "Tall" },
];

function PlacementInput({
	label,
	onCommit,
	value,
}: {
	label: string;
	onCommit: (text: string) => string | undefined;
	value: string;
}) {
	const id = useId();
	const [problem, setProblem] = useState<string>();
	const draft = useDraft(value, (text) => {
		const why = onCommit(text.trim());
		setProblem(why);
		return !why;
	});
	return (
		<div className="min-w-0 space-y-1">
			<label className="text-muted-foreground block text-xs" htmlFor={id}>
				{label}
			</label>
			<Input
				aria-describedby={problem ? `${id}-why` : undefined}
				className="h-8 font-mono text-xs"
				id={id}
				spellCheck={false}
				{...draft}
			/>
			{problem && draft["aria-invalid"] ? (
				<p className="text-destructive text-xs" id={`${id}-why`}>
					{problem}
				</p>
			) : null}
		</div>
	);
}

export function PlacementFields({
	edit,
	panel,
}: {
	edit: (change: Edit) => void;
	panel: BoardPanel;
}) {
	const text = placementText(panel.defaults, panel.style?.placement);
	return (
		<div className="grid grid-cols-4 gap-1.5">
			{KEYS.map(({ key, name }) => (
				<PlacementInput
					key={key}
					label={name}
					onCommit={(typed) => {
						const change = parsePlacement(key, typed, panel.frame.parent);
						if (typeof change === "string") {
							return change;
						}
						edit((layout) => setPlacement(layout, panel.target, change));
					}}
					value={text[key]}
				/>
			))}
		</div>
	);
}
