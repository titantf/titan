import { describe, expect, test } from "bun:test";
import {
	describeMongoUrl,
	mongoUrlOption,
	parseMongoUrl,
	resolveAppName,
} from "./mongo-url";

const MULTI =
	"mongodb://app:s3cr%40t@127.0.0.1:27217,127.0.0.1:27218,127.0.0.1:27219/hype_x?replicaSet=a&authSource=admin";

describe("parseMongoUrl", () => {
	test("multi-host replica-set URLs (new URL() throws on these)", () => {
		expect(() => new URL(MULTI)).toThrow();
		const info = parseMongoUrl(MULTI);
		expect(info.hosts).toEqual([
			"127.0.0.1:27217",
			"127.0.0.1:27218",
			"127.0.0.1:27219",
		]);
		expect(info.database).toBe("hype_x");
		expect(info.options.get("replicaSet")).toBe("a");
	});

	test("srv, no database, no options", () => {
		expect(parseMongoUrl("mongodb+srv://cluster.example.net/")).toMatchObject({
			scheme: "mongodb+srv",
			hosts: ["cluster.example.net"],
			database: "",
		});
		expect(parseMongoUrl("mongodb://h:1").database).toBe("");
	});

	test("rejects other schemes", () => {
		expect(() => parseMongoUrl("postgres://x/y")).toThrow();
	});

	test("describe never prints credentials", () => {
		const text = describeMongoUrl(MULTI);
		expect(text).not.toContain("s3cr");
		expect(text).not.toContain("app:");
		expect(text).toBe(
			"127.0.0.1:27217,127.0.0.1:27218,127.0.0.1:27219/hype_x (replicaSet=a)"
		);
	});
});

describe("resolveAppName", () => {
	test("URL appName wins and keeps the role as a suffix", () => {
		expect(resolveAppName("mongodb://h/db?APPNAME=api-3", "hype-server")).toBe(
			"api-3:hype-server"
		);
		expect(mongoUrlOption("mongodb://h/db?appname=x", "appName")).toBe("x");
	});

	test("falls back to the role, then hype", () => {
		expect(resolveAppName("mongodb://h/db", "hype-server")).toBe("hype-server");
		expect(resolveAppName("mongodb://h/db")).toBe("hype");
	});
});
