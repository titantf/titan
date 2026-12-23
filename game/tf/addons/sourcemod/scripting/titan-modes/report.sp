// Natives of include/titan/modes.inc and the one place an objective is
// counted: Law_Progress of titan-law.

void Report_Register()
{
	CreateNative("TitanMode_GetId", Native_GetId);
	CreateNative("TitanMode_Is", Native_Is);
	CreateNative("TitanMode_HasSet", Native_HasSet);
	CreateNative("TitanMode_GetGamemode", Native_GetGamemode);
	CreateNative("TitanMode_Report", Native_Report);
}

public any Native_GetId(Handle plugin, int numParams)
{
	SetNativeString(1, g_Mode.id, GetNativeCell(2));
	return g_Mode.id[0] != '\0';
}

public any Native_Is(Handle plugin, int numParams)
{
	char id[MODE_ID_LEN];
	GetNativeString(1, id, sizeof(id));
	return id[0] != '\0' && StrEqual(id, g_Mode.id, false);
}

public any Native_HasSet(Handle plugin, int numParams)
{
	char wanted[MODE_ID_LEN], set[MODE_ID_LEN];
	GetNativeString(1, wanted, sizeof(wanted));
	int pos = 0;
	while (List_Next(g_Mode.sets, " ", pos, set, sizeof(set)))
	{
		if (StrEqual(set, wanted, false))
		{
			return true;
		}
	}
	return false;
}

public any Native_GetGamemode(Handle plugin, int numParams)
{
	char name[MODE_GAMEMODE_LEN];
	Detect_Gamemode(name, sizeof(name));
	SetNativeString(1, name, GetNativeCell(2));
	return 0;
}

public any Native_Report(Handle plugin, int numParams)
{
	char code[MODE_VALUE_LEN];
	GetNativeString(2, code, sizeof(code));
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return false;
	}
	int objective = g_hObjectives.FindString(code, ModeObjective::code);
	if (objective == -1)
	{
		static char last[MODE_VALUE_LEN];
		if (!StrEqual(last, code))   // once per code, not once per event
		{
			strcopy(last, sizeof(last), code);
			LogError("TitanMode_Report: the running mode (%s) has no objective \"%s\" in its ini file.", g_Mode.id, code);
		}
		return false;
	}
	return Report_Objective(client, objective, GetNativeCell(3), GetNativeCell(4));
}

bool Report_Objective(int client, int objective, int amount, int client2)
{
	if (amount <= 0 || GetFeatureStatus(FeatureType_Native, "Law_Progress") != FeatureStatus_Available)
	{
		return false;
	}
	ModeObjective entry;
	g_hObjectives.GetArray(objective, entry);
	bool counted = Law_Progress(client, client2, entry.code, amount);
	if (g_cvDebug.BoolValue)
	{
		LogMessage("%s +%d for %N (other player %d)%s", entry.code, amount, client, client2, counted ? "" : ": not counted");
	}
	return counted;
}
