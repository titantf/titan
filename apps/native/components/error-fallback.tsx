import { type ErrorBoundaryProps, router, usePathname } from "expo-router";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";
import { useUniwind } from "uniwind";

import { reportClientError } from "@/lib/api";
import { backgroundFor } from "@/lib/theme-pref";

/**
 * Error boundary screen (expo-router `ErrorBoundary`): reports the crash
 * (`POST /api/core/client-errors`) and offers "Try again" and "Go home" — a
 * crash that recurs on every render of one screen must not trap the user.
 *
 * Exported by the root layout, the tab layout (so the tab bar survives) and
 * the stack screens. It may render outside the theme providers, so it uses
 * plain styles with explicit colours for the current theme.
 */
export function ErrorFallback({ error, retry }: ErrorBoundaryProps) {
	const pathname = usePathname();
	const { theme } = useUniwind();
	const dark = theme === "dark";
	const foreground = dark ? "#eff4f9" : "#111921";
	const muted = dark ? "#9ba6b1" : "#525c66";
	useEffect(() => {
		reportClientError(error, pathname);
	}, [error, pathname]);
	const button = {
		alignItems: "center" as const,
		backgroundColor: dark ? "#1c2023" : "#e9edf2",
		borderRadius: 12,
		minHeight: 44,
		minWidth: 120,
		justifyContent: "center" as const,
		paddingHorizontal: 16,
	};
	return (
		<View
			style={{
				alignItems: "center",
				backgroundColor: backgroundFor(theme),
				flex: 1,
				gap: 12,
				justifyContent: "center",
				padding: 24,
			}}
		>
			<Text
				accessibilityRole="header"
				style={{
					color: foreground,
					fontSize: 18,
					fontWeight: "600",
					textAlign: "center",
				}}
			>
				Something went wrong
			</Text>
			<Text style={{ color: muted, fontSize: 14, textAlign: "center" }}>
				This screen could not be shown. Try again, or go back to the home
				screen.
			</Text>
			<View
				style={{
					flexDirection: "row",
					flexWrap: "wrap",
					gap: 12,
					justifyContent: "center",
				}}
			>
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						retry().catch(() => undefined);
					}}
					style={button}
				>
					<Text style={{ color: foreground }}>Try again</Text>
				</Pressable>
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						// The boundary of Home, the tabs or the app stays on screen
						// after a navigation: it only goes away when cleared.
						retry().catch(() => undefined);
						router.replace("/");
					}}
					style={{ ...button, backgroundColor: foreground }}
				>
					<Text style={{ color: backgroundFor(theme) }}>Go home</Text>
				</Pressable>
			</View>
		</View>
	);
}
