"use client";

import type { AgeStatus } from "@hype/contracts/age";
import { isAdult, isMinor } from "@hype/contracts/age";
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { useMe } from "@/hooks/use-me";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import type { Me } from "@/lib/types";

// Its own chunk: only a signed-in player without the 18+ answer loads it.
const ArcadeAdultCard = dynamic(() =>
	import("./arcade-adult-card").then((m) => m.ArcadeAdultCard)
);

/**
 * The 18+ gate in front of every page under /arcade, shown once: a signed-in
 * player without the 18+ answer sees the question instead of the page. The
 * provably fair pages stay readable (the gate links to them for the odds).
 * Signed out, the pages show as before; every play needs sign-in and the
 * answer. The layout already answers 404 for under-18 players and while the
 * `arcade` kill switch is off.
 */
export function ArcadeAgeGate({ children }: { children: ReactNode }) {
	const { data: me } = useMe();
	const pathname = usePathname();
	const queryClient = useQueryClient();
	const router = useRouter();
	const bracket = me?.age?.bracket ?? null;
	if (!me || isAdult(bracket) || pathname.endsWith("/fair")) {
		return children;
	}
	const answered = (age: AgeStatus) => {
		queryClient.setQueryData<Me | null>(ME_QUERY_KEY, (m) =>
			m ? { ...m, age } : m
		);
		if (isMinor(age.bracket)) {
			router.replace("/");
		}
		router.refresh();
	};
	if (isMinor(bracket)) {
		return null;
	}
	return <ArcadeAdultCard onAnswered={answered} />;
}
