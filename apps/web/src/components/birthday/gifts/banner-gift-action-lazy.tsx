"use client";

// A visitor's "Send a gift" link or birthday wish on the profile birthday
// banner, as a chunk of its own (next/dynamic) so a profile without a
// birthday loads none of it (webperf first-load budget). It still renders
// on the server with the banner, so nothing moves when it hydrates.

import dynamic from "next/dynamic";

export const BannerGiftActionLazy = dynamic(() =>
	import("./banner-gift-action").then((m) => m.BannerGiftAction)
);
