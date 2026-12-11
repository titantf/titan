import { router } from "expo-router";
import { Spinner } from "heroui-native";
import { useEffect } from "react";
import { View } from "react-native";

/**
 * Landing route for the `hype://auth?code=…` redirect on Android, where the
 * system also delivers the link to the router. The auth session already
 * consumed the code; step back to the screen that started sign-in.
 */
export default function AuthReturn() {
	useEffect(() => {
		if (router.canGoBack()) {
			router.back();
		} else {
			router.replace("/me");
		}
	}, []);
	return (
		<View
			accessibilityLabel="Finishing sign-in"
			className="bg-background flex-1 items-center justify-center"
		>
			<Spinner />
		</View>
	);
}
