"use client";

import { Badge } from "@hype/ui/components/badge";
import { PlainInput } from "@hype/ui/components/plain-input";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { isTagEnd } from "@/lib/keys";

import { withTag } from "./event-form-values";

/**
 * The event's tags as removable chips plus a text box: Enter, a comma or
 * leaving the box adds the typed tag (rules in `withTag`).
 */
export function EventTagsInput({
	id,
	value,
	onChange,
}: {
	id: string;
	value: string[];
	onChange: (tags: string[]) => void;
}) {
	const [draft, setDraft] = useState("");
	const addTag = () => {
		const next = withTag(value, draft);
		if (next !== value) {
			onChange(next);
		}
		setDraft("");
	};

	return (
		<div className="flex flex-wrap items-center gap-1 rounded-lg border px-2 py-1">
			{value.map((t) => (
				<Badge key={t} variant="secondary">
					{t}
					<button
						aria-label={`Remove ${t}`}
						onClick={() => onChange(value.filter((x) => x !== t))}
						type="button"
					>
						<XIcon aria-hidden="true" className="size-3" />
					</button>
				</Badge>
			))}
			<PlainInput
				className="min-w-24 flex-1 bg-transparent py-0.5 text-sm outline-none"
				id={id}
				maxLength={24}
				onBlur={addTag}
				onChange={(e) => setDraft(e.target.value)}
				onKeyDown={(e) => {
					if (isTagEnd(e)) {
						e.preventDefault();
						addTag();
					}
				}}
				value={draft}
			/>
		</div>
	);
}
