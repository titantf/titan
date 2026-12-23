// titan-minigames: target elimination (legacy titan/target/*.sp and its hooks in
// core.sp:417-418 / OnClientDisconnect).
//
// `sm_te` (root) starts a round: after a spin (13 s, 6.7 s on Halloween) one
// random alive player per team becomes the target; the first team to kill the
// enemy target wins. Targets cannot switch teams; a target leaving cancels the
// round. The win is reported as the server-scoped `minigames.target.win`; the
// server rolls and pays $1–20 per human teammate of the killer. The legacy
// automatic schedule (core.sp:1168) was commented out and is not ported.

#define SND_TARGET_SELECTING "Titan2.1/Games/QC/specialround.mp3"
#define SND_HALLOWEEN_WHEEL  "misc/halloween/hwn_wheel_of_fate.wav"
#define TARGET_RETRY_SECONDS 15.0

static int s_TargetRed;        // userids (0 = none)
static int s_TargetBlu;
static bool s_Spinning;
static Handle s_hSpinHud;

void Target_Init()
{
	RegAdminCmd("sm_te", Command_TargetElimination, ADMFLAG_CONFIG, "Start a target elimination round");
	HookEvent("player_death", Target_OnPlayerDeath);
	AddCommandListener(Target_OnJoinTeam, "jointeam");
	s_TargetRed = 0;
	s_TargetBlu = 0;
}

void Target_OnMapStart()
{
	PrecacheSound(SND_TARGET_SELECTING, true);
	PrecacheSound(SND_HALLOWEEN_WHEEL, true);
	PrecacheSound(CASINO_SND_CHEER, true);
	char sound[PLATFORM_MAX_PATH];
	for (int i = 1; i <= 26; i++)
	{
		Format(sound, sizeof(sound), "vo/halloween_merasmus/sf12_wheel_spin%02d.mp3", i);
		PrecacheSound(sound, true);
	}
	s_TargetRed = 0;
	s_TargetBlu = 0;
	s_Spinning = false;
	s_hSpinHud = null;
}

public Action Command_TargetElimination(int client, int args)
{
	CreateTimer(0.1, Timer_TargetElimination, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

static bool Target_RoundInactive()
{
	RoundState state = GameRules_GetRoundState();
	return state != RoundState_RoundRunning && state != RoundState_Stalemate;
}

public Action Timer_TargetElimination(Handle timer)
{
	if (s_Spinning || s_TargetRed != 0 || s_TargetBlu != 0)
	{
		return Plugin_Stop;
	}
	if (Target_RoundInactive())
	{
		CreateTimer(TARGET_RETRY_SECONDS, Timer_TargetElimination, _, TIMER_FLAG_NO_MAPCHANGE);
		return Plugin_Stop;
	}
	Casino_ChatAll("%sA new target is being selected.. Be the first team to eliminate the enemy target to win!", CASINO_LIGHTYELLOW);
	float spin = 13.0;
	if (TF2_IsHolidayActive(TFHoliday_Halloween))
	{
		EmitSoundToAll(SND_HALLOWEEN_WHEEL);
		spin = 6.7;
		char sound[PLATFORM_MAX_PATH];
		Format(sound, sizeof(sound), "vo/halloween_merasmus/sf12_wheel_spin%02d.mp3", GetRandomInt(1, 26));
		EmitSoundToAll(sound);
	}
	else
	{
		EmitSoundToAll(SND_TARGET_SELECTING);
	}
	s_Spinning = true;
	s_hSpinHud = CreateTimer(0.1, Timer_TargetSpinHud, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(spin, Timer_TargetStart, _, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

/** Random alive human of a team (legacy GetRandomAliveNonAFKPlayer). */
static int Target_RandomAlive(TFTeam team)
{
	return Titan_GetRandomPlayer(view_as<int>(team), true, false);
}

public Action Timer_TargetSpinHud(Handle timer)
{
	if (timer != s_hSpinHud)
	{
		return Plugin_Stop;
	}
	int blu = Target_RandomAlive(TFTeam_Blue);
	int red = Target_RandomAlive(TFTeam_Red);
	if (blu > 0 && red > 0)
	{
		PrintCenterTextAll("⯈  BLU %N vs RED %N  ⯇", blu, red);
	}
	return Plugin_Continue;
}

public Action Timer_TargetStart(Handle timer)
{
	s_Spinning = false;
	s_hSpinHud = null;
	int blu = Target_RandomAlive(TFTeam_Blue);
	int red = Target_RandomAlive(TFTeam_Red);
	if (blu == 0 || red == 0)
	{
		Target_EndRound(0);
		return Plugin_Stop;
	}
	s_TargetBlu = GetClientUserId(blu);
	s_TargetRed = GetClientUserId(red);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Casino_IsHuman(i))
		{
			continue;
		}
		bool onBlu = GetClientTeam(i) == view_as<int>(TFTeam_Blue);
		int enemyTarget = onBlu ? red : blu;
		int ownTarget = onBlu ? blu : red;
		char enemyName[TITAN_CHAT_NAME_BYTES], ownName[TITAN_CHAT_NAME_BYTES];
		Casino_Name(enemyTarget, enemyName, sizeof(enemyName));
		Casino_Name(ownTarget, ownName, sizeof(ownName));
		Casino_Chat(i, "%sEliminate the Target: %s", CASINO_GREY, enemyName);
		Casino_Chat(i, "%sThe enemy team's target is %s. He must not be killed before you kill your target!", CASINO_GREY, ownName);
		PrintCenterText(i, "Eliminate the Target: %N", enemyTarget);
		if (i == ownTarget)
		{
			Casino_Chat(i, "%sYou are the target! %sAvoid getting eliminated by the %s team before your team eliminates the enemy target.", CASINO_GREY, CASINO_WHITE, onBlu ? "RED" : "BLU");
			PrintCenterText(i, "You are the target! Avoid getting eliminated by the %s team before your team eliminates the enemy target.", onBlu ? "RED" : "BLU");
		}
	}
	Minigames_GameMessage("Objective: Eliminate the Target", "leaderboard_dominated", 10.0);
	return Plugin_Stop;
}

public void Target_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (s_TargetRed == 0 || s_TargetBlu == 0)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (!Titan_IsValidClient(victim) || !Casino_IsHuman(attacker) || attacker == victim || !IsPlayerAlive(attacker))
	{
		return;
	}
	int victimId = GetClientUserId(victim);
	int attackerTeam = GetClientTeam(attacker);
	int victimTeam = GetClientTeam(victim);
	if ((attackerTeam == view_as<int>(TFTeam_Blue) && victimTeam == view_as<int>(TFTeam_Red) && victimId == s_TargetRed)
		|| (attackerTeam == view_as<int>(TFTeam_Red) && victimTeam == view_as<int>(TFTeam_Blue) && victimId == s_TargetBlu))
	{
		Target_EndRound(attacker, victim);
	}
}

public Action Target_OnJoinTeam(int client, const char[] command, int args)
{
	if (client <= 0 || (s_TargetRed == 0 && s_TargetBlu == 0))
	{
		return Plugin_Continue;
	}
	int userId = GetClientUserId(client);
	if (userId == s_TargetBlu || userId == s_TargetRed)
	{
		Casino_Chat(client, "%sOops.. you are the target. You cannot change teams until this battle ends!", CASINO_GREY);
		PrintCenterText(client, "Oops.. you are the target. You cannot change teams until this battle ends!");
		return Plugin_Handled;
	}
	return Plugin_Continue;
}

void Target_OnDisconnect(int client)
{
	int userId = GetClientUserId(client);
	if (userId != 0 && (userId == s_TargetBlu || userId == s_TargetRed))
	{
		Target_EndRound(0);
	}
}

/** End the round: `killer` 0 cancels it; otherwise the killer's team wins. */
static void Target_EndRound(int killer, int victim = 0)
{
	s_TargetRed = 0;
	s_TargetBlu = 0;
	if (killer == 0)
	{
		Minigames_GameMessage("Target elimination has been cancelled", "cappoint_progressbar_blocked", 5.0);
		Casino_ChatAll("%sTarget elimination has been cancelled.", CASINO_GREY);
		return;
	}
	char message[128], name[TITAN_CHAT_NAME_BYTES];
	Titan_CleanClientName(killer, name, sizeof(name));
	Format(message, sizeof(message), "%s was the first to eliminate the target!", name);
	Minigames_GameMessage(message, "leaderboard_dominated", 5.0);
	Casino_Name(killer, name, sizeof(name));
	Casino_ChatAll("%s was the first player to eliminate the target!", name);

	char killerSteamId[32], victimSteamId[32], steamId[32];
	if (!g_bApi || !TitanAPI_GetSteamId64(killer, killerSteamId, sizeof(killerSteamId))
		|| !TitanAPI_GetSteamId64(victim, victimSteamId, sizeof(victimSteamId)))
	{
		return;
	}
	JSONArray winners = new JSONArray();
	int team = GetClientTeam(killer);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && GetClientTeam(i) == team && TitanAPI_GetSteamId64(i, steamId, sizeof(steamId)))
		{
			winners.PushString(steamId);
		}
	}
	char roundKey[32];
	Format(roundKey, sizeof(roundKey), "te%d%05d", GetTime(), GetURandomInt() % 100000);
	JSONObject payload = new JSONObject();
	payload.SetString("roundKey", roundKey);
	payload.SetString("killerSteamId", killerSteamId);
	payload.SetString("victimSteamId", victimSteamId);
	payload.Set("winners", winners);
	delete winners;
	if (!TitanAPI_Emit(0, TITAN_EV_MINIGAMES_TARGET_WIN, payload, TITAN_EV_MINIGAMES_TARGET_WIN_FLAGS))
	{
		Casino_ChatAll("%sTarget elimination rewards are temporarily unavailable.", CASINO_GREY);
	}
	delete payload;
}

void Target_OnWinResult(TitanEventStatus status, const char[] code, JSONObject result)
{
	if (status != TitanEvent_Applied || result == null)
	{
		if (status != TitanEvent_Duplicate)
		{
			LogMessage("minigames.target.win not paid (status %d, %s)", status, code);
		}
		return;
	}
	JSONArray payouts = view_as<JSONArray>(result.Get("payouts"));
	char steamId[32], name[96], money[24];
	for (int i = 0; i < payouts.Length; i++)
	{
		JSONObject payout = view_as<JSONObject>(payouts.Get(i));
		payout.GetString("steamId", steamId, sizeof(steamId));
		int cents = payout.GetInt("cents");
		delete payout;
		int client = Casino_ClientOf(steamId);
		if (client == 0)
		{
			continue;
		}
		Casino_Name(client, name, sizeof(name));
		Casino_Money(cents, money, sizeof(money));
		Casino_ItemMessageAll("%s has earned from target elimination: %s$%s", name, CASINO_MYTHIC, money);
		EmitSoundToAll(CASINO_SND_CHEER, client);
		if (IsPlayerAlive(client))
		{
			Titan_AttachParticle(client, "bday_confetti_colors", 5.0);
		}
	}
	delete payouts;
}
