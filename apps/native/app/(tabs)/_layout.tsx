import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { useThemeColor } from "heroui-native";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";

import { ThemeToggle } from "@/components/theme-toggle";

// A crash in the tab layout itself (each tab screen has its own boundary).
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

type IconName = ComponentProps<typeof Ionicons>["name"];

const tabIcon =
	(name: IconName) =>
	({ color, size }: { color: ColorValue; size: number }) => (
		<Ionicons color={color} name={name} size={size} />
	);

const renderThemeToggle = () => <ThemeToggle />;

export default function TabLayout() {
	const foreground = useThemeColor("foreground");
	const background = useThemeColor("background");
	const muted = useThemeColor("muted");
	const border = useThemeColor("border");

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
				tabBarStyle: { backgroundColor: background, borderTopColor: border },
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
