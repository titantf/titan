// titan-mvm: the Overcharge Storm (#883, from Renown's surges.inc, AGPL-3.0). While a Storm is on,
// 3x as many robots spawn charged (at most 60%), more of them Australium and Cursed (70 / 22 / 8),
// and their kill XP is half again. The Storms come from the network's plan, at the same moment on
// every server (charge-network.sp, #1973). sm_overchargestorm starts one on this MvM map only, for a
// time: a test.

#define STORM_SOUND "misc/halloween/spell_lightning_ball_impact.wav"

ConVar g_cvStorm;
ConVar g_cvStormSeconds;

static bool g_bStormOn;        // the one of sm_overchargestorm
static float g_fStormEndsAt;   // game time

void Storm_Init()
{
	g_cvStorm = CreateConVar("titan_mvm_storm", "1", "Overcharge Storms of the network (#1973), at the same moment on every server: 3x the charged robots on MvM maps, one special robot after another on normal servers, 1.5x their XP (0 not on this server; sm_overchargestorm still starts one)", _, true, 0.0, true, 1.0);
	g_cvStormSeconds = CreateConVar("titan_mvm_storm_seconds", "300", "Seconds an Overcharge Storm started by sm_overchargestorm lasts when no time is given", _, true, 30.0, true, 3600.0);
	RegAdminCmd("sm_overchargestorm", Command_OverchargeStorm, ADMFLAG_CHEATS, "sm_overchargestorm [seconds]: start an Overcharge Storm on this MvM map (3x charged robots, 1.5x their XP); 0 or off ends it");
}

void Storm_OnMapStart()
{
	PrecacheSound(STORM_SOUND, true);
	g_bStormOn = false;
	g_fStormEndsAt = 0.0;
}

void Storm_OnMapEnd()
{
	g_bStormOn = false;
	g_fStormEndsAt = 0.0;
}

/** A Storm is on; charged robots need titan_mvm_charge, so it does nothing without it. */
bool Storm_Active()
{
	return NetStorm_Active() || (g_bStormOn && GetGameTime() < g_fStormEndsAt);
}

/** Every second from charge.sp: the Storm of sm_overchargestorm ends on time. */
void Storm_Tick(float now)
{
	if (g_bStormOn && now >= g_fStormEndsAt)
	{
		Storm_End();
	}
}

/** Starts this map's own Storm for `seconds`. */
static void Storm_Start(int seconds)
{
	g_bStormOn = true;
	g_fStormEndsAt = GetGameTime() + float(seconds);
	EmitSoundToAll(STORM_SOUND);
	PrintCenterTextAll("Overcharge Storm");
	Titan_PrintPlainAll("%sOvercharge Storm%s for %d min: 3x charged robots, 1.5x their XP.", TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT, NetStorm_Minutes(seconds));
}

static void Storm_End()
{
	g_bStormOn = false;
	g_fStormEndsAt = 0.0;
	if (!Storm_Active()) // else the network's goes on
	{
		Titan_PrintPlainAll("The %sOvercharge Storm%s is over.", TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
	}
}

public Action Command_OverchargeStorm(int client, int args)
{
	int seconds = g_cvStormSeconds.IntValue;
	if (args >= 1)
	{
		char arg[16];
		GetCmdArg(1, arg, sizeof(arg));
		seconds = StrEqual(arg, "off", false) ? 0 : StringToInt(arg);
		if (seconds < 0 || seconds > 3600)
		{
			Storm_Reply(client, "Usage: sm_overchargestorm [seconds, 1 to 3600], or 0 or off to end it.");
			return Plugin_Handled;
		}
	}
	if (seconds == 0)
	{
		if (!g_bStormOn)
		{
			Storm_Reply(client, "No Overcharge Storm of this command is on.");
			return Plugin_Handled;
		}
		LogAction(client, -1, "\"%L\" ended the Overcharge Storm", client);
		Storm_End();
		return Plugin_Handled;
	}
	if (!Charge_Active())
	{
		if (g_bChaosOn)
		{
			Storm_Reply(client, "Charged robots are off while Chaos mode is on. Type !chaos to vote it off.");
			return Plugin_Handled;
		}
		Storm_Reply(client, "Charged robots are off here (titan_mvm_charge, mvm_ maps only).");
		return Plugin_Handled;
	}
	LogAction(client, -1, "\"%L\" started an Overcharge Storm for %d s", client, seconds);
	Storm_Start(seconds);
	return Plugin_Handled;
}

static void Storm_Reply(int client, const char[] text)
{
	if (client > 0 && IsClientInGame(client))
	{
		Titan_PrintToChat(client, "%s", text);
	}
	else
	{
		ReplyToCommand(client, "%s", text);
	}
}
