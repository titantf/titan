// The staff commands that change a fight (#1831), in one place: a run or a race in which one of them
// did something is saved, but it is invalid. titan-mvm listens to them for its times; a plugin that
// adds such a command adds it here. scripts/game/cheat-commands.test.ts fails when a command is
// neither here nor on its list of harmless ones.
//
// A command counts only when it really runs, which the table says for each one:
//   ""         always
//   "1", "2"   with at least that many arguments: with fewer it only prints how to use it
//   "target"   its first argument names a player who is on the server
//   "on"       the same, and the second argument is not 0
//   "self"     the same, or without arguments the one who types it
//   "typed"    as "target", but only from a player: the RTD items run it from the server console
//   "amount"   with one argument for the player who types it, with more the first names a player
//   "person"   only from a player: the server's own configs run it too
//   "cvar"     from a player, when its first argument is a setting of the fight and the second its value
//   "own"      never from here: the plugin that owns it tells what it did
#if defined _titan_cheat_commands_included
 #endinput
#endif
#define _titan_cheat_commands_included

/** Why a run is invalid. The ids are those of MVM_INVALID_REASONS in packages/game-contract. */
enum
{
	CHEAT_NONE = 0,
	CHEAT_CHEATS,    // sv_cheats
	CHEAT_SPEED,     // host_timescale
	CHEAT_CASH,
	CHEAT_SKIPPED,
	CHEAT_GOD,
	CHEAT_NOCLIP,
	CHEAT_TELEPORT,
	CHEAT_RESPAWN,
	CHEAT_SPAWNED,
	CHEAT_COMMAND    // any other one that changes the fight
};

static const char s_sCheatIds[][] =
{
	"", "cheats", "speed", "cash", "skipped", "god", "noclip", "teleport", "respawn", "spawned", "command"
};

/** Command, reason, when it counts. */
static const char s_sCheatCommands[][][] =
{
	{ "sm_setcash", "cash", "own" },                 // TitanMvm_GiveCash
	{ "sm_addcash", "cash", "own" },
	{ "sm_removecash", "cash", "own" },

	{ "tf_mvm_jump_to_wave", "skipped", "own" },     // titan-mvm/times.sp
	{ "tf_mvm_nextwave", "skipped", "own" },
	{ "tf_mvm_force_victory", "skipped", "own" },
	{ "tf_mvm_checkpoint", "skipped", "own" },

	{ "sm_god", "god", "on" },
	{ "sm_fly", "noclip", "person" },
	{ "sm_noclip", "noclip", "target" },

	{ "sm_bring", "teleport", "target" },
	{ "sm_goto", "teleport", "target" },
	{ "sm_tele", "teleport", "target" },
	{ "sm_tel", "teleport", "1" },
	{ "sm_setpos", "teleport", "target" },
	{ "sm_viewr", "teleport", "person" },
	{ "sm_bringents", "teleport", "1" },

	{ "sm_respawn", "respawn", "target" },

	{ "sm_specialrobot", "spawned", "own" },         // titan-mvm/special-command.sp
	{ "sm_robotweapon", "spawned", "target" },
	{ "sm_mvmboss", "spawned", "" },
	{ "sm_spawnboss", "spawned", "person" },
	{ "sm_spawnhorde", "spawned", "person" },
	{ "sm_spawnlegend", "spawned", "person" },
	{ "sm_legendweapon", "spawned", "2" },
	{ "sm_spawnspells", "spawned", "person" },
	{ "sm_spawncrumpkins", "spawned", "person" },
	{ "sm_spawnstatues", "spawned", "person" },
	{ "sm_supplydrop", "spawned", "person" },
	{ "sm_supplychest", "spawned", "person" },
	{ "sm_supplyfaucet", "spawned", "person" },
	{ "sm_trashbag", "spawned", "person" },
	{ "sm_cardboardbox", "spawned", "person" },
	{ "sm_vehicle", "spawned", "1" },
	{ "sm_veh", "spawned", "1" },
	{ "sm_newbot", "spawned", "" },
	{ "sm_nuke", "spawned", "person" },
	{ "sm_smash", "spawned", "person" },
	{ "sm_spawnwheel", "spawned", "person" },
	{ "sm_spinwheel", "spawned", "person" },
	{ "sm_gi", "spawned", "person" },
	{ "sm_giveitem", "spawned", "person" },

	{ "sm_destroy", "command", "person" },
	{ "sm_slay", "command", "target" },
	{ "sm_smite", "command", "target" },
	{ "sm_slap", "command", "target" },
	{ "sm_burn", "command", "target" },
	{ "sm_timebomb", "command", "target" },
	{ "sm_firebomb", "command", "target" },
	{ "sm_freeze", "command", "target" },
	{ "sm_freezebomb", "command", "target" },
	{ "sm_gravity", "command", "target" },
	{ "sm_blind", "command", "target" },
	{ "sm_drug", "command", "target" },
	{ "sm_tauntem", "command", "target" },
	{ "sm_bemerasmus", "command", "self" },
	{ "sm_meras", "command", "self" },
	{ "sm_votegravity", "command", "1" },             // the vote alone: what it decides is not heard
	{ "sm_voteburn", "command", "1" },
	{ "sm_voteslay", "command", "1" },
	{ "sm_overchargestorm", "command", "" },
	{ "sm_setclass", "command", "target" },
	{ "sm_move", "command", "target" },
	{ "sm_switch", "command", "target" },
	{ "sm_deleteboss", "command", "" },
	{ "sm_store_use", "command", "1" },
	{ "sm_forcecontract", "command", "own" },        // TitanMvm_MarkTestRun
	{ "sm_sidequest", "command", "own" },
	{ "sm_startmission", "command", "own" },
	{ "sm_setmission", "command", "own" },

	{ "sm_tf2x1000_enable", "command", "person" },   // the map configs run these themselves
	{ "sm_tf2x1000_disable", "command", "person" },
	{ "sm_tf2x1000_setmod", "command", "person" },
	{ "sm_tf2x1000_recache", "command", "person" },
	{ "sm_tf2x1000_april_fools", "command", "person" },
	{ "sm_tf2x10_enable", "command", "person" },
	{ "sm_tf2x10_disable", "command", "person" },
	{ "sm_tf2x10_setmod", "command", "person" },
	{ "sm_tf2x10_recache", "command", "person" },
	{ "sm_tf2x10_april_fools", "command", "person" },

	// Of plugins that are only on the servers (#5103), see docs/game/live-commands/fight-plugins.md.
	{ "sm_rof", "command", "amount" },
	{ "sm_forcertd", "command", "typed" },
	{ "sm_removertd", "command", "target" },
	{ "sm_timertd", "command", "on" },               // without a time it only tells how long
	{ "sm_ps", "command", "amount" },
	{ "sm_stop", "command", "person" },
	{ "sm_stop_on", "command", "person" },
	{ "sm_stop_boom", "command", "person" },
	{ "sm_stop_boom_on", "command", "person" },
	{ "sm_stop_menu", "command", "person" },         // what is picked in it is not heard
	{ "sm_stop_add", "command", "2" },
	{ "sm_setspell", "command", "target" },
	{ "sm_setspelluses", "command", "target" },
	{ "sm_bhop_mult", "command", "target" },
	{ "sm_bhop_zmult", "command", "target" },
	{ "sm_bhop_lazymode", "command", "target" },
	{ "sm_airstrafe_mult", "command", "target" },
	{ "sm_bounce_enabled", "command", "target" },
	{ "sm_bounce_mult", "command", "target" },
	{ "sm_setspawn", "command", "person" },
	{ "sm_setplayerspawn", "command", "target" },
	{ "sm_aot_restart_wave", "command", "person" },
	{ "sm_aot_side", "command", "person" },
	{ "sm_aot_spawn", "command", "person" },

	{ "sm_cvar", "command", "cvar" },                // what they run is heard on its own
	{ "sm_resetcvar", "command", "cvar" },
	{ "sm_cv", "command", "cvar" },
	{ "sm_rcon", "command", "cvar" },
	{ "sm_sc", "command", "cvar" },
	{ "sm_scmd", "command", "cvar" },

	{ "sm_e", "command", "1" },
	{ "sm_ccmd", "command", "2" },
	{ "sm_fcmd", "command", "2" },
	{ "sm_rngs", "command", "2" },
	{ "sm_rngc", "command", "2" },
	{ "sm_rngf", "command", "2" },
	{ "sm_devcheats", "cheats", "" },
	{ "sm_round", "command", "" },
	{ "sm_devdel", "command", "person" },
	{ "sm_dele", "command", "1" },
	{ "sm_delents", "command", "1" },
	{ "sm_delweps", "command", "self" },
	{ "sm_setdmg", "command", "2" },
	{ "sm_ice", "command", "person" },
	{ "sm_movetype", "command", "person" },
	{ "sm_collision", "command", "person" },
	{ "sm_gamerules", "command", "2" },
	{ "sm_devprop", "command", "2" },
	{ "sm_propent", "command", "3" },
	{ "sm_propself", "command", "2" },
	{ "sm_propi", "command", "2" },
	{ "sm_input", "command", "1" },
	{ "sm_inputent", "command", "2" },
	{ "sm_inputme", "command", "1" }
};

/** Settings of the game that change a fight, by how their names start. */
static const char s_sCheatCvars[][] =
{
	"tf_", "mp_", "sv_gravity", "sv_friction", "sv_accelerate", "sv_airaccelerate", "sv_maxspeed", "sv_stopspeed",
	"phys_", "ent_", "bot_", "nb_", "titan_mvm_", "tf2x1000_", "tf2x10_"
};

/** And those among them that do not. */
static const char s_sCheatCvarsFree[][] =
{
	"tf_mm_", "tf_gc_", "tf_server_identity", "tf_birthday", "tf_voting", "tf_vote", "tf_spec_", "tf_allow_player_name",
	"mp_logdetail", "mp_tournament", "mp_chattime", "mp_timelimit", "mp_idle", "mp_forcecamera", "mp_allowspectators",
	"mp_disable_respawn_times_msg", "titan_mvm_timer_rate"
};

stock int Cheat_Count()
{
	return sizeof(s_sCheatCommands);
}

stock void Cheat_Command(int index, char[] name, int maxlen)
{
	strcopy(name, maxlen, s_sCheatCommands[index][0]);
}

/** The id that is sent for a reason, "" for CHEAT_NONE. */
stock void Cheat_Id(int reason, char[] out, int maxlen)
{
	strcopy(out, maxlen, reason >= 0 && reason < sizeof(s_sCheatIds) ? s_sCheatIds[reason] : "");
}

stock int Cheat_OfId(const char[] id)
{
	for (int reason = 1; reason < sizeof(s_sCheatIds); reason++)
	{
		if (StrEqual(id, s_sCheatIds[reason]))
		{
			return reason;
		}
	}
	return CHEAT_NONE;
}

/** What players read. */
stock void Cheat_Label(int reason, char[] out, int maxlen)
{
	static const char labels[][] =
	{
		"", "cheats were on", "the game speed was changed", "cash was set by a command", "waves were skipped",
		"god mode was used", "noclip was used", "a teleport command was used", "a player was respawned by a command",
		"something was spawned by a command", "a staff command changed the fight"
	};
	strcopy(out, maxlen, reason >= 0 && reason < sizeof(labels) ? labels[reason] : "");
}

/** Whether a setting of the game is one of the fight. */
stock bool Cheat_IsCvar(const char[] name)
{
	for (int i = 0; i < sizeof(s_sCheatCvarsFree); i++)
	{
		if (strncmp(name, s_sCheatCvarsFree[i], strlen(s_sCheatCvarsFree[i]), false) == 0)
		{
			return false;
		}
	}
	for (int i = 0; i < sizeof(s_sCheatCvars); i++)
	{
		if (strncmp(name, s_sCheatCvars[i], strlen(s_sCheatCvars[i]), false) == 0)
		{
			return true;
		}
	}
	return false;
}

/**
 * The rule of a command, without a look at the server: `person` says that a player typed it, `target`
 * that its first argument names somebody. CHEAT_* when it counts, CHEAT_NONE when not.
 */
stock int Cheat_Judge(const char[] command, bool person, int args, const char[] first, const char[] second, bool target)
{
	for (int i = 0; i < sizeof(s_sCheatCommands); i++)
	{
		if (!StrEqual(command, s_sCheatCommands[i][0], false))
		{
			continue;
		}
		char rule[8];
		strcopy(rule, sizeof(rule), s_sCheatCommands[i][2]);
		bool counts;
		if (rule[0] == '\0')
		{
			counts = true;
		}
		else if (IsCharNumeric(rule[0]))
		{
			counts = args >= StringToInt(rule);
		}
		else if (StrEqual(rule, "target"))
		{
			counts = args >= 1 && target;
		}
		else if (StrEqual(rule, "typed"))
		{
			counts = person && args >= 1 && target;
		}
		else if (StrEqual(rule, "amount"))
		{
			counts = args >= 2 ? target : person && args == 1;
		}
		else if (StrEqual(rule, "on"))
		{
			counts = args >= 2 && target && StringToInt(second) != 0;
		}
		else if (StrEqual(rule, "self"))
		{
			counts = args >= 1 ? target : person;
		}
		else if (StrEqual(rule, "person"))
		{
			counts = person;
		}
		else if (StrEqual(rule, "cvar"))
		{
			counts = person && Cheat_IsCvar(first) && (args >= 2 || StrEqual(command, "sm_resetcvar", false));
			// Run for a player by the console, where "typed" does not hear it.
			counts = counts || (person && args >= 2 && StrEqual(first, "sm_forcertd", false));
		}
		return counts ? Cheat_OfId(s_sCheatCommands[i][1]) : CHEAT_NONE;
	}
	return CHEAT_NONE;
}

/**
 * What Cheat_Judge leaves to others and still ends a ranked run (#1982): a command that tells itself what it
 * did, and sv_cheats or the game speed set by a player. So staff can be asked before it runs.
 */
stock bool Cheat_Tells(const char[] command, bool person, int args, const char[] first, const char[] second, bool target)
{
	// The server's own cash over time (comcycle, every 10 s, cash.sp): nobody typed it and it never ended a run.
	if (!person && first[0] == '@' && StrEqual(command, "sm_addcash", false))
	{
		return false;
	}
	if (StrEqual(command, "sm_setcash", false) || StrEqual(command, "sm_addcash", false) || StrEqual(command, "sm_removecash", false))
	{
		return args >= 2 && target;
	}
	if (StrEqual(command, "sm_startmission", false))
	{
		return true;
	}
	if (StrEqual(command, "sm_setmission", false))
	{
		return args >= 1;
	}
	if (StrEqual(command, "sm_specialrobot", false) || StrEqual(command, "sm_forcecontract", false) || StrEqual(command, "sm_sidequest", false))
	{
		return args >= 1 && !StrEqual(first, "menu", false) && !StrEqual(first, "stop", false) && !StrEqual(first, "goto", false);
	}
	if (!person || args < 2)
	{
		return false;
	}
	for (int i = 0; i < sizeof(s_sCheatCommands); i++)
	{
		if (StrEqual(command, s_sCheatCommands[i][0], false) && StrEqual(s_sCheatCommands[i][2], "cvar"))
		{
			return (StrEqual(first, "sv_cheats", false) && StringToInt(second) != 0)
				|| (StrEqual(first, "host_timescale", false) && StringToFloat(second) != 1.0);
		}
	}
	return false;
}

/**
 * Whether a command on the list does something now. CHEAT_NONE when not, also for a player without the rights.
 * `ends` is true when it makes a run invalid, whoever tells it.
 */
stock int Cheat_Check(int client, const char[] command, int args, bool &ends = false)
{
	ends = false;
	// Anyone can type it: it only runs for those who may use it, and where its plugin is loaded.
	if (!CommandExists(command) || (client > 0 && !CheckCommandAccess(client, command, ADMFLAG_GENERIC)))
	{
		return CHEAT_NONE;
	}
	char first[64], second[32], name[MAX_TARGET_LENGTH];
	if (args >= 1)
	{
		GetCmdArg(1, first, sizeof(first));
	}
	if (args >= 2)
	{
		GetCmdArg(2, second, sizeof(second));
	}
	int targets[MAXPLAYERS];
	bool multi;
	bool target = args >= 1
		&& ProcessTargetString(first, client, targets, sizeof(targets), 0, name, sizeof(name), multi) > 0;
	int reason = Cheat_Judge(command, client > 0, args, first, second, target);
	ends = reason != CHEAT_NONE || Cheat_Tells(command, client > 0, args, first, second, target);
	return reason;
}

/**
 * SourceMod's own admin menu does its work without a command: its line in the admin log says what it
 * did. Names stand in quotes there and are not read. CHEAT_NONE for a line about anything else.
 */
stock int Cheat_FromLog(const char[] message)
{
	char text[256];
	int length;
	bool quoted;
	for (int i = 0; message[i] != '\0' && length < sizeof(text) - 1; i++)
	{
		if (message[i] == '"')
		{
			quoted = !quoted;
		}
		else if (!quoted)
		{
			text[length++] = message[i];
		}
	}
	text[length] = '\0';
	if (StrContains(text, "toggled noclip on", false) != -1)
	{
		return CHEAT_NOCLIP;
	}
	static const char acts[][] =
	{
		"set gravity on", "ignited", "froze", "slapped", "slayed", "set a TimeBomb on", "set a FireBomb on", "set a FreezeBomb on"
	};
	for (int i = 0; i < sizeof(acts); i++)
	{
		if (StrContains(text, acts[i], false) != -1)
		{
			return CHEAT_COMMAND;
		}
	}
	return CHEAT_NONE;
}
