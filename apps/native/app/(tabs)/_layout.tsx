import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Tabs } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import type { ComponentProps } from "react";
import {
	type ColorValue,
	Platform,
	Pressable,
	useWindowDimensions,
	View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";

import { ThemeToggle } from "@/components/theme-toggle";
import { tabBarHeight } from "@/lib/tab-bar";

// A crash in the tab layout itself (each tab screen has its own boundary).
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

type IconName = ComponentProps<typeof Ionicons>["name"];

const tabIcon =
	(name: IconName) =>
	({ color, size }: { color: ColorValue; size: number }) => (
		<Ionicons color={color} name={name} size={size} />
	);

const renderThemeToggle = () => <ThemeToggle />;

const StyledIonicons = withUniwind(Ionicons);

const renderForumActions = () => (
	<View className="flex-row items-center">
		<Pressable
			accessibilityLabel="New thread"
			accessibilityRole="button"
			className="min-h-11 min-w-11 items-center justify-center px-2.5 active:opacity-60"
			hitSlop={8}
			onPress={() => router.push("/forum/new")}
		>
			<StyledIonicons
				className="text-foreground"
				name="create-outline"
				size={22}
			/>
		</Pressable>
		<ThemeToggle />
	</View>
);

export default function TabLayout() {
	const foreground = useThemeColor("foreground");
	const background = useThemeColor("background");
	const muted = useThemeColor("muted");
	const border = useThemeColor("border");
	const insets = useSafeAreaInsets();
	const { fontScale } = useWindowDimensions();

	return (
		<Tabs
			screenOptions={{
				headerRight: renderThemeToggle,
				headerShadowVisible: false,
				headerStyle: { backgroundColor: background },
				headerTintColor: foreground,
				headerTitleStyle: { color: foreground, fontWeight: "600" },
				sceneStyle: { backgroundColor: background },
				tabBarActiveTintColor: foreground,
				tabBarInactiveTintColor: muted,
				tabBarStyle: {
					backgroundColor: background,
					borderTopColor: border,
					// iOS keeps the tab names at one size; on Android they grow.
					...(Platform.OS === "android" && fontScale > 1
						? { height: tabBarHeight(insets.bottom, fontScale) }
						: {}),
				},
			}}
		>
			<Tabs.Screen
				name="index"
				options={{ tabBarIcon: tabIcon("home-outline"), title: "Home" }}
			/>
			<Tabs.Screen
				name="servers"
				options={{ tabBarIcon: tabIcon("server-outline"), title: "Servers" }}
			/>
			<Tabs.Screen
				name="market"
				options={{ tabBarIcon: tabIcon("pricetags-outline"), title: "Market" }}
			/>
			<Tabs.Screen
				name="forum"
				options={{
					headerRight: renderForumActions,
					tabBarIcon: tabIcon("chatbubbles-outline"),
					title: "Forum",
				}}
			/>
			<Tabs.Screen
				name="me"
				options={{
					tabBarIcon: tabIcon("person-circle-outline"),
					title: "Me",
				}}
			/>
		</Tabs>
	);
}
