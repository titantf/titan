import { expect, setSystemTime, test } from "bun:test";
import { mongoose } from "@hype/db";

const REFUSED = /Refusing to drop/;
const TEST_DB = /^hype_test/;
// The local replica set: TEST_MONGO_URL when set (as @hype/db/testing reads it).
const mongoUrl = (name: string) => {
	const url = new URL(
		process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27017/?replicaSet=rs0"
	);
	url.pathname = `/${name}`;
	return url.toString();
};

test("tests can only drop hype_test_* databases", async () => {
	const conn = mongoose.createConnection(mongoUrl("hype_guard_probe"));
	await conn.asPromise();
	try {
		await expect(conn.dropDatabase()).rejects.toThrow(REFUSED);
	} finally {
		await conn.close();
	}
});

test("a moved clock does not make a live connection look lost", async () => {
	const conn = mongoose.createConnection(mongoUrl("hype_test_moved_clock"), {
		heartbeatFrequencyMS: 500,
	});
	await conn.asPromise();
	try {
		// From the first sign of life on, Mongoose looks at how old the last one is.
		await new Promise((resolve) =>
			conn.getClient().once("serverHeartbeatSucceeded", resolve)
		);
		setSystemTime(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
		expect(conn.readyState).toBe(mongoose.ConnectionStates.connected);
	} finally {
		setSystemTime();
		await conn.close();
	}
});

test("the preload points DATABASE_URL at a hype_test_* database", () => {
	const name = new URL(process.env.DATABASE_URL ?? "").pathname.slice(1);
	expect(name).toMatch(TEST_DB);
});

test("testDatabaseUrl keeps host and options, replaces non-test names", async () => {
	const { testDatabaseUrl } = await import("./test-setup");
	const shared = `hype_test_server_p${process.pid}`;
	expect(testDatabaseUrl("mongodb://10.0.0.1:27017/hype?replicaSet=rs1")).toBe(
		`mongodb://10.0.0.1:27017/${shared}?replicaSet=rs1`
	);
	expect(
		testDatabaseUrl("mongodb://127.0.0.1:27017/hype_test_x?replicaSet=rs0")
	).toBe("mongodb://127.0.0.1:27017/hype_test_x?replicaSet=rs0");
	expect(testDatabaseUrl(undefined)).toBe(mongoUrl(shared));
});

test("services loaded without an explicit DATABASE_URL use the test database", async () => {
	const { ENV } = await import("./env.server");
	expect(new URL(ENV.DATABASE_URL).pathname.slice(1)).toMatch(TEST_DB);
});
