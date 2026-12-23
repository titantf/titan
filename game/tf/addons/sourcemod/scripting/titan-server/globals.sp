// titan-server: shared state, cvars and gamemode helpers (legacy core.sp
// globals and titan/stock/{gamemode,map,mvm,player,patch}.sp, only what this
// plugin uses).

#define SERVER_WEB_DEFAULT "https://titan.tf"

bool g_bApi;

ConVar g_cvServerType;      // sm_servertype (legacy core.sp)
ConVar g_cvDefaultMap;      // titan_defaultmap
ConVar g_cvRegion;          // titan_region
ConVar g_cvPlace;           // titan_place
ConVar g_cvMultiMod;        // titan_multimod
ConVar g_cvFastDl;          // titan_custom_fastdl_url
ConVar g_cvWebUrl;          // titan_server_web_url

/** Hostname as configured (re-applied every minute) and without "titan.tf"/region decoration. */
char g_sOriginalHostname[256];
char g_sHostnameNoRegion[256];

void Globals_Init()
{
	g_cvServerType = CreateConVar("sm_servertype", "Unknown", "Gamemode name of this server (welcome text, game description).");
	g_cvDefaultMap = CreateConVar("titan_defaultmap", "", "Map loaded by the daily restart (\"\" = reload the current map).");
	g_cvRegion = CreateConVar("titan_region", "", "Region shown in the server name, e.g. HK or US (\"\" = the region of the hostname in server.cfg).");
	g_cvPlace = CreateConVar("titan_place", "", "Where the machine runs, shown in the server name before titan_region, e.g. VA, DE or HK (\"\" = the titan_place line setup.sh writes in server.cfg).");
	g_cvMultiMod = CreateConVar("titan_multimod", "0", "1 = multi-mod server (keeps mp_match_end_at_timelimit / stalemate timelimit).", _, true, 0.0, true, 1.0);
	g_cvFastDl = CreateConVar("titan_custom_fastdl_url", "", "sv_downloadurl override (\"\" = titan_fastdl_url).");
	g_cvWebUrl = CreateConVar("titan_server_web_url", SERVER_WEB_DEFAULT, "Website origin for MOTD links (no trailing slash).");
}

void Server_GetType(char[] buffer, int maxlen)
{
	g_cvServerType.GetString(buffer, maxlen);
}

bool Server_TypeContains(const char[] needle)
{
	char type[64];
	Server_GetType(type, sizeof(type));
	return StrContains(type, needle) != -1;
}

/** Legacy TryGetMapName: display name of the current map (workshop ids stripped). */
void Server_GetMapName(char[] buffer, int maxlen)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (!GetMapDisplayName(map, buffer, maxlen))
	{
		strcopy(buffer, maxlen, map);
	}
}

bool Server_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	Server_GetMapName(map, sizeof(map));
	return StrContains(map, needle) != -1;
}

/** Legacy g_bIsMvM: an mvm_ map or the "Attack on Teufort" gamemode. */
bool Server_IsMvM()
{
	char type[64];
	Server_GetType(type, sizeof(type));
	return Server_MapContains("mvm_") || StrEqual(type, "Attack on Teufort");
}

bool Server_IsAOT()
{
	char type[64];
	Server_GetType(type, sizeof(type));
	return StrEqual(type, "Attack on Teufort");
}

bool Server_IsPlayingMvM()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

int Server_ObjectiveResource()
{
	return FindEntityByClassname(-1, "tf_objective_resource");
}

int Server_MvMWave()
{
	int ent = Server_ObjectiveResource();
	return ent == -1 ? 0 : GetEntProp(ent, Prop_Send, "m_nMannVsMachineWaveCount");
}

int Server_MvMTotalWaves()
{
	int ent = Server_ObjectiveResource();
	return ent == -1 ? 0 : GetEntProp(ent, Prop_Send, "m_nMannVsMachineMaxWaveCount");
}

/** Legacy GetCurrentMissionName: the MvM popfile without map prefix (or ""). */
void Server_GetMissionName(char[] buffer, int maxlen)
{
	buffer[0] = '\0';
	int ent = Server_ObjectiveResource();
	if (!Server_IsPlayingMvM() || ent == -1)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], prefix[PLATFORM_MAX_PATH];
	GetEntPropString(ent, Prop_Send, "m_iszMvMPopfileName", buffer, maxlen);
	Server_GetMapName(map, sizeof(map));
	FormatEx(prefix, sizeof(prefix), "%s_", map);
	ReplaceString(buffer, maxlen, prefix, "", false);
	ReplaceString(buffer, maxlen, map, "", false);
	ReplaceString(buffer, maxlen, "scripts/population/", "", false);
	ReplaceString(buffer, maxlen, ".pop", "", false);
}

/** Humans in game. */
int Server_CountHumans()
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			count++;
		}
	}
	return count;
}

/** Humans connected (also still loading). */
int Server_CountConnectedHumans()
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && !IsFakeClient(i))
		{
			count++;
		}
	}
	return count;
}

int Server_CountAllBots()
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && IsFakeClient(i))
		{
			count++;
		}
	}
	return count;
}

/** Legacy GetBotCount(true): playing bots, 0 on MvM (robots are not players). */
int Server_CountPlayingBots()
{
	if (Server_IsMvM())
	{
		return 0;
	}
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && IsFakeClient(i) && GetClientTeam(i) != 1)
		{
			count++;
		}
	}
	return count;
}

int Server_CountSourceTV()
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && (IsClientSourceTV(i) || IsClientReplay(i)))
		{
			count++;
		}
	}
	return count;
}

bool Server_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Legacy GetPatchVersion: PatchVersion from steam.inf (-1 when unreadable). */
int Server_GetPatchVersion()
{
	File file = OpenFile("steam.inf", "r");
	if (file == null)
	{
		return -1;
	}
	int version;
	char line[256];
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		ReplaceString(line, sizeof(line), ".", "");
		int pos = FindCharInString(line, '=');
		if (pos == -1)
		{
			continue;
		}
		line[pos] = '\0';
		if (StrEqual(line, "PatchVersion", false))
		{
			version = StringToInt(line[pos + 1]);
		}
	}
	delete file;
	return version;
}

/** Open a website page (`path` starts with "/") or an absolute URL in the MOTD. */
void Server_OpenWeb(int client, const char[] pathOrUrl)
{
	char url[512];
	if (StrContains(pathOrUrl, "://") != -1)
	{
		strcopy(url, sizeof(url), pathOrUrl);
	}
	else
	{
		g_cvWebUrl.GetString(url, sizeof(url));
		StrCat(url, sizeof(url), pathOrUrl);
	}
	Titan_ShowSite(client, "Titan", url);
}
