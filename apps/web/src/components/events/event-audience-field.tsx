import type { MyGuilds } from "@hype/contracts/guilds";
import { guildCan } from "@hype/contracts/guilds-limits";
import { OptionSelect } from "@hype/ui/components/option-select";

import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";

import { FieldBox } from "./event-form-fields";

const EVERYONE = "everyone";
const GUILD = "guild";

/** The viewer's guild when they may plan its events (#6338), else null. */
export function planningGuild(mine: MyGuilds | undefined) {
	const membership = mine?.membership;
	return membership && guildCan(membership.rank, "events")
		? membership.guild
		: null;
}

/**
 * Who an event is for: everyone, or the members of the maker's guild (#6338).
 * Only officers and the Guildmaster can choose. It is chosen once: the edit
 * form of a guild's event only says so.
 */
export function EventAudienceField({
	editing,
	guild,
	guildOnly,
	onChange,
}: {
	editing: boolean;
	/** The guild the viewer plans events for, null without one. */
	guild: { tag: string } | null;
	guildOnly: boolean;
	onChange: (guildOnly: boolean) => void;
}) {
	if (editing) {
		return guildOnly ? (
			<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs md:col-span-2">
				<GuildOnlyMark /> Only the members of your guild see this event.
			</p>
		) : null;
	}
	// A kept draft for a guild the player no longer plans for can still change.
	return guild || guildOnly ? (
		<FieldBox
			htmlFor="audience"
			label="Who can see it"
			note={
				guildOnly
					? "Only members see it and can answer. It is shown at once and costs nothing. You can't change this later."
					: undefined
			}
			wide
		>
			<OptionSelect
				id="audience"
				onValueChange={(next) => onChange(next === GUILD)}
				options={[
					{ label: "Everyone", value: EVERYONE },
					{
						label: guild ? `My guild, [${guild.tag}]` : "My guild",
						value: GUILD,
					},
				]}
				value={guildOnly ? GUILD : EVERYONE}
			/>
		</FieldBox>
	) : null;
}
