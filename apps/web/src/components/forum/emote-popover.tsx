"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import { ScrollArea } from "@hype/ui/components/scroll-area";
import { usePhone } from "@hype/ui/hooks/use-media-query";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { cloneElement, useState } from "react";

import { emoteSrc } from "@/components/chat/emote-text";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf, useIsSample } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

import type { EmotePickerProps } from "./emote-picker";
import type { EmoteLite, EmotePicker as EmotePickerData } from "./types";

const EmotesDialog = dynamic(
	() => import("@/components/chat/emotes-dialog").then((m) => m.EmotesDialog),
	{ ssr: false }
);

const FORUM_EMOTES_KEY = ["forum", "emotes"] as const;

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
		queryKey: FORUM_EMOTES_KEY,
		staleTime: 5 * 60_000,
	});
}

function Section({
	title,
	emotes,
	onBroken,
	onPick,
	roomy,
}: {
	title: string;
	emotes: EmoteLite[];
	/** The emote's picture doesn't load. */
	onBroken: (id: string) => void;
	onPick: (emote: EmoteLite) => void;
	/** Finger-sized (40px) buttons, in the phone's sheet. */
	roomy?: boolean;
}) {
	// The skeleton's buttons are drawn as blocks: no pictures to load.
	const sample = useIsSample();
	if (emotes.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1">
			<p className="font-medium text-muted-foreground text-xs">{title}</p>
			<div
				className={cn(
					"grid gap-1",
					roomy
						? "grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))]"
						: "grid-cols-8"
				)}
			>
				{emotes.map((e) => (
					<button
						className={cn(
							"flex items-center justify-center rounded-md hover:bg-muted",
							roomy ? "h-10" : "size-8"
						)}
						key={e.id}
						onClick={() => onPick(e)}
						title={`:${e.name}:`}
						type="button"
					>
						{!sample &&
							(e.image ? (
								// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (hides broken art), not a user interaction
								// biome-ignore lint/performance/noImgElement: user-provided emote URLs (arbitrary hosts)
								<img
									alt={`:${e.name}:`}
									className="size-6 object-contain"
									height={24}
									onError={() => onBroken(e.id)}
									src={emoteSrc(e.image)}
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
 * mounts open on the trigger's first press. On a phone it is a bottom sheet
 * (half the screen at most, the emotes scroll inside).
 */
export function EmotePopover({
	trigger,
	children,
	onPick,
	exclude,
}: EmotePickerProps) {
	const phone = usePhone();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(true);
	const [managing, setManaging] = useState(false);
	const dialog = useOpenedOnce(managing);
	const { data, error, refetch } = useEmotes(open);
	// Old emotes can point at a picture that is gone: nothing to react with.
	const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
	const markBroken = (id: string) => setBroken((ids) => new Set(ids).add(id));
	const filter = (list: EmoteLite[] = []) =>
		list.filter((e) => !(exclude?.has(e.id) || broken.has(e.id)));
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
	const content = (
		<div className="space-y-3 p-1">
			{error && !data ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load emotes"
				/>
			) : (
				<SkeletonOf data={data} label="Loading emotes" sample={SAMPLE_PICKER}>
					{(picker) => (
						<div className="space-y-3">
							<Section
								emotes={filter(picker.mine)}
								onBroken={markBroken}
								onPick={pick}
								roomy={phone}
								title="My Emotes"
							/>
							<Section
								emotes={filter(picker.favourites)}
								onBroken={markBroken}
								onPick={pick}
								roomy={phone}
								title="My Favourites"
							/>
							<Section
								emotes={filter(picker.all)}
								onBroken={markBroken}
								onPick={pick}
								roomy={phone}
								title="All Emotes"
							/>
						</div>
					)}
				</SkeletonOf>
			)}
			{empty ? (
				<p className="py-4 text-center text-muted-foreground text-xs">
					No emotes available.
				</p>
			) : null}
			<button
				className="mx-auto block text-center text-muted-foreground text-xs underline-offset-2 hover:underline"
				onClick={() => {
					setOpen(false);
					setManaging(true);
				}}
				type="button"
			>
				Manage emotes
			</button>
		</div>
	);
	const manager = dialog ? (
		<EmotesDialog
			onOpenChange={(next) => {
				setManaging(next);
				if (!next) {
					// This picker keeps a list of its own: show what was changed.
					queryClient.invalidateQueries({ queryKey: FORUM_EMOTES_KEY });
				}
			}}
			open={managing}
		/>
	) : null;
	if (phone) {
		const opener = {
			"aria-expanded": open,
			"aria-haspopup": "dialog" as const,
			onClick: () => setOpen(true),
		};
		return (
			<>
				{children === undefined
					? cloneElement(trigger, opener)
					: cloneElement(trigger, opener, children)}
				<BottomSheet onOpenChange={setOpen} open={open} title="Emotes">
					<SheetBody className="flex-auto px-3 pt-2 pb-4">{content}</SheetBody>
				</BottomSheet>
				{manager}
			</>
		);
	}
	return (
		<>
			<Popover onOpenChange={setOpen} open={open}>
				<PopoverTrigger render={trigger}>{children}</PopoverTrigger>
				<PopoverContent align="start" aria-label="Emotes" className="w-80 p-2">
					<ScrollArea className="max-h-72">{content}</ScrollArea>
				</PopoverContent>
			</Popover>
			{manager}
		</>
	);
}
