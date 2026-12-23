import { expect, test } from "bun:test";

import { steamConnectUrl } from "./steam-connect";

test("numbers go straight to Steam, titan.tf names through the API (#1457)", () => {
	expect(steamConnectUrl("203.0.113.7:27015")).toBe(
		"steam://connect/203.0.113.7:27015"
	);
	expect(steamConnectUrl("mvm.titan.tf:27015")).toBe(
		"/api/servers/join?address=mvm.titan.tf%3A27015"
	);
	expect(steamConnectUrl("x1000.titan.tf")).toBe(
		"/api/servers/join?address=x1000.titan.tf"
	);
	expect(steamConnectUrl("titan.tf.example.com")).toBe(
		"steam://connect/titan.tf.example.com"
	);
});
