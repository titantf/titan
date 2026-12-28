/**
 * Staff console: test servers (`/api/servers/admin/test-servers*`,
 * titantf/titan#667). A test server is a TF2 server of its own on Alchemy
 * where staff try a plugin. Its player ports are closed and it has no Game API
 * token, so nothing on it reaches real accounts, and it is not in the server
 * list. No zod: the web screens import this file.
 */

/** What Alchemy allows is 48; the word "test" may be put in front. */
export const TEST_SERVER_NAME_MIN = 2;
export const TEST_SERVER_NAME_MAX = 36;

const TEST_RE = /\btest\b/i;

/**
 * The name a test server gets: always with the word "test", because nothing
 * is installed on, wiped from or deleted from a server without it.
 */
export function testServerName(raw: string): string {
	const name = raw.trim().replace(/\s+/g, " ");
	return TEST_RE.test(name) ? name : `Test ${name}`;
}

export const isTestServerName = (name: string): boolean => TEST_RE.test(name);

/** Where a test server can run: Azure's name and ours. */
export const TEST_SERVER_REGIONS = [
	{ id: "malaysiawest", label: "Kuala Lumpur, Malaysia" },
	{ id: "indonesiacentral", label: "Jakarta, Indonesia" },
	{ id: "centralindia", label: "Pune, India" },
	{ id: "australiaeast", label: "Sydney, Australia" },
	{ id: "swedencentral", label: "Gävle, Sweden" },
	{ id: "eastus", label: "Virginia, US East" },
	{ id: "northcentralus", label: "Illinois, US Central" },
	{ id: "westus2", label: "Washington, US West" },
] as const;

export type TestServerRegion = (typeof TEST_SERVER_REGIONS)[number]["id"];

export const TEST_SERVER_REGION_IDS: readonly TestServerRegion[] =
	TEST_SERVER_REGIONS.map((region) => region.id);

export const testServerRegionLabel = (id: string): string =>
	TEST_SERVER_REGIONS.find((region) => region.id === id)?.label ?? id;

/** An empty test server sleeps after this many minutes. */
export const AUTO_STOP_MIN = 5;
export const AUTO_STOP_MAX = 1440;
/** The choices on the page. */
export const AUTO_STOP_CHOICES = [15, 30, 60, 120, 240] as const;

export const TEST_SERVER_POWER = ["sleep", "wake"] as const;
export type TestServerPower = (typeof TEST_SERVER_POWER)[number];

/**
 * The setup of a test server, in this order. A reset starts at `wiping`, a new
 * server at `waiting`: TF2 has to be downloaded and to run once first.
 */
export const TEST_SETUP_STATES = [
	"wiping",
	"waiting",
	"installing",
	"restarting",
	"ready",
	"failed",
] as const;
export type TestSetupState = (typeof TEST_SETUP_STATES)[number];

export const TEST_SETUP_LABELS: Record<TestSetupState, string> = {
	failed: "Setup failed",
	installing: "Installing plugins",
	ready: "Ready",
	restarting: "Restarting",
	waiting: "Downloading TF2",
	wiping: "Wiping files",
};

export const isTestSetupBusy = (state: TestSetupState): boolean =>
	state !== "ready" && state !== "failed";

export interface TestServerSetup {
	/** What it does or what went wrong, in words. */
	message: string;
	state: TestSetupState;
	/** The Titan plugin version on it; "" before the first install. */
	version: string;
}

export interface TestServer {
	/** Minutes without players until it sleeps; null when that is off. */
	autoStopMinutes: number | null;
	createdAt: string | null;
	/** Alchemy's id; the server machines pages use it too. */
	id: string;
	name: string;
	region: string;
	/** Null when Titan never set it up. */
	setup: TestServerSetup | null;
	/** Alchemy's word for it: `active`, `hibernated`, `deleting`, ... */
	status: string;
}

export interface TestServerList {
	items: TestServer[];
	/** Why test servers cannot be used, in words; null when they can. */
	problem: string | null;
}

export interface TestServerCreated {
	id: string;
	ok: true;
}
