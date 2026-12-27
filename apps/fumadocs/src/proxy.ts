import { readablePath } from "@hype/contracts/readable-path";
import { isMarkdownPreferred, rewritePath } from "fumadocs-core/negotiation";
import { type NextRequest, NextResponse } from "next/server";

import { docsContentRoute, docsRoute } from "@/lib/shared";

const { rewrite: rewriteDocs } = rewritePath(
	`${docsRoute}{/*path}`,
	`${docsContentRoute}{/*path}/content.md`
);
const { rewrite: rewriteSuffix } = rewritePath(
	`${docsRoute}{/*path}.md`,
	`${docsContentRoute}{/*path}/content.md`
);

export default function proxy(request: NextRequest) {
	// Next cannot open an address with a percent code that is no text (#2996).
	const readable = readablePath(request.nextUrl.pathname);
	if (readable) {
		return NextResponse.rewrite(new URL(readable, request.nextUrl));
	}

	const result = rewriteSuffix(request.nextUrl.pathname);
	if (result) {
		return NextResponse.rewrite(new URL(result, request.nextUrl));
	}

	if (isMarkdownPreferred(request)) {
		const docsResult = rewriteDocs(request.nextUrl.pathname);

		if (docsResult) {
			return NextResponse.rewrite(new URL(docsResult, request.nextUrl), {
				// this URL has two representations, selected by `Accept`
				headers: { Vary: "Accept" },
			});
		}
	}

	return NextResponse.next();
}
