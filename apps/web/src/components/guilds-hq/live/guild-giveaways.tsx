"use client";

import { useQuery } from "@tanstack/react-query";

import { GiveawayTable } from "@/components/casino/giveaway-table";
import type { GiveawayRow } from "@/components/casino/types";
import { api } from "@/lib/api-client";
import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

interface Giveaways {
	items: GiveawayRow[];
}

/** Of the giveaways a player finds, the ones only their guild does (#6337). */
const guildOnlyOf = ({ items }: Giveaways): Giveaways => ({
	items: items.filter((giveaway) => giveaway.guild),
});

/**
 * The running guild-only giveaways on the page of the viewer's own guild. Not
 * drawn while there is none.
 */
export function GuildGiveaways({ initial }: { initial: Giveaways | null }) {
	const { data } = useQuery({
		initialData: initial ?? undefined,
		queryFn: async () =>
			guildOnlyOf(await api.get<Giveaways>("/api/casino/giveaways")),
		queryKey: [...GIVEAWAYS_KEY, "guild"],
		// Nothing to ask for again without an answer (a player under 18).
		refetchInterval: livePoll<Giveaways>((rows) => (rows ? 15_000 : false)),
		retry: false,
	});
	if (!data?.items.length) {
		return null;
	}
	return (
		<section
			aria-labelledby="guild-giveaways-title"
			className="rounded-2xl bg-card py-4 sm:py-5"
			id="giveaways"
		>
			<h2
				className="mb-3 px-4 font-display font-extrabold text-xl uppercase leading-none sm:px-5"
				id="guild-giveaways-title"
			>
				Giveaways
			</h2>
			<GiveawayTable rows={data.items} />
		</section>
	);
}
