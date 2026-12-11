import structuredClone from "@ungap/structured-clone";
import * as ExpoCrypto from "expo-crypto";
import { Platform } from "react-native";

if (Platform.OS !== "web") {
	// Secure randomness for Idempotency-Key UUIDs (`newIdempotencyKey()`).
	if (!global.crypto) {
		global.crypto = {};
	}
	if (typeof global.crypto.getRandomValues !== "function") {
		global.crypto.getRandomValues = ExpoCrypto.getRandomValues;
	}
	if (typeof global.crypto.randomUUID !== "function") {
		global.crypto.randomUUID = ExpoCrypto.randomUUID;
	}

	const setupPolyfills = async () => {
		const { polyfillGlobal } = await import(
			// biome-ignore lint/suspicious/noReactNativeDeepImports: polyfillGlobal has no public export; this is the path React Native's own setup uses
			"react-native/Libraries/Utilities/PolyfillFunctions"
		);

		const { TextEncoderStream, TextDecoderStream } = await import(
			"@stardazed/streams-text-encoding"
		);

		if (!("structuredClone" in global)) {
			polyfillGlobal("structuredClone", () => structuredClone);
		}

		polyfillGlobal("TextEncoderStream", () => TextEncoderStream);
		polyfillGlobal("TextDecoderStream", () => TextDecoderStream);
	};

	setupPolyfills();
}
