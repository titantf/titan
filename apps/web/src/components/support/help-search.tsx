import { Input } from "@hype/ui/components/input";
import { SearchIcon } from "lucide-react";

/** GET form → /help/topics/<scope>?q= (legacy POST search_parameters redirect). */
export function HelpSearch({
	defaultValue,
	scope = "all",
	placeholder = "You have questions? We have the answers!",
	size = "default",
}: {
	defaultValue?: string;
	scope?: string;
	placeholder?: string;
	size?: "default" | "lg";
}) {
	return (
		<form action={`/help/topics/${scope}`} className="relative" method="get">
			<SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
			<Input
				aria-label="Search help articles"
				className={size === "lg" ? "h-11 pl-9 text-base" : "pl-9"}
				defaultValue={defaultValue}
				maxLength={100}
				name="q"
				placeholder={placeholder}
				type="search"
			/>
		</form>
	);
}
