import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { BirthdayBanner } from "./birthday-banner";

describe("BirthdayBanner", () => {
	test("clips without being a scroll box, so focusing a present cannot scroll it", () => {
		const html = renderToStaticMarkup(
			<BirthdayBanner
				name="Rita"
				own
				presents={<button type="button">Unwrap</button>}
				steamId="76561198000000001"
			/>
		);
		const section = html.slice(0, html.indexOf(">"));
		expect(section).toContain("overflow-clip");
		expect(section).not.toContain("overflow-hidden");
		expect(html).toContain("Unwrap");
	});

	test("the presents wrapper takes no room while the slot renders nothing", () => {
		const Nothing = () => null;
		const html = renderToStaticMarkup(
			<BirthdayBanner
				name="Rita"
				own
				presents={<Nothing />}
				steamId="76561198000000001"
			/>
		);
		expect(html).toContain('mt-5 empty:hidden"></div>');
	});
});
