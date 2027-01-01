import { Label } from "@hype/ui/components/label";
import { OptionSelect } from "@hype/ui/components/option-select";

const EVERYONE = "everyone";
const GUILD = "guild";

/** Who something is for: everyone, or the members of the player's guild. */
export function AudienceField({
	guildOnly,
	id,
	label,
	note,
	onChange,
	tag,
}: {
	guildOnly: boolean;
	id: string;
	label: string;
	/** What "My guild" means here, shown while it is chosen. */
	note: string;
	onChange: (guildOnly: boolean) => void;
	/** Unknown for a kept draft of a player who left their guild. */
	tag?: string;
}) {
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<OptionSelect
				id={id}
				onValueChange={(next) => onChange(next === GUILD)}
				options={[
					{ label: "Everyone", value: EVERYONE },
					{ label: tag ? `My guild, [${tag}]` : "My guild", value: GUILD },
				]}
				value={guildOnly ? GUILD : EVERYONE}
			/>
			{guildOnly ? (
				<p className="text-muted-foreground text-xs">{note}</p>
			) : null}
		</div>
	);
}
