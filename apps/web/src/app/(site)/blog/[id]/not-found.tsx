import type { Metadata } from "next";

import { MissingScreen } from "@/components/core/missing-screen";
import { missingTitle } from "@/lib/seo";

const TITLE = "Blog post not found";

export const metadata: Metadata = { title: missingTitle(TITLE) };

export default function BlogPostNotFound() {
	return (
		<MissingScreen
			description="This post was deleted, or it is not published yet."
			href="/blog"
			label="Go to the blog"
			title={TITLE}
		/>
	);
}
