/**
 * Whether staff can confirm an order action: they have seen which orders it
 * changes, the list is not being loaded again, and there is one at all (#4258).
 */
export const previewReady = ({
	data,
	failed,
	loading,
}: {
	data: { orderIds: readonly string[] } | undefined;
	failed: boolean;
	loading: boolean;
}): boolean =>
	data !== undefined && !failed && !loading && data.orderIds.length > 0;
