import { plainText } from "@hype/contracts/colour-codes";

import type { ThumbnailSpec } from "./thumbnail-draw";

/** The name under the picture, as a reader sees it: without colour codes. */
export const footerName = ({
	kind,
	name,
}: Pick<ThumbnailSpec, "kind" | "name">): string =>
	plainText(name).trim() || kind.label;
