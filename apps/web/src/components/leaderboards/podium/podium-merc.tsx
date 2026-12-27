"use client";

// A player on a leaderboard podium as their own merc: the class and the
// cosmetics they last wore on our servers (GET /api/worn-look/players/:id),
// drawn in 3D by the same stage as the profile's "Worn in game" card. Until
// the page is usable and the merc is in, and on a device that cannot draw it,
// the player's picture stands on the plinth as a cardboard standee. A merc
// that fails is logged (model-failure.ts), tried once more on its own, then offers a retry button.
// In low performance mode the standee stays, with a button for the merc.
// A player with no stored look (or who hides it) keeps the standee.

import type { WardrobeLoadout } from "@hype/contracts/wardrobe-catalog";
import type { WornClassLook, WornLooks } from "@hype/contracts/worn-look";
import { useQuery } from "@tanstack/react-query";
import { RotateCwIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { classTitle } from "@/components/tf2/classes";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { useCatalog } from "@/components/tf2/use-catalog";
import { useReached } from "@/components/worn-look/use-reached";
import { wornSpec } from "@/components/worn-look/worn-spec";
import { useStill3d } from "@/hooks/use-lite";
import { useUsable } from "@/hooks/use-usable";
import { api } from "@/lib/api-client";
import { reportModelFailure } from "@/lib/model-failure";
import { PodiumFigureSlot } from "./podium-figure-slot";
import { type PodiumRank, podiumLook } from "./podium-model";
import { PodiumStandee } from "./podium-standee";
import "@/podium.css";

const MercStageView = dynamic(
	() => import("@/components/tf2/merc-stage-view").then((m) => m.MercStageView),
	{ loading: () => null, ssr: false }
);

/** Tries before the retry button shows (the first and one more on its own). */
const AUTO_TRIES = 2;
const RETRY_MS = 2500;

export interface PodiumMercProps {
	avatarUrl?: string | null;
	/** The profile; the standee links there (the merc is turned by dragging). */
	href?: string;
	name: string;
	rank: PodiumRank;
	steamId: string;
}

export const wornLookKey = (steamId: string) => ["worn-look", steamId] as const;

/** One try at drawing the merc: the class catalog, then the stage. */
function MercTry({
	look,
	name,
	onState,
	wardrobe,
}: {
	look: WornClassLook;
	name: string;
	onState: (state: MercStageState) => void;
	/** The Wardrobe items the player wears. */
	wardrobe?: WardrobeLoadout;
}) {
	const { catalog, state } = useCatalog(look.class);
	const spec = useMemo(
		() => (catalog ? wornSpec(catalog, look, wardrobe) : null),
		[catalog, look, wardrobe]
	);
	useEffect(() => {
		if (state === "failed") {
			reportModelFailure("podium merc", "the class catalog did not load");
			onState("failed");
		}
	}, [state, onState]);
	return spec ? (
		<MercStageView
			className="podium-merc-canvas"
			grounded
			label={`${name} as ${classTitle(look.class)}, as worn in game`}
			onState={onState}
			spec={spec}
		/>
	) : null;
}

export function PodiumMerc({
	avatarUrl,
	href,
	name,
	rank,
	steamId,
}: PodiumMercProps) {
	const box = useRef<HTMLSpanElement>(null);
	const reached = useReached(box);
	const { hold, offer, show } = useStill3d();
	const usable = useUsable();
	const worn = useQuery({
		enabled: reached,
		queryFn: () => api.get<WornLooks>(`/api/worn-look/players/${steamId}`),
		queryKey: wornLookKey(steamId),
		retry: 1,
		staleTime: 5 * 60_000,
	});
	const look = podiumLook(worn.data);
	const [tries, setTries] = useState(1);
	const [state, setState] = useState<MercStageState>("loading");
	const onState = useCallback((next: MercStageState) => setState(next), []);

	// A failed merc is tried once more on its own, then waits for the button.
	useEffect(() => {
		if (state !== "failed" || tries >= AUTO_TRIES) {
			return;
		}
		const timer = window.setTimeout(() => {
			setState("loading");
			setTries((n) => n + 1);
		}, RETRY_MS);
		return () => window.clearTimeout(timer);
	}, [state, tries]);

	const standee = (
		<PodiumStandee avatarUrl={avatarUrl} name={name} team={look?.team} />
	);
	const linked = href ? (
		<Link
			aria-hidden="true"
			className="podium-figure-link"
			href={href as Route}
			prefetch={false}
			tabIndex={-1}
		>
			{standee}
		</Link>
	) : (
		standee
	);

	const gaveUp = state === "failed" && tries >= AUTO_TRIES;
	// The stage is there from the start, so nothing moves when he comes, and the
	// picture stays the same element: one that is made anew is painted again.
	return (
		<span
			className="podium-merc"
			data-state={look ? state : undefined}
			ref={box}
		>
			<PodiumFigureSlot rank={rank}>
				<span className="podium-merc-stage" data-team={look?.team}>
					{look && usable && !hold ? (
						<MercTry
							key={tries}
							look={look}
							name={name}
							onState={onState}
							wardrobe={worn.data?.wardrobe}
						/>
					) : null}
					{state === "ready" && !hold ? null : (
						<span className="podium-merc-wait">{linked}</span>
					)}
				</span>
			</PodiumFigureSlot>
			{/* On top of the slot, not in it: the slot is hidden from screen readers. */}
			{look && offer ? (
				<ShowIn3dButton
					className="inset-x-0 top-auto bottom-1"
					compact
					label={`Show ${name} in 3D`}
					onClick={show}
				/>
			) : null}
			{gaveUp ? (
				<button
					aria-label={`Load ${name}'s 3D merc again`}
					className="podium-merc-retry inline-flex items-center gap-1 rounded-full border bg-background/90 px-2 py-1 font-semibold text-foreground text-xs shadow-sm"
					onClick={() => {
						setState("loading");
						setTries((n) => n + 1);
					}}
					type="button"
				>
					<RotateCwIcon aria-hidden="true" className="size-3.5" />
					Retry 3D
				</button>
			) : null}
		</span>
	);
}
