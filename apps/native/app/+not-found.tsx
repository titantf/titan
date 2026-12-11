import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { View } from "react-native";

import { StateView } from "@/components/ui";

export default function NotFoundScreen() {
	return (
		<>
			<Stack.Screen options={{ title: "Not found" }} />
			<View className="bg-background flex-1 items-center justify-center">
				<StateView
					empty={{
						description: "This page does not exist in the app.",
						icon: "compass-outline",
						title: "Page not found",
					}}
				/>
				<Button onPress={() => router.replace("/")} size="sm">
					<Button.Label>Go home</Button.Label>
				</Button>
			</View>
		</>
	);
}
