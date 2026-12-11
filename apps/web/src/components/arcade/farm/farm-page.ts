import { PAGE_TOP_DESKTOP } from "@/components/site/page-header";

/**
 * Below `md` the scene runs edge to edge (put `{...PAGE_FLUSH}` on it, so the
 * layout's page top steps aside); from `md` it sits inside the page padding,
 * with the site's page top above it. `--tf-above` is the height the scene
 * leaves out of the window for that padding: the page top plus the bottom
 * (1rem), so the two must change together.
 */
export const FARM_PAGE = `md:px-4 md:pb-4 md:[--tf-above:calc(var(--page-top)+1rem)] ${PAGE_TOP_DESKTOP}`;
