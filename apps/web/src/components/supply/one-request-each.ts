/**
 * Sends at most one request at a time for each id. A second press for an id
 * whose request is still out sends nothing; another id does not wait for it.
 * `onChange` gets the ids that are out now.
 */
export function oneRequestEach(onChange: (out: ReadonlySet<string>) => void) {
	const out = new Set<string>();
	return async (id: string, request: () => Promise<unknown>) => {
		if (out.has(id)) {
			return;
		}
		out.add(id);
		onChange(new Set(out));
		try {
			await request();
		} catch {
			// The request says itself what went wrong.
		} finally {
			out.delete(id);
			onChange(new Set(out));
		}
	};
}
