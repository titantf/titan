// include/titan/economy.inc (frozen interface, §10.3).

GlobalForward g_fwdLevelUp;

void Natives_Register()
{
	CreateNative("TitanEconomy_AwardXP", Native_AwardXP);
	CreateNative("TitanEconomy_GetLevel", Native_GetLevel);
	CreateNative("TitanEconomy_GetMultiplier", Native_GetMultiplier);
	g_fwdLevelUp = new GlobalForward("TitanEconomy_OnLevelUp", ET_Ignore, Param_Cell, Param_Cell);
}

static bool Natives_ValidClient(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client);
}

// native int TitanEconomy_AwardXP(int client, int baseMilliXp, const char[] reason);
public any Native_AwardXP(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int baseMilli = GetNativeCell(2);
	char reason[64];
	GetNativeString(3, reason, sizeof(reason));
	if (!Natives_ValidClient(client) || reason[0] == '\0')
	{
		return 0;
	}
	char label[64];
	Natives_ReasonLabel(reason, label, sizeof(label));
	return Economy_AwardXP(client, 0, baseMilli, reason, label);
}

/** Hint label of an XP reason awarded by another plugin (legacy Client_AddXP messages). */
static void Natives_ReasonLabel(const char[] reason, char[] label, int maxlen)
{
	if (StrEqual(reason, "oddity"))
	{
		strcopy(label, maxlen, "Oddity Collected");
	}
	else if (StrEqual(reason, "endgameItem"))
	{
		strcopy(label, maxlen, "Collected End Game Item");
	}
	else if (StrEqual(reason, "pageCollected"))
	{
		strcopy(label, maxlen, "Page Collected");
	}
	else if (StrEqual(reason, "escaped"))
	{
		strcopy(label, maxlen, "Escaped");
	}
	else if (StrEqual(reason, "tribute"))
	{
		strcopy(label, maxlen, "Paid Tribute");
	}
	else
	{
		strcopy(label, maxlen, reason);
	}
}

// native int TitanEconomy_GetLevel(int client);
public any Native_GetLevel(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return Natives_ValidClient(client) ? g_iLevel[client] : 1;
}

// native float TitanEconomy_GetMultiplier(int client);   (display only)
public any Native_GetMultiplier(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Natives_ValidClient(client))
	{
		return 1.0;
	}
	return 1.0 + float(Boosts_BonusPct(client)) / 100.0;
}

void Natives_FireLevelUp(int client, int level)
{
	Call_StartForward(g_fwdLevelUp);
	Call_PushCell(client);
	Call_PushCell(level);
	Call_Finish();
}
