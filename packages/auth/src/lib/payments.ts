import { Polar } from "@polar-sh/sdk";

export interface PolarConfig {
	POLAR_ACCESS_TOKEN?: string | undefined;
	POLAR_SERVER?: string | undefined;
}

export function createPolarClient(config: PolarConfig) {
	return new Polar({
		accessToken: config.POLAR_ACCESS_TOKEN ?? "",
		server: config.POLAR_SERVER === "production" ? "production" : "sandbox",
	});
}
