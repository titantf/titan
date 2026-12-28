// The long on-screen text part of buffs-test.sp (titantf/titan#3504): a text TF2 refuses is shortened by titan-mvm.
//
//   bufftest hud   the Scout of "bufftest" is sent a list of 300 bytes as the sigsegv extension sends it, then a short one

int g_iHudSeen;     // texts that went out to the Scout
int g_iHudBytes;    // ... the size of the last one
char g_sHudText[400];

Action HudSteps(int step)
{
	switch (step)
	{
		case 76:
		{
			if (!Here(g_iScout))
			{
				Check(false, "hud: the Scout is not in the game");
				return End();
			}
			HookUserMessage(GetUserMessageId("HudMsg"), Message_TestHud);
			char text[400];
			for (int i = 0; i < 12; i++)
			{
				Format(text, sizeof(text), "%sA long weapon name %02d: %d%%\n", text, i, 10 + i);
			}
			g_iHudSeen = 0;
			HudSend(text);
			g_iWait = 1;
		}
		case 77:
		{
			Check(g_iHudSeen > 0, "the long text is shown, %d bytes", g_iHudBytes);
			Check(g_iHudBytes <= 255, "TF2 takes it");
			Check(StrContains(g_sHudText, "A long weapon name 00: 10%") == 0, "it starts with the first line");
			Check(g_sHudText[0] != '\0' && g_sHudText[strlen(g_sHudText) - 1] == '%', "it ends with a whole line");
			g_iHudSeen = 0;
			HudSend("Jarate: 50%\n");
			g_iWait = 1;
		}
		case 78:
		{
			Check(g_iHudSeen > 0 && StrEqual(g_sHudText, "Jarate: 50%\n"), "a short text is not changed");
			UnhookUserMessage(GetUserMessageId("HudMsg"), Message_TestHud);
			return End();
		}
	}
	return Plugin_Continue;
}

void HudSend(const char[] text)
{
	BfWrite msg = UserMessageToBfWrite(StartMessageOne("HudMsg", g_iScout));
	msg.WriteByte(1);
	msg.WriteFloat(0.8);
	msg.WriteFloat(0.75);
	for (int i = 0; i < 9; i++)
	{
		msg.WriteByte(i < 3 ? 255 : 0);
	}
	msg.WriteFloat(0.0);
	msg.WriteFloat(0.15);
	msg.WriteFloat(0.15);
	msg.WriteFloat(1.0);
	msg.WriteString(text);
	EndMessage();
}

/** What goes out. SourceMod shows a text that is held back to this hook too: that one has more than 255 bytes. */
public Action Message_TestHud(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	int bytes = msg.BytesLeft;
	if (bytes > 255 || count != 1 || players[0] != g_iScout || msg.ReadByte() < 0
		|| FloatAbs(msg.ReadFloat() - 0.8) > 0.001) // titan-mvm's own texts are elsewhere
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < 4 + 9 + 16; i++)
	{
		msg.ReadByte();
	}
	msg.ReadString(g_sHudText, sizeof(g_sHudText));
	g_iHudSeen++;
	g_iHudBytes = bytes;
	return Plugin_Continue;
}
