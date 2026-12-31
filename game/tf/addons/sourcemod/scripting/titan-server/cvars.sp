// titan-server: server cvar enforcement, hostname, sv_tags and the Steam game
// description (legacy core.sp OnConfigsExecuted / Timer_UpdateConVars /
// Timer_GameDescription / OnTitanConVarChanged / OnPluginEnd).
//
// Secrets never live in source: the Sentry DSN of the crash reporter is read
// from the gitignored configs/titan/secrets.cfg ("Secrets" { "sentry_dsn" "…" }).
// Holiday-dependent cvars (tf_birthday, sv_halloween_potions_enable) belong to
// titan-seasonal.

static const char g_sServerTags[][] = { "titan", "24/7", "fast" };

// Voice command spam (#958). TF2 now rate-limits voice commands
// (tf_voice_command_suspension_mode 2: 5 commands, then one per 6 s) and keeps
// tf_max_voice_speak_delay at 0.1 s or more, so the old "-2" did nothing.
// Mode 0 turns the rate limit off and 0.1 s is the shortest delay the game
// allows. The medic cry (titan-effects) and the "(Voice)" chat line
// (titan-chat) keep their own cooldowns.
#define VOICE_SUSPENSION_MODE 0
#define VOICE_SPEAK_DELAY 0.1
static const char g_sHostnameDecorations[][] = { "✦", "►", "◄" };

ConVar g_cvFastDlDefault;
ConVar g_cvMapDownloadBase;
ConVar g_cvDynamicMotdUrl;

void Cvars_Init()
{
	g_cvFastDlDefault = CreateConVar("titan_fastdl_url", "https://fastdl.titan.tf/tf/", "Default sv_downloadurl (titan_custom_fastdl_url wins).");
	g_cvMapDownloadBase = CreateConVar("titan_map_download_base", "https://zeus.titan.tf/tf/maps", "sm_map_download_base of the map downloader plugin.");
	g_cvDynamicMotdUrl = CreateConVar("titan_dynamicmotd_url", "https://titan.tf/welcome?ingame=1", "dynamicmotd_url of the dynamic MOTD plugin: the page TF2 shows on every connect and map change (the welcome page, #1510; keep it light, #1262).");
	g_cvFastDl.AddChangeHook(Cvars_OnFastDlChanged);
	ConVar tags = FindConVar("sv_tags");
	if (tags != null)
	{
		tags.AddChangeHook(Cvars_OnTagsChanged);
	}
	static const char voice[][] = { "tf_voice_command_suspension_mode", "tf_max_voice_speak_delay" };
	for (int i = 0; i < sizeof(voice); i++)
	{
		ConVar cv = FindConVar(voice[i]);
		if (cv == null)
		{
			LogError("Voice command spam: no %s in this TF2 build (#958)", voice[i]);
			continue;
		}
		cv.AddChangeHook(Cvars_OnVoiceChanged);
	}
}

static bool g_bApplyingVoice;

/** Sets the voice spam cvars (#958); true when they already were. */
static bool Cvars_ApplyVoice()
{
	bool already = true;
	g_bApplyingVoice = true;
	ConVar cv = FindConVar("tf_voice_command_suspension_mode");
	if (cv != null && cv.IntValue != VOICE_SUSPENSION_MODE)
	{
		already = false;
		cv.SetInt(VOICE_SUSPENSION_MODE, true, false);
	}
	cv = FindConVar("tf_max_voice_speak_delay");
	if (cv != null && cv.FloatValue > VOICE_SPEAK_DELAY + 0.001)
	{
		already = false;
		cv.SetFloat(VOICE_SPEAK_DELAY, true, false);
	}
	g_bApplyingVoice = false;
	return already;
}

/** A config, plugin or game update changed a voice spam cvar: log it and set it back. */
public void Cvars_OnVoiceChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (g_bApplyingVoice || Cvars_ApplyVoice())
	{
		return;
	}
	char name[64];
	convar.GetName(name, sizeof(name));
	LogMessage("Voice command spam: %s was changed from \"%s\" to \"%s\", set back (#958)", name, oldValue, newValue);
}

/** One line per map with the live values, the read-back proof of #958. */
static void Cvars_LogVoice()
{
	ConVar mode = FindConVar("tf_voice_command_suspension_mode");
	ConVar delay = FindConVar("tf_max_voice_speak_delay");
	LogMessage("Voice command spam: tf_voice_command_suspension_mode %d, tf_max_voice_speak_delay %.2f",
		mode != null ? mode.IntValue : -1, delay != null ? delay.FloatValue : -1.0);
}

static bool g_bCleaningTags;

/** Any edit of sv_tags (TF2, other plugins, configs) leaves a clean list (#982, names.sp). */
public void Cvars_OnTagsChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (g_bCleaningTags)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], clean[256];
	Server_GetMapName(map, sizeof(map));
	Names_CleanTags(newValue, strncmp(map, "gm_", 3, false) == 0, clean, sizeof(clean));
	if (!StrEqual(clean, newValue))
	{
		g_bCleaningTags = true;
		convar.SetString(clean);
		g_bCleaningTags = false;
	}
}

public void Cvars_OnFastDlChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (newValue[0] != '\0')
	{
		Cvars_SetString("sv_downloadurl", newValue);
	}
}

static void Cvars_SetInt(const char[] name, int value, bool notify = true)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetInt(value, true, notify);
	}
}

static void Cvars_SetFloat(const char[] name, float value)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetFloat(value, true, true);
	}
}

static void Cvars_SetString(const char[] name, const char[] value)
{
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetString(value, true, true);
	}
}

static void Cvars_StripDecorations(char[] hostname, int maxlen)
{
	for (int i = 0; i < sizeof(g_sHostnameDecorations); i++)
	{
		ReplaceString(hostname, maxlen, g_sHostnameDecorations[i], "");
	}
	TrimString(hostname);
}

/**
 * The quoted value of the first `<key> "<value>"` line of cfg/server.cfg, ""
 * when there is none. setup.sh writes the server's own name (TITAN_HOSTNAME)
 * and titan_place (TITAN_PLACE) there, before any map config renames the server.
 */
static void Cvars_ServerCfgValue(const char[] key, char[] value, int maxlen)
{
	value[0] = '\0';
	File file = OpenFile("cfg/server.cfg", "r");
	if (file == null)
	{
		return;
	}
	char line[256];
	int keyLen = strlen(key);
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		int quote = FindCharInString(line, '"');
		// The whole key: "titan_place" must not match a "titan_placeholder" line.
		if (strncmp(line, key, keyLen) != 0 || quote == -1
			|| (line[keyLen] != ' ' && line[keyLen] != '\t' && line[keyLen] != '"'))
		{
			continue;
		}
		int endQuote = FindCharInString(line[quote + 1], '"');
		if (endQuote != -1)
		{
			line[quote + 1 + endQuote] = '\0';
		}
		strcopy(value, maxlen, line[quote + 1]);
		TrimString(value);
		break;
	}
	delete file;
}

/**
 * The region part of the server name: where the machine runs ("VA", #1138),
 * else the older region code ("US"). titan_place, else server.cfg's titan_place
 * line: titan-server.cfg runs after server.cfg and holds titan_place "" when
 * it was written on a fresh install. Then titan_region, else the region of
 * server.cfg's name ("US" of "titan.tf US | x1000").
 */
static void Cvars_NameRegion(char[] region, int maxlen)
{
	g_cvPlace.GetString(region, maxlen);
	TrimString(region);
	if (region[0] == '\0')
	{
		Cvars_ServerCfgValue("titan_place", region, maxlen);
	}
	if (region[0] == '\0')
	{
		g_cvRegion.GetString(region, maxlen);
		TrimString(region);
	}
	if (region[0] == '\0')
	{
		char name[256], mode[192];
		Cvars_ServerCfgValue("hostname", name, sizeof(name));
		Names_Split(name, region, maxlen, mode, sizeof(mode));
	}
}

/**
 * One name format, "titan.tf <region> | <mode>" (#982), with the region of this
 * server (Cvars_NameRegion) whatever region a map config wrote, and its boost
 * level (boostlevel.sp); "Experiment" gets its number.
 */
static void Cvars_FormatHostname()
{
	ConVar hostnameCv = FindConVar("hostname");
	if (hostnameCv == null)
	{
		return;
	}
	char hostname[256], region[16], experiment[32], formatted[256], mode[192];
	hostnameCv.GetString(hostname, sizeof(hostname));
	Cvars_NameRegion(region, sizeof(region));
	FormatEx(experiment, sizeof(experiment), "Experiment %03d", GetRandomInt(0, 999));
	ReplaceString(hostname, sizeof(hostname), "Experiment", experiment);
	Names_Format(hostname, region, BoostLevel_Now(), formatted, sizeof(formatted));
	strcopy(g_sOriginalHostname, sizeof(g_sOriginalHostname), formatted);
	hostnameCv.SetString(formatted, true, true);

	// Heartbeat name: the mode only, without brand, region, level and decorations ("Turbine x1000").
	Names_Split(formatted, region, sizeof(region), mode, sizeof(mode));
	Cvars_StripDecorations(mode, sizeof(mode));
	strcopy(g_sHostnameNoRegion, sizeof(g_sHostnameNoRegion), mode);
}

static void Cvars_ApplyTags()
{
	Util_RemoveServerTag("dmgspread");
	Util_RemoveServerTag("increased_maxplayers");
	for (int i = 0; i < sizeof(g_sServerTags); i++)
	{
		Util_AddServerTag(g_sServerTags[i]);
	}
}

/** Sentry DSN from the gitignored secrets file (never in source). */
static void Cvars_ApplySecrets()
{
	ConVar dsn = FindConVar("ce_sentry_dsn_url");
	if (dsn == null)
	{
		return;
	}
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/titan/secrets.cfg");
	KeyValues kv = new KeyValues("Secrets");
	if (kv.ImportFromFile(path))
	{
		char value[256];
		kv.GetString("sentry_dsn", value, sizeof(value));
		if (value[0] != '\0')
		{
			dsn.SetString(value, true, false);
		}
	}
	delete kv;
}

void Cvars_OnConfigsExecuted()
{
	Cvars_FormatHostname();
	Cvars_ApplyTags();
	// The next frame: the idle and template settings, which run after this, can still change the mode.
	RequestFrame(Cvars_SetGameDescription);

	// sourcemod / plugin settings
	Cvars_SetInt("sm_menu_sounds", 1);
	char url[256];
	g_cvFastDl.GetString(url, sizeof(url));
	if (url[0] == '\0')
	{
		g_cvFastDlDefault.GetString(url, sizeof(url));
	}
	Cvars_SetString("sv_downloadurl", url);
	Cvars_SetInt("dynamicmotd_big", 1);
	g_cvDynamicMotdUrl.GetString(url, sizeof(url));
	Cvars_SetString("dynamicmotd_url", url);
	Cvars_SetInt("tf_forced_holiday", Server_MapContains("tf2ware") ? 0 : 2);
	Cvars_SetInt("nativevotes_vote_delay", 300);
	Cvars_SetInt("decalfrequency", 1);
	Cvars_SetInt("tv_enable", 0);

	// networking. sv_maxrate 0 = no server cap, the client's own `rate` decides
	// (#1145: at 50000 HK x1000 showed out choke with only 3 players on, flow
	// 36 KB/s). Update and command rates stay 66; parallel packing stays off
	// (a known crash risk with send proxy hooks, see #1079/#1124).
	Cvars_SetInt("sv_maxrate", 0);
	Cvars_SetInt("sv_minrate", 7500);
	Cvars_SetInt("sv_maxupdaterate", 66);
	Cvars_SetInt("sv_minupdaterate", 20);
	Cvars_SetInt("sv_maxcmdrate", 66);
	Cvars_SetInt("sv_mincmdrate", 30);
	Cvars_SetInt("net_splitpacket_maxrate", 1048576);
	Cvars_SetFloat("net_maxcleartime", 0.01);
	Cvars_SetInt("sv_lowedict_action", 0);
	Cvars_SetInt("sv_lowedict_threshold", 8);
	// Security hold (Source-1-Games #8508): no client uploads (sprays, custom
	// files). Voice chat is decided on its own, in voicechat.sp (#1919).
	Cvars_SetInt("sv_allowupload", 0);
	Cvars_SetInt("sv_allowdownload", 1);
	Cvars_SetInt("sv_parallel_packentities", 0);
	Cvars_SetInt("sv_parallel_sendsnapshot", 0);
	ServerCommand("sv_pure -1");

	// server behaviour
	Cvars_SetInt("sv_allow_wait_command", 1);
	Cvars_SetInt("sv_cheats", 0);
	Cvars_SetInt("sv_hudhint_sound", 0);
	Cvars_SetInt("sv_motd_unload_on_dismissal", 1);
	Cvars_SetInt("sv_pausable", 0);
	Cvars_SetInt("sv_pure_kick_clients", 0);
	Cvars_SetInt("sv_pure_trace", 0);
	Cvars_SetInt("sv_timeout", 9999);
	Cvars_SetInt("sv_max_queries_sec", 5);
	VoiceChat_Apply();
	Cvars_SetInt("host_thread_mode", 2);
	Cvars_SetString("sv_allow_point_servercommand", "always");

	// votes
	Cvars_SetInt("sv_allow_votes", 1);
	Cvars_SetInt("sv_vote_allow_spectators", 1);
	Cvars_SetInt("sv_vote_creation_timer", 120);
	Cvars_SetInt("sv_vote_failure_timer", 60);
	Cvars_SetInt("sv_vote_issue_autobalance_allowed", 0);
	Cvars_SetInt("sv_vote_issue_changelevel_allowed", 0);
	Cvars_SetInt("sv_vote_issue_changelevel_allowed_mvm", 0);
	Cvars_SetInt("sv_vote_issue_kick_allowed", 0);
	Cvars_SetInt("sv_vote_issue_kick_allowed_mvm", 0);
	Cvars_SetInt("sv_vote_issue_nextlevel_allowed", 0);
	Cvars_SetInt("sv_vote_issue_nextlevel_allowextend", 0);
	Cvars_SetInt("sv_vote_issue_nextlevel_choicesmode", 1);
	Cvars_SetInt("sv_vote_issue_nextlevel_prevent_change", 0);
	Cvars_SetInt("sv_vote_issue_restart_game_allowed", 0);
	Cvars_SetInt("sv_vote_issue_restart_game_allowed_mvm", 1);
	Cvars_SetInt("sv_vote_issue_scramble_teams_allowed", 0);
	Cvars_SetInt("sv_vote_kick_ban_duration", 5);
	Cvars_SetInt("sv_vote_ui_hide_disabled_issues", 0);

	// gameplay
	Cvars_SetInt("mp_forcecamera", Server_IsPlayingMvM() ? 0 : 1);
	Cvars_SetInt("mp_friendlyfire", 0);
	Cvars_SetInt("mp_idledealmethod", 0);
	Cvars_SetInt("mp_idlemaxtime", 0);
	// On a Multi-Mod server the map's config decides these: this runs after it (#3346, #4149).
	if (!g_cvMultiMod.BoolValue)
	{
		Cvars_SetInt("mp_autoteambalance", 0);
		Cvars_SetInt("mp_match_end_at_timelimit", 0);
		Cvars_SetInt("mp_stalemate_timelimit", 0);
	}
	Cvars_SetInt("mp_maxrounds", 0);
	Cvars_MvMTimeLimit(true);
	Cvars_SetInt("mp_stalemate_enable", 0);
	Cvars_SetInt("mp_tournament", 0);
	Cvars_SetInt("tf_arena_use_queue", 0);
	Cvars_SetInt("tf_avoidteammates_pushaway", Server_TypeContains("Deathrun") ? 0 : 1);
	Cvars_SetInt("tf_bot_join_after_player", 1);
	Cvars_ApplyVoice();
	Cvars_LogVoice();
	Cvars_SetInt("tf_spawn_glows_duration", 10, false);
	Cvars_SetInt("tf_tournament_hide_domination_icons", 0, false);
	Cvars_SetInt("tf_medieval_autorp", 0, false);
	Cvars_SetInt("tf_allow_sliding_taunt", 1, false);
	Cvars_SetFloat("nb_update_frequency", 0.01);

	// third-party plugins
	// AFK = no button or mouse change for 60 s (AFK_RULES.idleSeconds in
	// packages/game-contract; pinned by scripts/game/afk.test.ts).
	Cvars_SetInt("sm_idlesystem_allowed", 60);
	Cvars_SetInt("sm_resize_menu", 1);
	Cvars_SetString("sm_resize_bounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_headbounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_handsbounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_torsobounds", "1.0, 100.0");
	Cvars_SetString("sm_resize_menuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetString("sm_resize_headmenuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetString("sm_resize_handsmenuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetString("sm_resize_torsomenuitems", "1.0, Human; 1.25, Titan; 2.0, Titanic; 3.5, Titanium; 5.0, Titanest");
	Cvars_SetInt("sm_ssh_location", 3);
	Cvars_ApplySecrets();
	g_cvMapDownloadBase.GetString(url, sizeof(url));
	Cvars_SetString("sm_map_download_base", url);
	if (FindConVar("fc_bounce_enabled") != null)
	{
		Cvars_SetInt("fc_bounce_enabled", 1);
		Cvars_SetInt("fc_bhop_lazymode", 1);
		Cvars_SetFloat("fc_bhop_zmult", 1.04);
	}
}

// No time limit on MvM and Attack on Teufort, as in official MvM (#984): a lost wave ends a round, which
// changed the map mid-mission. Re-set every minute; server.cfg restores the limit on the next non-MvM map.
static void Cvars_MvMTimeLimit(bool notify)
{
	if (Server_IsMvM())
	{
		Cvars_SetInt("mp_timelimit", 0, notify);
	}
}

void Cvars_OnMapStart()
{
	CreateTimer(60.0, Timer_UpdateConVars, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(60.0, Timer_GameDescription, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Every minute: undo hostname/cvar changes made by other plugins or configs. */
public Action Timer_UpdateConVars(Handle timer)
{
	if (g_sOriginalHostname[0] != '\0')
	{
		Cvars_SetString("hostname", g_sOriginalHostname);
	}
	Cvars_SetInt("tf_allow_player_use", 1);
#if !defined TITAN_LIVETEST
	// Plain RCON stays off (website RCON goes through the Game API). The live
	// tests (docs/game/LIVE-TESTS.md) drive their local server over RCON.
	Cvars_SetString("rcon_password", "");
#endif
	Cvars_MvMTimeLimit(false);
	if (Server_IsMvM())
	{
		Cvars_SetInt("tf_mvm_min_players_to_start", 1);
		char mission[PLATFORM_MAX_PATH];
		Server_GetMissionName(mission, sizeof(mission));
		if (StrContains(mission, "mvm_on_titan") == -1)
		{
			Cvars_SetInt("sv_gravity", 800);
		}
	}
	return Plugin_Continue;
}

/** Every minute: the wave in the game description. */
public Action Timer_GameDescription(Handle timer)
{
	Cvars_SetGameDescription();
	return Plugin_Continue;
}

/**
 * Steam server-browser game description ("Mann vs. Machine (Wave 3/7)"). Steam
 * keeps the last one over a map change, so each map sets its own (#4920).
 */
void Cvars_SetGameDescription()
{
	if (GetFeatureStatus(FeatureType_Native, "SteamWorks_SetGameDescription") != FeatureStatus_Available)
	{
		return;
	}
	char type[64], description[100];
	Server_GetType(type, sizeof(type));
	int wave = (Server_IsMvM() || Server_IsAOT()) ? Server_MvMWave() : 0;
	int waves = wave > 0 ? Server_MvMTotalWaves() : 0;
	Names_GameDescription(type, wave, waves, g_cvMultiMod.BoolValue, description, sizeof(description));
	SteamWorks_SetGameDescription(description);
}

void Cvars_OnPluginEnd()
{
	ConVar hostnameCv = FindConVar("hostname");
	if (hostnameCv == null)
	{
		return;
	}
	char hostname[256];
	hostnameCv.GetString(hostname, sizeof(hostname));
	Cvars_StripDecorations(hostname, sizeof(hostname));
	hostnameCv.SetString(hostname, true, true);
}
