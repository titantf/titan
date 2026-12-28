// Times every call SourceMod makes into a plugin (titantf/titan#2204). A SourceMod extension that only the throwaway
// server of game/tests/plugin-cost.sh loads; no real server has it.
//
// SourcePawn tells a profiling tool (IProfilingTool, the same door `sm prof` uses) when each public function of a plugin
// starts and ends: forwards, timers, frame hooks, SDKHooks, events, commands and database answers all go through there.
// This tool keeps for each function its calls, its time with and without other plugins' calls inside, and its longest
// call; and for each plugin its time in every server frame.
//
// It also times each call into TF2's script VM (RunScriptCode, script files, think functions, map scripts) and keeps which
// plugin function was running then. The game's own line for a slow one, `SCRIPT PERF WARNING --- "main" ran long`, names
// neither.
//
// `sm exts load titan_cost` starts it. It measures PLUGIN_COST_SECONDS, writes PLUGIN_COST_OUT and turns itself off. A file
// with that name and ".go" at the end starts it again (the scenes of one server).
#include "smsdk_ext.h"

#include <ctype.h>
#include <dlfcn.h>
#include <link.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>
#include <unistd.h>
#include <x86intrin.h>

#include <algorithm>
#include <string>
#include <unordered_map>
#include <vector>

using namespace SourcePawn;

namespace {

double Now() {
	timespec t;
	clock_gettime(CLOCK_MONOTONIC, &t);
	return t.tv_sec + t.tv_nsec / 1e9;
}

struct Plugin {
	std::string name;
	uint64_t calls = 0, self = 0, frame = 0, worst_frame = 0;
	uint32_t busy_frames = 0;
};

struct Function {
	std::string name;
	size_t plugin;
	uint64_t calls = 0, self = 0, total = 0, worst_self = 0, worst_total = 0;
};

struct Scope {
	Function *function;  // null: SourceMod's own part of a call
	uint64_t start, inside;
};

struct Slow {
	double at;
	const Function *function;
	uint64_t self, total;
};

struct Script {  // calls with the same code but for the numbers in it, from the same place
	uint64_t calls = 0, total = 0, longest = 0, slow = 0, slow_total = 0, warned = 0, compile = 0;
	std::string sample;  // of the longest call
};

struct Compiled {
	std::string code;
	uint64_t ticks;
};

constexpr size_t kCode = 120;  // characters of the code that are kept

// The start of a code in one line, as the numbers are written tab by tab.
std::string OneLine(const char *code, size_t most) {
	std::string line;
	for (; *code && line.size() < most; code++) {
		bool space = (unsigned char)*code <= ' ';
		if (!space || (!line.empty() && line.back() != ' '))
			line += space ? ' ' : *code;
	}
	return line;
}

std::string NoNumbers(const std::string &code) {
	std::string key;
	for (size_t i = 0; i < code.size(); i++) {
		bool digit = isdigit((unsigned char)code[i]) || (code[i] == '.' && i && isdigit((unsigned char)code[i - 1]));
		if (!digit) {
			if (code[i] != '-' || i + 1 >= code.size() || !isdigit((unsigned char)code[i + 1]))
				key += code[i];
		} else if (key.empty() || key.back() != '0') {
			key += '0';
		}
	}
	return key.substr(0, kCode);
}

class Cost final : public IProfilingTool {
public:
	const char *Name() override { return "titan"; }
	const char *Description() override { return "Time of each plugin function"; }
	void RenderHelp(void (*)(const char *, ...)) override {}
	bool Start() override { return true; }
	void Stop(void (*)(const char *, ...)) override {}
	void Dump() override {}
	bool IsActive() override { return on; }
	bool IsAttached() override { return true; }

	void EnterScope(const char *, const char *name) override {
		Function *function = !name || !strcmp(name, "EnterJIT") ? nullptr : Find(name);
		scopes.push_back({function, __rdtsc(), 0});
	}

	void LeaveScope() override {
		if (scopes.empty())
			return;
		Scope scope = scopes.back();
		scopes.pop_back();
		if (!scope.function) {
			if (!scopes.empty())
				scopes.back().inside += scope.inside;
			return;
		}
		uint64_t total = __rdtsc() - scope.start;
		uint64_t self = total > scope.inside ? total - scope.inside : 0;
		if (!scopes.empty())
			scopes.back().inside += total;
		Function &f = *scope.function;
		f.calls++;
		f.self += self;
		f.total += total;
		f.worst_self = std::max(f.worst_self, self);
		f.worst_total = std::max(f.worst_total, total);
		Plugin &p = plugins[f.plugin];
		p.calls++;
		p.self += self;
		p.frame += self;
		if (self > slow_from && slow.size() < 5000)
			slow.push_back({Now() - began, &f, self, total});
	}

	void Begin(double seconds, const char *file) {
		// Nothing of a recording before this one stays. Its functions do, in memory: a call may still be on the stack.
		plugins.clear();
		scopes.clear();
		frames.clear();
		slow.clear();
		by_address.clear();
		functions.clear();
		full.clear();
		scripts.clear();
		out = file;
		until = seconds;
		// How many ticks a millisecond has: taken over the whole time in the end, 20 ms are enough for slow_from.
		double a = Now();
		uint64_t ticks = __rdtsc();
		while (Now() - a < 0.02) {
		}
		slow_from = (uint64_t)((__rdtsc() - ticks) / ((Now() - a) * 1000));
		script_slow_from = slow_from * 2;  // from about there the game writes its line
		began = Now();
		began_ticks = __rdtsc();
		on = true;
	}

	// A call into the script VM is over: how long it ran, and how long its code took to compile just before.
	void Ran(const char *kind, const std::string &code, uint64_t ran, uint64_t compile) {
		if (!on)
			return;
		std::string by = "-\t-";
		for (size_t i = scopes.size(); i-- > 0;) {
			if (scopes[i].function) {
				by = plugins[scopes[i].function->plugin].name + "\t" + scopes[i].function->name;
				break;
			}
		}
		Script &s = scripts[by + "\t" + kind + "\t" + NoNumbers(code)];
		uint64_t all = ran + compile;
		s.calls++;
		s.total += all;
		s.compile = std::max(s.compile, compile);
		if (all > s.longest || s.sample.empty()) {
			s.longest = all;
			s.sample = code.substr(0, kCode);
		}
		if (all > script_slow_from) {
			s.slow++;
			s.slow_total += all;
		}
		s.warned += ran > script_slow_from;
	}

	bool Frame() {
		uint64_t all = 0;
		for (Plugin &p : plugins) {
			if (p.frame) {
				all += p.frame;
				p.busy_frames++;
				p.worst_frame = std::max(p.worst_frame, p.frame);
				p.frame = 0;
			}
		}
		frames.push_back(all);
		return Now() - began < until;
	}

	void Write() {
		on = false;
		double span = Now() - began, tick = span * 1000 / (double)(__rdtsc() - began_ticks);  // ms
		FILE *f = fopen(out.c_str(), "w");
		if (!f)
			return;
		fprintf(f, "span\t%.3f\t%zu\n", span, frames.size());
		for (const Plugin &p : plugins)
			fprintf(f, "plugin\t%s\t%llu\t%.6f\t%.6f\t%u\n", p.name.c_str(), (unsigned long long)p.calls, p.self * tick, p.worst_frame * tick, p.busy_frames);
		for (const auto &one : functions) {
			const Function &g = *one.second;
			fprintf(f, "function\t%s\t%s\t%llu\t%.6f\t%.6f\t%.6f\t%.6f\n", plugins[g.plugin].name.c_str(), g.name.c_str(), (unsigned long long)g.calls,
				g.self * tick, g.total * tick, g.worst_self * tick, g.worst_total * tick);
		}
		for (const Slow &s : slow)
			fprintf(f, "slow\t%.3f\t%s\t%s\t%.4f\t%.4f\n", s.at, plugins[s.function->plugin].name.c_str(), s.function->name.c_str(), s.self * tick, s.total * tick);
		for (const auto &one : scripts) {
			const Script &s = one.second;
			fprintf(f, "script\t%s\t%s\t%llu\t%.4f\t%.4f\t%llu\t%.4f\t%llu\t%.4f\n", one.first.c_str(), s.sample.c_str(), (unsigned long long)s.calls, s.total * tick,
				s.longest * tick, (unsigned long long)s.slow, s.slow_total * tick, (unsigned long long)s.warned, s.compile * tick);
		}
		if (!no_scripts.empty())
			fprintf(f, "noscripts\t%s\n", no_scripts.c_str());
		std::sort(frames.begin(), frames.end());
		for (int part : {500, 900, 950, 990, 999, 1000})
			fprintf(f, "frames\t%.1f\t%.4f\n", part / 10.0, frames.empty() ? 0 : frames[std::min(frames.size() - 1, frames.size() * part / 1000)] * tick);
		fclose(f);
	}

	std::string no_scripts;  // why the calls into the script VM are not in the numbers

private:
	// SourcePawn keeps the name at one address as long as the plugin is loaded; the text is compared in case another
	// plugin got the address since.
	Function *Find(const char *name) {
		Function *&known = by_address[name];
		if (known && !strcmp(name, full[known].c_str()))
			return known;
		Function *&one = functions[name];
		if (!one) {
			const char *split = strstr(name, "::");
			std::string plugin = split ? std::string(name, split - name) : "?";
			one = new Function{split ? split + 2 : name, PluginOf(plugin)};
			full[one] = name;
		}
		return known = one;
	}

	size_t PluginOf(const std::string &name) {
		for (size_t i = 0; i < plugins.size(); i++) {
			if (plugins[i].name == name)
				return i;
		}
		plugins.emplace_back();
		plugins.back().name = name;
		return plugins.size() - 1;
	}

	bool on = false;
	double began = 0, until = 0;
	uint64_t began_ticks = 0, slow_from = ~0ull, script_slow_from = ~0ull;
	std::string out;
	std::vector<Plugin> plugins;
	std::vector<Scope> scopes;
	std::vector<uint64_t> frames;
	std::vector<Slow> slow;
	std::unordered_map<const char *, Function *> by_address;
	std::unordered_map<std::string, Function *> functions;
	std::unordered_map<const Function *, std::string> full;
	std::unordered_map<std::string, Script> scripts;
};

Cost g_cost;
ISourcePawnEngine2 *g_engine = nullptr;

struct Library {
	const char *start;  // of the file's name
	std::string path;
};

int IsLibrary(dl_phdr_info *info, size_t, void *to) {
	Library &wanted = *static_cast<Library *>(to);
	const char *file = info->dlpi_name ? strrchr(info->dlpi_name, '/') : nullptr;
	if (!file || strncmp(file + 1, wanted.start, strlen(wanted.start)))
		return 0;
	wanted.path = info->dlpi_name;
	return 1;
}

void *Loaded(const char *start) {
	Library library{start, ""};
	dl_iterate_phdr(IsLibrary, &library);
	return library.path.empty() ? nullptr : dlopen(library.path.c_str(), RTLD_NOW | RTLD_NOLOAD);
}

// TF2's script VM (IScriptVM in the Source SDK 2013's public/vscript/ivscript.h): its functions that take code or run it
// are replaced in its table by the ones below. The numbers are their places in the table on Linux.
enum { kCompile = 9, kRunIn = 11, kRun = 12, kLookup = 16, kExecute = 18, kPlaces = 19 };
void **g_table = nullptr;
void *g_was[kPlaces];
std::unordered_map<void *, Compiled> g_compiled;
std::unordered_map<void *, std::string> g_names;
std::vector<void *> g_running;  // Run may call ExecuteFunction with the same code: that is one call

template <typename F>
F Was(int place, F) {
	return reinterpret_cast<F>(g_was[place]);
}

void *Compile(void *vm, const char *code, const char *id) {
	uint64_t start = __rdtsc();
	void *script = Was(kCompile, Compile)(vm, code, id);
	uint64_t ticks = __rdtsc() - start;
	if (script && code) {
		bool input = !id || !*id || !strcmp(id, "InputRunScript");
		g_compiled[script] = {(input ? "" : "[" + OneLine(id, 60) + "] ") + OneLine(code, 200), ticks};
	}
	return script;
}

template <typename Call>
int Timed(void *script, bool function, Call call) {
	if (!g_running.empty() && g_running.back() == script)
		return call();
	g_running.push_back(script);
	uint64_t start = __rdtsc();
	int result = call();
	uint64_t ran = __rdtsc() - start;
	g_running.pop_back();
	if (function) {
		auto name = g_names.find(script);
		g_cost.Ran("function", name == g_names.end() ? "(a function the game looked up before the recording)" : name->second, ran, 0);
	} else {
		auto code = g_compiled.find(script);
		bool known = code != g_compiled.end();
		g_cost.Ran("code", known ? code->second.code : "(code compiled before the recording)", ran, known ? code->second.ticks : 0);
		if (known)
			code->second.ticks = 0;  // compiled once
	}
	return result;
}

int RunIn(void *vm, void *script, void *scope, bool wait) {
	return Timed(script, false, [&] { return Was(kRunIn, RunIn)(vm, script, scope, wait); });
}

int Run(void *vm, void *script, bool wait) {
	return Timed(script, false, [&] { return Was(kRun, Run)(vm, script, wait); });
}

void *Lookup(void *vm, const char *name, void *scope, bool own) {
	void *function = Was(kLookup, Lookup)(vm, name, scope, own);
	if (function && name)
		g_names[function] = OneLine(name, 200);
	return function;
}

int Execute(void *vm, void *function, void *values, int count, void *result, void *scope, bool wait) {
	return Timed(function, true, [&] { return Was(kExecute, Execute)(vm, function, values, count, result, scope, wait); });
}

bool Writable(void **table) {
	uintptr_t page = sysconf(_SC_PAGESIZE), from = (uintptr_t)table & ~(page - 1), to = (uintptr_t)(table + kPlaces);
	return !mprotect((void *)from, to - from, PROT_READ | PROT_WRITE | PROT_EXEC);  // code may be on the same page
}

const char *HookScripts() {
	void *server = Loaded("server_srv.so");
	void *global = server ? memutils->ResolveSymbol(server, "g_pScriptVM") : nullptr;
	if (!global)
		return "the game's library does not name its script VM";
	void ***vm = *static_cast<void ****>(global);
	if (!vm)
		return "the game has no script VM on this map";
	void **table = *vm;
	if (!Writable(table))
		return "the table of the script VM cannot be changed";
	std::copy(table, table + kPlaces, g_was);
	g_table = table;
	table[kCompile] = (void *)Compile;
	table[kRunIn] = (void *)RunIn;
	table[kRun] = (void *)Run;
	table[kLookup] = (void *)Lookup;
	table[kExecute] = (void *)Execute;
	return "";
}

void UnhookScripts() {
	if (g_table) {
		for (int place : {kCompile, kRunIn, kRun, kLookup, kExecute})
			g_table[place] = g_was[place];
		g_table = nullptr;
	}
}

ISourcePawnEngine2 *Engine() {
	void *lib = Loaded("sourcepawn.");
	auto factory = lib ? reinterpret_cast<GetSourcePawnFactoryFn>(dlsym(lib, "GetSourcePawnFactory")) : nullptr;
	ISourcePawnFactory *made = factory ? factory(0x0207) : nullptr;
	ISourcePawnEnvironment *environment = made ? made->CurrentEnvironment() : nullptr;
	return environment ? environment->APIv2() : nullptr;
}

void Off() {
	UnhookScripts();
	if (g_engine) {
		g_engine->DisableProfiling();
		g_engine->SetProfilingTool(nullptr);
		g_engine = nullptr;
	}
}

bool Start(const char *&error) {
	const char *seconds = getenv("PLUGIN_COST_SECONDS"), *out = getenv("PLUGIN_COST_OUT");
	g_engine = Engine();
	if (!seconds || !out || !g_engine) {
		error = g_engine ? "no PLUGIN_COST_SECONDS or PLUGIN_COST_OUT" : "SourcePawn is not found";
		g_engine = nullptr;
		return false;
	}
	g_cost.no_scripts = HookScripts();
	g_cost.Begin(atof(seconds), out);
	g_engine->SetProfilingTool(&g_cost);
	g_engine->EnableProfiling();
	return true;
}

std::string g_go;  // the file that starts it again

void OnFrame(bool) {
	const char *error = "";
	if (g_engine) {
		if (!g_cost.Frame()) {
			Off();
			g_cost.Write();
		}
	} else if (!unlink(g_go.c_str()) && !Start(error)) {
		fprintf(stderr, "titan_cost: %s\n", error);
	}
}

class Extension final : public SDKExtension {
	bool SDK_OnLoad(char *error, size_t length, bool) override {
		const char *why = "";
		if (!Start(why)) {
			snprintf(error, length, "%s", why);
			return false;
		}
		g_go = std::string(getenv("PLUGIN_COST_OUT")) + ".go";
		g_pSM->AddGameFrameHook(OnFrame);
		return true;
	}

	void SDK_OnUnload() override {
		Off();
		g_pSM->RemoveGameFrameHook(OnFrame);
	}
} g_extension;

}  // namespace

SMEXT_LINK(&g_extension);
