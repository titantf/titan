"use client";

import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { QueryError } from "@/components/site/query-state";
import { SkeletonOf, useIsSample } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

import type { EmotePickerProps } from "./emote-picker";
import type { EmoteLite, EmotePicker as EmotePickerData } from "./types";

const sampleEmotes = (from: number, count: number, mine: boolean) =>
	Array.from(
		{ length: count },
		(_, n): EmoteLite => ({
			id: `sample-emote-${from + n}`,
			image: "",
			mine,
			name: `emote${from + n}`,
		})
	);

/** Layout only: a row of the viewer's own, a row of favourites, two rows of the rest. Never shown. */
const SAMPLE_PICKER: EmotePickerData = {
	all: sampleEmotes(16, 16, false),
	favourites: sampleEmotes(8, 8, false),
	mine: sampleEmotes(0, 8, true),
};

function useEmotes(enabled = true) {
	return useQuery({
		enabled,
		queryFn: () => api.get<EmotePickerData>("/api/forum/emotes"),
		queryKey: ["forum", "emotes"],
		staleTime: 5 * 60_000,
	});
}

function Section({
	title,
	emotes,
	onPick,
}: {
	title: string;
	emotes: EmoteLite[];
	onPick: (emote: EmoteLite) => void;
}) {
	// The skeleton's buttons are drawn as blocks: no pictures to load.
	const sample = useIsSample();
	if (emotes.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1">
			<p className="text-muted-foreground text-xs font-medium">{title}</p>
			<div className="grid grid-cols-8 gap-1">
				{emotes.map((e) => (
					<button
						className="hover:bg-muted flex size-8 items-center justify-center rounded-md"
						key={e.id}
						onClick={() => onPick(e)}
						title={`:${e.name}:`}
						type="button"
					>
						{!sample &&
							(e.image ? (
								// biome-ignore lint/performance/noImgElement: user-provided emote URLs (arbitrary hosts)
								<img
									alt={`:${e.name}:`}
									className="size-6 object-contain"
									height={24}
									src={e.image}
									width={24}
								/>
							) : (
								<span className="text-[10px]">{e.name.slice(0, 3)}</span>
							))}
					</button>
				))}
			</div>
		</div>
	);
}

/**
 * The emote picker's popover (see emote-picker.tsx): a chunk of its own that
 * mounts open on the trigger's first press.
 */
export function EmotePopover({
	trigger,
	children,
	onPick,
	exclude,
}: EmotePickerProps) {
	const [open, setOpen] = useState(true);
	const { data, error, refetch } = useEmotes(open);
	const filter = (list: EmoteLite[] = []) =>
		exclude ? list.filter((e) => !exclude.has(e.id)) : list;
	const pick = (e: EmoteLite) => {
		onPick(e);
		setOpen(false);
	};
	const empty =
		data &&
		filter(data.mine).length +
			filter(data.favourites).length +
			filter(data.all).length ===
			0;
	return (
		<Popover onOpenChange={setOpen} open={open}>
			<PopoverTrigger render={trigger}>{children}</PopoverTrigger>
			<PopoverContent align="start" className="w-80 p-2">
				<ScrollArea className="max-h-72">
					<div className="space-y-3 p-1">
						{error && !data ? (
							<QueryError
								error={error}
								onRetry={() => refetch()}
								title="Couldn't load emotes"
							/>
						) : (
							<SkeletonOf
								data={data}
								label="Loading emotes"
								sample={SAMPLE_PICKER}
							>
								{(picker) => (
									<div className="space-y-3">
										<Section
											emotes={filter(picker.mine)}
											onPick={pick}
											title="My Emotes"
										/>
										<Section
											emotes={filter(picker.favourites)}
											onPick={pick}
											title="My Favourites"
										/>
										<Section
											emotes={filter(picker.all)}
											onPick={pick}
											title="All Emotes"
										/>
									</div>
								)}
							</SkeletonOf>
						)}
						{empty ? (
							<p className="text-muted-foreground py-4 text-center text-xs">
								No emotes available.
							</p>
						) : null}
						<Link
							className="text-muted-foreground block text-center text-xs underline-offset-2 hover:underline"
							href={"/emotes" as Route}
						>
							Manage emotes
						</Link>
					</div>
				</ScrollArea>
			</PopoverContent>
		</Popover>
	);
}
