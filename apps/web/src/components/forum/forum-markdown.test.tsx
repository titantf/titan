/// <reference types="bun" />
// A forum spoiler is the site's spoiler: a button that opens on a press, not
// words that show while the mouse is on the post.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ForumMarkdown } from "./forum-markdown";

const POST = '<p>It was <span class="fm-spoiler">the medic</span></p>';

test("a spoiler is a closed button", () => {
	const html = renderToStaticMarkup(<ForumMarkdown html={POST} />);
	expect(html).toContain(
		'<span class="spoiler" role="button" tabindex="0" aria-expanded="false">the medic</span>'
	);
	expect(html).not.toContain("hover:[&amp;_.fm-spoiler]");
});
