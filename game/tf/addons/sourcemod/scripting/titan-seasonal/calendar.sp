// titan-seasonal: the holiday calendar (legacy titan/stock/event.sp
// g_bIsEventActive, titan/admin/holiday.sp sm_fh, holiday cvars of core.sp).
// The server publishes the active holidays of the UTC day in the bootstrap
// section `seasonal.active.*`; `sm_fh <n>` (root) forces one on this server
// through `titan_force_holiday` (legacy TitanEvent values: 1 lunar,
// 2 valentines, 3 April Fools, 4 April Fools phase 1, 5 Rick May, 6 birthday,
// 7 Halloween, 8 Halloween phase 1, 9 Christmas, 10 Christmas phase 1,
// 11 Christmas phase 2; 0 / -1 = follow the calendar). titan-mvm reads the cvar too.

// The Holiday enum, its bootstrap keys and the forced groups are in pure.sp.

bool g_bHoliday[Holiday_Count];
ConVar g_cvForceHoliday;

void Calendar_Init()
{
	g_cvForceHoliday = CreateConVar("titan_force_holiday", "0", "Force a holiday on this server (legacy TitanEvent value, 0 = calendar)");
	g_cvForceHoliday.AddChangeHook(OnForceHolidayChanged);
	RegAdminCmd("sm_fh", Command_ForceHoliday, ADMFLAG_CONFIG, "Force a holiday: sm_fh <0-11>");
}

public void OnForceHolidayChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Calendar_Refresh();
	Calendar_ApplyCvars();
}

bool Holiday_Active(Holiday holiday)
{
	return g_bHoliday[holiday];
}

void Calendar_Refresh()
{
	int forced = g_cvForceHoliday == null ? 0 : g_cvForceHoliday.IntValue;
	if (forced >= 1)
	{
		Holiday_ApplyForced(forced, g_bHoliday);
		return;
	}
	char path[64];
	for (int i = 0; i < view_as<int>(Holiday_Count); i++)
	{
		int value = 0;
		Holiday_ActivePath(view_as<Holiday>(i), path, sizeof(path));
		g_bHoliday[i] = g_bApi && TitanAPI_GetServerInt(path, value) && value != 0;
	}
}

/** Legacy core.sp cvars: tf_birthday on the birthday month, Halloween potions and skeleton mobs in Halloween. */
void Calendar_ApplyCvars()
{
	ConVar birthday = FindConVar("tf_birthday");
	if (birthday != null)
	{
		birthday.SetInt(Holiday_Active(Holiday_Birthday) ? 1 : 0, true, true);
	}
	ConVar potions = FindConVar("sv_halloween_potions_enable");
	if (potions != null && Holiday_Active(Holiday_Halloween))
	{
		potions.SetInt(1, true, true);
	}
	ZombieMob_Apply(); // stock skeleton mobs (zombiemob.sp, #102)
	Halloween_ApplySouls(); // soul packs in MvM (halloween.sp, #4917)
}

public Action Command_ForceHoliday(int client, int args)
{
	char arg[16];
	GetCmdArg(1, arg, sizeof(arg));
	int forced;
	int read = StringToIntEx(arg, forced);
	if (read == 0 || read != strlen(arg) || forced < 0 || forced > 11)
	{
		// Without this a typo turned every holiday off.
		Seasonal_Reply(client, "Usage: sm_fh <0-11>, 0 turns the forced holiday off. Now: %d.", g_cvForceHoliday.IntValue);
		return Plugin_Handled;
	}
	g_cvForceHoliday.SetInt(forced);
	LogAction(client, -1, "\"%L\" set the forced holiday to %d", client, forced);
	static const char messages[][] =
	{
		"Holidays have been disabled",
		"Lunar New Year holiday is now enabled",
		"Valentines holiday is now enabled",
		"April Fools holiday is now enabled",
		"April Fools (Phase 1) holiday is now enabled",
		"Rick May holiday is now enabled",
		"Birthday holiday is now enabled",
		"Halloween holiday is now enabled",
		"Halloween (Phase 1) holiday is now enabled",
		"Christmas holiday is now enabled",
		"Christmas (Phase 1) holiday is now enabled",
		"Christmas (Phase 2) holiday is now enabled"
	};
	static const char icons[][] =
	{
		"cappoint_progressbar_blocked", "d_purgatory", "ico_notify_highfive", "eotl_duck_dneg", "eotl_duck_dneg",
		"ico_kart", "obj_status_icon_sapper", "ico_ghost", "ico_ghost", "d_purgatory", "d_purgatory", "d_purgatory"
	};
	Calendar_GameMessage(messages[forced], icons[forced], 5.0);
	Seasonal_Reply(client, "%s.", messages[forced]);
	return Plugin_Handled;
}

/** Legacy ShowGameMessage: a game_text_tf toast for everyone. */
void Calendar_GameMessage(const char[] message, const char[] icon, float time)
{
	if (!Titan_CanSpawnEntity())
	{
		return;
	}
	int entity = CreateEntityByName("game_text_tf");
	if (!Titan_IsValidServerEnt(entity))
	{
		return;
	}
	DispatchKeyValue(entity, "message", message);
	DispatchKeyValue(entity, "display_to_team", "0");
	DispatchKeyValue(entity, "background", "0");
	DispatchKeyValue(entity, "icon", icon);
	DispatchSpawn(entity);
	AcceptEntityInput(entity, "Display");
	Titan_KillEntityIn(entity, time);
}
