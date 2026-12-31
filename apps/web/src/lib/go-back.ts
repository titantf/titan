import type { Route } from "next";
import type { useRouter } from "next/navigation";

/**
 * What Cancel and "Go back" do: the page before, or `otherwise` in a tab that
 * opened here and so has none.
 */
export function goBack(
	router: ReturnType<typeof useRouter>,
	otherwise: string
) {
	if (window.history.length > 1) {
		router.back();
	} else {
		router.push(otherwise as Route);
	}
}
