import { describe, expect, test } from "bun:test";

import { listenHost, productionConfigErrors } from "./deploy-config";

const prod = {
	BETTER_AUTH_URL: "https://hype.example",
	NODE_ENV: "production",
};

describe("productionConfigErrors", () => {
	test("https auth URL without NODE_ENV=production is refused", () => {
		expect(
			productionConfigErrors({
				...prod,
				NODE_ENV: "development",
				TRUSTED_PROXY_HOPS: 1,
			})
		).toHaveLength(1);
	});

	test("production without an explicit client-IP rule is refused", () => {
		const errors = productionConfigErrors(prod);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain("TRUSTED_PROXY_HOPS");
	});

	test("an explicit TRUSTED_PROXY_HOPS (even 0) or CLIENT_IP_HEADER passes", () => {
		expect(productionConfigErrors({ ...prod, TRUSTED_PROXY_HOPS: 0 })).toEqual(
			[]
		);
		expect(productionConfigErrors({ ...prod, TRUSTED_PROXY_HOPS: 2 })).toEqual(
			[]
		);
		expect(
			productionConfigErrors({ ...prod, CLIENT_IP_HEADER: "cf-connecting-ip" })
		).toEqual([]);
	});

	test("dev needs no client-IP rule", () => {
		expect(
			productionConfigErrors({
				BETTER_AUTH_URL: "http://localhost:3001",
				NODE_ENV: "development",
			})
		).toEqual([]);
	});
});

describe("listenHost", () => {
	test("production binds loopback unless HOST is set", () => {
		expect(listenHost({ NODE_ENV: "production" })).toBe("127.0.0.1");
		expect(listenHost({ HOST: "0.0.0.0", NODE_ENV: "production" })).toBe(
			"0.0.0.0"
		);
	});

	test("dev binds all interfaces", () => {
		expect(listenHost({ NODE_ENV: "development" })).toBe("0.0.0.0");
	});
});
