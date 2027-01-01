"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ComponentProps } from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

import type { GiveawayDetail, GiveawayRow } from "./types";

type Joinable = Pick<
	GiveawayRow,
	| "canEnterAt"
	| "entered"
	| "entryCount"
	| "id"
	| "isHost"
	| "maxEntries"
	| "title"
> &
	Pick<GiveawayDetail, "readOnly">;

/** Why the viewer cannot join this giveaway, or null when they can. */
export function joinClosed(g: Omit<Joinable, "id" | "title">): string | null {
	if (g.isHost) {
		return "Your giveaway";
	}
	if (g.entered) {
		return "Entered";
	}
	if (g.readOnly) {
		return "Members only";
	}
	if (g.maxEntries > 0 && g.entryCount >= g.maxEntries) {
		return "Full";
	}
	// In the guild for less than 24 hours; the giveaway's page says until when.
	return g.canEnterAt ? "New member" : null;
}

/** Joins an active giveaway, on the list and on its own page (#2030). */
export function JoinGiveawayButton({
	giveaway,
	...look
}: Pick<ComponentProps<typeof Button>, "className" | "size"> & {
	giveaway: Joinable;
}) {
	const me = useMe();
	const queryClient = useQueryClient();
	const join = useMutation({
		mutationFn: () =>
			api.post<{ drawn: boolean; won: boolean; entryCount: number }>(
				`/api/casino/giveaways/${giveaway.id}/join`
			),
		onError: (error) => toast.error(error.message),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: GIVEAWAYS_KEY });
		},
		onSuccess: (res) =>
			toast.success(
				res.won ? "You won this giveaway!" : "You have entered this giveaway."
			),
	});
	if (!(me.data || me.isPending)) {
		return (
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(`/arcade/giveaways/${giveaway.id}`)} />}
				{...look}
			>
				Sign in to join
			</Button>
		);
	}
	const closed = joinClosed({
		...giveaway,
		// In already, while the list still loads again.
		entered: giveaway.entered || join.isSuccess,
	});
	return (
		<Button
			aria-label={closed ? undefined : `Join ${giveaway.title}`}
			busy={join.isPending}
			disabled={!me.data || closed !== null}
			onClick={() => join.mutate()}
			{...look}
		>
			{closed ?? "Join"}
		</Button>
	);
}
