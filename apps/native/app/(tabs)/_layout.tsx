import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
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

import { NewDot } from "@/components/new-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { useNewMarks } from "@/hooks/use-new-marks";
import { openScreen } from "@/lib/navigate";
import { tabHasNew, withNews } from "@/lib/new-marks";
import { sideSpace } from "@/lib/page-width";
import { tabBarHeight } from "@/lib/tab-bar";

// A crash in the tab layout itself (each tab screen has its own boundary).
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

type IconName = ComponentProps<typeof Ionicons>["name"];

const tabIcon =
	(name: IconName, hasNew: boolean) =>
	({ color, size }: { color: ColorValue; size: number }) => (
		<View>
			<Ionicons color={color} name={name} size={size} />
			{hasNew ? <NewDot className="absolute -top-0.5 -right-1" /> : null}
		</View>
	);

/** Name and icon of a tab, with a dot while something in it is new. */
const tabLook = (
	tab: { icon: IconName; name: string; title: string },
	fresh: ReadonlySet<string>
) => {
	const hasNew = tabHasNew(tab.name, fresh);
	return {
		tabBarAccessibilityLabel: hasNew
			? withNews(tab.title, "inside")
			: undefined,
		tabBarIcon: tabIcon(tab.icon, hasNew),
		title: tab.title,
	};
};

const renderThemeToggle = () => <ThemeToggle />;

const StyledIonicons = withUniwind(Ionicons);

const renderForumActions = () => (
	<View className="flex-row items-center">
		<Pressable
			accessibilityLabel="New thread"
			accessibilityRole="button"
			className="min-h-11 min-w-11 items-center justify-center px-2.5 active:opacity-60"
			hitSlop={8}
			onPress={() => openScreen("/forum/new")}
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
	const { fontScale, width } = useWindowDimensions();
	const fresh = useNewMarks();

	return (
		<Tabs
			screenOptions={{
				headerRight: renderThemeToggle,
				headerShadowVisible: false,
				headerStyle: { backgroundColor: background },
				headerTintColor: foreground,
				headerTitleStyle: { color: foreground, fontWeight: "600" },
				sceneStyle: {
					backgroundColor: background,
					paddingHorizontal: sideSpace(width),
				},
				tabBarActiveTintColor: foreground,
				tabBarInactiveTintColor: muted,
				tabBarStyle: {
					backgroundColor: background,
					borderTopColor: border,
					// Android draws a shadow along the top of the bar without this.
					elevation: 0,
					// iOS keeps the tab names at one size; on Android they grow.
					...(Platform.OS === "android" && fontScale > 1
						? { height: tabBarHeight(insets.bottom, fontScale) }
						: {}),
				},
			}}
		>
			<Tabs.Screen
				name="index"
				options={tabLook(
					{ icon: "home-outline", name: "index", title: "Home" },
					fresh
				)}
			/>
			<Tabs.Screen
				name="servers"
				options={tabLook(
					{ icon: "server-outline", name: "servers", title: "Servers" },
					fresh
				)}
			/>
			<Tabs.Screen
				name="market"
				options={tabLook(
					{ icon: "pricetags-outline", name: "market", title: "Market" },
					fresh
				)}
			/>
			<Tabs.Screen
				name="forum"
				options={{
					...tabLook(
						{ icon: "chatbubbles-outline", name: "forum", title: "Forum" },
						fresh
					),
					headerRight: renderForumActions,
				}}
			/>
			<Tabs.Screen
				name="me"
				options={tabLook(
					{ icon: "person-circle-outline", name: "me", title: "Me" },
					fresh
				)}
			/>
		</Tabs>
	);
}
