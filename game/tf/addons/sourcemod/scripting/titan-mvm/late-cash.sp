// titan-mvm: money picked up after a won wave (#4723). The last robots drop theirs as the wave ends, and
// novus.sp sends the wave at that moment. What players pick up from then until rating.sp has the last
// credits of the wave goes to the website as `mvm.wave.cash`, which adds it to the saved wave. By SteamID64,
// so who leaves before that keeps it. After a lost wave there is none: TF2 takes that money back.

/** Seconds between the last credits and the event: TF2's count of a player is up to a second old. */
#define LATE_CASH_WAIT 2

static StringMap s_hLateCash;
static bool s_bLateOpen;
static char s_sLateKey[40];     // the won wave it belongs to, as mvm.wave named it
static int s_iLateWave;
static int s_iLateStartTick;
static int s_iLateWait;         // seconds until it is sent, 0 while the credits still come in

/** From Novus_EndWave, for a won wave. A finished mission clears its session key, so it is kept here. */
void LateCash_OnWaveWon(const char[] sessionKey, int wave, int startTick)
{
	LateCash_Send(); // one that still waits, which can not happen in a normal game
	if (s_hLateCash == null)
	{
		s_hLateCash = new StringMap();
	}
	strcopy(s_sLateKey, sizeof(s_sLateKey), sessionKey);
	s_iLateWave = wave;
	s_iLateStartTick = startTick;
	s_iLateWait = 0;
	s_bLateOpen = true;
}

void LateCash_Add(int client, int amount)
{
	char steamId[24];
	if (s_bLateOpen && g_bApi && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		WaveStats_LateCash(s_hLateCash, steamId, amount);
	}
}

/** From rating.sp: the credits of the wave are final. */
void LateCash_Close()
{
	if (s_bLateOpen && s_iLateWait == 0)
	{
		s_iLateWait = LATE_CASH_WAIT;
	}
}

/** Once a second, after novus.sp read the money. */
void LateCash_Tick()
{
	if (s_iLateWait > 0 && --s_iLateWait == 0)
	{
		LateCash_Send();
	}
}

/** From rating.sp too: the map or the plugin ends. */
void LateCash_Send()
{
	if (!s_bLateOpen)
	{
		return;
	}
	s_bLateOpen = false;
	s_iLateWait = 0;
	JSONArray players = new JSONArray();
	StringMapSnapshot accounts = s_hLateCash.Snapshot();
	char steamId[24];
	for (int i = 0; i < accounts.Length; i++)
	{
		int cash;
		accounts.GetKey(i, steamId, sizeof(steamId));
		s_hLateCash.GetValue(steamId, cash);
		JSONObject row = new JSONObject();
		row.SetString("steamId", steamId);
		row.SetInt("cash", cash);
		players.Push(row);
		delete row;
	}
	delete accounts;
	s_hLateCash.Clear();
	if (players.Length > 0 && g_bApi)
	{
		JSONObject payload = new JSONObject();
		payload.SetString("sessionKey", s_sLateKey);
		payload.SetInt("wave", s_iLateWave);
		payload.SetInt("startTick", s_iLateStartTick);
		payload.Set("players", players);
		TitanAPI_Emit(0, TITAN_EV_MVM_WAVE_CASH, payload, TITAN_EV_MVM_WAVE_CASH_FLAGS | TitanEmit_NoDeadline);
		delete payload;
	}
	delete players;
}
