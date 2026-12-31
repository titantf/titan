/**
 * The fields of `now` that differ from `before`. An edit form sends only these,
 * so that it does not undo what others saved while it was open (#5052).
 */
export const changedFields = <T extends object>(
	now: T,
	before: Partial<T>
): Partial<T> =>
	Object.fromEntries(
		Object.entries(now).filter(
			([key, value]) =>
				JSON.stringify(before[key as keyof T]) !== JSON.stringify(value)
		)
	) as Partial<T>;
