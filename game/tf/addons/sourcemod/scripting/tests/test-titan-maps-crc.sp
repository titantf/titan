// Tests of titan-maps/crc.sp: the CRC32 of a map file and the file that keeps it (#6833).
// Runs on a server: game/tests/plugin-tests.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-maps/crc.sp"

public Plugin myinfo =
{
	name = "Titan tests: version of a map file",
	author = "Titan",
	description = "SourceMod tests of titan-maps/crc.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

static char s_sPath[PLATFORM_MAX_PATH];

public void OnPluginStart()
{
	BuildPath(Path_SM, s_sPath, sizeof(s_sPath), "data/titan-maps-crc-test.txt");
	Crc_Init();
	Tests_Begin("titan-maps-crc");
	Tests_Run("The known value of 123456789", Test_Known);
	Tests_Run("Four bytes at a time gives what one at a time gives", Test_Same);
	Tests_Run("A restart keeps the values", Test_Restart);
	DeleteFile(s_sPath);
	Tests_End();
}

/** Writes `text` to a file and reads it as Frame_BspRead does, `chunk` cells at a time. */
int ReadCrc(const char[] text, int chunk)
{
	File file = OpenFile(s_sPath, "wb");
	file.WriteString(text, false);
	delete file;
	int left = strlen(text), crc, cells[64];
	file = OpenFile(s_sPath, "rb");
	while (left >= 4)
	{
		int want = left / 4 > chunk ? chunk : left / 4;
		AssertEq("whole words", file.Read(cells, want, 4), want);
		crc = Crc_Words(crc, cells, want);
		left -= want * 4;
	}
	AssertEq("the last bytes", file.Read(cells, left, 1), left);
	crc = Crc_Bytes(crc, cells, left);
	delete file;
	return crc;
}

void Test_Known()
{
	AssertEq("nothing", Crc_Words(0, { 0 }, 0), 0);
	AssertEq("in one piece", ReadCrc("123456789", 64), 0xCBF43926);
	AssertEq("one word at a time", ReadCrc("123456789", 1), 0xCBF43926);
}

void Test_Same()
{
	int bytes[64], words[16];
	for (int i = 0; i < 64; i++)
	{
		bytes[i] = (i * 73 + 190) & 0xFF;
		words[i / 4] |= bytes[i] << (8 * (i % 4));
	}
	AssertEq("64 bytes", Crc_Words(0, words, 16), Crc_Bytes(0, bytes, 64));
	AssertEq("in two parts", Crc_Words(Crc_Words(0, words, 5), words[5], 11), Crc_Bytes(0, bytes, 64));
}

void Test_Restart()
{
	DeleteFile(s_sPath);
	Crc_Load(s_sPath);
	int crc;
	AssertFalse("nothing is known yet", Crc_Get("ctf_2fort|100|1700000000", crc));
	Crc_Keep("ctf_2fort|100|1700000000", 0xCBF43926);
	Crc_Keep("workshop/a map|5|1700000001", 7);
	Crc_Load(s_sPath);
	AssertTrue("the first map is known", Crc_Get("ctf_2fort|100|1700000000", crc));
	AssertEq("its value", crc, 0xCBF43926);
	AssertTrue("a name with a space", Crc_Get("workshop/a map|5|1700000001", crc));
	AssertEq("its value", crc, 7);
	AssertFalse("another file time is another version", Crc_Get("ctf_2fort|100|1700000009", crc));
}
