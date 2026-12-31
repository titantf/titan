import { packMenu } from "./menu-tree";
import { source } from "./source";

/** The docs menu that goes to the browser. The same for every page: made once. */
export const menu = packMenu(source.getPageTree(), (item) => {
	const page = source.getNodePage(item);
	if (page?.type !== "openapi") {
		return;
	}
	const { deprecated, method, webhook } = page.data._openapi;
	if (!method || webhook) {
		return;
	}
	return { deprecated, method, title: page.data.title ?? item.url };
});
