import { Ionicons } from "@expo/vector-icons";
import type { ClientVersionsResponse } from "@hype/contracts/client";
import { isClientOutdated } from "@hype/contracts/client";
import * as WebBrowser from "expo-web-browser";
import { Button, useThemeColor } from "heroui-native";
import { Linking, Platform, Text, View } from "react-native";

import { useApi } from "@/hooks/use-api";
import { APP_VERSION } from "@/lib/api";
import { storeUrlFor } from "@/lib/store";
import { ENV } from "@/src/env";

const STORE_URL = storeUrlFor(Platform.OS, {
	android: ENV.EXPO_PUBLIC_ANDROID_STORE_URL,
	ios: ENV.EXPO_PUBLIC_IOS_STORE_URL,
});

/** Open the listing in the store app; the browser if no app takes the URL. */
async function openStore(url: string) {
	try {
		await Linking.openURL(url);
	} catch {
		await WebBrowser.openBrowserAsync(url).catch(() => undefined);
	}
}

/**
 * Asks the user to update when this build is below the minimum the API
 * supports (`GET /api/client-versions`), with a button to the store listing.
 * Renders nothing otherwise, including while loading or when the check fails.
 */
export function UpdateNotice() {
	const foreground = useThemeColor("foreground");
	const { data } = useApi<ClientVersionsResponse>("/api/client-versions");
	if (!(data && isClientOutdated("native", APP_VERSION, data.minimum))) {
		return null;
	}
	return (
		<View
			accessibilityRole="alert"
			className="mx-4 mt-4 gap-3 rounded-lg border border-border bg-surface p-3"
		>
			<View className="flex-row items-center gap-3">
				<Ionicons color={foreground} name="arrow-up-circle-outline" size={20} />
				<Text className="flex-1 text-foreground text-sm">
					This version of the app is no longer supported. Update it from the App
					Store or Google Play to keep everything working.
				</Text>
			</View>
			{STORE_URL ? (
				<Button
					accessibilityHint="Opens the store listing"
					onPress={() => {
						openStore(STORE_URL).catch(() => undefined);
					}}
					size="sm"
				>
					<Button.Label>Update</Button.Label>
				</Button>
			) : null}
		</View>
	);
}
