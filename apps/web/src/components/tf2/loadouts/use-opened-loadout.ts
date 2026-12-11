"use client";

// The saved loadout the builder has open, named by `l=<slug>` in the
// address. Its items go on the merc once, when it arrives; after that the
// address holds what is on screen, so changes not yet saved survive a
// reload. The loadout itself (who made it, who can see it, whether the
// viewer kept it) stays at hand for the Save button.

import { slugSchema } from "@hype/contracts/tf2-creations/common";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

import { useMe } from "@/hooks/use-me";
import { getLoadout } from "@/lib/tf2/loadouts";
import { toast } from "@/lib/toast";

import type { LoadoutLink } from "../loadout-link";
import { payloadLoadout } from "./loadout-payload";
import type { LoadoutDetail } from "./loadout-queries";
import { loadoutDetailKey } from "./loadout-queries";

/** The address key of the open saved loadout. */
const SLUG_KEY = "l";

export interface OpenedLoadout {
	/** Takes a loadout the builder just saved as the one that is open. */
	adopt: (detail: LoadoutDetail) => void;
	/** Null while none is open, or while it loads. */
	detail: LoadoutDetail | null;
	/** The viewer made it: saving changes it instead of copying it. */
	mine: boolean;
}

function writeSlug(slug: string | null) {
	const query = new URLSearchParams(window.location.search);
	if (slug) {
		query.set(SLUG_KEY, slug);
	} else {
		query.delete(SLUG_KEY);
	}
	window.history.replaceState(null, "", `?${query.toString()}`);
}

export function useOpenedLoadout(
	/** Puts a loadout on the builder's merc. */
	open: (loadout: LoadoutLink) => void
): OpenedLoadout {
	const params = useSearchParams();
	const named = params.get(SLUG_KEY) ?? "";
	const slug = slugSchema.safeParse(named).success ? named : null;
	const { data: me } = useMe();
	const queryClient = useQueryClient();
	const query = useQuery({
		enabled: slug !== null,
		queryFn: () => getLoadout(slug ?? ""),
		queryKey: loadoutDetailKey(slug ?? ""),
		retry: false,
		staleTime: 30_000,
	});
	// A link that names the items too already shows what was on screen: the
	// saved loadout is not laid over it again.
	const applied = useRef(slug !== null && params.has("c") ? slug : null);
	const detail = slug !== null && query.data?.slug === slug ? query.data : null;

	useEffect(() => {
		if (detail && applied.current !== detail.slug) {
			applied.current = detail.slug;
			open(payloadLoadout(detail.payload, detail.name));
		}
	}, [detail, open]);

	const gone = slug !== null && query.isError;
	useEffect(() => {
		if (gone) {
			toast.error("That loadout is private or gone.");
			writeSlug(null);
		}
	}, [gone]);

	const adopt = useCallback(
		(saved: LoadoutDetail) => {
			applied.current = saved.slug;
			queryClient.setQueryData(loadoutDetailKey(saved.slug), saved);
			writeSlug(saved.slug);
		},
		[queryClient]
	);

	return {
		adopt,
		detail,
		mine: Boolean(detail && me && detail.owner.id === me.user.id),
	};
}
