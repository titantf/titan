/**
 * Write option for rows that only matter for seconds or minutes: rate-limit
 * counters, the batch lease, who is online. The database answers once it has
 * the write in memory instead of after the disk has it. While a site update
 * kept the disk busy, that wait held requests up for 0.5 to 6 s (#1467). A
 * crash of the database can lose the last moment of these rows, which only
 * resets a counter. Never for money, items or progress, and never inside a
 * transaction (the commit decides there).
 */
export const SHORT_LIVED_WRITE = { writeConcern: { j: false, w: 1 } } as const;
