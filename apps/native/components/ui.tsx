import Ionicons from "@expo/vector-icons/Ionicons";
import {
	type DrawableItem,
	itemArtKind,
	paintedArt,
} from "@hype/contracts/item-art";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Spinner } from "heroui-native/spinner";
import { Switch } from "heroui-native/switch";
import { cn } from "heroui-native/utils";
import { type ComponentProps, type ReactNode, useEffect } from "react";
import {
	AccessibilityInfo,
	Platform,
	Pressable,
	RefreshControl,
	type RefreshControlProps,
	Text,
	View,
} from "react-native";

import { DrawnItemArt } from "@/components/item-art";
import { LightImage } from "@/components/light-image";
import { NewHere, RowMark, RowPill } from "@/components/new-mark";
import { SteamSignInButton } from "@/components/steam-sign-in";
import { useSessionStatus } from "@/hooks/use-me";
import {
	avatarArt,
	failureText,
	isNotFound,
	isUnauthorized,
	itemArt,
} from "@/lib/api";
import { progressRatio } from "@/lib/format";
import { type NewIn, withNews } from "@/lib/new-marks";
import {
	isOfflineError,
	OFFLINE_DESCRIPTION,
	OFFLINE_TITLE,
} from "@/lib/offline";

type IconName = ComponentProps<typeof Ionicons>["name"];

/**
 * Pull-to-refresh control themed for the monochrome palette.
 *
 * On Android and web, ScrollView clones its `refreshControl` with `style` and
 * the scroll view itself as `children` — forward every prop, or the list
 * never mounts.
 */
export function Refresh({
	onRefresh,
	refreshing,
	...props
}: RefreshControlProps) {
	const foreground = useThemeColor("foreground");
	return (
		<RefreshControl
			{...props}
			colors={[foreground]}
			onRefresh={onRefresh}
			refreshing={refreshing}
			tintColor={foreground}
		/>
	);
}

/**
 * Loading / offline / error (+ retry) / empty placeholder for lists and
 * screens. A read that waits for the network with nothing cached arrives as
 * an `OfflineError` from `useApi` (or pass `offline`): it resumes by itself
 * on reconnect, so there is no retry button; nor is there one for something
 * that was deleted. `compact` is for one section among others.
 */
export function StateView({
	compact,
	empty,
	error,
	loading,
	offline: offlineProp,
	onRetry,
}: {
	compact?: boolean;
	empty?: { description?: string; icon?: IconName; title: string };
	error?: Error | null;
	loading?: boolean;
	offline?: boolean;
	onRetry?: () => void;
}) {
	const muted = useThemeColor("muted");
	const space = compact ? "py-6" : "py-16";
	let icon: IconName = empty?.icon ?? "file-tray-outline";
	let title = empty?.title ?? "Nothing here yet";
	let description = empty?.description;
	const offline = Boolean(offlineProp) || isOfflineError(error);
	if (offline) {
		icon = "cloud-offline-outline";
		title = OFFLINE_TITLE;
		description = OFFLINE_DESCRIPTION;
	} else if (isNotFound(error)) {
		icon = "file-tray-outline";
		title = "No longer here";
		description = error?.message;
	} else if (error) {
		icon = "cloud-offline-outline";
		title = isUnauthorized(error) ? "Sign in required" : "Something went wrong";
		description = isUnauthorized(error)
			? "Sign in with Steam on the Me tab."
			: failureText(error);
	}
	const announcement =
		!loading && (error || offline)
			? [title, description].filter(Boolean).join(". ")
			: null;
	const canRetry = !(offline || isUnauthorized(error) || isNotFound(error));
	useEffect(() => {
		// Android reads the live region below; iOS needs an explicit announcement.
		if (announcement && Platform.OS === "ios") {
			AccessibilityInfo.announceForAccessibility(announcement);
		}
	}, [announcement]);
	if (loading) {
		return (
			<View
				accessibilityLabel="Loading"
				accessibilityRole="progressbar"
				accessible
				className={cn("items-center justify-center", space)}
			>
				<Spinner />
			</View>
		);
	}
	return (
		<View
			accessibilityLiveRegion="polite"
			className={cn("items-center justify-center gap-2 px-6", space)}
		>
			<Ionicons color={muted} name={icon} size={28} />
			<Text className="text-center font-semibold text-foreground">{title}</Text>
			{description ? (
				<Text className="text-center text-muted text-sm">{description}</Text>
			) : null}
			{error && onRetry && canRetry ? (
				<Button
					className="mt-2"
					onPress={onRetry}
					size="sm"
					variant="secondary"
				>
					<Button.Label>Try again</Button.Label>
				</Button>
			) : null}
		</View>
	);
}

export type { IconName };

export function Avatar({
	className,
	size = 32,
	uri,
}: {
	className?: string;
	size?: number;
	uri: string | null | undefined;
}) {
	const art = avatarArt(uri, size);
	return (
		<View
			className={cn(
				"overflow-hidden rounded-full bg-surface-tertiary",
				className
			)}
			style={{ height: size, width: size }}
		>
			{art ? (
				<LightImage art={art} style={{ height: size, width: size }} />
			) : null}
		</View>
	);
}

export function SectionTitle({
	action,
	children,
}: {
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<View className="flex-row items-center justify-between gap-3 px-4 pt-5 pb-2">
			<Text
				accessibilityRole="header"
				className="shrink font-semibold text-muted text-xs uppercase tracking-wider"
			>
				{children}
			</Text>
			{action}
		</View>
	);
}

/** Tappable list row: a chevron, or an external-link icon for `external` (opens outside the app). */
export function LinkRow({
	badge,
	external,
	hint,
	icon,
	label,
	mark = null,
	onPress,
}: {
	badge?: string;
	external?: boolean;
	hint?: string;
	icon: IconName;
	label: string;
	mark?: NewIn;
	onPress: () => void;
}) {
	const foreground = useThemeColor("foreground");
	const muted = useThemeColor("muted");
	return (
		<Pressable
			accessibilityHint={
				hint ?? (external ? "Opens in the browser" : undefined)
			}
			accessibilityLabel={withNews(badge ? `${label}, ${badge}` : label, mark)}
			accessibilityRole={external ? "link" : "button"}
			className="flex-row items-center gap-3 border-border border-b px-4 py-3.5 active:opacity-60"
			onPress={onPress}
		>
			<Ionicons color={foreground} name={icon} size={20} />
			<Text className="flex-1 text-foreground">{label}</Text>
			<RowMark counted={Boolean(badge)} mark={mark} />
			{badge ? <RowPill>{badge}</RowPill> : null}
			<Ionicons
				color={muted}
				name={external ? "open-outline" : "chevron-forward"}
				size={16}
			/>
		</Pressable>
	);
}

/**
 * Item image in a square (inventory, market, trades): the picture the
 * website shows, also for the items it draws itself (#2245).
 */
export function ItemThumb({
	item,
	size = 48,
}: {
	item: (DrawableItem & { quality?: string | null }) | null | undefined;
	size?: number;
}) {
	const inner = Math.round(size * 0.83);
	const kind = item ? itemArtKind(item) : null;
	const art =
		item && !kind
			? itemArt(paintedArt(item.image, item.name) ?? item.image, size)
			: null;
	return (
		<View
			className="items-center justify-center rounded-md bg-surface"
			style={{ height: size, width: size }}
		>
			{item && kind ? (
				<DrawnItemArt item={item} kind={kind} size={inner} />
			) : null}
			{art ? (
				<LightImage
					art={art}
					resizeMode="contain"
					style={{ height: inner, width: inner }}
				/>
			) : null}
		</View>
	);
}

/** Segmented control: a light fill on a grey track, announced as tabs. */
export function Segmented<T extends string>({
	onChange,
	options,
	value,
}: {
	onChange: (value: T) => void;
	options: { badge?: number; label: string; value: T }[];
	value: T;
}) {
	return (
		<View
			accessibilityRole="tablist"
			className="flex-row rounded-lg bg-default p-1"
		>
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<Pressable
						accessibilityLabel={
							option.badge ? `${option.label}, ${option.badge}` : option.label
						}
						accessibilityRole="tab"
						accessibilityState={{ selected }}
						// react-native-web maps only the aria-* prop to the DOM.
						aria-selected={selected}
						className={cn(
							"min-h-11 flex-1 flex-row flex-wrap content-center items-center justify-center gap-x-1.5 rounded-md py-2",
							selected ? "bg-background" : "active:opacity-60"
						)}
						key={option.value}
						onPress={() => onChange(option.value)}
					>
						<Text
							className={cn(
								"shrink text-center font-medium text-sm",
								selected ? "text-foreground" : "text-muted"
							)}
						>
							{option.label}
						</Text>
						{option.badge ? (
							<Text className="text-muted text-xs tabular-nums">
								{option.badge}
							</Text>
						) : null}
					</Pressable>
				);
			})}
		</View>
	);
}

/** Thin progress bar with an accessible value. */
export function ProgressBar({
	goal,
	label,
	progress,
}: {
	goal: number;
	label: string;
	progress: number;
}) {
	const ratio = progressRatio(progress, goal);
	return (
		<View
			accessibilityLabel={label}
			accessibilityRole="progressbar"
			accessibilityValue={{ max: goal, min: 0, now: Math.min(progress, goal) }}
			className="h-1.5 overflow-hidden rounded-full bg-surface-tertiary"
		>
			<View
				className="h-full rounded-full bg-foreground"
				style={{ width: `${Math.round(ratio * 100)}%` }}
			/>
		</View>
	);
}

/** Label + description + switch row (settings); `anchor`: its id on the website, for "New". */
export function ToggleRow({
	anchor,
	description,
	disabled,
	label,
	onChange,
	value,
}: {
	anchor?: string;
	description?: string;
	disabled?: boolean;
	label: string;
	onChange: (value: boolean) => void;
	value: boolean;
}) {
	return (
		<View className="flex-row items-center gap-3 border-border border-b px-4 py-3">
			<View className="flex-1">
				<View className="flex-row items-center gap-2">
					<Text className="shrink text-foreground">{label}</Text>
					{anchor ? <NewHere anchor={anchor} /> : null}
				</View>
				{description ? (
					<Text className="text-muted text-xs">{description}</Text>
				) : null}
			</View>
			<Switch
				accessibilityHint={description}
				accessibilityLabel={label}
				isDisabled={disabled}
				isSelected={value}
				onSelectedChange={onChange}
			/>
		</View>
	);
}

/** Small monochrome pill (status, counts). */
export function Pill({
	children,
	inverted,
}: {
	children: ReactNode;
	inverted?: boolean;
}) {
	return (
		<View
			className={cn(
				"self-start rounded-full px-2 py-0.5",
				inverted ? "bg-foreground" : "bg-default"
			)}
		>
			<Text
				className={cn(
					"font-medium text-xs",
					inverted ? "text-background" : "text-muted"
				)}
			>
				{children}
			</Text>
		</View>
	);
}

/**
 * Signed-out placeholder with the Steam button. While the session is still
 * loading (cold start, push-tap launch) it shows a spinner instead, so a
 * signed-in user never sees — or taps — "Sign in" for a moment.
 */
export function SignInPrompt({ message }: { message: string }) {
	const session = useSessionStatus();
	if (session.status === "pending") {
		return (
			<View className="flex-1 bg-background">
				<StateView loading />
			</View>
		);
	}
	return (
		<View className="flex-1 justify-center gap-4 bg-background p-6">
			<Text className="text-center text-muted">{message}</Text>
			<SteamSignInButton />
		</View>
	);
}

/** "Load more" footer for cursor lists. */
export function LoadMore({
	hasMore,
	loading,
	onPress,
}: {
	hasMore: boolean;
	loading: boolean;
	onPress: () => void;
}) {
	if (loading) {
		return (
			<View className="items-center py-4">
				<Spinner />
			</View>
		);
	}
	if (!hasMore) {
		return null;
	}
	return (
		<View className="items-center py-4">
			<Button onPress={onPress} size="sm" variant="ghost">
				<Button.Label>Load more</Button.Label>
			</Button>
		</View>
	);
}

/** Key/value line for detail screens. */
export function InfoRow({ label, value }: { label: string; value: ReactNode }) {
	return (
		<View className="flex-row items-center justify-between gap-4 border-border border-b px-4 py-3">
			<Text className="text-muted text-sm">{label}</Text>
			{typeof value === "string" || typeof value === "number" ? (
				<Text className="flex-shrink text-right text-foreground text-sm tabular-nums">
					{value}
				</Text>
			) : (
				value
			)}
		</View>
	);
}
