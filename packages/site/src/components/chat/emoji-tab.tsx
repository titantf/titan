"use client";

import {
	addRecent,
	type Emoji,
	type EmojiGroup,
	emojiNames,
	plainEmoji,
	readEmoji,
	readRecent,
	SKIN_TONES,
	withTone,
} from "@hype/contracts/emoji-picker";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	AppleIcon,
	CarIcon,
	CatIcon,
	ClockIcon,
	FlagIcon,
	HandIcon,
	HashIcon,
	LightbulbIcon,
	type LucideIcon,
	SmileIcon,
	TrophyIcon,
} from "lucide-react";
import { type MouseEvent, useMemo, useState } from "react";
import { EMOJI_FONT } from "@/components/social/reactions/reaction-glyph";
import { useStoredValue } from "@/hooks/use-stored-value";

import { type Cell, CellGroup, PICKER } from "./picker-cells";

const RECENT_KEY = "titan:emoji-recent";
const TONE_KEY = "titan:emoji-tone";
const RECENT = "Recently used";

/** The standard emoji: a file of the site itself, read when a picker opens. */
export const useEmojiList = () =>
	useQuery({
		queryFn: async () =>
			readEmoji((await import("@hype/contracts/emoji-list")).EMOJI_GROUPS),
		queryKey: ["emoji-list"],
		staleTime: Number.POSITIVE_INFINITY,
	});

/** The player's skin tone, and the emoji they used last, on this device. */
export function useEmojiHabits() {
	const [tone, setTone] = useStoredValue(TONE_KEY);
	const [recent, setRecent] = useStoredValue(RECENT_KEY);
	return {
		recent,
		setTone,
		tone: SKIN_TONES.some((one) => one.tone === tone) ? (tone ?? "") : "",
		used: (emoji: string) => setRecent(addRecent(recent, emoji)),
	};
}

export const emojiCell = (
	{ emoji, name, toned }: Emoji,
	tone: string
): Cell => ({
	key: toned ? withTone(emoji, tone) : emoji,
	title: name,
});

/** In the order of the list. */
const GROUP_ICONS: readonly LucideIcon[] = [
	SmileIcon,
	HandIcon,
	CatIcon,
	AppleIcon,
	CarIcon,
	TrophyIcon,
	LightbulbIcon,
	HashIcon,
	FlagIcon,
];

/** Scrolls the picker, and nothing around it, to a group. */
function jumpTo(event: MouseEvent<HTMLButtonElement>) {
	const picker = event.currentTarget.closest(PICKER);
	const group = picker?.querySelector(
		`[data-group="${event.currentTarget.title}"]`
	);
	const box = group?.closest("[data-picker-scroll],[data-sheet-body]");
	if (group && box) {
		box.scrollTop +=
			group.getBoundingClientRect().top - box.getBoundingClientRect().top;
	}
}

/** The row of groups over the emoji: a press goes to that group. */
export function EmojiGroups({
	groups,
	roomy,
}: {
	groups: readonly EmojiGroup[];
	roomy: boolean;
}) {
	const [recent] = useStoredValue(RECENT_KEY);
	const names = groups.map((group, index) => ({
		icon: GROUP_ICONS[index] ?? SmileIcon,
		name: group.name,
	}));
	const shown =
		readRecent(recent).length > 0
			? [{ icon: ClockIcon, name: RECENT }, ...names]
			: names;
	return (
		<div className="flex">
			{shown.map(({ icon: Icon, name }) => (
				<button
					aria-label={name}
					className={cn(
						"flex min-w-0 flex-1 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
						roomy ? "h-10" : "h-8"
					)}
					key={name}
					onClick={jumpTo}
					title={name}
					type="button"
				>
					<Icon
						aria-hidden="true"
						className={cn("shrink-0", roomy ? "size-5" : "size-4")}
					/>
				</button>
			))}
		</div>
	);
}

/** Every standard emoji by group, what the player used last on top. */
export function EmojiCells({
	groups,
	onPick,
	roomy,
}: {
	groups: readonly EmojiGroup[];
	onPick: (emoji: string) => void;
	roomy: boolean;
}) {
	const { recent, tone } = useEmojiHabits();
	// As it was when the picker opened: a pick must not move the others.
	const [last] = useState(() => readRecent(recent));
	const recentCells = useMemo(() => {
		const names = emojiNames(groups);
		return last.map((key) => ({
			key,
			title: names.get(plainEmoji(key)) ?? key,
		}));
	}, [groups, last]);
	const cells = useMemo(
		() =>
			groups.map((group) => ({
				cells: group.items.map((item) => emojiCell(item, tone)),
				name: group.name,
			})),
		[groups, tone]
	);
	return (
		<>
			<CellGroup
				cells={recentCells}
				onPick={onPick}
				roomy={roomy}
				title={RECENT}
			/>
			{cells.map((group) => (
				<CellGroup
					cells={group.cells}
					key={group.name}
					onPick={onPick}
					roomy={roomy}
					title={group.name}
				/>
			))}
		</>
	);
}

/** The skin tone of every emoji that takes one, remembered. */
export function SkinTones({ roomy }: { roomy: boolean }) {
	const { setTone, tone } = useEmojiHabits();
	return (
		<fieldset
			aria-label="Skin tone"
			className="flex items-center justify-center gap-1"
		>
			{SKIN_TONES.map((one) => (
				<button
					aria-label={`${one.name} skin tone`}
					aria-pressed={one.tone === tone}
					className={cn(
						EMOJI_FONT,
						"flex items-center justify-center rounded-md leading-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:bg-tint-strong",
						roomy ? "size-10 text-2xl" : "size-8 text-lg"
					)}
					key={one.name}
					onClick={() => setTone(one.tone || null)}
					title={`${one.name} skin tone`}
					type="button"
				>
					{withTone("✋", one.tone)}
				</button>
			))}
		</fieldset>
	);
}

/** While the list is on its way. */
export function EmojiLoading({ roomy }: { roomy: boolean }) {
	return (
		<div
			aria-busy="true"
			className={cn(
				"grid pt-6",
				roomy
					? "grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]"
					: "grid-cols-9"
			)}
			role="status"
		>
			<span className="sr-only">Loading emoji</span>
			{Array.from({ length: 45 }, (_, index) => (
				<span
					className={cn(
						"flex items-center justify-center",
						roomy ? "h-11" : "h-9"
					)}
					// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
					key={index}
				>
					<Skeleton className="size-7 rounded-full" />
				</span>
			))}
		</div>
	);
}
