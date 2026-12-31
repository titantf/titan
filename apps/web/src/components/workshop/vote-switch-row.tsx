import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";

/** A setting of a vote that is on or off, with what it does under its name. */
export function SwitchRow({
	id,
	label,
	description,
	checked,
	onChange,
}: {
	id: string;
	label: string;
	description?: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<div className="flex items-start justify-between gap-4 rounded-lg bg-tint p-3">
			<div className="space-y-0.5">
				<Label htmlFor={id}>{label}</Label>
				{description ? (
					<p className="text-muted-foreground text-xs">{description}</p>
				) : null}
			</div>
			<Switch checked={checked} id={id} onCheckedChange={onChange} />
		</div>
	);
}
