// A small plugins-stable manifest for the tests of the test servers
// (titantf/titan#667), shaped like the real one.
const PLUGINS = [
	"brofist",
	"sm_dev_cmds",
	"titan-api",
	"titan-chat",
	"titan-chattag",
	"titan-law",
	"titan-lock",
	"titan-maps",
	"titan-modes",
	"titan-mvm",
	"titan-seasonal",
	"titan-server",
	"titan-admin",
	"disabled/titan-casino",
];

/** The manifest of a release whose zip has this sha256. */
export const releaseManifest = (sha256: string, extra: string[] = []) => ({
	commit: "b".repeat(40),
	files: [
		"addons/sourcemod/configs/admin_overrides.cfg",
		...PLUGINS.map((name) => `addons/sourcemod/plugins/${name}.smx`),
		...extra,
	].map((path) => ({ path, sha256: "c".repeat(64), size: 1 })),
	repo: "titantf/titan",
	schema: 1,
	tag: "plugins-v3.2.5.1",
	version: "3.2.5.1",
	zip: { asset: "titan-plugins.zip", sha256, size: 9 },
});
