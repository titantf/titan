// Objective, movement and round laws (legacy titan/law/event.sp): payload,
// captures, buildings, jumps, banners / übercharges, round start and round end
// (top damage, win / play round, play wave).
//
// A wave ends once, but TF2 can say so twice: the last wave of a mission sends
// mvm_wave_complete and then mvm_mission_complete, and a won Machine Attacks
// episode sends mvm_mission_complete while its last wave still runs (#1789).
// The first of them counts, the rest wait for the next wave.

static bool s_bWaveOver; // MvM: the end of this wave was counted

void Objective_Init()
{
	HookEvent("payload_pushed", Objective_PayloadPushed);
	HookEvent("player_escort_score", Objective_EscortScore);
	HookEvent("building_healed", Objective_BuildingHealed);
	HookEvent("object_destroyed", Objective_ObjectDestroyed);
	HookEvent("player_sapped_object", Objective_ObjectSapped);
	HookEvent("capper_killed", Objective_CapperKilled);
	HookEvent("teamplay_capture_blocked", Objective_CaptureBlock);
	HookEvent("ctf_flag_captured", Objective_FlagCaptured);
	HookEvent("teamplay_point_captured", Objective_PointCaptured);

	HookEvent("rocket_jump", Objective_Movement);
	HookEvent("rocket_jump_landed", Objective_Movement);
	HookEvent("sticky_jump", Objective_Movement);
	HookEvent("sticky_jump_landed", Objective_Movement);
	HookEvent("rocketpack_launch", Objective_Movement);
	HookEvent("rocketpack_landed", Objective_Movement);

	HookEvent("deploy_buff_banner", Objective_DeployBanner);
	HookEvent("player_chargedeployed", Objective_DeployCharge);

	HookEvent("teamplay_round_start", Objective_RoundStart);
	HookEvent("mvm_begin_wave", Objective_RoundStart);
	HookEvent("teamplay_round_win", Objective_RoundEnd, EventHookMode_Pre);
	HookEvent("mvm_mission_complete", Objective_RoundEnd, EventHookMode_Pre);
	HookEvent("mvm_wave_complete", Objective_RoundEnd);
}

public void Objective_PayloadPushed(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("pusher")), 0, LAW_PUSH_PAYLOAD, event.GetInt("distance"));
}

/** Legacy awards a flat 2 points per escort score event. */
public void Objective_EscortScore(Event event, const char[] name, bool dontBroadcast)
{
	// Jump maps have no payload: jse_scoreboard sends this event for each jump, to add to the scoreboard.
	if (Titan_MapStarts("jump_"))
	{
		return;
	}
	Law_Fire(event.GetInt("player"), 0, LAW_ESCORT_SCORE, 2);
}

public void Objective_BuildingHealed(Event event, const char[] name, bool dontBroadcast)
{
	// The game sends an entity index here, not a userid.
	Law_Fire(event.GetInt("healer"), 0, LAW_HEAL_BUILDING, event.GetInt("amount"));
}

public void Objective_ObjectDestroyed(Event event, const char[] name, bool dontBroadcast)
{
	// A bot's hit too: Law_Fire sends nothing for the bot, but a player who helped counts (#5373).
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (attacker <= 0)
	{
		return;
	}
	int assister = GetClientOfUserId(event.GetInt("assister"));
	char code[32];
	strcopy(code, sizeof(code), event.GetBool("was_building") ? LAW_DESTROY_BUILDING_WHILE : LAW_DESTROY_BUILDING);
	// The other player is the building's owner, for rules on whose it was (#1607).
	int owner = GetClientOfUserId(event.GetInt("userid"));
	Law_Fire(attacker, owner, code);
	Law_Fire(assister, owner, code);
}

public void Objective_ObjectSapped(Event event, const char[] name, bool dontBroadcast)
{
	int owner = GetClientOfUserId(event.GetInt("ownerid"));
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), owner, LAW_SAP_BUILDING);
}

public void Objective_CapperKilled(Event event, const char[] name, bool dontBroadcast)
{
	int victim = event.GetInt("victim");
	if (victim > 0 && victim <= MaxClients && IsClientInGame(victim))
	{
		Law_Fire(event.GetInt("blocker"), victim, LAW_KILL_CAPPER);
	}
}

public void Objective_CaptureBlock(Event event, const char[] name, bool dontBroadcast)
{
	int victim = event.GetInt("victim");
	if (victim > 0 && victim <= MaxClients && IsClientInGame(victim))
	{
		Law_Fire(event.GetInt("blocker"), victim, LAW_CAPTURE_BLOCK);
	}
}

public void Objective_FlagCaptured(Event event, const char[] name, bool dontBroadcast)
{
	Law_FireAll(LAW_CAPTURE_FLAG, event.GetInt("capping_team"));
}

public void Objective_PointCaptured(Event event, const char[] name, bool dontBroadcast)
{
	// The end of a Jump course, sent again after every class change: jump_finish counts it (modes/jump.ini).
	if (Titan_MapStarts("jump_"))
	{
		return;
	}
	Law_FireAll(LAW_CAPTURE_POINT, event.GetInt("team"));
}

public void Objective_Movement(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (StrEqual(name, "rocket_jump"))
	{
		Law_Fire(client, 0, LAW_ROCKET_JUMP);
	}
	else if (StrEqual(name, "rocket_jump_landed"))
	{
		Law_Fire(client, 0, LAW_ROCKET_JUMP_LAND);
	}
	else if (StrEqual(name, "sticky_jump"))
	{
		Law_Fire(client, 0, LAW_STICKY_JUMP);
	}
	else if (StrEqual(name, "sticky_jump_landed"))
	{
		Law_Fire(client, 0, LAW_STICKY_JUMP_LAND);
	}
	else if (StrEqual(name, "rocketpack_launch"))
	{
		Law_Fire(client, 0, LAW_JETPACK);
	}
	else if (StrEqual(name, "rocketpack_landed"))
	{
		Law_Fire(client, 0, LAW_JETPACK_LAND);
	}
}

public void Objective_DeployBanner(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("buff_owner")), 0, LAW_DEPLOY_BANNER);
}

public void Objective_DeployCharge(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), GetClientOfUserId(event.GetInt("targetid")), LAW_DEPLOY_UBERCHARGE);
}

/** Round / wave start: consumers restart their timers and one-round streaks. */
public void Objective_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iRoundDamage[client] = 0;
	}
	Round_Reset();
	s_bWaveOver = false;
	Law_FireAll(LAW_INTERNAL_ROUNDSTART);
}

/** The client with the highest round damage that is not `skip1` / `skip2`, or -1. */
static int Objective_TopDamage(int skip1, int skip2)
{
	int best = -1;
	int bestDamage = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client != skip1 && client != skip2 && IsClientInGame(client) && g_iRoundDamage[client] > bestDamage)
		{
			bestDamage = g_iRoundDamage[client];
			best = client;
		}
	}
	return best;
}

public void Objective_RoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	bool mvm = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	if (mvm && s_bWaveOver)
	{
		return;
	}
	s_bWaveOver = mvm;
	int first = Objective_TopDamage(-1, -1);
	int second = Objective_TopDamage(first, -1);
	int third = Objective_TopDamage(first, second);
	if (first > 0)
	{
		Law_Fire(first, 0, LAW_TOP_DAMAGE);
		Law_Fire(first, 0, LAW_TOP_DAMAGE_TOP1);
	}
	if (second > 0)
	{
		Law_Fire(second, 0, LAW_TOP_DAMAGE);
		Law_Fire(second, 0, LAW_TOP_DAMAGE_TOP2);
	}
	if (third > 0)
	{
		Law_Fire(third, 0, LAW_TOP_DAMAGE);
		Law_Fire(third, 0, LAW_TOP_DAMAGE_TOP3);
	}

	int winner = event.GetInt("team");
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		if (!mvm)
		{
			if (GetClientTeam(client) == winner)
			{
				Law_Fire(client, 0, LAW_WIN_ROUND);
			}
			Law_Fire(client, 0, LAW_PLAY_ROUND);
		}
		else
		{
			Law_Fire(client, 0, LAW_PLAY_WAVE);
		}
		Law_Fire(client, 0, LAW_INTERNAL_ROUNDEND);
	}
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iRoundDamage[client] = 0;
	}
}
