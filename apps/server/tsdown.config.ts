import { defineConfig } from "tsdown";

export default defineConfig({
	clean: true,
	deps: {
		alwaysBundle: [/@hype\/.*/u],
		// One copy of the driver/BSON at runtime: better-auth (external) and
		// mongoose must share the same ObjectId class, or casts fail.
		neverBundle: [
			"bun",
			"bson",
			"mongodb",
			"mongoose",
			/^mongoose\//u,
			/^mongodb\//u,
		],
	},
	// sync-indexes ships in the image as the one-shot deploy step (Dockerfile);
	// retention-count is the read-only count pass of the retention sweep.
	entry: {
		index: "./src/index.ts",
		"retention-count": "./src/scripts/retention-count.ts",
		"sync-indexes": "./src/scripts/sync-indexes.ts",
	},
	format: "esm",
	outDir: "./dist",
});
