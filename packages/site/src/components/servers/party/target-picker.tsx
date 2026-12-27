"use client";

import type { PickTarget } from "@hype/contracts/interested";
import { PICK_KINDS, type PickKind } from "@hype/contracts/interested-limits";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { CheckIcon } from "lucide-react";
import { useState } from "react";

import { FilterChip } from "@/components/site/filter-chip";
import { SearchField } from "@/components/site/search-field";

import { kindLine } from "../interested/interested-model";
import { WANT_KINDS } from "../interested/want-kinds";
import { WantPicture } from "../interested/want-picture";
import { searchTargets } from "./party-model";
import { usePickTargets } from "./use-party";

const SEARCH = "Search everything to play";
const LOADING = ["a", "b", "c", "d", "e"];

function TargetRow({
	onPick,
	picked,
	target,
}: {
	onPick: (target: PickTarget) => void;
	picked: boolean;
	target: PickTarget;
}) {
	const { Icon } = WANT_KINDS[target.kind];
	return (
		<li>
			<button
				aria-pressed={picked}
				className="flex w-full items-center gap-3 rounded-xl p-2 text-left outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-tint-strong"
				onClick={() => onPick(target)}
				type="button"
			>
				<WantPicture
					className="h-10 w-14 shrink-0 rounded-[10px]"
					height={40}
					kind={target.kind}
					map={target.map}
					width={56}
				/>
				<span className="min-w-0 flex-1">
					<span className="block truncate font-semibold text-sm">
						{target.title}
					</span>
					<span className="flex items-center gap-1.5 text-muted-foreground text-xs">
						<Icon aria-hidden="true" className="size-3.5 shrink-0" />
						<span className="truncate">{kindLine(target)}</span>
					</span>
				</span>
				{picked ? (
					<CheckIcon aria-hidden="true" className="size-4 shrink-0" />
				) : null}
			</button>
		</li>
	);
}

/**
 * Everything there is to play, in one list with a search: what the party
 * plays, or what a player wants to play, is picked here. A dialog, on phones a bottom drawer.
 */
export function TargetPicker({
	onOpenChange,
	onPick,
	open,
	picked,
	title = "Pick what to play",
}: {
	onOpenChange: (open: boolean) => void;
	onPick: (target: PickTarget) => void;
	open: boolean;
	/** The key of what is picked now. */
	picked: string | null;
	title?: string;
}) {
	const [text, setText] = useState("");
	const [kind, setKind] = useState<PickKind | null>(null);
	const { data, isError, isPending, refetch } = usePickTargets(open);
	const found = searchTargets(data?.items ?? [], { kind, text });
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
				</DialogHeader>
				<SearchField
					label={SEARCH}
					onChange={setText}
					placeholder={SEARCH}
					value={text}
				/>
				<div className="flex flex-wrap gap-1.5">
					<FilterChip onClick={() => setKind(null)} pressed={kind === null}>
						All
					</FilterChip>
					{PICK_KINDS.map((key) => (
						<FilterChip
							key={key}
							onClick={() => setKind(key)}
							pressed={kind === key}
						>
							{WANT_KINDS[key].many}
						</FilterChip>
					))}
				</div>
				{isPending ? (
					<div className="space-y-2">
						{LOADING.map((row) => (
							<Skeleton className="h-14 w-full rounded-xl" key={row} />
						))}
					</div>
				) : null}
				{isError ? (
					<div className="space-y-2 text-sm">
						<p>This list did not load.</p>
						<Button onClick={() => refetch()} size="sm" variant="secondary">
							Try again
						</Button>
					</div>
				) : null}
				{data && found.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						Nothing matches. Try another word.
					</p>
				) : null}
				{found.length > 0 ? (
					<ul className="-mx-2 max-h-[min(24rem,50dvh)] overflow-y-auto max-md:max-h-none">
						{found.map((target) => (
							<TargetRow
								key={target.key}
								onPick={(next) => {
									onPick(next);
									onOpenChange(false);
								}}
								picked={target.key === picked}
								target={target}
							/>
						))}
					</ul>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
