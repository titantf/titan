import { Ionicons } from "@expo/vector-icons";
import { Button, cn, Spinner, Switch, useThemeColor } from "heroui-native";
import type { ComponentProps, ReactNode } from "react";
import { useEffect } from "react";
import type { RefreshControlProps } from "react-native";
import {
	AccessibilityInfo,
	Image,
	Platform,
	Pressable,
	RefreshControl,
	Text,
	View,
} from "react-native";

import { SteamSignInButton } from "@/components/steam-sign-in";
import { useSessionStatus } from "@/hooks/use-me";
import { assetUrl, isUnauthorized, itemAssetUrl } from "@/lib/api";
import { progressRatio } from "@/lib/format";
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
 * on reconnect, so there is no retry button.
 */
export function StateView({
	empty,
	error,
	loading,
	offline: offlineProp,
	onRetry,
}: {
	empty?: { description?: string; icon?: IconName; title: string };
	error?: Error | null;
	loading?: boolean;
	offline?: boolean;
	onRetry?: () => void;
}) {
	const muted = useThemeColor("muted");
	let icon: IconName = empty?.icon ?? "file-tray-outline";
	let title = empty?.title ?? "Nothing here yet";
	let description = empty?.description;
	const offline = Boolean(offlineProp) || isOfflineError(error);
	if (offline) {
		icon = "cloud-offline-outline";
		title = OFFLINE_TITLE;
		description = OFFLINE_DESCRIPTION;
	} else if (error) {
		icon = "cloud-offline-outline";
		title = isUnauthorized(error) ? "Sign in required" : "Something went wrong";
		description = isUnauthorized(error)
			? "Sign in with Steam on the Me tab."
			: error.message;
	}
	const announcement =
		!loading && (error || offline)
			? [title, description].filter(Boolean).join(". ")
			: null;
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
				className="items-center justify-center py-16"
			>
				<Spinner />
			</View>
		);
	}
	return (
		<View
			accessibilityLiveRegion="polite"
			className="items-center justify-center gap-2 px-6 py-16"
		>
			<Ionicons color={muted} name={icon} size={28} />
			<Text className="text-foreground text-center font-semibold">{title}</Text>
			{description ? (
				<Text className="text-muted text-center text-sm">{description}</Text>
			) : null}
			{error && onRetry && !offline && !isUnauthorized(error) ? (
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
	const src = assetUrl(uri);
	return (
		<View
			className={cn(
				"bg-surface-tertiary overflow-hidden rounded-full",
				className
			)}
			style={{ height: size, width: size }}
		>
			{src ? (
				<Image
					accessibilityIgnoresInvertColors
					source={{ uri: src }}
					style={{ height: size, width: size }}
				/>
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
		<View className="flex-row items-center justify-between px-4 pt-5 pb-2">
			<Text
				accessibilityRole="header"
				className="text-muted text-xs font-semibold tracking-wider uppercase"
			>
				{children}
			</Text>
			{action}
		</View>
	);
}

export function Stat({
	className,
	label,
	value,
}: {
	className?: string;
	label: string;
	value: string;
}) {
	return (
		<View
			className={cn(
				"border-border bg-surface flex-1 rounded-lg border p-3",
				className
			)}
		>
			<Text className="text-muted text-xs">{label}</Text>
			<Text className="text-foreground mt-1 text-lg font-semibold tabular-nums">
				{value}
			</Text>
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
	onPress,
}: {
	badge?: string;
	external?: boolean;
	hint?: string;
	icon: IconName;
	label: string;
	onPress: () => void;
}) {
	const foreground = useThemeColor("foreground");
	const muted = useThemeColor("muted");
	return (
		<Pressable
			accessibilityHint={
				hint ?? (external ? "Opens in the browser" : undefined)
			}
			accessibilityLabel={badge ? `${label}, ${badge}` : label}
			accessibilityRole={external ? "link" : "button"}
			className="border-border flex-row items-center gap-3 border-b px-4 py-3.5 active:opacity-60"
			onPress={onPress}
		>
			<Ionicons color={foreground} name={icon} size={20} />
			<Text className="text-foreground flex-1">{label}</Text>
			{badge ? (
				<View className="bg-foreground rounded-full px-2 py-0.5">
					<Text className="text-background text-xs font-semibold">{badge}</Text>
				</View>
			) : null}
			<Ionicons
				color={muted}
				name={external ? "open-outline" : "chevron-forward"}
				size={16}
			/>
		</Pressable>
	);
}

export function Separator() {
	return <View className="bg-border h-px" />;
}

/** Item image in a bordered square (inventory, market, trades). */
export function ItemThumb({
	size = 48,
	uri,
}: {
	size?: number;
	uri: string | null | undefined;
}) {
	const src = itemAssetUrl(uri);
	const inner = Math.round(size * 0.83);
	return (
		<View
			className="border-border bg-surface items-center justify-center rounded-md border"
			style={{ height: size, width: size }}
		>
			{src ? (
				<Image
					accessibilityIgnoresInvertColors
					resizeMode="contain"
					source={{ uri: src }}
					style={{ height: inner, width: inner }}
				/>
			) : null}
		</View>
	);
}

/** Segmented control (monochrome): one selected option, announced as tabs. */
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
			className="border-border bg-surface flex-row rounded-lg border p-1"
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
							"flex-1 flex-row items-center justify-center gap-1.5 rounded-md py-2",
							selected ? "bg-foreground" : "active:opacity-60"
						)}
						key={option.value}
						onPress={() => onChange(option.value)}
					>
						<Text
							className={cn(
								"text-sm font-medium",
								selected ? "text-background" : "text-foreground"
							)}
						>
							{option.label}
						</Text>
						{option.badge ? (
							<Text
								className={cn(
									"font-mono text-xs tabular-nums",
									selected ? "text-background" : "text-muted"
								)}
							>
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
			className="bg-surface-tertiary h-1.5 overflow-hidden rounded-full"
		>
			<View
				className="bg-foreground h-full rounded-full"
				style={{ width: `${Math.round(ratio * 100)}%` }}
			/>
		</View>
	);
}

/** Label + description + switch row (settings). */
export function ToggleRow({
	description,
	disabled,
	label,
	onChange,
	value,
}: {
	description?: string;
	disabled?: boolean;
	label: string;
	onChange: (value: boolean) => void;
	value: boolean;
}) {
	return (
		<View className="border-border flex-row items-center gap-3 border-b px-4 py-3">
			<View className="flex-1">
				<Text className="text-foreground">{label}</Text>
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
				"self-start rounded-full border px-2 py-0.5",
				inverted ? "border-foreground bg-foreground" : "border-border"
			)}
		>
			<Text
				className={cn(
					"text-xs font-medium",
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
			<View className="bg-background flex-1">
				<StateView loading />
			</View>
		);
	}
	return (
		<View className="bg-background flex-1 justify-center gap-4 p-6">
			<Text className="text-muted text-center">{message}</Text>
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
		<View className="border-border flex-row items-center justify-between gap-4 border-b px-4 py-3">
			<Text className="text-muted text-sm">{label}</Text>
			{typeof value === "string" || typeof value === "number" ? (
				<Text className="text-foreground flex-shrink text-right text-sm tabular-nums">
					{value}
				</Text>
			) : (
				value
			)}
		</View>
	);
}
