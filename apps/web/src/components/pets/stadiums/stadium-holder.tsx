import type { FamilyPet } from "@hype/contracts/pets/breeding-api";
import { petPicture } from "@hype/contracts/pets/picture";
import type { StadiumHolder } from "@hype/contracts/pets/stadiums-api";
import Link from "next/link";

import { GuildTag } from "@/components/guilds/guild-tag";
import { PlayerCell } from "@/components/stats/player-cell";

import { PetPortrait } from "../pet-portrait";

/** The guild or the player that holds it, as a link. */
export function HolderName({
	guildName,
	holder,
}: {
	/** Its name then, for a guild that is gone. */
	guildName?: string;
	holder: StadiumHolder;
}) {
	const { guild, player } = holder;
	if (guild) {
		return (
			<span className="flex min-w-0 items-center gap-2">
				<GuildTag guild={guild} link />
				<Link
					className="min-w-0 truncate font-medium hover:underline"
					href={`/guilds/${encodeURIComponent(guild.tag)}`}
					prefetch={false}
				>
					{guild.name}
				</Link>
			</span>
		);
	}
	return player ? (
		<PlayerCell player={player} />
	) : (
		<span className="text-muted-foreground">
			{guildName || "A player who left"}
		</span>
	);
}

/** A pet's picture in its own colour and size. */
export function StadiumPetPicture({
	className,
	pet,
}: {
	className?: string;
	pet: FamilyPet;
}) {
	return (
		<PetPortrait
			className={className}
			item={{ image: petPicture({ name: pet.speciesName }), name: "" }}
			pet={pet}
		/>
	);
}
