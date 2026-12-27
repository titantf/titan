"use client";

import { SEARCH_QUERY_MAX } from "@hype/contracts/search-words";

import { useListUrl } from "@/components/site/list-url";
import { SearchField, useTypedSearch } from "@/components/site/search-field";

/**
 * Search box for a list page. Results follow the typing (after a short
 * pause), the words live in the URL (`?q=`, so a search can be shared and Back
 * works), Escape or the × clears it, and a page number resets to the first
 * page. Without JavaScript it is a plain GET form.
 */
export function ListSearch({
	label,
	placeholder,
	param = "q",
	hidden,
	className,
}: {
	/**
	 * Params the plain GET form (no JavaScript) must keep, e.g. a tab
	 * (`{ tab: "couples" }`); with JavaScript every other param is kept.
	 */
	hidden?: Readonly<Record<string, string>>;
	/** Screen reader name, e.g. "Search patch notes". */
	label: string;
	placeholder: string;
	param?: string;
	className?: string;
}) {
	const { params, pathname, pending, update } = useListUrl();
	const current = params.get(param) ?? "";
	const typed = useTypedSearch(current, (text) =>
		update({ [param]: text || null })
	);

	return (
		<form
			action={pathname}
			className={className}
			method="get"
			onSubmit={(e) => {
				e.preventDefault();
				typed.onEnter();
			}}
		>
			{Object.entries(hidden ?? {}).map(([name, v]) => (
				<input key={name} name={name} type="hidden" value={v} />
			))}
			<SearchField
				{...typed}
				label={label}
				maxLength={SEARCH_QUERY_MAX}
				name={param}
				pending={pending}
				placeholder={placeholder}
			/>
		</form>
	);
}
