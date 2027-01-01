"use client";

import { AudienceField } from "@/components/guilds/audience-field";
import { GuildOnlyMark } from "@/components/guilds/guild-only-mark";
import { useMyGuild } from "@/hooks/use-my-guild";

/**
 * Who a trade post is for (#6340): everyone, or the poster's guild. Not drawn
 * for a player without a guild. The edit of a guild's post only says so: it is
 * opened to everyone from its own page.
 */
export function PostAudience({
	editing,
	guildOnly,
	id,
	onChange,
}: {
	editing: boolean;
	guildOnly: boolean;
	id: string;
	onChange: (guildOnly: boolean) => void;
}) {
	const guild = useMyGuild(!editing).data?.membership?.guild;
	if (editing) {
		return guildOnly ? (
			<p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
				<GuildOnlyMark /> Only the members of your guild see this post. You can
				open it to everyone on its page.
			</p>
		) : null;
	}
	// A kept draft for a guild the player has left can still change.
	return guild || guildOnly ? (
		<AudienceField
			guildOnly={guildOnly}
			id={id}
			label="Who can see it"
			note="Only members see it and can make an offer. You can open it to everyone later. If you leave the guild, the post closes."
			onChange={onChange}
			tag={guild?.tag}
		/>
	) : null;
}
