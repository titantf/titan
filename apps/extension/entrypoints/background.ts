import { registerBadgeRefresh } from "@/lib/background-listeners";
import { refreshBadge } from "@/lib/badge";

export default defineBackground(() => {
	registerBadgeRefresh(browser, () => {
		refreshBadge();
	});
});
