// titan-dodgeball: rocket speed records (legacy dodgeball/function.sp
// Dodgeball_UpdateSpeed + T_TopSpeed, §16 rows 101, 180–181, 233). The
// dodgeball plugin runs `sm_updatespeed <attacker> <victim> <speed> <deflections>
// <rocket>`; speed × 0.0426 = mph. A personal best is sent as
// `dodgeball.speed` (≤ 3 000 mph) and announced; beating the world record
// (bootstrap `dodgeball.worldRecord.mph`) is announced to everyone.

#define DB_SND_PR "misc/rd_finale_beep01.wav"
#define DB_SND_WR "weapons/guitar_strum.wav"

int g_iWorldRecord;

void Speed_Init()
{
	RegServerCmd("sm_updatespeed", Command_UpdateSpeed, "<attacker> <victim> <speed> <deflections> <rocket> (dodgeball plugin)");
}

public void OnMapStart()
{
	PrecacheSound(DB_SND_PR, true);
	PrecacheSound(DB_SND_WR, true);
}

void Speed_LoadWorldRecord()
{
	int mph = 0;
	if (g_bApi && TitanAPI_GetServerInt("dodgeball.worldRecord.mph", mph) && mph > g_iWorldRecord)
	{
		g_iWorldRecord = mph;
	}
}

int Speed_ToMph(const char[] speed)
{
	return RoundToNearest(StringToFloat(speed) * 0.0426);
}

public Action Command_UpdateSpeed(int args)
{
	char arg[64];
	GetCmdArg(1, arg, sizeof(arg));
	int attacker = StringToInt(arg);
	GetCmdArg(3, arg, sizeof(arg));
	int mph = Speed_ToMph(arg);
	if (!Db_IsHuman(attacker) || mph <= 0)
	{
		return Plugin_Handled;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(attacker, name, sizeof(name));
	int previous = g_iTopSpeed[attacker];
	if (mph > previous && mph <= DB_MAX_MPH)
	{
		if (g_bApi && g_bLoaded[attacker])
		{
			JSONObject payload = new JSONObject();
			payload.SetInt("mph", mph);
			TitanAPI_Emit(attacker, TITAN_EV_DODGEBALL_SPEED, payload, TITAN_EV_DODGEBALL_SPEED_FLAGS);
			delete payload;
		}
		if (previous != 0)
		{
			EmitSoundToClient(attacker, DB_SND_PR);
			PrintToChatAll("%s%s %shas broke their record speed at %s%d mph%s | PR +%d MPH", DB_GREEN, name, DB_WHITE, DB_BLUE,
				mph, DB_WHITE, mph - previous);
		}
		g_iTopSpeed[attacker] = mph;
	}
	if (mph > g_iWorldRecord && mph <= DB_MAX_MPH)
	{
		EmitSoundToAll(DB_SND_WR);
		PrintToChatAll("%s%s %shas broke the world record with %s%d mph%s | WR +%d MPH", DB_GREEN, name, DB_WHITE, DB_BLUE, mph,
			DB_WHITE, mph - g_iWorldRecord);
		g_iWorldRecord = mph;
	}
	return Plugin_Handled;
}
