"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PlusIcon, XIcon } from "lucide-react";

import { MAX_EVENT_BOOSTS } from "./event-form-values";
import type { EventFormValues } from "./types";

type Boost = EventFormValues["boosts"][number];

/** A new bonus row: the legacy star icon, no background, empty text. */
const NEW_BOOST: Boost = { icon: "fas fa-star", iconBg: "", text: "" };

/** The event's bonus lines ("2X Experience Points"): edit, remove, add up to the limit. */
export function EventBoostsEditor({
	value,
	onChange,
}: {
	value: Boost[];
	onChange: (boosts: Boost[]) => void;
}) {
	return (
		<div className="space-y-2 md:col-span-2">
			{value.map((b, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: rows have no stable id
				<div className="flex gap-2" key={i}>
					<Input
						aria-label="Bonus"
						maxLength={64}
						onChange={(e) =>
							onChange(
								value.map((x, j) =>
									j === i ? { ...x, text: e.target.value } : x
								)
							)
						}
						placeholder="2X Experience Points"
						value={b.text}
					/>
					<Button
						aria-label="Remove bonus"
						onClick={() => onChange(value.filter((_, j) => j !== i))}
						size="icon"
						type="button"
						variant="ghost"
					>
						<XIcon />
					</Button>
				</div>
			))}
			<Button
				disabled={value.length >= MAX_EVENT_BOOSTS}
				onClick={() => onChange([...value, { ...NEW_BOOST }])}
				size="sm"
				type="button"
				variant="outline"
			>
				<PlusIcon /> Add bonus
			</Button>
		</div>
	);
}
