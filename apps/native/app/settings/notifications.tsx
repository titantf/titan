import {
	MAX_PUSH_TOKENS_PER_USER,
	type NotificationPreferences,
	PUSH_CATEGORIES,
	type PushTokenList,
	type UpdateNotificationPreferencesRequest,
} from "@hype/contracts/push";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "heroui-native/button";
import { useToast } from "heroui-native/toast";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	AppState,
	Linking,
	Pressable,
	ScrollView,
	Text,
	View,
} from "react-native";

import { GuildSwitches } from "@/components/guild-switches";
import { NewHere } from "@/components/new-mark";
import { PushDeviceRow } from "@/components/push-device-row";
import {
	Refresh,
	SectionTitle,
	SignInPrompt,
	StateView,
	ToggleRow,
} from "@/components/ui";
import { WishlistSwitches } from "@/components/wishlist-switches";
import { rollback, snapshot } from "@/hooks/optimistic";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useApiMutation } from "@/hooks/use-api-mutation";
import { useUserId } from "@/hooks/use-me";
import { announceOnIos } from "@/lib/announce";
import { mapItems } from "@/lib/cache";
import { formatMinuteOfDay, stepMinuteOfDay } from "@/lib/format";
import {
	CATEGORY_LABELS,
	deviceTimeZone,
	mergePreferences,
} from "@/lib/notification-prefs";
import {
	getPushPermission,
	isPushOptedOut,
	isThisDevice,
	markDeviceOptedOut,
	optOutThisDevice,
	type PushPermission,
	requestPushPermission,
	syncPushRegistration,
} from "@/lib/push";
import { keys, paths } from "@/lib/query-keys";
import { debounce } from "@/lib/serial";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const STEP_MINUTES = 30;
/** One PATCH after the user stops tapping a stepper. */
const STEPPER_DEBOUNCE_MS = 600;

/**
 * PATCH the preferences. Edits run one at a time in tap order (scope), and
 * only the last response of a burst is written into the cache, so a quick
 * second toggle is never flipped back by the first one's answer.
 */
function useUpdatePrefs() {
	const queryClient = useQueryClient();
	return useApiMutation<
		UpdateNotificationPreferencesRequest,
		NotificationPreferences,
		Awaited<ReturnType<typeof snapshot>>
	>({
		onError: (_error, _patch, saved) => rollback(queryClient, saved),
		onMutate: async (patch) => {
			const saved = await snapshot(queryClient, [keys.notificationPrefs()]);
			queryClient.setQueryData<NotificationPreferences>(
				keys.notificationPrefs(),
				(prefs) => (prefs ? mergePreferences(prefs, patch) : prefs)
			);
			return saved;
		},
		onSuccess: (prefs, _patch, { latest }) => {
			if (latest) {
				queryClient.setQueryData(keys.notificationPrefs(), prefs);
			}
		},
		request: (body) => ({
			body,
			method: "PATCH",
			path: paths.notificationPrefs,
		}),
		scope: "notification-prefs",
	});
}

/**
 * Remove a device. Removing this phone also turns push off here until the
 * user turns it back on, or the next start would register it again.
 */
function useRemoveDevice(onThisDeviceRemoved: () => void) {
	const queryClient = useQueryClient();
	return useApiMutation<
		string,
		{ removed: boolean },
		Awaited<ReturnType<typeof snapshot>>
	>({
		invalidate: () => [keys.pushTokens()],
		onError: (_error, id, saved) => {
			rollback(queryClient, saved);
			markDeviceOptedOut(id, false);
		},
		onMutate: async (id) => {
			await markDeviceOptedOut(id, true);
			const saved = await snapshot(queryClient, [keys.pushTokens()]);
			queryClient.setQueryData<PushTokenList>(keys.pushTokens(), (data) =>
				mapItems(data, (d) => (d.id === id ? null : d))
			);
			return saved;
		},
		onSuccess: (_result, id) => {
			isThisDevice(id)
				.then(async (own) => {
					if (own) {
						await optOutThisDevice();
						onThisDeviceRemoved();
					}
				})
				.catch(() => undefined);
		},
		request: (id) => ({ method: "DELETE", path: paths.pushToken(id) }),
		successMessage: () => "Device removed",
	});
}

/** OS permission state, re-read when the app returns from the Settings app. */
function usePermission() {
	const [permission, setPermission] = useState<PushPermission | null>(null);
	const read = useCallback(() => {
		getPushPermission()
			.then(setPermission)
			.catch(() => setPermission("unsupported"));
	}, []);
	useEffect(() => {
		read();
		const sub = AppState.addEventListener("change", (status) => {
			if (status === "active") {
				read();
			}
		});
		return () => sub.remove();
	}, [read]);
	return { permission, read, setPermission };
}

/** Push was turned off for this phone (removed from the device list). */
function useOptedOut() {
	const [optedOut, setOptedOut] = useState(false);
	useEffect(() => {
		isPushOptedOut()
			.then(setOptedOut)
			.catch(() => undefined);
	}, []);
	return [optedOut, setOptedOut] as const;
}

function PermissionCard({
	noDevices,
	onOptedIn,
	optedOut,
}: {
	/** No phone gets pushes, so this one is not registered either. */
	noDevices: boolean;
	onOptedIn: () => void;
	optedOut: boolean;
}) {
	const queryClient = useQueryClient();
	const { toast } = useToast();
	const { permission, setPermission } = usePermission();
	const [busy, setBusy] = useState(false);

	const enable = async () => {
		setBusy(true);
		try {
			const next = await requestPushPermission();
			setPermission(next);
			if (next === "granted") {
				// The user asked for push here: also undo a "removed" phone.
				const result = await syncPushRegistration({ force: true });
				onOptedIn();
				await queryClient.invalidateQueries({ queryKey: keys.pushTokens() });
				if (result?.evicted) {
					const label = `Your least used device stopped getting pushes (limit ${MAX_PUSH_TOKENS_PER_USER}).`;
					announceOnIos(label);
					toast.show({ label });
				}
			}
		} catch (error) {
			const label =
				error instanceof Error ? error.message : "Could not enable push";
			announceOnIos(label);
			toast.show({ label, variant: "danger" });
		} finally {
			setBusy(false);
		}
	};

	if (permission === "granted" && (optedOut || noDevices)) {
		return (
			<View className="mx-4 mt-4 gap-3 rounded-lg border border-border bg-surface p-4">
				<Text className="text-foreground text-sm">
					{optedOut
						? "This phone was removed from your devices and gets no pushes."
						: "This phone gets no pushes yet."}
				</Text>
				<Button isDisabled={busy} onPress={enable}>
					<Button.Label>Turn on push on this phone</Button.Label>
				</Button>
			</View>
		);
	}
	if (permission === null || permission === "granted") {
		return null;
	}
	const copy: Record<Exclude<PushPermission, "granted">, string> = {
		denied:
			"Notifications are turned off for titan.tf in your phone's settings.",
		undetermined:
			"Get trade offers, seeding alerts and event reminders on this phone.",
		unsupported:
			"Push notifications are not available on this device or build.",
	};
	return (
		<View className="mx-4 mt-4 gap-3 rounded-lg border border-border bg-surface p-4">
			<Text className="text-foreground text-sm">{copy[permission]}</Text>
			{permission === "undetermined" ? (
				<Button isDisabled={busy} onPress={enable}>
					<Button.Label>Turn on push notifications</Button.Label>
				</Button>
			) : null}
			{permission === "denied" ? (
				<Button onPress={() => Linking.openSettings()} variant="secondary">
					<Button.Label>Open settings</Button.Label>
				</Button>
			) : null}
		</View>
	);
}

/**
 * Minute-of-day stepper. Taps update the shown value at once; the change is
 * sent once, STEPPER_DEBOUNCE_MS after the last tap (not one PATCH per tap).
 */
function TimeStepper({
	label,
	onChange,
	value: saved,
}: {
	label: string;
	onChange: (value: number) => void;
	value: number;
}) {
	const [draft, setDraft] = useState<number | null>(null);
	const latest = useRef(onChange);
	useEffect(() => {
		latest.current = onChange;
	});
	const send = useMemo(
		() =>
			debounce((next: number) => {
				latest.current(next);
				setDraft(null);
			}, STEPPER_DEBOUNCE_MS),
		[]
	);
	// Leaving the screen sends the last value instead of dropping it.
	useEffect(() => () => send.flush(), [send]);
	const value = draft ?? saved;
	const step = (minutes: number) => {
		const next = stepMinuteOfDay(value, minutes);
		setDraft(next);
		send(next);
	};
	return (
		<View
			accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
			accessibilityLabel={label}
			accessibilityRole="adjustable"
			accessibilityValue={{ text: formatMinuteOfDay(value) }}
			accessible
			className="flex-row items-center justify-between border-border border-b px-4 py-2"
			onAccessibilityAction={(event) =>
				step(
					event.nativeEvent.actionName === "increment"
						? STEP_MINUTES
						: -STEP_MINUTES
				)
			}
		>
			<Text className="text-foreground">{label}</Text>
			<View className="flex-row items-center gap-1">
				<Pressable
					accessibilityLabel={`${label}: ${STEP_MINUTES} minutes earlier`}
					accessibilityRole="button"
					className="px-3 py-2 active:opacity-60"
					onPress={() => step(-STEP_MINUTES)}
				>
					<Text className="font-semibold text-foreground text-lg">−</Text>
				</Pressable>
				<Text className="min-w-14 text-center text-foreground tabular-nums">
					{formatMinuteOfDay(value)}
				</Text>
				<Pressable
					accessibilityLabel={`${label}: ${STEP_MINUTES} minutes later`}
					accessibilityRole="button"
					className="px-3 py-2 active:opacity-60"
					onPress={() => step(STEP_MINUTES)}
				>
					<Text className="font-semibold text-foreground text-lg">+</Text>
				</Pressable>
			</View>
		</View>
	);
}

export default function NotificationSettingsScreen() {
	const userId = useUserId();
	const prefs = useApi<NotificationPreferences>(
		userId ? paths.notificationPrefs : null
	);
	const devices = useApi<PushTokenList>(userId ? paths.pushTokens : null);
	const update = useUpdatePrefs();
	const [optedOut, setOptedOut] = useOptedOut();
	const removeDevice = useRemoveDevice(() => setOptedOut(true));
	const pull = usePullToRefresh(prefs.refresh, devices.refresh);

	if (!userId) {
		return (
			<SignInPrompt message="Sign in to choose which notifications you get." />
		);
	}
	const { data } = prefs;
	const zone = deviceTimeZone();
	const quiet = data?.quietHours;
	const setQuiet = (
		patch: NonNullable<UpdateNotificationPreferencesRequest["quietHours"]>
	) =>
		update.mutate({
			quietHours: { ...patch, timezone: zone || patch.timezone },
		});

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
		>
			<PermissionCard
				noDevices={devices.data?.items.length === 0}
				onOptedIn={() => setOptedOut(false)}
				optedOut={optedOut}
			/>
			{data && quiet ? (
				<>
					<SectionTitle>Push</SectionTitle>
					<View className="border-border border-t">
						<ToggleRow
							anchor="setting-phone-notifications"
							description="On every signed-in device. Notifications always stay in your inbox."
							label="Push notifications"
							onChange={(value) => update.mutate({ push: value })}
							value={data.push}
						/>
					</View>

					<SectionTitle>Reminders</SectionTitle>
					<View className="border-border border-t">
						<ToggleRow
							anchor="setting-event-reminders"
							description="30 minutes before an event you answered Going or Maybe. Off: no reminder in your inbox either."
							label="Event reminders"
							onChange={(value) => update.mutate({ eventReminders: value })}
							value={data.eventReminders}
						/>
						<ToggleRow
							anchor="setting-storm-reminders"
							description="10 minutes before each Overcharge Storm. Off: no reminder in your inbox either."
							label="Storm reminders"
							onChange={(value) => update.mutate({ stormReminders: value })}
							value={data.stormReminders}
						/>
					</View>

					<SectionTitle>Votes</SectionTitle>
					<View className="border-border border-t">
						<ToggleRow
							anchor="setting-new-votes"
							description="In your inbox when a community vote opens, or when someone you follow posts a poll in the forum."
							label="New votes"
							onChange={(value) => update.mutate({ newVotes: value })}
							value={data.newVotes}
						/>
						<ToggleRow
							anchor="setting-vote-results"
							description="In your inbox when a vote or poll you voted in closes."
							label="Vote results"
							onChange={(value) => update.mutate({ voteResults: value })}
							value={data.voteResults}
						/>
					</View>

					<WishlistSwitches onChange={update.mutate} prefs={data} />
					<GuildSwitches onChange={update.mutate} prefs={data} />

					<SectionTitle action={<NewHere anchor="notification-topics" />}>
						Categories
					</SectionTitle>
					<View className="border-border border-t">
						{PUSH_CATEGORIES.map((category) => (
							<ToggleRow
								description={CATEGORY_LABELS[category].description}
								key={category}
								label={CATEGORY_LABELS[category].label}
								onChange={(value) =>
									update.mutate({ categories: { [category]: value } })
								}
								value={data.categories[category]}
							/>
						))}
					</View>

					<SectionTitle>Quiet hours</SectionTitle>
					<View className="border-border border-t">
						<ToggleRow
							description={`No notifications on your phone, in the browser or the launcher between ${formatMinuteOfDay(quiet.start)} and ${formatMinuteOfDay(quiet.end)}. They stay in your inbox.`}
							label="Quiet hours"
							onChange={(enabled) => setQuiet({ enabled })}
							value={quiet.enabled}
						/>
						{quiet.enabled ? (
							<>
								<TimeStepper
									label="From"
									onChange={(start) => setQuiet({ start })}
									value={quiet.start}
								/>
								<TimeStepper
									label="Until"
									onChange={(end) => setQuiet({ end })}
									value={quiet.end}
								/>
								<Text className="px-4 pt-2 text-muted text-xs">
									Time zone:{" "}
									{quiet.timezone || zone || "your profile's time zone"}
								</Text>
							</>
						) : null}
					</View>
				</>
			) : (
				<StateView
					error={prefs.error}
					loading={prefs.loading}
					onRetry={prefs.refresh}
				/>
			)}

			<SectionTitle>Devices</SectionTitle>
			{(devices.data?.items.length ?? 0) > 0 ? (
				<View className="border-border border-t">
					{devices.data?.items.map((device) => (
						<PushDeviceRow
							device={device}
							key={device.id}
							onRemove={() => removeDevice.mutate(device.id)}
						/>
					))}
				</View>
			) : (
				<StateView
					empty={{
						description: "Turn on push notifications to add this phone.",
						icon: "phone-portrait-outline",
						title: "No devices get pushes",
					}}
					error={devices.error}
					loading={devices.loading}
					onRetry={devices.refresh}
				/>
			)}
		</ScrollView>
	);
}
