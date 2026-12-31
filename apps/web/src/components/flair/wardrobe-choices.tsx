"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { formatFlairCredits } from "@hype/contracts/flair-catalog";
import { isLookalike } from "@hype/contracts/pose-lookalikes";
import { POSE_GROUPS } from "@hype/contracts/poses";
import type { WardrobeCatalogItem } from "@hype/contracts/wardrobe";
import {
	priceCents,
	WARDROBE,
	type WardrobeLoadout,
} from "@hype/contracts/wardrobe-catalog";
import { Button } from "@hype/ui/components/button";
import { ListReset } from "@hype/ui/components/list-reset";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, flag, oneOf } from "@hype/ui/lib/list-memory";
import { CircleSlashIcon } from "lucide-react";
import { Fragment, useDeferredValue, useMemo, useState } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { ListBar, ListLine, NoMatch } from "@/components/items/picker/list-bar";
import { useChunks } from "@/components/items/picker/use-chunks";
import { LookImage } from "@/components/wardrobe/look-image";
import {
	ANY_GROUP,
	classesNote,
	LOOK_SORTS,
	type LookSection,
	type LookSort,
	lookFacets,
	lookGroupName,
	lookGroups,
	lookSections,
	shownLooks,
} from "@/components/wardrobe/look-list";
import { PoseTile } from "@/components/wardrobe/pose-tile";
import { useWardrobeCatalog } from "@/components/wardrobe/use-wardrobe-catalog";
import { countLabel } from "@/lib/format";

import { type LockedNote, wardrobeNote } from "./locked-note";
import { inLookSlot, type LookListKind, wornLook } from "./look-slots";
import { ChoiceTile } from "./look-tiles";

const SEARCH_MAX = 80;
/** The names of the sorts; the poses have an order of their own (#1968). */
const SORT_LABELS: Record<LookListKind, Record<LookSort, string>> = {
	pose: { catalog: "Most different first", name: "Name, A to Z" },
	unusual: { catalog: "TF2 order", name: "Name, A to Z" },
};
/** What the entries of a list are called, one and many. */
const NOUNS: Record<LookListKind, readonly [string, string]> = {
	pose: ["pose", "poses"],
	unusual: ["effect", "effects"],
};

/** Each list remembers its own filters and sort. */
const listOf = (kind: LookListKind) =>
	defineList(`wardrobe-${kind}`, {
		act: oneOf<string>(
			[ANY_GROUP, ...POSE_GROUPS.map(({ id }) => id)],
			ANY_GROUP
		),
		group: oneOf<string>([ANY_GROUP, ...lookGroups(kind)], ANY_GROUP),
		mineOnly: flag(),
		sort: oneOf<LookSort>(LOOK_SORTS, "catalog"),
	});
const LISTS = {
	pose: listOf("pose"),
	unusual: listOf("unusual"),
};

const actName = (id: string): string =>
	POSE_GROUPS.find((group) => group.id === id)?.label ?? id;

const STILL = formatFlairCredits(priceCents({ kind: "stance" }));
const MOVING = formatFlairCredits(priceCents({ kind: "taunt" }));
/** The parts of the list of poses, each with its one price (#1968). */
const SECTION_TITLES: Record<LookSection, string> = {
	moving: `Moving · ${MOVING}`,
	still: `Still · ${STILL}`,
	weapon: `Standing with a weapon · ${STILL}`,
	yours: "Yours",
};

/** What stands under a tile's name: its price or "Owned", and who can do it. */
const tileNote = (
	mine: boolean,
	item: Pick<WardrobeCatalogItem, "classes" | "kind">
) =>
	[
		mine ? "Owned" : formatFlairCredits(priceCents(item)),
		classesNote(item.classes),
	]
		.filter(Boolean)
		.join(" · ");

/**
 * The Wardrobe tiles of one slot: the empty slot, then every effect or pose TF2
 * has with the site's own (#1888), the worn and owned ones first; the poses in
 * parts, still and moving (#1968). A search, the filters and a sort find one
 * among hundreds. An owned one goes on with a press; a locked one says what it
 * costs. Mount one per slot.
 */
export function WardrobeChoices({
	equipped,
	kind,
	onLocked,
	onPick,
	owned,
	pending,
}: {
	equipped: WardrobeLoadout;
	kind: LookListKind;
	onLocked: (note: LockedNote) => void;
	onPick: (itemId: string | null) => void;
	owned: ReadonlySet<string>;
	pending: boolean;
}) {
	const catalog = useWardrobeCatalog();
	const memory = useListMemory(LISTS[kind]);
	const { act, group, mineOnly, sort } = memory.values;
	const poses = kind === "pose";
	const [search, setSearch] = useState("");
	const query = useDeferredValue(search);
	const worn = wornLook(equipped, kind);
	// The site's own stand there at once, while TF2's are read. A pose that is
	// not sold any more is there only for who owns it.
	const items = useMemo(() => {
		const all: readonly WardrobeCatalogItem[] = catalog.data?.items ?? WARDROBE;
		return all.filter(
			(item) =>
				inLookSlot(item.kind, kind) &&
				(owned.has(item.id) || !isLookalike(item.id))
		);
	}, [catalog.data, kind, owned]);
	const list = useMemo(
		() => shownLooks(items, { act, group, mineOnly, owned, query, sort, worn }),
		[act, group, items, mineOnly, owned, query, sort, worn]
	);
	const { end, more, shown } = useChunks<HTMLDivElement, (typeof list)[number]>(
		list
	);
	const [one, many] = NOUNS[kind];
	const clear = () => {
		setSearch("");
		memory.set({ act: ANY_GROUP, group: ANY_GROUP, mineOnly: false });
	};
	const groups = lookFacets(items, kind);
	const acts = POSE_GROUPS.map(({ id, kinds }) => ({
		count: items.filter((item) => kinds.some((k) => k === item.kind)).length,
		value: id,
	}));
	const sections = poses
		? lookSections(shown, owned)
		: [{ id: null, items: shown }];
	let status = countLabel(list.length, one, many);
	if (catalog.isPending) {
		status = `Loading every ${one}`;
	} else if (catalog.isError) {
		status = `TF2's own ${many} did not load.`;
	}
	const emptySlot = (
		<ChoiceTile
			disabled={pending}
			name="Empty slot"
			onClick={() => onPick(null)}
			selected={worn === undefined}
		>
			<CircleSlashIcon className="size-6 text-muted-foreground" />
		</ChoiceTile>
	);
	// Beside the owned ones it takes no row of its own: on a phone the drawer
	// is half the screen, and the poses are what it is opened for.
	const alone = sections[0]?.id !== "yours";
	return (
		<div className="flex min-w-0 flex-col gap-2" {...memory.pending}>
			<ListBar
				action={<ListReset changed={memory.changed} onReset={memory.reset} />}
				filters={[
					...(poses
						? [
								{
									anyLabel: "Still and moving",
									display: actName,
									facets: acts,
									label: "Still or moving",
									onChange: (value: string) =>
										memory.set({ act: value || ANY_GROUP }),
									value: act === ANY_GROUP ? "" : act,
								},
							]
						: []),
					{
						anyLabel: poses ? "All classes" : "All effects",
						display: lookGroupName,
						facets: groups,
						label: poses ? "Class" : "Made for",
						onChange: (value) => memory.set({ group: value || ANY_GROUP }),
						value: group === ANY_GROUP ? "" : group,
					},
				]}
				noun={many}
				onClear={clear}
				pills={[
					{
						label: "Owned",
						on: mineOnly,
						onChange: (on) => memory.set({ mineOnly: on }),
					},
				]}
				search={{
					label: `Search ${many}`,
					onChange: (next) => setSearch(next.slice(0, SEARCH_MAX)),
					placeholder: `Search ${many}`,
					value: search,
				}}
				shown={list.length}
				sort={{
					labels: SORT_LABELS[kind],
					onChange: (next) =>
						memory.set({ sort: next === "name" ? "name" : "catalog" }),
					options: LOOK_SORTS,
					value: sort,
				}}
			/>
			<ListLine
				action={
					catalog.isError ? (
						<Button
							onClick={() => catalog.refetch()}
							size="sm"
							variant="outline"
						>
							Try again
						</Button>
					) : null
				}
				status={status}
			/>
			{/* On a phone the drawer scrolls, not a box inside it; the side room is
			for the ring of the chosen tile. */}
			<div className="-mx-1 flex flex-wrap gap-x-1.5 gap-y-2 px-1 pt-1 sm:gap-x-2 md:max-h-[46vh] md:overflow-y-auto">
				{alone ? emptySlot : null}
				{sections.map((section) => (
					<Fragment key={section.id ?? "all"}>
						{section.id ? (
							<h3 className="w-full pt-2 font-medium text-muted-foreground text-xs">
								<CurrencyText>{SECTION_TITLES[section.id]}</CurrencyText>
							</h3>
						) : null}
						{section.id === "yours" ? emptySlot : null}
						{section.items.map((item) => {
							const mine = owned.has(item.id);
							const note = tileNote(mine, item);
							return (
								<ChoiceTile
									disabled={pending}
									key={item.id}
									locked={!mine}
									lockText={mine ? undefined : note}
									name={plainText(item.name)}
									note={mine ? note : undefined}
									onClick={() =>
										mine ? onPick(item.id) : onLocked(wardrobeNote(item))
									}
									selected={worn === item.id}
								>
									{poses ? (
										<PoseTile
											className="absolute inset-0.5 size-auto"
											cls={group}
											id={item.id}
											image={item.image}
										/>
									) : (
										<LookImage
											className="p-1"
											cls={group}
											id={item.id}
											image={item.image}
										/>
									)}
								</ChoiceTile>
							);
						})}
					</Fragment>
				))}
				{more ? (
					<div aria-hidden="true" className="h-px w-full" ref={end} />
				) : null}
			</div>
			{list.length === 0 && !catalog.isPending ? (
				<NoMatch onClear={clear} title={`No ${one} matches`} />
			) : null}
		</div>
	);
}
