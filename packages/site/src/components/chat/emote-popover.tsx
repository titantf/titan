"use client";

import type { EmoteItem } from "@hype/contracts/chat";
import {
	emojiNames,
	findEmoji,
	plainEmoji,
} from "@hype/contracts/emoji-picker";
import type { EmoteLite } from "@hype/contracts/forum";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { PopoverTitle } from "@hype/ui/components/popover";
import { PopoverSheet } from "@hype/ui/components/popover-sheet";
import { SheetBody, SheetFooter } from "@hype/ui/components/sheet-parts";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { SettingsIcon } from "lucide-react";
import dynamic from "next/dynamic";
import {
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useEffect,
	useEffectEvent,
	useMemo,
	useState,
} from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf, useIsSample } from "@/components/site/skullet";
import { useStoredValue } from "@/hooks/use-stored-value";
import { isSubmitEnter } from "@/lib/keys";

import { SAMPLE_EMOTES } from "./chat-samples";
import {
	EmojiCells,
	EmojiGroups,
	EmojiLoading,
	emojiCell,
	SkinTones,
	useEmojiHabits,
	useEmojiList,
} from "./emoji-tab";
import { type EmotePickerProps, useEmotes } from "./emote-picker";
import { emoteSrc } from "./emote-text";
import { type Cell, CellGroup, firstCell } from "./picker-cells";

const EmotesDialog = dynamic(
	() => import("./emotes-dialog").then((m) => m.EmotesDialog),
	{ ssr: false }
);

const TITLE = "Emotes and emoji";
const TAB_KEY = "titan:emote-picker";
const FOUND_MAX = 90;

type OnPick = (key: string) => void;

function EmotePicture({
	emote,
	onBroken,
}: {
	emote: EmoteItem;
	/** The picture of an old emote can be gone. */
	onBroken: (id: string) => void;
}) {
	// The skeleton's buttons are drawn as blocks: no pictures to load.
	if (useIsSample()) {
		return null;
	}
	return (
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (hides broken art), not a user interaction
		// biome-ignore lint/performance/noImgElement: arbitrary user-supplied emote hosts
		<img
			alt=""
			className="size-6 object-contain"
			decoding="async"
			height={24}
			loading="lazy"
			onError={() => onBroken(emote.id)}
			referrerPolicy="no-referrer"
			src={emoteSrc(emote.image)}
			width={24}
		/>
	);
}

/** The emotes the player can pick now, as buttons. */
function useEmoteCells(exclude: ReadonlySet<string> | undefined) {
	const emotes = useEmotes();
	const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
	const draw = (items: readonly EmoteItem[]): Cell[] =>
		items
			.filter((e) => !(exclude?.has(e.id) || broken.has(e.id)))
			.map((e) => ({
				key: e.id,
				picture: (
					<EmotePicture
						emote={e}
						onBroken={(id) => setBroken((ids) => new Set(ids).add(id))}
					/>
				),
				title: `:${e.name}:`,
			}));
	return { draw, emotes };
}

type EmoteCells = ReturnType<typeof useEmoteCells>;

function EmotesTab({
	list: { draw, emotes },
	onPick,
	roomy,
}: {
	list: EmoteCells;
	onPick: OnPick;
	roomy: boolean;
}) {
	if (emotes.isError && !emotes.data) {
		return (
			<QueryError
				className="p-4"
				error={emotes.error}
				onRetry={() => emotes.refetch()}
				title="Couldn't load emotes"
			/>
		);
	}
	return (
		<SkeletonOf
			data={emotes.data?.items}
			label="Loading emotes"
			sample={SAMPLE_EMOTES}
		>
			{(items) => {
				const groups = [
					{ cells: draw(items.filter((e) => e.mine)), title: "My Emotes" },
					{
						cells: draw(items.filter((e) => e.isFavourite)),
						title: "My Favourites",
					},
					{
						cells: draw(items.filter((e) => !(e.mine || e.isFavourite))),
						title: "All Emotes",
					},
				];
				return groups.every((group) => group.cells.length === 0) ? (
					<Nothing>No emotes here yet.</Nothing>
				) : (
					<div>
						{groups.map((group) => (
							<CellGroup
								{...group}
								key={group.title}
								onPick={onPick}
								roomy={roomy}
							/>
						))}
					</div>
				);
			}}
		</SkeletonOf>
	);
}

function Nothing({ children }: { children: ReactNode }) {
	return (
		<p className="py-8 text-center text-muted-foreground text-xs" role="status">
			{children}
		</p>
	);
}

/** Emotes and emoji by name, whichever tab was open. */
function Found({
	emoji,
	list: { draw, emotes },
	onPick,
	q,
	roomy,
}: {
	emoji: ReturnType<typeof useEmojiList>;
	list: EmoteCells;
	onPick: OnPick;
	q: string;
	roomy: boolean;
}) {
	const { tone } = useEmojiHabits();
	const name = q.toLowerCase().replaceAll(":", "");
	const found = draw(
		(emotes.data?.items ?? []).filter((e) =>
			e.name.toLowerCase().includes(name)
		)
	).slice(0, FOUND_MAX);
	const standard = findEmoji(emoji.data ?? [], name, FOUND_MAX).map((item) =>
		emojiCell(item, tone)
	);
	if (found.length + standard.length === 0) {
		return emoji.isLoading || emotes.isLoading ? (
			<EmojiLoading roomy={roomy} />
		) : (
			<Nothing>Nothing found. Try another word.</Nothing>
		);
	}
	return (
		<>
			<CellGroup cells={found} onPick={onPick} roomy={roomy} title="Emotes" />
			<CellGroup cells={standard} onPick={onPick} roomy={roomy} title="Emoji" />
		</>
	);
}

function EmojiTab({
	emoji,
	onPick,
	roomy,
}: {
	emoji: ReturnType<typeof useEmojiList>;
	onPick: OnPick;
	roomy: boolean;
}) {
	if (emoji.data) {
		return <EmojiCells groups={emoji.data} onPick={onPick} roomy={roomy} />;
	}
	return emoji.isError ? (
		<QueryError
			className="p-4"
			error={emoji.error}
			onRetry={() => emoji.refetch()}
			title="Couldn't load emoji"
		/>
	) : (
		<EmojiLoading roomy={roomy} />
	);
}

/** The part that scrolls, between the search and the row at the bottom. */
function Scroller({
	children,
	sheet,
}: {
	children: ReactNode;
	sheet: boolean;
}) {
	return sheet ? (
		<SheetBody className="px-3">{children}</SheetBody>
	) : (
		<div
			className="-mx-0.5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-0.5"
			data-picker-scroll=""
		>
			{children}
		</div>
	);
}

/** What the picker shows, mounted only while it is open. */
function EmoteBrowser({
	exclude,
	onManage,
	onPick,
	sheet,
}: {
	exclude: ReadonlySet<string> | undefined;
	onManage: () => void;
	onPick: (emote: EmoteLite) => void;
	sheet: boolean;
}) {
	const [q, setQ] = useState("");
	const [tab, setTab] = useStoredValue(TAB_KEY);
	const emoji = useEmojiList();
	const list = useEmoteCells(exclude);
	const { used } = useEmojiHabits();
	const names = useMemo(() => emojiNames(emoji.data ?? []), [emoji.data]);
	const asked = q.trim();

	const pick = (key: string) => {
		const emote = list.emotes.data?.items.find((e) => e.id === key);
		if (emote) {
			const { id, image, mine, name } = emote;
			onPick({ id, image, mine, name });
			return;
		}
		used(key);
		onPick({
			id: key,
			image: "",
			mine: false,
			name: names.get(plainEmoji(key)) ?? key,
		});
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.nativeEvent.isComposing) {
			return;
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			firstCell(event.currentTarget)?.focus();
		} else if (isSubmitEnter(event)) {
			event.preventDefault();
			if (asked) {
				firstCell(event.currentTarget)?.click();
			}
		}
	};

	const footer = (children: ReactNode) =>
		sheet ? (
			<SheetFooter>{children}</SheetFooter>
		) : (
			<div className="shrink-0">{children}</div>
		);
	const pad = sheet ? "shrink-0 px-3 pb-2" : "shrink-0";
	const panel = cn("flex min-h-0 flex-1 flex-col", sheet ? "gap-0" : "gap-2");
	return (
		<Tabs
			className={cn("min-h-0 flex-1 flex-col", sheet && "gap-0")}
			data-emote-picker=""
			onValueChange={(next) => {
				setTab(String(next));
				setQ("");
			}}
			value={tab === "emoji" ? "emoji" : "emotes"}
		>
			<div className={pad}>
				<Input
					aria-label="Search emotes and emoji"
					autoComplete="off"
					className={sheet ? "h-10" : undefined}
					enterKeyHint="search"
					maxLength={40}
					onChange={(event) => setQ(event.target.value)}
					onKeyDown={onKeyDown}
					placeholder="Search emotes and emoji"
					type="search"
					value={q}
				/>
			</div>
			<div className={pad}>
				<TabsList className={cn("w-full", sheet && "h-10!")}>
					<TabsTrigger value="emotes">Emotes</TabsTrigger>
					<TabsTrigger value="emoji">Emoji</TabsTrigger>
				</TabsList>
			</div>
			{asked ? (
				<Scroller key={asked} sheet={sheet}>
					<Found
						emoji={emoji}
						list={list}
						onPick={pick}
						q={asked}
						roomy={sheet}
					/>
				</Scroller>
			) : (
				<>
					<TabsContent className={panel} value="emotes">
						<Scroller sheet={sheet}>
							<EmotesTab list={list} onPick={pick} roomy={sheet} />
						</Scroller>
						{footer(
							<Button
								className="w-full justify-start"
								onClick={onManage}
								size={sheet ? "default" : "sm"}
								type="button"
								variant="ghost"
							>
								<SettingsIcon /> Manage emotes
							</Button>
						)}
					</TabsContent>
					<TabsContent className={panel} value="emoji">
						{emoji.data ? (
							<div className={sheet ? "shrink-0 px-3" : "shrink-0"}>
								<EmojiGroups groups={emoji.data} roomy={sheet} />
							</div>
						) : null}
						<Scroller sheet={sheet}>
							<EmojiTab emoji={emoji} onPick={pick} roomy={sheet} />
						</Scroller>
						{footer(<SkinTones roomy={sheet} />)}
					</TabsContent>
				</>
			)}
		</Tabs>
	);
}

/**
 * The picker's popover (see emote-picker.tsx): a chunk of its own that mounts
 * open on the trigger's first press. On a phone it is a drawer. With `anchor`
 * instead of a trigger it stands by that element: something else opened it.
 */
export function EmotePopover({
	align = "start",
	anchor,
	children,
	exclude,
	onOpenChange,
	onPick,
	trigger,
}: Omit<EmotePickerProps, "trigger"> & {
	anchor?: RefObject<HTMLElement | null>;
	trigger?: EmotePickerProps["trigger"];
}) {
	const [open, setOpen] = useState(true);
	const [managing, setManaging] = useState(false);
	const dialog = useOpenedOnce(managing);
	const tell = useEffectEvent((shown: boolean) => onOpenChange?.(shown));
	// Also as it mounts, open: the composer keeps its tools in view meanwhile.
	// Only on a change: a closed picker that spoke again on each draw closed the
	// reaction tray that opened after it (#6345).
	useEffect(() => {
		tell(open || managing);
	}, [managing, open]);
	return (
		<>
			<PopoverSheet
				align={align}
				anchor={anchor}
				className="h-[min(26rem,var(--available-height))] w-88 gap-2 rounded-xl p-2"
				collisionPadding={8}
				label={children}
				onOpenChange={setOpen}
				open={open}
				title={TITLE}
				trigger={trigger}
			>
				{(sheet) => (
					<>
						{sheet ? null : (
							<PopoverTitle className="sr-only">{TITLE}</PopoverTitle>
						)}
						<EmoteBrowser
							exclude={exclude}
							onManage={() => {
								setOpen(false);
								setManaging(true);
							}}
							onPick={(emote) => {
								setOpen(false);
								onPick(emote);
							}}
							sheet={sheet}
						/>
					</>
				)}
			</PopoverSheet>
			{dialog ? (
				<EmotesDialog onOpenChange={setManaging} open={managing} />
			) : null}
		</>
	);
}
