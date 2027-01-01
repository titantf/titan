"use client";

import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import { useId } from "react";

/** Whether others may react to a thread and its replies (#6345). */
export function ReactionsSwitch({
	checked,
	disabled,
	onChange,
}: {
	checked: boolean;
	disabled?: boolean;
	onChange: (next: boolean) => void;
}) {
	const id = useId();
	return (
		<Label
			className="flex min-h-11 w-fit cursor-pointer items-center gap-3 font-normal md:min-h-9"
			htmlFor={id}
		>
			<Switch
				checked={checked}
				disabled={disabled}
				id={id}
				onCheckedChange={onChange}
			/>
			Allow reactions
		</Label>
	);
}
