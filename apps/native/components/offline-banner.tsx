import Ionicons from "@expo/vector-icons/Ionicons";
import { onlineManager } from "@tanstack/react-query";
import { useThemeColor } from "heroui-native/hooks";
import { useEffect, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { announceOnIos } from "@/lib/announce";

const BANNER_TEXT =
	"You're offline. Showing saved data; changes send when you reconnect.";

const subscribe = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

export const useOnline = () =>
	useSyncExternalStore(subscribe, isOnline, isOnline);

/**
 * App-wide strip while TanStack's onlineManager (expo-network on native,
 * browser events on web) reports no connection: screens show cached data
 * and edits are queued until the connection is back.
 */
export function OfflineBanner() {
	const online = useOnline();
	const background = useThemeColor("background");
	const insets = useSafeAreaInsets();
	useEffect(() => {
		if (!online) {
			announceOnIos(BANNER_TEXT);
		}
	}, [online]);
	if (online) {
		return null;
	}
	return (
		<View
			accessibilityLiveRegion="polite"
			accessibilityRole="alert"
			className="flex-row items-center justify-center gap-2 bg-foreground px-4 pt-2"
			style={{ paddingBottom: 8 + insets.bottom }}
			testID="offline-banner"
		>
			<Ionicons color={background} name="cloud-offline-outline" size={16} />
			<Text className="shrink font-medium text-background text-xs">
				{BANNER_TEXT}
			</Text>
		</View>
	);
}
