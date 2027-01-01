import Ionicons from "@expo/vector-icons/Ionicons";
import { useThemeColor } from "heroui-native/hooks";
import type { ReactNode } from "react";
import {
	Modal,
	Pressable,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** Half the screen, as on the website; on a tablet no wider than a phone. */
const SHARE = 0.5;
const MAX_WIDTH = 560;
const SLIDE_MS = 220;

/** Lies over the whole screen until `onClose`. */
export function Overlay({
	children,
	onClose,
}: {
	children: ReactNode;
	onClose: () => void;
}) {
	return (
		<Modal
			animationType="fade"
			navigationBarTranslucent
			onRequestClose={onClose}
			statusBarTranslucent
			transparent
			visible
		>
			{children}
		</Modal>
	);
}

/** The drawer inside an `Overlay`; what is in it scrolls by itself. */
export function DrawerPanel({
	children,
	onClose,
	title,
}: {
	children: ReactNode;
	onClose: () => void;
	title: string;
}) {
	const muted = useThemeColor("muted");
	const insets = useSafeAreaInsets();
	const { height } = useWindowDimensions();
	return (
		<KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
			<Pressable
				accessibilityLabel="Close"
				accessibilityRole="button"
				className="bg-black/50"
				onPress={onClose}
				style={StyleSheet.absoluteFill}
			/>
			<View
				className="flex-1 items-center justify-end"
				style={{ paddingTop: insets.top, pointerEvents: "box-none" }}
			>
				<Animated.View
					entering={SlideInDown.duration(SLIDE_MS)}
					style={{
						flexShrink: 1,
						height: Math.round(height * SHARE),
						maxWidth: MAX_WIDTH,
						width: "100%",
					}}
				>
					<View
						accessibilityViewIsModal
						className="flex-1 rounded-t-2xl bg-surface"
						style={{ paddingBottom: insets.bottom }}
					>
						<View className="flex-row items-center justify-between pl-4">
							<Text
								accessibilityRole="header"
								className="shrink font-semibold text-foreground"
							>
								{title}
							</Text>
							<Pressable
								accessibilityLabel="Close"
								accessibilityRole="button"
								className="h-11 w-12 items-center justify-center active:opacity-60"
								onPress={onClose}
							>
								<Ionicons color={muted} name="close" size={20} />
							</Pressable>
						</View>
						{children}
					</View>
				</Animated.View>
			</View>
		</KeyboardAvoidingView>
	);
}
