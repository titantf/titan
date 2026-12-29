// titan-mvm: what makes an MvM run invalid (#1831): sv_cheats, another game speed, a skipped wave and
// every command of titan/cheat-commands.inc, typed or from the admin menu. Times_Cheat (times.sp)
// does the rest. In a run that still counts such a command asks first (times-ask.sp, #1982).

static ConVar s_cvTimesCheats;
static ConVar s_cvTimesSpeed;
static int s_iTimesWonWave;            // the wave won last, and when
static int s_iTimesWonTick = -1;
static int s_iTimesNoSkipTick = -1;    // the last jump that left out no wave

// Commands that move the mission on: on the list of cheats too, but this file asks when they count.
static const char s_sTimesSkip[][] = { "tf_mvm_jump_to_wave", "tf_mvm_nextwave", "tf_mvm_force_victory", "tf_mvm_checkpoint" };

void TimesCheats_Init()
{
	s_cvTimesCheats = FindConVar("sv_cheats");
	if (s_cvTimesCheats != null)
	{
		s_cvTimesCheats.AddChangeHook(Times_OnCheats);
	}
	s_cvTimesSpeed = FindConVar("host_timescale");
	if (s_cvTimesSpeed != null)
	{
		s_cvTimesSpeed.AddChangeHook(Times_OnCheats);
	}
	char command[32];
	for (int i = 0; i < Cheat_Count(); i++)
	{
		Cheat_Command(i, command, sizeof(command));
		AddCommandListener(Times_OnCheatCommand, command);
	}
	for (int i = 0; i < sizeof(s_sTimesSkip); i++)
	{
		AddCommandListener(Times_OnSkipCommand, s_sTimesSkip[i]);
	}
}

void TimesCheats_OnMapStart()
{
	s_iTimesWonTick = -1; // the ticks start over
	s_iTimesNoSkipTick = -1;
}

/** From Times_OnWaveEnd. */
void TimesCheats_OnWon(int wave)
{
	s_iTimesWonWave = wave;
	s_iTimesWonTick = GetGameTickCount();
}

/** This tick is a jump that left out no wave. */
bool TimesCheats_NoSkip()
{
	return s_iTimesNoSkipTick == GetGameTickCount();
}

/** A setting that is a cheat for as long as it is on, is on. */
bool TimesCheats_On()
{
	return (s_cvTimesCheats != null && s_cvTimesCheats.BoolValue) || (s_cvTimesSpeed != null && s_cvTimesSpeed.FloatValue != 1.0);
}

void TimesCheats_Check()
{
	if (s_cvTimesCheats != null && s_cvTimesCheats.BoolValue)
	{
		Times_Cheat(CHEAT_CHEATS, "sv_cheats");
	}
	if (s_cvTimesSpeed != null && s_cvTimesSpeed.FloatValue != 1.0)
	{
		Times_Cheat(CHEAT_SPEED, "host_timescale");
	}
}

/** Fast mode (or its extra cash, #3255), Chaos, a run modifier or another weapon list is on: the run is not ranked. */
void Times_CheckSettings()
{
	TimesCheats_Check();
	if (Fast_Counts() || g_bChaosOn || g_iMods != 0 || !Versions_Same())
	{
		Times_Flaw(TIMES_SETTINGS);
	}
}

public void Times_OnCheats(ConVar convar, const char[] oldValue, const char[] newValue)
{
	TimesCheats_Check();
}

public Action Times_OnCheatCommand(int client, const char[] command, int args)
{
	if (!Mvm_Playing())
	{
		return Plugin_Continue;
	}
	bool ends;
	int reason = Cheat_Check(client, command, args, ends);
	if (ends && TimesAsk_First(client, command))
	{
		return Plugin_Stop;
	}
	Times_Cheat(reason, command);
	return Plugin_Continue;
}

/** SourceMod's own admin menu runs no command: its log line tells what it did. */
public Action OnLogAction(Handle source, Identity ident, int client, int target, const char[] message)
{
	if (client > 0 && ident == Identity_Plugin && Mvm_Playing())
	{
		Times_Cheat(Cheat_FromLog(message), "admin menu");
	}
	return Plugin_Continue;
}

/**
 * The server itself jumps to the wave that is next anyway. Attack on Teufort does this for every !side
 * change, and after a wave won by its objective when the next one needs a new round (#4897).
 */
static bool Times_IsNextWave(int client, const char[] command, int args)
{
	if (client != 0 || args != 1 || g_bWaveActive || !StrEqual(command, "tf_mvm_jump_to_wave", false))
	{
		return false;
	}
	char wave[8];
	GetCmdArg(1, wave, sizeof(wave));
	int won = s_iTimesWonTick == GetGameTickCount() ? s_iTimesWonWave : 0;
	return !Times_JumpSkips(StringToInt(wave), Mvm_CurrentWave(), won);
}

public Action Times_OnSkipCommand(int client, const char[] command, int args)
{
	if (args < 2)
	{
		CashCarry_OnJump(); // without a share of the money to start with, everyone keeps their cash
	}
	if (client == 0 || (s_cvTimesCheats != null && s_cvTimesCheats.BoolValue))
	{
		if (Times_IsNextWave(client, command, args))
		{
			s_iTimesNoSkipTick = GetGameTickCount();
		}
		else
		{
			Times_Cheat(CHEAT_SKIPPED, command);
		}
		if (!StrEqual(command, "tf_mvm_checkpoint", false))
		{
			MissionShare_OnJump(); // the mission XP pays only the waves that were won
		}
	}
	return Plugin_Continue;
}
