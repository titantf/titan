"use client";

import type { PickTarget } from "@hype/contracts/interested";
import {
	INTERESTED_NEEDED,
	type InterestedTarget,
	MVM_TEAM,
	PICK_TILES,
	type PickKind,
	parseInterested,
} from "@hype/contracts/interested-limits";
import { isTeamTarget } from "@hype/contracts/party-limits";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { HandIcon } from "lucide-react";

import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";

import { usePickTiles } from "../party/use-party";
import { kindLine, nobodyYet } from "./interested-model";
import { useSetInterested } from "./use-interested";
import { WantPicture } from "./want-picture";

const LOADING = ["a", "b", "c", "d", "e"];
/**
 * A swipe row on phones, three on a tablet, five on a desktop. Its own margins
 * replace the gap of the section, so they leave the same 12px below it.
 */
const ROW =
	"-mx-4 -mt-1 mb-2 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:mt-0 md:mb-3 md:grid md:grid-cols-3 md:overflow-visible md:p-0 xl:grid-cols-5";
const TILE =
	"relative isolate flex h-44 w-50 shrink-0 snap-start flex-col justify-end overflow-hidden rounded-[20px] bg-black p-4 text-left text-white outline-none focus-visible:ring-3 focus-visible:ring-ring md:w-auto";
const LATE = "md:max-xl:hidden";
/** The tiles after the third have no room beside the others on a tablet. */
const TABLET_TILES = 3;

const neededFor = (target: InterestedTarget | null) =>
	target?.kind !== "mode" && isTeamTarget(target)
		? MVM_TEAM
		: INTERESTED_NEEDED;

/** What a pick looks like in the list until the server has answered. */
const stateOf = ({ key, kind, map, note, title }: PickTarget) =>
	nobodyYet(
		{ map, needed: neededFor(parseInterested(key)), note, target: key, title },
		kind
	);

/** Puts the player on the list for something from a tile or the picker. */
export function useWantTarget() {
	const { set } = useSetInterested();
	return (target: PickTarget) => set(stateOf(target), true);
}

function Tile({ late, target }: { late: boolean; target: PickTarget }) {
	const { data: me } = useMe();
	const want = useWantTarget();
	const className = cn(TILE, late && LATE);
	const inside = (
		<>
			<WantPicture
				className="absolute inset-0 -z-20 size-full opacity-70"
				height={176}
				kind={target.kind}
				map={target.map}
				width={240}
			/>
			<span
				aria-hidden="true"
				className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 to-black/10"
			/>
			<span className="line-clamp-3 font-display font-extrabold text-lg leading-tight">
				{target.title}
			</span>
			<span className="truncate text-[13px] opacity-85">
				{kindLine(target)}
			</span>
			<span className="mt-2 flex items-center gap-1.5 font-semibold text-sm">
				<HandIcon aria-hidden="true" className="size-4" />I want to play this
			</span>
		</>
	);
	return me ? (
		<button className={className} onClick={() => want(target)} type="button">
			{inside}
		</button>
	) : (
		<SignInLink callbackURL="/servers" className={className}>
			{inside}
		</SignInLink>
	);
}

/**
 * Real things to pick with one press while nobody wants anything: one of each
 * kind, or the first of the kind the list is filtered on.
 */
export function WantTiles({ kind }: { kind: PickKind | null }) {
	const { data, isPending } = usePickTiles();
	if (isPending) {
		return (
			<div className={ROW}>
				{LOADING.map((tile, index) => (
					<Skeleton
						className={cn(
							"h-44 w-50 shrink-0 rounded-[20px] md:w-auto",
							index >= TABLET_TILES && LATE
						)}
						key={tile}
					/>
				))}
			</div>
		);
	}
	const items = data?.items ?? [];
	const shown = kind
		? items.filter((item) => item.kind === kind).slice(0, PICK_TILES)
		: (data?.tips ?? []).flatMap(
				(key) => items.find((item) => item.key === key) ?? []
			);
	return shown.length > 0 ? (
		<ul className={ROW}>
			{shown.map((target, index) => (
				<li className="contents" key={target.key}>
					<Tile late={index >= TABLET_TILES} target={target} />
				</li>
			))}
		</ul>
	) : null;
}
