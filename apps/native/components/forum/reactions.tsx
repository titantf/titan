import Ionicons from "@expo/vector-icons/Ionicons";
import { HEART_REACTION } from "@hype/contracts/emoji";
import type { EmoteLite, ReactionGroup } from "@hype/contracts/forum";
import {
	type OwnReaction,
	TRAY_REACTIONS,
	whoReacted,
} from "@hype/contracts/reaction-state";
import * as Haptics from "expo-haptics";
import { useThemeColor } from "heroui-native/hooks";
import { cn } from "heroui-native/utils";
import { type ReactNode, useMemo, useRef, useState } from "react";
import {
	Platform,
	Pressable,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { DrawerPanel, Overlay } from "@/components/bottom-drawer";
import { LightImage } from "@/components/light-image";
import { assetUrl } from "@/lib/api";
import { showAlert } from "@/lib/dialog";
import { plural } from "@/lib/format";
import { type Box, TRAY_GAP, trayPlace } from "@/lib/reactions";

import { EmojiPicker, PICKER_TITLE } from "./emoji-picker";

/** As long as on the website. */
const HOLD_MS = 400;
const CELL = 44;
const PAD = 4;
const RISE_MS = 220;
const STAGGER_MS = 25;

/** An emoji, or the picture of an emote. */
function Glyph({ emote, size }: { emote: EmoteLite; size: number }) {
	const uri = assetUrl(emote.image);
	return uri ? (
		<LightImage
			art={{ original: uri, small: null }}
			resizeMode="contain"
			style={{ height: size, width: size }}
		/>
	) : (
		<Text style={{ fontSize: size * 0.9, lineHeight: Math.round(size * 1.25) }}>
			{emote.id}
		</Text>
	);
}

/** What the tray was opened for. */
export interface ReactionTarget {
	/** The button it stands over. */
	anchor: Box;
	/** The comment; null: the thread itself. */
	commentId: string | null;
	groups: readonly ReactionGroup[];
	/** The heart of the row, if it has one: the tray's heart is that one. */
	liked?: boolean;
}

function Tray({
	mine,
	onMore,
	onPick,
	target,
}: {
	mine: (emote: EmoteLite) => boolean;
	onMore: () => void;
	onPick: (reaction: OwnReaction) => void;
	target: ReactionTarget;
}) {
	const foreground = useThemeColor("foreground");
	const insets = useSafeAreaInsets();
	const { width } = useWindowDimensions();
	const count = TRAY_REACTIONS.length + 1;
	// On the narrowest phones the buttons share what there is.
	const cell = Math.min(
		CELL,
		Math.floor((width - 2 * (TRAY_GAP + PAD)) / count)
	);
	const place = trayPlace(
		target.anchor,
		{ height: CELL + 2 * PAD, width: cell * count + 2 * PAD },
		{ top: insets.top, width }
	);
	const rise = (index: number) =>
		ZoomIn.duration(RISE_MS).delay(index * STAGGER_MS);
	return (
		<View
			accessibilityViewIsModal
			className="absolute flex-row rounded-full border border-border bg-surface shadow-lg"
			style={{ ...place, padding: PAD }}
		>
			{TRAY_REACTIONS.map((emote, index) => {
				const given = mine(emote);
				return (
					<Animated.View entering={rise(index)} key={emote.id}>
						<Pressable
							accessibilityLabel={emote.name}
							accessibilityRole="button"
							accessibilityState={{ selected: given }}
							aria-pressed={given}
							className={cn(
								"items-center justify-center rounded-full active:opacity-60",
								given && "bg-background"
							)}
							onPress={() => onPick({ emote, reacted: !given })}
							style={{ height: CELL, width: cell }}
						>
							<Glyph emote={emote} size={28} />
						</Pressable>
					</Animated.View>
				);
			})}
			<Animated.View entering={rise(count - 1)}>
				<Pressable
					accessibilityLabel="More reactions"
					accessibilityRole="button"
					className="items-center justify-center rounded-full active:opacity-60"
					onPress={onMore}
					style={{ height: CELL, width: cell }}
				>
					<Ionicons color={foreground} name="add" size={24} />
				</Pressable>
			</Animated.View>
		</View>
	);
}

/**
 * The reaction tray and, behind its plus, the full picker (#6345). One for the
 * whole screen, drawn beside its list: a row can leave the list meanwhile.
 */
export function ReactionOverlay({
	onClose,
	onLike,
	onReact,
	target,
}: {
	onClose: () => void;
	onLike: (commentId: string, liked: boolean) => void;
	onReact: (commentId: string | null, reaction: OwnReaction) => void;
	target: ReactionTarget;
}) {
	const [all, setAll] = useState(false);
	const { commentId, groups, liked } = target;
	const own = useMemo(
		() => new Set(groups.filter((g) => g.mine).map((g) => g.emote.id)),
		[groups]
	);
	const isHeart = (emote: EmoteLite) =>
		liked !== undefined && emote.id === HEART_REACTION;
	const pick = ({ emote, reacted }: OwnReaction) => {
		onClose();
		if (commentId !== null && isHeart(emote)) {
			if (reacted !== liked) {
				onLike(commentId, reacted);
			}
			return;
		}
		onReact(commentId, { emote, reacted });
	};
	return (
		<Overlay onClose={onClose}>
			{all ? (
				<DrawerPanel onClose={onClose} title={PICKER_TITLE}>
					<EmojiPicker
						exclude={own}
						onPick={(emote) => pick({ emote, reacted: true })}
					/>
				</DrawerPanel>
			) : (
				<>
					<Pressable
						accessibilityLabel="Close"
						accessibilityRole="button"
						onPress={onClose}
						style={StyleSheet.absoluteFill}
					/>
					<Tray
						mine={(emote) =>
							isHeart(emote) ? liked === true : own.has(emote.id)
						}
						onMore={() => setAll(true)}
						onPick={pick}
						target={target}
					/>
				</>
			)}
		</Overlay>
	);
}

/** Opens the tray over the button that `ref` is on. */
function useOpener(onOpen: ((anchor: Box) => void) | undefined) {
	const ref = useRef<View>(null);
	return {
		open: onOpen
			? () =>
					ref.current?.measureInWindow((x, y, width, height) =>
						onOpen({ height, width, x, y })
					)
			: undefined,
		ref,
	};
}

function Heart({
	count,
	liked,
	onOpen,
	onToggle,
}: {
	count: number;
	liked: boolean;
	/** Absent: holding the heart does nothing special. */
	onOpen?: (anchor: Box) => void;
	onToggle: () => void;
}) {
	const [danger, muted] = useThemeColor(["danger", "muted"]);
	const { open, ref } = useOpener(onOpen);
	return (
		<Pressable
			accessibilityHint={open ? "Hold it for more reactions" : undefined}
			accessibilityLabel={[
				liked ? "Unlike" : "Like",
				count > 0 ? plural(count, "like") : null,
			]
				.filter(Boolean)
				.join(", ")}
			accessibilityRole="button"
			accessibilityState={{ selected: liked }}
			aria-pressed={liked}
			className="h-11 min-w-11 flex-row items-center gap-1.5 active:opacity-60"
			delayLongPress={HOLD_MS}
			// After a hold there is no press: letting go does not like as well.
			onLongPress={
				open
					? () => {
							if (Platform.OS !== "web") {
								Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
									() => undefined
								);
							}
							open();
						}
					: undefined
			}
			onPress={onToggle}
			ref={ref}
		>
			<Ionicons
				color={liked ? danger : muted}
				name={liked ? "heart" : "heart-outline"}
				size={20}
			/>
			{count > 0 ? (
				<Text className="text-muted text-xs tabular-nums">{count}</Text>
			) : null}
		</Pressable>
	);
}

/** Opens the tray without a hold: for a screen reader, and for a thread. */
function ReactButton({
	label,
	onOpen,
}: {
	label: string;
	onOpen: (anchor: Box) => void;
}) {
	const muted = useThemeColor("muted");
	const { open, ref } = useOpener(onOpen);
	return (
		<Pressable
			accessibilityLabel={label}
			accessibilityRole="button"
			className="h-11 min-w-11 items-center justify-center active:opacity-60"
			onPress={open}
			ref={ref}
		>
			<Ionicons color={muted} name="happy-outline" size={20} />
		</Pressable>
	);
}

/** The reactions there with their counts; a hold says who gave one. */
function Chips({
	groups,
	onReact,
}: {
	groups: readonly ReactionGroup[];
	/** Absent: they are read-only, and a tap says who reacted too. */
	onReact?: (reaction: OwnReaction) => void;
}) {
	if (groups.length === 0) {
		return null;
	}
	return (
		<View className="flex-row flex-wrap gap-x-1.5">
			{groups.map((group) => {
				const { count, emote, mine } = group;
				const who = () => showAlert("Reactions", whoReacted(group));
				return (
					<Pressable
						accessibilityHint={onReact ? "Hold it to see who" : undefined}
						accessibilityLabel={`${plural(count, "reaction")}: ${whoReacted(group)}`}
						accessibilityRole="button"
						accessibilityState={{ selected: mine }}
						aria-pressed={mine}
						// 44 high to a finger, the chip in it is smaller.
						className="h-11 min-w-11 justify-center active:opacity-60"
						delayLongPress={HOLD_MS}
						key={emote.id}
						onLongPress={who}
						onPress={onReact ? () => onReact({ emote, reacted: !mine }) : who}
					>
						<View
							className={cn(
								"h-8 flex-row items-center justify-center gap-1 rounded-full px-2.5",
								mine ? "bg-foreground" : "bg-default"
							)}
						>
							<Glyph emote={emote} size={17} />
							<Text
								className={cn(
									"text-xs tabular-nums",
									mine ? "text-background" : "text-foreground"
								)}
							>
								{count}
							</Text>
						</View>
					</Pressable>
				);
			})}
		</View>
	);
}

/**
 * The row under a comment or a thread: its heart, a button for reactions, what
 * else there is to do (`children`), and the reactions under it.
 */
export function ReactionRow({
	children,
	groups = [],
	heart,
	label,
	onOpen,
	onReact,
}: {
	children?: ReactNode;
	groups?: readonly ReactionGroup[];
	/** A thread has none. `onToggle` absent: the count only. */
	heart?: { count: number; liked: boolean; onToggle?: () => void };
	/** The react button's name for a screen reader. */
	label: string;
	/** Absent, as `onReact`: the viewer cannot react here. */
	onOpen?: (anchor: Box) => void;
	onReact?: (reaction: OwnReaction) => void;
}) {
	return (
		<View>
			<View className="flex-row items-center gap-3">
				{heart?.onToggle ? (
					<Heart
						count={heart.count}
						liked={heart.liked}
						onOpen={onOpen}
						onToggle={heart.onToggle}
					/>
				) : null}
				{heart && !heart.onToggle && heart.count > 0 ? (
					<Text className="text-muted text-xs">
						{plural(heart.count, "like")}
					</Text>
				) : null}
				{onOpen ? <ReactButton label={label} onOpen={onOpen} /> : null}
				{children}
			</View>
			<Chips groups={groups} onReact={onReact} />
		</View>
	);
}
