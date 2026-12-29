"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { Fragment, useEffect, useRef, useState } from "react";

import { useReached } from "@/components/worn-look/use-reached";
import { api } from "@/lib/api-client";
import { optionalPart } from "@/lib/optional-part";

import { loadMedals } from "./profile-medals-lazy";
import { readSide } from "./profile-side";
import type { LateSection, SidePlayer } from "./profile-side-cards";

/**
 * The cards' place until the answers and their code are here. On a phone it is
 * a whole screen high: the cards are taller than that, and would push the
 * page's foot off the screen of a reader who was quicker than they (#5182).
 */
function SectionsPlace() {
	return (
		<div aria-busy="true" className="flex flex-col gap-3 max-lg:min-h-svh">
			<span className="sr-only">Loading more of this profile</span>
			<Skeleton className="min-h-32 flex-1 rounded-xl" />
			<Skeleton className="min-h-32 flex-1 rounded-xl" />
			<Skeleton className="min-h-32 flex-1 rounded-xl" />
		</div>
	);
}

/** Without the code of the other cards: what came with the page. */
function ReadySections({ sections }: { sections: LateSection[] }) {
	return sections.map(({ card, id }) => <Fragment key={id}>{card}</Fragment>);
}

const loadList = () => import("./late-section-list");

const LateSectionList = dynamic(
	() =>
		optionalPart(
			loadList().then((m) => m.LateSectionList),
			ReadySections
		),
	{ loading: SectionsPlace }
);

/** True from the first scroll of the page on. */
function useScrolled(): boolean {
	const [scrolled, setScrolled] = useState(false);
	useEffect(() => {
		const onScroll = () => setScrolled(true);
		window.addEventListener("scroll", onScroll, { once: true, passive: true });
		return () => window.removeEventListener("scroll", onScroll);
	}, []);
	return scrolled;
}

/**
 * The lower part of a profile's left column on a signed-out first visit
 * (#4196): read once it is near the screen or the visitor scrolls, then shown
 * all at once. A crawler does not scroll. On a phone the column is under the
 * open tab, so what is read only when near comes after the reader.
 */
export function LateSections({
	player,
	sections,
}: {
	player: SidePlayer;
	sections: LateSection[];
}) {
	const { steamId } = player;
	const box = useRef<HTMLDivElement>(null);
	const reached = useReached(box);
	const scrolled = useScrolled();
	const { data } = useQuery({
		enabled: reached || scrolled,
		queryFn: () => {
			// Their code at the same time, with that of the largest card; when it
			// fails, each says so itself.
			loadList().catch(() => undefined);
			loadMedals().catch(() => undefined);
			return readSide(steamId, api.get);
		},
		queryKey: ["social", "profile-side", steamId],
		staleTime: Number.POSITIVE_INFINITY,
	});
	return (
		<div className="space-y-3" ref={box}>
			{data ? (
				<LateSectionList player={player} sections={sections} side={data} />
			) : (
				<SectionsPlace />
			)}
		</div>
	);
}
