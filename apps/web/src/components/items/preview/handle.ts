// The one hover card every item picture opens (item-hover.tsx triggers it,
// item-preview-host.tsx draws it).
import { createHoverCardHandle } from "@hype/ui/components/hover-card";

import type { PreviewItem } from "./preview-data";

/** The id of the card, for aria-describedby. */
export const ITEM_PREVIEW_ID = "item-preview-card";

export const itemPreviewHandle = createHoverCardHandle<PreviewItem>();
