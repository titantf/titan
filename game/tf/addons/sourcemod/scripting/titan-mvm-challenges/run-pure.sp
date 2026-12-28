// Which wave follows which, for the goals of a run (#3602). Pure: no natives, no events.
#if defined _titan_mvmc_run_pure_included
 #endinput
#endif
#define _titan_mvmc_run_pure_included

/**
 * Did `wave` (from 1) come by itself: wave 1, or the one after `last`, which was won?
 * `open`: `last` began and was not won. False for a wave vote (mvm_jumptowave), back or
 * ahead, and for a lost wave that is played again.
 */
bool Run_IsNext(int wave, int last, bool open)
{
	return wave <= 1 || (wave == last + 1 && !open);
}

/** Did the run jump over a wave, or leave one before it was won? A lost wave played again is no skip. */
bool Run_Skips(int wave, int last, bool open)
{
	return wave > last && !Run_IsNext(wave, last, open);
}
