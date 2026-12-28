// titan-dodgeball: kill feed in chat (legacy dodgeball/function.sp
// Dodgeball_NotifyDeath). The dodgeball plugin runs `sm_deathnotify <attacker>
// <victim> <speed> <deflections> <rocket>`; ranks by SR: Bronze < 1500,
// Silver < 2000, Gold < 2500, Platinum < 3000, Diamond < 3500, Master < 4000,
// Grandmaster.

void Notify_Init()
{
	RegServerCmd("sm_deathnotify", Command_DeathNotify, "<attacker> <victim> <speed> <deflections> <rocket> (dodgeball plugin)");
}

void Notify_Rank(int client, char[] out, int maxlen)
{
	int sr = (client > 0 && client <= MaxClients) ? g_iSr[client] : 0;
	if (sr <= 1499)
	{
		Format(out, maxlen, "\x079f5538Bronze %d\x07FFFFFF", sr);
	}
	else if (sr <= 1999)
	{
		Format(out, maxlen, "\x07afbdc3Silver %d\x07FFFFFF", sr);
	}
	else if (sr <= 2499)
	{
		Format(out, maxlen, "\x07cca917Gold %d\x07FFFFFF", sr);
	}
	else if (sr <= 2999)
	{
		Format(out, maxlen, "\x0730405fPlatinum %d\x07FFFFFF", sr);
	}
	else if (sr <= 3499)
	{
		Format(out, maxlen, "\x078b8bfdDiamond %d\x07FFFFFF", sr);
	}
	else if (sr <= 3999)
	{
		Format(out, maxlen, "\x07ffff00Master %d\x07FFFFFF", sr);
	}
	else
	{
		Format(out, maxlen, "\x07f8ffffGrandmaster %d\x07FFFFFF", sr);
	}
}

public Action Command_DeathNotify(int args)
{
	char arg[64], rocket[64];
	GetCmdArg(1, arg, sizeof(arg));
	int attacker = StringToInt(arg);
	GetCmdArg(2, arg, sizeof(arg));
	int victim = StringToInt(arg);
	GetCmdArg(3, arg, sizeof(arg));
	int mph = Speed_ToMph(arg);
	GetCmdArg(4, arg, sizeof(arg));
	int deflections = StringToInt(arg);
	GetCmdArg(5, rocket, sizeof(rocket));

	char victimName[TITAN_CHAT_NAME_BYTES], attackerName[TITAN_CHAT_NAME_BYTES], victimRank[48], attackerRank[48];
	Db_Name(victim, victimName, sizeof(victimName));
	Db_Name(attacker, attackerName, sizeof(attackerName));
	Notify_Rank(victim, victimRank, sizeof(victimRank));
	Notify_Rank(attacker, attackerRank, sizeof(attackerRank));
	bool victimValid = victim > 0 && victim <= MaxClients && IsClientInGame(victim);
	bool attackerValid = attacker > 0 && attacker <= MaxClients && IsClientInGame(attacker);

	if (victim == 0 && deflections == 0)
	{
		Titan_PrintNamed(0, "%s was killed by a spawn %s travelling at %s%d \x07FFFFFFmph!", victimName, rocket, DB_BLUE, mph);
	}
	else if (attacker == 0 && deflections == 0)
	{
		Titan_PrintNamed(0, "%s (%s) was killed by a spawn %s travelling at %s%d \x07FFFFFFmph!", victimName, victimRank, rocket, DB_BLUE, mph);
	}
	else if (Db_SenderLeft(attackerValid, deflections))
	{
		Titan_PrintNamed(0, "%s (%s) was killed by a %s travelling at %s%d \x07FFFFFFmph after %d deflection%s!", victimName,
			victimRank, rocket, DB_BLUE, mph, deflections, deflections > 1 ? "s" : "");
	}
	else if (attackerValid && IsFakeClient(attacker))
	{
		Titan_PrintNamed(0, "%s (%s) was killed by a bot with a %s travelling at %s%d \x07FFFFFFmph after %d deflection%s!", victimName,
			victimRank, rocket, DB_BLUE, mph, deflections, deflections > 1 ? "s" : "");
	}
	else if (victimValid && IsFakeClient(victim))
	{
		Titan_PrintNamed(0, "A bot was killed by %s (%s) with a %s travelling at %s%d \x07FFFFFFmph after %d deflection%s!", attackerName,
			attackerRank, rocket, DB_BLUE, mph, deflections, deflections > 1 ? "s" : "");
	}
	else
	{
		Titan_PrintNamed(0, "%s (%s) was killed by %s (%s) with a %s travelling at %s%d \x07FFFFFFmph after %d deflection%s!", victimName,
			victimRank, attackerName, attackerRank, rocket, DB_BLUE, mph, deflections, deflections > 1 ? "s" : "");
	}
	return Plugin_Handled;
}
