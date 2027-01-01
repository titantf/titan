// titan-merchants: his voice (#6847). One of his class's own TF2 voice lines
// goes with the bubble, from where he stands, to the same players who get the
// bubble. Merchant Voices in !settings turns it off.

#define VOICE_PAUSE_SECONDS 4.0

static int s_Ready[MERCHANT_COUNT];               // voice lines the server knows
static int s_Last[MERCHANT_COUNT][Say_Count];     // the one of each kind he said last, + 1

void Voice_MapStart()
{
	for (int who = 0; who < MERCHANT_COUNT; who++)
	{
		s_Ready[who] = 0;
		for (int i = 0; i < Voice_Count(who); i++)
		{
			if (PrecacheScriptSound(g_sMerchantVoice[g_iMerchantVoiceFirst[who][0] + i]))
			{
				s_Ready[who]++;
			}
		}
	}
}

/** How many of his voice lines the server has, for the log. */
int Voice_Ready(int who)
{
	return s_Ready[who];
}

int Voice_Count(int who)
{
	int all;
	for (int say = 0; say < Say_Count; say++)
	{
		all += g_iMerchantVoices[who][say];
	}
	return all;
}

/** He is heard by those of `near` who want it; `count` of them. */
void Voice_Say(int who, int say, const int[] near, int count)
{
	int prop = EntRefToEntIndex(g_Merchant[who].prop);
	if (prop == INVALID_ENT_REFERENCE || g_iMerchantVoices[who][say] == 0)
	{
		return;
	}
	int[] hears = new int[MaxClients];
	int total;
	for (int i = 0; i < count; i++)
	{
		if (Voice_Wants(near[i]))
		{
			hears[total++] = near[i];
		}
	}
	if (total == 0 || !Merchants_VoiceMay(GetGameTime(), g_Merchant[who].voiceAt, VOICE_PAUSE_SECONDS))
	{
		return;
	}
	int pick = Merchants_Choice(g_iMerchantVoices[who][say], s_Last[who][say] - 1, GetURandomFloat());
	s_Last[who][say] = pick + 1;
	float mouth[3];
	mouth = g_Merchant[who].at;
	mouth[2] += 64.0;
	EmitGameSound(hears, total, g_sMerchantVoice[g_iMerchantVoiceFirst[who][say] + pick], prop, SND_NOFLAGS, -1, mouth);
}

/** On until the account says otherwise, and on a website older than the setting. */
static bool Voice_Wants(int client)
{
	int on;
	return GetFeatureStatus(FeatureType_Native, "TitanAPI_GetSetting") != FeatureStatus_Available
		|| !TitanAPI_GetSetting(client, "merchantVoices", on) || on != 0;
}
