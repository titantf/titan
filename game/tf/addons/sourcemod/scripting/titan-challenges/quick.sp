// titan-challenges: quick challenges (legacy titan/challenge/quick.sp and the
// hooks of core.sp / titan-core.sp, `sm_qc` of titan/admin/command.sp).
// A round is announced, a spinner shows random kinds for 13 s (6.7 s with the
// Merasmus wheel at Halloween), then the first player to complete it wins.
// The win is `challenges.quick.win {challengeKey}`: the server rolls the
// $10–30 prize and pays it; the amount is announced from the event result.
// Fixes vs legacy: explosive/melee kill checks used StrContains(...) as a
// boolean (true for "not found"); they now require a match.

#define QC_KINDS 13

#define SND_QC_SELECTING "Titan2.1/Games/QC/specialround.mp3"
#define SND_QC_WHEEL "misc/halloween/hwn_wheel_of_fate.wav"
#define SND_QC_CHEER "passtime/crowd_cheer.wav"

#define QC_EXPLOSIVES "|tf_weapon_rocketlauncher|tf_weapon_rocketlauncher_directhit|tf_weapon_particle_cannon|tf_weapon_rocketlauncher_airstrike|tf_weapon_grenadelauncher|tf_weapon_cannon|tf_weapon_pipebomblauncher|"
#define QC_MELEE "|saxxy|tf_weapon_bat|tf_weapon_bat_wood|tf_weapon_bat_fish|tf_weapon_bat_giftwrap|tf_weapon_shovel|tf_weapon_fireaxe|tf_weapon_breakable_sign|tf_weapon_slap|tf_weapon_bottle|tf_weapon_sword|tf_weapon_katana|tf_weapon_fists|tf_weapon_wrench|tf_weapon_robot_arm|tf_weapon_bonesaw|tf_weapon_club|tf_weapon_knife|"

ConVar g_cvQcAuto;
ConVar g_cvQcMinPlayers;
ConVar g_cvQcIntervalMin;
ConVar g_cvQcIntervalMax;

Handle g_hQcHud;
Handle g_hQcSpinner;
Handle g_hQcAutoTimer;

int g_iQcForced;
int g_iQcType;
int g_iQcKill;
int g_iQcBuilding;
int g_iQcPack;
TFClassType g_QcClass;
bool g_bQcMath;
char g_sQcAnswer[256];
char g_sQcMemorize[256];

int g_iQcEpoch;
int g_iQcRound;
char g_sQcKey[64];

static void Quick_ClearTimer(Handle &timer)
{
	if (timer != null)
	{
		KillTimer(timer);
		timer = null;
	}
}

void Quick_Init()
{
	g_cvQcAuto = CreateConVar("titan_quickchallenge_auto", "0", "Start quick challenges automatically (legacy timer was disabled).", _, true, 0.0, true, 1.0);
	g_cvQcMinPlayers = CreateConVar("titan_quickchallenge_min_players", "6", "Humans needed for an automatic quick challenge.", _, true, 0.0);
	g_cvQcIntervalMin = CreateConVar("titan_quickchallenge_interval_min", "300", "Minimum seconds between automatic quick challenge attempts.", _, true, 30.0);
	g_cvQcIntervalMax = CreateConVar("titan_quickchallenge_interval_max", "600", "Maximum seconds between automatic quick challenge attempts.", _, true, 30.0);
	g_cvQcAuto.AddChangeHook(Quick_OnAutoChanged);

	RegAdminCmd("sm_qc", Command_QuickChallenge, ADMFLAG_CONFIG, "sm_qc [kind 1-13] — start a quick challenge now.");

	HookEvent("player_death", Quick_OnPlayerDeath);
	HookEvent("player_changeclass", Quick_OnChangeClass);
	HookEvent("player_builtobject", Quick_OnBuiltObject);
	static const char healthKits[][] = { "item_healthkit_small", "item_healthkit_medium", "item_healthkit_full" };
	static const char ammoPacks[][] = { "item_ammopack_small", "item_ammopack_medium", "item_ammopack_full" };
	for (int i = 0; i < sizeof(healthKits); i++)
	{
		HookEntityOutput(healthKits[i], "OnPlayerTouch", Quick_OnHealthKit);
		HookEntityOutput(ammoPacks[i], "OnPlayerTouch", Quick_OnAmmoPack);
	}
	AddCommandListener(Quick_OnTaunt, "+taunt");
	AddCommandListener(Quick_OnTaunt, "taunt");
	AddCommandListener(Quick_OnTaunt, "taunt_by_name");

	g_hQcHud = CreateHudSynchronizer();
	g_iQcEpoch = GetTime();
}

void Quick_OnMapStart()
{
	PrecacheSound(SND_QC_SELECTING);
	PrecacheSound(SND_QC_WHEEL);
	PrecacheSound(SND_QC_CHEER);
	char vo[PLATFORM_MAX_PATH];
	for (int i = 1; i <= 26; i++)
	{
		Format(vo, sizeof(vo), "vo/halloween_merasmus/sf12_wheel_spin%02d.mp3", i);
		PrecacheSound(vo);
	}
	Titan_PrecacheParticle("bday_confetti_colors");
	g_iQcEpoch = GetTime();
	g_iQcRound = 0;
	Quick_Reset();
	Quick_ScheduleAuto();
}

void Quick_OnMapEnd()
{
	g_hQcSpinner = null;
	g_hQcAutoTimer = null;
	Quick_Reset();
}

void Quick_Reset()
{
	g_iQcForced = 0;
	g_iQcType = 0;
	g_iQcKill = 0;
	g_iQcBuilding = 0;
	g_iQcPack = 0;
	g_QcClass = TFClass_Unknown;
	g_bQcMath = false;
	g_sQcAnswer[0] = '\0';
}

public void Quick_OnAutoChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Quick_ScheduleAuto();
}

void Quick_ScheduleAuto()
{
	Quick_ClearTimer(g_hQcAutoTimer);
	if (g_cvQcAuto.BoolValue)
	{
		float interval = GetRandomFloat(g_cvQcIntervalMin.FloatValue, g_cvQcIntervalMax.FloatValue);
		g_hQcAutoTimer = CreateTimer(interval, Quick_Timer_Auto, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Command_QuickChallenge(int client, int args)
{
	char arg[16];
	GetCmdArgString(arg, sizeof(arg));
	StripQuotes(arg);
	int kind = StringToInt(arg);
	g_iQcForced = kind >= 1 && kind <= QC_KINDS ? kind : 0;
	Quick_Begin(true);
	return Plugin_Handled;
}

public Action Quick_Timer_Auto(Handle timer)
{
	Quick_Begin(false);
	return Plugin_Continue;
}

public Action Quick_Timer_Retry(Handle timer, any ignorePlayers)
{
	Quick_Begin(view_as<bool>(ignorePlayers));
	return Plugin_Stop;
}

static bool Quick_IsDodgeball()
{
	return StrContains(g_sGamemode, "Dodgeball") != -1;
}

/** Legacy Timer_QuickChallenge: announce, spin, then start. */
void Quick_Begin(bool ignorePlayers)
{
	if (!ignorePlayers && (Titan_CountPlayers() < g_cvQcMinPlayers.IntValue || Quick_IsDodgeball() || GetRandomInt(1, 2) != 1))
	{
		return;
	}
	if (GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		CreateTimer(15.0, Quick_Timer_Retry, ignorePlayers, TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	bool halloween = Objective_IsHalloween();
	float spin = 13.0;
	if (halloween)
	{
		PrintToChatAll("\x07ADFF2FA new merasmus says challenge is being selected.. Be the first one to complete it and win!");
		EmitSoundToAll(SND_QC_WHEEL);
		char vo[PLATFORM_MAX_PATH];
		Format(vo, sizeof(vo), "vo/halloween_merasmus/sf12_wheel_spin%02d.mp3", GetRandomInt(1, 26));
		EmitSoundToAll(vo);
		spin = 6.7;
	}
	else
	{
		PrintToChatAll("\x07E0DA66A new quick challenge is being selected.. Be the first one to complete it and win!");
		EmitSoundToAll(SND_QC_SELECTING);
	}
	Quick_ClearTimer(g_hQcSpinner);
	g_hQcSpinner = CreateTimer(0.1, Quick_Timer_Spinner, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(spin, Quick_Timer_Start, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Quick_Timer_Spinner(Handle timer)
{
	char text[256];
	Qc_Generate(false, text, sizeof(text));
	PrintCenterTextAll("⯈  %s  ⯇", text);
	return Plugin_Continue;
}

public Action Quick_Timer_Start(Handle timer)
{
	Quick_ClearTimer(g_hQcSpinner);
	g_iQcRound++;
	Format(g_sQcKey, sizeof(g_sQcKey), "%d-%d", g_iQcEpoch, g_iQcRound);

	char text[256];
	Qc_Generate(true, text, sizeof(text));
	bool halloween = Objective_IsHalloween();
	if (g_iQcType > 1)
	{
		PrintToChatAll(halloween ? "\x07ADFF2FMerasmus Says! \x07FFFFFF%s to win!" : "\x07CF6A32Quick! \x07FFFFFF%s to win!", text);
	}
	Format(text, sizeof(text), halloween ? "Merasmus Says! %s to win!" : "Quick! %s to win!", text);
	PrintCenterTextAll("%s", text);
	if (g_iQcType < 9 || g_iQcType > 11)
	{
		Qc_GameMessage(text, "voice_self", 10.0);
	}
	if (g_bQcMath)
	{
		PrintToChatAll("\x07E0DA66Round up to next highest integer if needed.");
	}
	return Plugin_Stop;
}

/** Legacy ShowGameMessage: a game_text_tf banner removed after `seconds`. */
void Qc_GameMessage(const char[] message, const char[] icon, float seconds)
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
	Titan_KillEntityIn(entity, seconds);
}

/* ---------------------------------- hooks ---------------------------------- */

public void OnClientSayCommand_Post(int client, const char[] command, const char[] sArgs)
{
	// 1: type the words or a math answer (exact); 13: the words backwards (any case).
	if ((g_iQcType != 1 && g_iQcType != 13) || !Challenges_IsHuman(client))
	{
		return;
	}
	char message[256];
	strcopy(message, sizeof(message), sArgs);
	StripQuotes(message);
	TrimString(message);
	if (StrEqual(message, g_sQcAnswer, g_iQcType != 13))
	{
		Qc_EndRound(client);
	}
}

public void Quick_OnChangeClass(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iQcType != 4)
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Challenges_IsHuman(client) && IsPlayerAlive(client) && view_as<TFClassType>(event.GetInt("class")) == g_QcClass)
	{
		Qc_EndRound(client);
	}
}

public Action Quick_OnTaunt(int client, const char[] command, int args)
{
	if (g_iQcType == 5 && Challenges_IsHuman(client))
	{
		Qc_EndRound(client);
	}
	return Plugin_Continue;
}

public void Quick_OnBuiltObject(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iQcType != 6)
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	int building = event.GetInt("index");
	if (!Challenges_IsHuman(client) || !IsValidEntity(building))
	{
		return;
	}
	char classname[32];
	GetEntityClassname(building, classname, sizeof(classname));
	static const char wanted[][] = { "", "obj_sentrygun", "obj_dispenser", "obj_teleporter" };
	if (g_iQcBuilding == 0 || StrEqual(classname, wanted[g_iQcBuilding]))
	{
		Qc_EndRound(client);
	}
}

static bool Quick_WeaponIn(int attacker, const char[] list)
{
	char weapon[64], needle[70];
	GetClientWeapon(attacker, weapon, sizeof(weapon));
	Format(needle, sizeof(needle), "|%s|", weapon);
	return weapon[0] != '\0' && StrContains(list, needle, false) != -1;
}

public void Quick_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iQcType != 7)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int custom = event.GetInt("customkill");
	if (victim <= 0 || !IsClientInGame(victim) || !Challenges_IsHuman(attacker) || !IsPlayerAlive(attacker) || attacker == victim)
	{
		return;
	}
	bool won;
	switch (g_iQcKill)
	{
		case 1: won = true;
		case 2: won = custom == TF_CUSTOM_HEADSHOT;
		case 3: won = custom == TF_CUSTOM_BACKSTAB;
		case 4: won = Quick_WeaponIn(attacker, QC_EXPLOSIVES);
		case 5: won = Quick_WeaponIn(attacker, QC_MELEE);
		case 6: won = custom == TF_CUSTOM_TAUNT_HADOUKEN || custom == TF_CUSTOM_TAUNT_HIGH_NOON
			|| custom == TF_CUSTOM_TAUNT_FENCING || custom == TF_CUSTOM_TAUNT_ARROW_STAB
			|| custom == TF_CUSTOM_TAUNT_GRENADE || custom == TF_CUSTOM_TAUNT_BARBARIAN_SWING
			|| custom == TF_CUSTOM_TAUNT_UBERSLICE || custom == TF_CUSTOM_TAUNT_ENGINEER_SMASH
			|| custom == TF_CUSTOM_TAUNT_ENGINEER_ARM || custom == TF_CUSTOM_TAUNT_ARMAGEDDON;
	}
	if (won)
	{
		Qc_EndRound(attacker);
	}
}

public void Quick_OnHealthKit(const char[] output, int caller, int activator, float delay)
{
	if (g_iQcType == 8 && g_iQcPack == 1 && Challenges_IsHuman(activator))
	{
		Qc_EndRound(activator);
	}
}

public void Quick_OnAmmoPack(const char[] output, int caller, int activator, float delay)
{
	if (g_iQcType == 8 && g_iQcPack == 2 && Challenges_IsHuman(activator))
	{
		Qc_EndRound(activator);
	}
}

/* ----------------------------------- win ----------------------------------- */

/** Legacy QuickChallenge_EndRound: the first player to complete the round wins. */
void Qc_EndRound(int client)
{
	if (!Challenges_IsHuman(client) || g_iQcType == 0)
	{
		return;
	}
	char who[TITAN_CHAT_NAME_BYTES];
	Objective_ChatName(client, who, sizeof(who));
	Titan_PrintNamed(0, "%s was the first player to complete the quick challenge!", who);
	if (g_bQcMath || g_iQcType == 13)
	{
		PrintToChatAll("\x07FFFFFFThe correct answer was \x074BDEFF%s\x07FFFFFF!", g_sQcAnswer);
	}
	if (g_bApi)
	{
		JSONObject payload = new JSONObject();
		payload.SetString("challengeKey", g_sQcKey);
		payload.SetInt("kind", g_iQcForced > 0 ? g_iQcForced : g_iQcType);
		TitanAPI_Emit(client, TITAN_EV_CHALLENGES_QUICK_WIN, payload, TITAN_EV_CHALLENGES_QUICK_WIN_FLAGS);
		delete payload;
	}
	char banner[128], player[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, player, sizeof(player));
	Format(banner, sizeof(banner), "%s was the first to complete the challenge!", player);
	Qc_GameMessage(banner, "hud_taunt_hint", 5.0);
	EmitSoundToAll(SND_QC_CHEER, client);
	Titan_AttachParticle(client, "bday_confetti_colors", 5.0);
	Quick_Reset();
}

/** Prize announcement once the server paid it. */
void Quick_OnWinResult(const char[] steamId64, TitanEventStatus status, JSONObject result)
{
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0)
	{
		return;
	}
	char amount[32];
	Titan_FormatCredits(result.GetInt("cents"), amount, sizeof(amount));
	Objective_PrintRewardAll(client, "earned from a quick challenge", "Mythic", amount);
}
