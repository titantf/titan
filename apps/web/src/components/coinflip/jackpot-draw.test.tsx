/// <reference types="bun" />
// When the winner could not be read the draw vanished without a word (#5589).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { JackpotDraw } from "./jackpot-draw";

const html = (onRetry?: () => void) =>
	renderToStaticMarkup(
		<JackpotDraw
			draw={{ participants: [], result: null, round: 15 }}
			onDismiss={() => undefined}
			onLanded={() => undefined}
			onRetry={onRetry}
			viewerId={null}
		/>
	);

test("says that the winner did not load, with Retry and Dismiss", () => {
	const failed = html(() => undefined);
	expect(failed).toContain("load who won this round");
	expect(failed).toContain("Retry");
	expect(failed).toContain("Dismiss");
	expect(failed).not.toContain("Drawing");
});

test("is still drawing while the winner is being read", () => {
	const drawing = html();
	expect(drawing).toContain("Drawing");
	expect(drawing).not.toContain("Retry");
});
