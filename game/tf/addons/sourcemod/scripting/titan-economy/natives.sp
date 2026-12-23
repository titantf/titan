// include/titan/economy.inc (frozen interface, §10.3).

GlobalForward g_fwdLevelUp;

void Natives_Register()
{
	CreateNative("TitanEconomy_AwardXP", Native_AwardXP);
	CreateNative("TitanEconomy_GetLevel", Native_GetLevel);
	CreateNative("TitanEconomy_GetShownLevel", Native_GetShownLevel);
	CreateNative("TitanEconomy_GetRebirths", Native_GetRebirths);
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
	Economy_ReasonLabel(reason, label, sizeof(label));
	return Economy_AwardXP(client, 0, baseMilli, reason, label);
}

// native int TitanEconomy_GetLevel(int client);   (lifetime level, for unlocks)
public any Native_GetLevel(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return Natives_ValidClient(client) ? Economy_LifetimeLevel(client) : 1;
}

// native int TitanEconomy_GetShownLevel(int client);   (display only)
public any Native_GetShownLevel(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return Natives_ValidClient(client) ? g_iLevel[client] : 1;
}

// native int TitanEconomy_GetRebirths(int client);
public any Native_GetRebirths(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return Natives_ValidClient(client) ? g_iRebirths[client] : 0;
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
