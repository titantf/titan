import { Ionicons } from "@expo/vector-icons";
import { onlineManager } from "@tanstack/react-query";
import { useThemeColor } from "heroui-native";
import { useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const subscribe = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

/**
 * App-wide strip while TanStack's onlineManager (expo-network on native,
 * browser events on web) reports no connection: screens show cached data
 * and edits are queued until the connection is back.
 */
export function OfflineBanner() {
	const online = useSyncExternalStore(subscribe, isOnline, isOnline);
	const background = useThemeColor("background");
	const insets = useSafeAreaInsets();
	if (online) {
		return null;
	}
	return (
		<View
			accessibilityLiveRegion="polite"
			accessibilityRole="alert"
			className="bg-foreground flex-row items-center justify-center gap-2 px-4 pt-2"
			style={{ paddingBottom: 8 + insets.bottom }}
			testID="offline-banner"
		>
			<Ionicons color={background} name="cloud-offline-outline" size={16} />
			<Text className="text-background text-xs font-medium">
				You're offline. Showing saved data; changes send when you reconnect.
			</Text>
		</View>
	);
}
