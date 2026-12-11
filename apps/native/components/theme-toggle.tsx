import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Platform, Pressable } from "react-native";
import Animated, { FadeOut, ZoomIn } from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { useAppTheme } from "@/contexts/app-theme-context";

const StyledIonicons = withUniwind(Ionicons);

export function ThemeToggle() {
	const { toggleTheme, isLight } = useAppTheme();

	return (
		<Pressable
			accessibilityHint="Your choice is kept; pick System on the Me tab to follow the device"
			accessibilityLabel={
				isLight ? "Switch to dark theme" : "Switch to light theme"
			}
			accessibilityRole="button"
			className="min-h-11 min-w-11 items-center justify-center px-2.5"
			hitSlop={8}
			onPress={() => {
				if (Platform.OS === "ios") {
					Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
				}
				toggleTheme();
			}}
		>
			{isLight ? (
				<Animated.View entering={ZoomIn} exiting={FadeOut} key="moon">
					<StyledIonicons className="text-foreground" name="moon" size={20} />
				</Animated.View>
			) : (
				<Animated.View entering={ZoomIn} exiting={FadeOut} key="sun">
					<StyledIonicons className="text-foreground" name="sunny" size={20} />
				</Animated.View>
			)}
		</Pressable>
	);
}
