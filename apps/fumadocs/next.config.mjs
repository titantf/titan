import { join } from "node:path";

import { createMDX } from "fumadocs-mdx/next";

import { securityHeaderRules } from "./security-headers.mjs";

const withMDX = createMDX();

const production = process.env.NODE_ENV === "production";
// Container images (apps/fumadocs/Dockerfile) build a self-contained server;
// `next start` keeps the regular output, so this is opt-in.
const standalone = process.env.NEXT_OUTPUT === "standalone";

/** @type {import('next').NextConfig} */
const config = {
	...(standalone
		? {
				output: "standalone",
				outputFileTracingRoot: join(import.meta.dirname, "../.."),
			}
		: {}),
	headers: () => Promise.resolve(securityHeaderRules({ production })),
	poweredByHeader: false,
	reactStrictMode: true,
	// The API reference highlights code while rendering on the server. Next
	// keeps shiki external by default, and Turbopack then links it under
	// .next/node_modules by a hashed name, which fails where symlinks are not
	// allowed (Windows without developer mode). Bundling it avoids the link.
	transpilePackages: ["shiki"],
};

export default withMDX(config);
