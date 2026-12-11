"use client";

import { Label } from "@hype/ui/components/label";
import type { ReactNode } from "react";
import { useId } from "react";

/**
 * Small label above one control. `children` receives the id that links the
 * two (axe `label`): the given `id`, or a generated one.
 */
export function LabeledField({
	children,
	id,
	label,
}: {
	children: (id: string) => ReactNode;
	id?: string;
	label: ReactNode;
}) {
	const generated = useId();
	const fieldId = id ?? generated;
	return (
		<div className="space-y-1">
			<Label className="text-xs" htmlFor={fieldId}>
				{label}
			</Label>
			{children(fieldId)}
		</div>
	);
}
