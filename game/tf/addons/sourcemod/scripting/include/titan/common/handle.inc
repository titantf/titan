// Shared handle/menu helpers (ported from titan/stock/handle.sp, titan/function/handle.sp).
// FROZEN for domains (§10.1.1).
#if defined _titan_common_handle_included
 #endinput
#endif
#define _titan_common_handle_included

/** Kill a timer handle and null the variable. */
stock void Titan_ClearTimer(Handle &timer)
{
	if (timer != null)
	{
		KillTimer(timer);
		timer = null;
	}
}

/** Menu handler that only frees the menu (informational menus). */
stock int Titan_MenuHandler_Close(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}
