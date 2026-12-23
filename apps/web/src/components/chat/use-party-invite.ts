"use client";

import type {
	LfgPartiesResponse,
	LfgParty,
	PartyInviteResponse,
} from "@hype/contracts/chat";
import { useMutation, useQuery } from "@tanstack/react-query";

import { useMe } from "@/hooks/use-me";
import { api, errorMessage } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/** The newest of `parties` that `steamId` leads (a search finds others too). */
export const partyLedBy = (
	parties: readonly LfgParty[],
	steamId: string
): LfgParty | null =>
	parties.find((party) => party.leader.steamId === steamId) ?? null;

/** The open party a player leads, or null. Asks nothing without a SteamID. */
export function usePartyOf(steamId: string | null | undefined) {
	return useQuery({
		enabled: Boolean(steamId),
		queryFn: async () => {
			const id = steamId ?? "";
			const page = await api.get<LfgPartiesResponse>("/api/chat/lfg", {
				limit: 10,
				q: id,
			});
			return partyLedBy(page.items, id);
		},
		queryKey: ["lfg", "led-by", steamId],
		retry: false,
		staleTime: 60_000,
	});
}

/** The viewer's own open party, for the places that offer an invite. */
export function useMyParty(): LfgParty | null {
	const { data: me } = useMe();
	return usePartyOf(me?.profile?.steamId).data ?? null;
}

/** Invite one player to the viewer's open party. */
export function useSendPartyInvite(onDone?: () => void) {
	return useMutation({
		mutationFn: ({ steamId }: { name?: string; steamId: string }) =>
			api.post<PartyInviteResponse>("/api/chat/lfg/invites", { steamId }),
		onError: (error) =>
			toast.error(errorMessage(error, "The invite was not sent. Try again.")),
		onSuccess: ({ status, title }, { name }) => {
			const who = name ?? "This player";
			toast.success(
				status === "already"
					? `${who} already has an invite to "${title}".`
					: `Invite to "${title}" sent${name ? ` to ${name}` : ""}.`
			);
			onDone?.();
		},
	});
}
