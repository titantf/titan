import Ionicons from "@expo/vector-icons/Ionicons";
import type { EmoteItem } from "@hype/contracts/chat";
import {
	type Emoji,
	type EmojiGroup,
	emojiNames,
	findEmoji,
	plainEmoji,
	SKIN_TONES,
	withTone,
} from "@hype/contracts/emoji-picker";
import type { EmoteLite } from "@hype/contracts/forum";
import { reactionName } from "@hype/contracts/reaction-state";
import { useThemeColor } from "heroui-native/hooks";
import { Input } from "heroui-native/input";
import { cn } from "heroui-native/utils";
import { memo, useMemo, useRef, useState } from "react";
import {
	FlatList,
	Pressable,
	Text,
	useWindowDimensions,
	View,
} from "react-native";

import { DrawerPanel, Overlay } from "@/components/bottom-drawer";
import { LightImage } from "@/components/light-image";
import { type IconName, Segmented, StateView } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { useEmojiHabits, useEmojiList } from "@/hooks/use-emoji";
import { assetUrl } from "@/lib/api";
import { paths } from "@/lib/query-keys";
import {
	type PickerCell,
	type PickerGroup,
	type PickerRow,
	pickerRows,
} from "@/lib/reactions";

export const PICKER_TITLE = "Emotes and emoji";
const RECENT = "Recently used";
const FOUND_MAX = 90;
/** Finger-sized: 44 points and a little air. */
const CELL = 46;
const NAME_HEIGHT = 28;
const EDGE = 12;
const MAX_WIDTH = 560;

type Tab = "emoji" | "emotes";
const TABS: { label: string; value: Tab }[] = [
	{ label: "Emotes", value: "emotes" },
	{ label: "Emoji", value: "emoji" },
];
/** The one that was open last, until the app closes. */
let lastTab: Tab = "emotes";

/** In the order of the list. */
const GROUP_ICONS: readonly IconName[] = [
	"happy-outline",
	"hand-left-outline",
	"paw-outline",
	"fast-food-outline",
	"car-outline",
	"trophy-outline",
	"bulb-outline",
	"text-outline",
	"flag-outline",
];

const emoteCell = ({ id, image, name }: EmoteItem): PickerCell => ({
	image,
	key: id,
	title: `:${name}:`,
});
const emojiCell = (
	{ emoji, name, toned }: Emoji,
	tone: string
): PickerCell => ({
	key: toned ? withTone(emoji, tone) : emoji,
	title: name,
});

function Cell({
	cell: { image, key, title },
	onPick,
}: {
	cell: PickerCell;
	onPick: (key: string) => void;
}) {
	const uri = assetUrl(image);
	return (
		<Pressable
			accessibilityLabel={title}
			accessibilityRole="button"
			className="items-center justify-center rounded-md active:bg-default"
			onPress={() => onPick(key)}
			style={{ height: CELL, width: CELL }}
		>
			{uri ? (
				<LightImage
					art={{ original: uri, small: null }}
					resizeMode="contain"
					style={{ height: 30, width: 30 }}
				/>
			) : (
				<Text
					className="text-foreground"
					style={{ fontSize: 27, lineHeight: 36 }}
				>
					{key}
				</Text>
			)}
		</Pressable>
	);
}
const CellButton = memo(Cell);

const rowHeight = (row: PickerRow) => ("title" in row ? NAME_HEIGHT : CELL);

/** The buttons under the names of their groups, drawn as they scroll in. */
function Rows({
	groups,
	onPick,
	withBar,
}: {
	groups: readonly PickerGroup[];
	onPick: (key: string) => void;
	/** A row of icons on top that go to each group. */
	withBar: boolean;
}) {
	const { width } = useWindowDimensions();
	const columns = Math.max(
		1,
		Math.floor((Math.min(width, MAX_WIDTH) - 2 * EDGE) / CELL)
	);
	const list = useRef<FlatList<PickerRow>>(null);
	const { offsets, rows } = useMemo(() => {
		const all = pickerRows(groups, columns);
		let next = 0;
		return {
			offsets: all.map((row) => {
				const at = next;
				next += rowHeight(row);
				return at;
			}),
			rows: all,
		};
	}, [columns, groups]);
	return (
		<>
			{withBar ? (
				<GroupBar
					groups={groups}
					onGo={(title) => {
						const index = rows.findIndex((row) => row.key === title);
						if (index >= 0) {
							list.current?.scrollToIndex({ animated: false, index });
						}
					}}
				/>
			) : null}
			<FlatList
				className="flex-1"
				contentContainerStyle={{ paddingBottom: EDGE, paddingHorizontal: EDGE }}
				data={rows}
				getItemLayout={(data, index) => {
					const row = data?.[index];
					return {
						index,
						length: row ? rowHeight(row) : CELL,
						offset: offsets[index] ?? 0,
					};
				}}
				initialNumToRender={10}
				keyboardShouldPersistTaps="handled"
				keyExtractor={(row) => row.key}
				ref={list}
				renderItem={({ item }) =>
					"title" in item ? (
						<Text
							accessibilityRole="header"
							className="font-medium text-muted text-xs"
							numberOfLines={1}
							style={{ height: NAME_HEIGHT, lineHeight: NAME_HEIGHT }}
						>
							{item.title}
						</Text>
					) : (
						<View className="flex-row" style={{ height: CELL }}>
							{item.cells.map((cell) => (
								<CellButton cell={cell} key={cell.key} onPick={onPick} />
							))}
						</View>
					)
				}
			/>
		</>
	);
}

function GroupBar({
	groups,
	onGo,
}: {
	groups: readonly PickerGroup[];
	onGo: (title: string) => void;
}) {
	const muted = useThemeColor("muted");
	const shown = groups.filter(({ cells }) => cells.length > 0);
	// The recently used ones stand before the nine groups of the list.
	const extra = shown.length - GROUP_ICONS.length;
	return (
		<View className="flex-row px-2">
			{shown.map(({ title }, index) => (
				<Pressable
					accessibilityLabel={title}
					accessibilityRole="button"
					className="h-11 flex-1 items-center justify-center rounded-md active:bg-default"
					key={title}
					onPress={() => onGo(title)}
				>
					<Ionicons
						color={muted}
						name={GROUP_ICONS[index - extra] ?? "time-outline"}
						size={20}
					/>
				</Pressable>
			))}
		</View>
	);
}

/** The skin tone of every emoji that takes one, remembered. */
function SkinTones({
	onChange,
	tone,
}: {
	onChange: (tone: string) => void;
	tone: string;
}) {
	return (
		<View className="flex-row justify-center gap-1 py-1">
			{SKIN_TONES.map((one) => {
				const selected = one.tone === tone;
				return (
					<Pressable
						accessibilityLabel={`${one.name} skin tone`}
						accessibilityRole="button"
						accessibilityState={{ selected }}
						aria-pressed={selected}
						className={cn(
							"h-11 w-11 items-center justify-center rounded-md active:opacity-60",
							selected && "bg-default"
						)}
						key={one.name}
						onPress={() => onChange(one.tone)}
					>
						<Text style={{ fontSize: 24, lineHeight: 32 }}>
							{withTone("✋", one.tone)}
						</Text>
					</Pressable>
				);
			})}
		</View>
	);
}

const NO_EMOTES: readonly EmoteItem[] = [];

/** The two parts of the picker, and what a search finds in both. */
function usePickerGroups({
	emoji,
	emotes,
	exclude,
	q,
	recent,
	tab,
	tone,
}: {
	emoji: EmojiGroup[] | null;
	emotes: readonly EmoteItem[];
	exclude?: ReadonlySet<string>;
	q: string;
	/** As they were when the picker opened. */
	recent: readonly string[];
	tab: Tab;
	tone: string;
}): PickerGroup[] {
	return useMemo(() => {
		const free = emotes.filter(({ id }) => !exclude?.has(id));
		if (q) {
			const name = q.toLowerCase().replaceAll(":", "");
			return [
				{
					cells: free
						.filter((emote) => emote.name.toLowerCase().includes(name))
						.slice(0, FOUND_MAX)
						.map(emoteCell),
					title: "Emotes",
				},
				{
					cells: findEmoji(emoji ?? [], name, FOUND_MAX).map((one) =>
						emojiCell(one, tone)
					),
					title: "Emoji",
				},
			];
		}
		if (tab === "emoji") {
			const names = emojiNames(emoji ?? []);
			return [
				{
					cells: recent.map((key) => ({
						key,
						title: names.get(plainEmoji(key)) ?? key,
					})),
					title: RECENT,
				},
				...(emoji ?? []).map(({ items, name }) => ({
					cells: items.map((one) => emojiCell(one, tone)),
					title: name,
				})),
			];
		}
		return [
			{ cells: free.filter((e) => e.mine).map(emoteCell), title: "My Emotes" },
			{
				cells: free.filter((e) => e.isFavourite).map(emoteCell),
				title: "My Favourites",
			},
			{
				cells: free.filter((e) => !(e.mine || e.isFavourite)).map(emoteCell),
				title: "All Emotes",
			},
		];
	}, [emoji, emotes, exclude, q, recent, tab, tone]);
}

/**
 * The site's emotes and the standard emoji in two parts, with one search over
 * both (#6344). Stands in a drawer.
 */
export function EmojiPicker({
	exclude,
	onPick,
}: {
	/** Not offered: the reactions someone gave already. */
	exclude?: ReadonlySet<string>;
	onPick: (emote: EmoteLite) => void;
}) {
	const [tab, setTab] = useState(lastTab);
	const [q, setQ] = useState("");
	const emoji = useEmojiList();
	const emotes = useApi<{ items: EmoteItem[] }>(paths.emotes);
	const { recent, setTone, tone, used } = useEmojiHabits();
	// A pick must not move the others.
	const [last, setLast] = useState(recent);
	if (last.length === 0 && recent.length > 0) {
		setLast(recent);
	}
	const items = emotes.data?.items ?? NO_EMOTES;
	const asked = q.trim();
	const groups = usePickerGroups({
		emoji: emoji.groups,
		emotes: items,
		exclude,
		q: asked,
		recent: last,
		tab,
		tone,
	});

	const pick = (key: string) => {
		const emote = items.find(({ id }) => id === key);
		if (emote) {
			const { id, image, mine, name } = emote;
			onPick({ id, image, mine, name });
			return;
		}
		used(key);
		const names = emojiNames(emoji.groups ?? []);
		onPick({
			id: key,
			image: "",
			mine: false,
			name: names.get(plainEmoji(key)) ?? key,
		});
	};

	const onEmoji = tab === "emoji" && !asked;
	const nothing = groups.every(({ cells }) => cells.length === 0);
	const loading = emotes.loading || !(emoji.groups || emoji.error);
	const part = onEmoji
		? { ...emoji, loading: !(emoji.groups || emoji.error) }
		: { error: emotes.error, loading: emotes.loading, retry: emotes.refresh };
	const waits = asked ? nothing && loading : part.loading;
	return (
		<View className="flex-1 gap-2">
			<View className="gap-2 px-3">
				<Input
					accessibilityLabel="Search emotes and emoji"
					autoCapitalize="none"
					autoCorrect={false}
					className="android:[elevation:0]"
					maxLength={40}
					onChangeText={setQ}
					placeholder="Search emotes and emoji"
					returnKeyType="search"
					value={q}
				/>
				{asked ? null : (
					<Segmented
						onChange={(next) => {
							lastTab = next;
							setTab(next);
						}}
						options={TABS}
						value={tab}
					/>
				)}
			</View>
			{nothing || waits || (part.error && !asked) ? (
				<View className="flex-1">
					<StateView
						compact
						empty={{
							icon: "happy-outline",
							title: asked
								? "Nothing found. Try another word."
								: "No emotes here yet.",
						}}
						error={asked ? null : part.error}
						loading={waits}
						onRetry={part.retry}
					/>
				</View>
			) : (
				<Rows
					groups={groups}
					key={asked || tab}
					onPick={pick}
					withBar={onEmoji}
				/>
			)}
			{onEmoji ? <SkinTones onChange={setTone} tone={tone} /> : null}
		</View>
	);
}

/** The button by a text box that puts an emote or emoji in it. */
export function EmojiButton({
	disabled,
	onInsert,
}: {
	disabled?: boolean;
	/** The emoji itself, or the `:name:` of an emote. */
	onInsert: (text: string) => void;
}) {
	const muted = useThemeColor("muted");
	const [open, setOpen] = useState(false);
	const close = () => setOpen(false);
	return (
		<>
			<Pressable
				accessibilityLabel="Add an emoji"
				accessibilityRole="button"
				accessibilityState={{ disabled, expanded: open }}
				className={cn(
					"h-11 w-11 items-center justify-center rounded-full active:opacity-60",
					disabled && "opacity-50"
				)}
				disabled={disabled}
				onPress={() => setOpen(true)}
			>
				<Ionicons color={muted} name="happy-outline" size={24} />
			</Pressable>
			{open ? (
				<Overlay onClose={close}>
					<DrawerPanel onClose={close} title={PICKER_TITLE}>
						<EmojiPicker
							onPick={(emote) => {
								close();
								onInsert(reactionName(emote));
							}}
						/>
					</DrawerPanel>
				</Overlay>
			) : null}
		</>
	);
}
