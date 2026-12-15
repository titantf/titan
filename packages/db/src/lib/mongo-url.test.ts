import { describe, expect, test } from "bun:test";
import {
	describeMongoUrl,
	mongoUrlOption,
	parseMongoUrl,
	resolveAppName,
} from "./mongo-url";

/** Fragments of the test passwords below (each one unique). */
const FRAGMENTS = /Q[a-s][0-9]/g;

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

describe("credentials with raw special characters (Security N1)", () => {
	// every fragment of these passwords is unique, so a leak of any part shows
	const PASSWORDS = [
		"Qa1@Qb2",
		"Qc3/Qd4",
		"Qe5:Qf6",
		"Qg7?Qh8",
		"Qi9@Qj0/Qk1:Ql2@Qm3",
		"Qn4%40Qo5%2FQp6%3AQq7",
	];
	for (const password of PASSWORDS) {
		test(`password ${password.replace(FRAGMENTS, "x")} never reaches hosts or the description`, () => {
			const url = `mongodb://hype:${password}@db1.example:27017,db2.example:27017/hype_prod?replicaSet=rs0`;
			const info = parseMongoUrl(url);
			expect(info.hosts).toEqual(["db1.example:27017", "db2.example:27017"]);
			expect(info.database).toBe("hype_prod");
			expect(info.options.get("replicaSet")).toBe("rs0");
			const text = describeMongoUrl(url);
			expect(text).toBe(
				"db1.example:27017,db2.example:27017/hype_prod (replicaSet=rs0)"
			);
			for (const fragment of password.match(FRAGMENTS) ?? []) {
				expect(text).not.toContain(fragment);
				expect(info.hosts.join(",")).not.toContain(fragment);
			}
			expect(text).not.toContain("hype:");
		});
	}

	test("a user without a password and srv URLs", () => {
		expect(describeMongoUrl("mongodb+srv://Qr8@cluster.example.net/x")).toBe(
			"cluster.example.net/x"
		);
	});

	test("a URL that is only credentials is rejected without quoting it", () => {
		expect(() => parseMongoUrl("mongodb://user:Qs9@")).toThrow(
			"not a mongodb:// or mongodb+srv:// connection string"
		);
		try {
			parseMongoUrl("mongodb://user:Qs9@");
		} catch (err) {
			expect(String(err)).not.toContain("Qs9");
		}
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
