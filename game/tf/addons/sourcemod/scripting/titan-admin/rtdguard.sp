// titan-admin: staff cannot force an RTD perk that the server turned off (#728).
// RTD 2.5.5 skips the perks in `sm_rtd2_disabled` when a player rolls, but
// `sm_forcertd` (chat `!forcertd`) still applies them. A forced Frozen loops
// without end when the frozen player is hit and floods the error log, so the
// command is refused when its perk query names a disabled perk.
//
// RTD also finds a perk by its tags and id, so a query that does not spell
// the token ("freeze" finds Frozen) passed the name check (#135). RTD's own
// RTD2_CanForcePerk forward gets the perk that the query found: a perk that
// is not enabled is refused there, whatever the query was. RTD calls it for
// a player who forces (`!forcertd`, RTD2_Force), not for the server console,
// so the Pocket RTD item (a random roll from the console) is not touched.
//
// The Idle server (#1816) has only the perks that touch nobody but the player
// who rolled (titan/rtd_idle.inc). The others are turned off in RTD itself just
// before each roll and each force, because RTD turns its perks on again when it
// reads its settings. RTD starts afresh on each map, so nothing is put back.
// Nobody rolls on the target spot and no perk is forced on a player there.

// From RTD 2.5.5 scripting/include/rtd2.inc (RTDPerkProp), without the include:
// titan-admin also runs where RTD is not loaded, so these natives are optional.
#define RTDGUARD_PROP_NAME 0
#define RTDGUARD_PROP_TOKEN 3
#define RTDGUARD_PROP_ENABLED 13
#define RTDGUARD_PERKS 256      // more than RTD has (82)
#define RTDGUARD_LOG_DELAY 10.0 // RTD has read its perks and settings by then
native any RTD2_GetPerkAny(int perk, int prop);
native int RTD2_SetPerkAny(int perk, int prop, any value);
native int RTD2_FindPerk(const char[] query);
native void RTD2_GetPerkString(int perk, int prop, char[] buffer, int length);

void RtdGuard_Init()
{
	AddCommandListener(RtdGuard_OnForce, "sm_forcertd");
}

void RtdGuard_AskPluginLoad()
{
	MarkNativeAsOptional("RTD2_GetPerkAny");
	MarkNativeAsOptional("RTD2_SetPerkAny");
	MarkNativeAsOptional("RTD2_FindPerk");
	MarkNativeAsOptional("RTD2_GetPerkString");
}

/** Log line of the Idle server, once per map. */
void RtdGuard_OnConfigsExecuted()
{
	if (TitanRtdIdle_Is())
	{
		CreateTimer(RTDGUARD_LOG_DELAY, Timer_RtdGuardLog, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_RtdGuardLog(Handle timer)
{
	int on, off;
	if (RtdGuard_IdlePerks(on, off))
	{
		LogMessage("Idle server RTD on: %d perks can be rolled, %d are off", on, off);
	}
	else
	{
		LogMessage("Idle server RTD off: rtd.smx is not loaded");
	}
	return Plugin_Stop;
}

/** On the Idle server: turns off every perk that is not on its list. False elsewhere and without RTD. */
static bool RtdGuard_IdlePerks(int &on = 0, int &off = 0)
{
	if (!TitanRtdIdle_Is() || GetFeatureStatus(FeatureType_Native, "RTD2_FindPerk") != FeatureStatus_Available
		|| GetFeatureStatus(FeatureType_Native, "RTD2_SetPerkAny") != FeatureStatus_Available)
	{
		return false;
	}
	on = 0;
	off = 0;
	char id[8], token[32];
	for (int perk = 0; perk < RTDGUARD_PERKS; perk++)
	{
		// RTD also finds a perk by its number; past the last one it finds none.
		IntToString(perk, id, sizeof(id));
		if (RTD2_FindPerk(id) != perk)
		{
			break;
		}
		RTD2_GetPerkString(perk, RTDGUARD_PROP_TOKEN, token, sizeof(token));
		if (!TitanRtdIdle_Allowed(token))
		{
			RTD2_SetPerkAny(perk, RTDGUARD_PROP_ENABLED, false);
		}
		if (RTD2_GetPerkAny(perk, RTDGUARD_PROP_ENABLED))
		{
			on++;
		}
		else
		{
			off++;
		}
	}
	return on + off > 0;
}

/** On the target spot of the Idle server, where players level strange weapons on them. */
static bool RtdGuard_OnSpot(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanIdleFarm_OnSpot") == FeatureStatus_Available
		&& TitanIdleFarm_OnSpot(client);
}

// RTD 2.5.5 forward, before a player's own roll: anything but Plugin_Continue stops it.
public Action RTD2_CanRollDice(int client)
{
	if (!RtdGuard_IdlePerks() || !RtdGuard_OnSpot(client))
	{
		return Plugin_Continue;
	}
	PrintToChat(client, "%sYou cannot roll on the target spot. Walk away from it first.", TITAN_CHAT_TAG);
	return Plugin_Handled;
}

// RTD 2.5.5 forward: Plugin_Continue lets the force go on, anything else stops it.
public Action RTD2_CanForcePerk(int client, int target, int perk)
{
	if (RtdGuard_IdlePerks() && client != target && RtdGuard_OnSpot(target))
	{
		if (1 <= client <= MaxClients && IsClientInGame(client))
		{
			char styled[TITAN_CHAT_NAME_BYTES];
			TitanChat_StyledName(target, styled, sizeof(styled));
			Titan_PrintNamed(client, "%s%s is on the target spot: no perk for them.", TITAN_CHAT_TAG, styled);
		}
		return Plugin_Handled;
	}
	if (GetFeatureStatus(FeatureType_Native, "RTD2_GetPerkAny") != FeatureStatus_Available
		|| RTD2_GetPerkAny(perk, RTDGUARD_PROP_ENABLED))
	{
		return Plugin_Continue;
	}
	char name[64];
	if (GetFeatureStatus(FeatureType_Native, "RTD2_GetPerkString") == FeatureStatus_Available)
	{
		RTD2_GetPerkString(perk, RTDGUARD_PROP_NAME, name, sizeof(name));
	}
	if (name[0] == '\0')
	{
		strcopy(name, sizeof(name), "that perk");
	}
	if (1 <= client <= MaxClients && IsClientInGame(client))
	{
		PrintToChat(client, "%sThe RTD perk \"%s\" is turned off on this server.", TITAN_CHAT_TAG, name);
	}
	LogMessage("Refused forcing the disabled RTD perk %s from %L on %L", name, client, target);
	return Plugin_Handled;
}

public Action RtdGuard_OnForce(int client, const char[] command, int argc)
{
	bool idle = RtdGuard_IdlePerks(); // also for a random perk, which RTD picks from the ones that are on
	if (argc < 2)
	{
		return Plugin_Continue;
	}
	ConVar disabled = FindConVar("sm_rtd2_disabled");
	if (disabled == null)
	{
		return Plugin_Continue;
	}
	char list[256], query[64];
	disabled.GetString(list, sizeof(list));
	GetCmdArg(2, query, sizeof(query));
	// The server console too (an item, a staff tool): RTD2_CanForcePerk is not asked about it.
	int perk = idle ? RTD2_FindPerk(query) : -1;
	bool off = perk != -1 && !RTD2_GetPerkAny(perk, RTDGUARD_PROP_ENABLED);
	if (!off && !RtdGuard_IsDisabled(list, query))
	{
		return Plugin_Continue;
	}
	ReplyToCommand(client, "%sThe RTD perk \"%s\" is turned off on this server.", TITAN_TAG_PLAIN, query);
	LogMessage("Refused sm_forcertd %s from %L: the perk is off on this server", query, client);
	return Plugin_Handled;
}

/**
 * True when the perk query names a perk of the comma list: the same token, a
 * part of a token (3 letters or more, as RTD matches names), or a query that
 * contains a token.
 */
stock bool RtdGuard_IsDisabled(const char[] list, const char[] query)
{
	char tokens[32][32];
	int count = ExplodeString(list, ",", tokens, sizeof(tokens), sizeof(tokens[]));
	char needle[64];
	strcopy(needle, sizeof(needle), query);
	TrimString(needle);
	int length = strlen(needle);
	if (length == 0)
	{
		return false;
	}
	for (int i = 0; i < count; i++)
	{
		TrimString(tokens[i]);
		if (tokens[i][0] == '\0')
		{
			continue;
		}
		if (StrEqual(tokens[i], needle, false)
			|| (length >= 3 && StrContains(tokens[i], needle, false) != -1)
			|| StrContains(needle, tokens[i], false) != -1)
		{
			return true;
		}
	}
	return false;
}
