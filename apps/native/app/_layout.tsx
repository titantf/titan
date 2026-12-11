import "@/polyfills";
import "@/global.css";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as WebBrowser from "expo-web-browser";
import { HeroUINativeProvider, useThemeColor } from "heroui-native";
import { View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { AppBridge } from "@/components/app-bridge";
import { ErrorFallback } from "@/components/error-fallback";
import { OfflineBanner } from "@/components/offline-banner";
import {
	AppThemeProvider,
	restoreThemePreference,
} from "@/contexts/app-theme-context";
import {
	persistOptions,
	queryClient,
	wireReactNative,
} from "@/lib/query-client";
import { sessionGate } from "@/lib/session-store";

// Web: closes the Steam popup and hands its URL back to the opener.
WebBrowser.maybeCompleteAuthSession();
wireReactNative();
// Keep the splash up until the stored theme choice is applied (no flash of
// the OS theme); hide it regardless if reading the choice fails.
SplashScreen.preventAutoHideAsync().catch(() => undefined);
restoreThemePreference()
	.catch(() => undefined)
	.finally(() => {
		SplashScreen.hideAsync().catch(() => undefined);
	});

/**
 * Root error boundary: a crash outside the tab and stack screens' own
 * boundaries. Reports it, offers "Try again" and "Go home" (themed with
 * explicit colours: it renders outside the theme providers).
 */
export const ErrorBoundary = ErrorFallback;

export const unstable_settings = {
	anchor: "(tabs)",
};

function StackLayout() {
	const background = useThemeColor("background");
	const foreground = useThemeColor("foreground");
	return (
		<Stack
			screenOptions={{
				contentStyle: { backgroundColor: background },
				headerBackButtonDisplayMode: "minimal",
				headerShadowVisible: false,
				headerStyle: { backgroundColor: background },
				headerTintColor: foreground,
				headerTitleStyle: { color: foreground, fontWeight: "600" },
			}}
		>
			<Stack.Screen name="(tabs)" options={{ headerShown: false }} />
			<Stack.Screen
				name="auth"
				options={{ animation: "none", headerShown: false }}
			/>
			<Stack.Screen name="forum/[id]" options={{ title: "Thread" }} />
			<Stack.Screen name="inventory/index" options={{ title: "Inventory" }} />
			<Stack.Screen name="inventory/[id]" options={{ title: "Item" }} />
			<Stack.Screen name="trades/index" options={{ title: "Trades" }} />
			<Stack.Screen name="trades/[id]" options={{ title: "Trade offer" }} />
			<Stack.Screen name="market/item/[ref]" options={{ title: "Listings" }} />
			<Stack.Screen name="market/mine" options={{ title: "My listings" }} />
			<Stack.Screen
				name="market/sell"
				options={{ presentation: "modal", title: "Sell an item" }}
			/>
			<Stack.Screen name="progress" options={{ title: "Progress" }} />
			<Stack.Screen name="events/index" options={{ title: "Events" }} />
			<Stack.Screen name="events/[id]" options={{ title: "Event" }} />
			<Stack.Screen name="servers/[id]" options={{ title: "Server" }} />
			<Stack.Screen name="giveaways/index" options={{ title: "Giveaways" }} />
			<Stack.Screen name="giveaways/[id]" options={{ title: "Giveaway" }} />
			<Stack.Screen name="lottery" options={{ title: "Lottery" }} />
			<Stack.Screen name="leaderboards" options={{ title: "Leaderboards" }} />
			<Stack.Screen name="notifications" options={{ title: "Notifications" }} />
			<Stack.Screen
				name="settings/notifications"
				options={{ title: "Push notifications" }}
			/>
			<Stack.Screen
				name="settings/licenses"
				options={{ title: "Open-source licenses" }}
			/>
		</Stack>
	);
}

export default function Layout() {
	return (
		<PersistQueryClientProvider
			client={queryClient}
			// AppBridge resumes mutations paused offline in an earlier session
			// once the signed-in account has claimed the restored cache.
			onError={() => sessionGate.markRestored()}
			onSuccess={() => sessionGate.markRestored()}
			persistOptions={persistOptions}
		>
			<GestureHandlerRootView style={{ flex: 1 }}>
				<KeyboardProvider>
					<AppThemeProvider>
						<HeroUINativeProvider>
							<AppBridge />
							<View style={{ flex: 1 }}>
								<StackLayout />
							</View>
							<OfflineBanner />
						</HeroUINativeProvider>
					</AppThemeProvider>
				</KeyboardProvider>
			</GestureHandlerRootView>
		</PersistQueryClientProvider>
	);
}
