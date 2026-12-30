// Keeps Avatar running in the background: one copy only, started again if it stops by accident.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Runner
{
    static string LockName { get { return "Local\\Avatar-" + Program.Id; } }
    static string StopName { get { return "Local\\Avatar-stop-" + Program.Id; } }
    public static Settings State { get { return Settings.Read(Path.Combine(Program.Data, "running.txt")); } }

    public static bool Active
    {
        get { Mutex m; if (!Mutex.TryOpenExisting(LockName, out m)) return false; m.Dispose(); return true; }
    }

    // ---- the part that stays in the background ----
    public static int Run()
    {
        string mode = Program.Choices.Get("mode");
        if (mode == null) return 0;
        bool first;
        using (new Mutex(true, LockName, out first))
        using (var stop = new EventWaitHandle(false, EventResetMode.ManualReset, StopName))
        {
            if (!first) return 0;
            stop.Reset();
            StartSync(mode);
            int falls = 0;
            while (true)
            {
                var began = DateTime.Now;
                int code = RunOnce(mode, stop);
                if (code == Stopped) { State.Set("state", "stopped").Save(); return 0; }
                if (code == 3) { State.Set("state", "password").Save(); return 0; }
                Log.Write("Avatar stopped by itself, code " + code);
                falls = DateTime.Now - began > TimeSpan.FromMinutes(10) ? 1 : falls + 1;
                if (falls >= 4) { State.Set("state", "failed").Save(); return 1; }
                if (stop.WaitOne(TimeSpan.FromSeconds(falls * 2))) { State.Set("state", "stopped").Save(); return 0; }
            }
        }
    }
    const int Stopped = -100;

    static int RunOnce(string mode, EventWaitHandle stop)
    {
        string note;
        int port = ChoosePort(mode, out note);
        string unused;
        int loyalty = ChoosePort("loyalty-" + mode, out unused);
        State.Set("state", "starting").Set("mode", mode).Set("port", port.ToString()).Set("note", note).Save();
        string log = "avatar-" + mode + ".log", logFile = Path.Combine(Log.Folder, log);
        Directory.CreateDirectory(Log.Folder);
        if (File.Exists(logFile) && new FileInfo(logFile).Length > 5000000) { File.Copy(logFile, logFile + ".old", true); File.Delete(logFile); }

        using (var job = new Job())
        using (var p = new Process())
        {
            p.StartInfo = Tools.NodeStart("serve.mjs", mode, Program.Data, port.ToString(), Program.Choices.Get("phones") == "yes" ? "yes" : "no");
            p.StartInfo.EnvironmentVariables["AVATAR_LOYALTY_PORT"] = loyalty.ToString();
            if (mode == "own" && Program.HasSync) p.StartInfo.EnvironmentVariables["AVATAR_SYNC_BRIDGE_URL"] = "http://127.0.0.1:" + SyncPort();
            p.OutputDataReceived += (s, e) => { if (e.Data != null) Log.Add(log, e.Data); };
            p.ErrorDataReceived += (s, e) => { if (e.Data != null) Log.Add(log, e.Data); };
            p.Start();
            job.Add(p);          // whatever Avatar starts ends together with it
            p.BeginOutputReadLine(); p.BeginErrorReadLine();
            bool ready = false;
            while (!p.HasExited)
            {
                if (!ready && Answers(port)) { ready = true; State.Set("state", "running").Save(); }
                if (!stop.WaitOne(ready ? 2000 : 300)) continue;
                try { p.StandardInput.WriteLine("stop"); p.StandardInput.Flush(); } catch (IOException) { }
                if (!p.WaitForExit(10000)) p.Kill();
                p.WaitForExit(5000);
                return Stopped;
            }
            p.WaitForExit();
            return p.ExitCode;
        }
    }

    /// The port used last time, or the next free one. Ports 5175 to 5177 are left for Avatar Sync.
    static int ChoosePort(string mode, out string note)
    {
        int normal, next;
        switch (mode)
        {
            case "own": normal = 5174; next = 5180; break;
            case "demo": normal = 5290; next = 5292; break;
            case "sync": normal = 5175; next = 5176; break;
            case "loyalty-own": normal = 5400; next = 5401; break;
            default: normal = 5291; next = 5301; break;
        }
        if (Program.Port > 0) { normal = Program.Port + (mode.EndsWith("demo") ? 10 : 0) + (mode.StartsWith("loyalty") ? 5 : mode == "sync" ? 7 : 0); next = normal + 1; }
        var choices = Program.Choices;
        int last;
        if (!int.TryParse(choices.Get("port-" + mode) ?? "", out last)) last = normal;
        note = null;
        for (int i = 0; i < 10 && Taken(last); i++) Thread.Sleep(500);   // Avatar's own last copy may still be closing
        if (!Taken(last)) { Remember(mode, last); return last; }
        for (int port = next; port < next + 9; port++)
            if (port != last && !Taken(port))
            {
                note = "Another program uses " + last + ", so Avatar now opens at http://localhost:" + port;
                Log.Write(note);
                Remember(mode, port);
                return port;
            }
        return last;
    }
    static void Remember(string mode, int port)
    {
        var c = Program.Choices;
        if (c.Get("port-" + mode) != port.ToString()) c.Set("port-" + mode, port.ToString()).Save();
    }
    public static bool Taken(int port)
    {
        return IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(l => l.Port == port);
    }
    static bool Answers(int port) { return Get(port, "/api/books-status").StartsWith("{") && Get(port, "/").IndexOf("<html", StringComparison.OrdinalIgnoreCase) >= 0; }
    static string Get(int port, string page)
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + page);
            r.Proxy = null; r.Timeout = 5000; r.ReadWriteTimeout = 5000;
            using (var a = r.GetResponse()) using (var s = new StreamReader(a.GetResponseStream())) return s.ReadToEnd();
        }
        catch (WebException) { return ""; }
        catch (IOException) { return ""; }
    }

    // ---- what the windows and shortcuts ask for ----
    public static string Address { get { return "http://localhost:" + State.Get("port"); } }

    /// Starts Avatar if it is not running and waits until it answers.
    public static void Start(int seconds = 240)
    {
        if (!Active)
        {
            State.Set("state", "starting").Save();
            Process.Start(new ProcessStartInfo(Program.Exe, "run") { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() }).Dispose();
        }
        var began = DateTime.Now;
        while (DateTime.Now < began.AddSeconds(seconds))
        {
            if (!Active && DateTime.Now > began.AddSeconds(20)) break;
            string state = State.Get("state");
            if (state == "running" && Active) return;
            if (state == "failed" || state == "password") break;
            Thread.Sleep(300);
        }
        if (State.Get("state") == "password") throw new Plain("Choose your password first: open Avatar from the Start menu.");
        throw new Plain("Avatar could not start. What went wrong is written in this folder:\n" + Log.Folder);
    }
    public static void Stop()
    {
        EventWaitHandle stop;
        if (EventWaitHandle.TryOpenExisting(StopName, out stop)) using (stop) stop.Set();
        for (int i = 0; i < 60 && Active; i++) Thread.Sleep(300);
        if (Active) Tools.EndOwnPrograms();
    }

    /// Where Avatar and Avatar Sync talk to each other. While Sync runs, its port is taken by itself.
    static int SyncPort()
    {
        int port; string unused;
        bool runs = Process.GetProcessesByName("Avatar Sync").Any(p => Tools.IsOwn(p));
        return runs && int.TryParse(Program.Choices.Get("port-sync") ?? "", out port) ? port : ChoosePort("sync", out unused);
    }

    /// Avatar Sync copies the books out of Tally. It runs only with the company's own books.
    public static void StartSync(string mode, bool window = false)
    {
        if (mode != "own" || !Program.HasSync) return;
        if (!window && Program.Choices.Get("sync-opened") != "yes") return;   // the owner opens it the first time and picks the company
        var start = new ProcessStartInfo(Program.SyncExe, (window ? "" : "--background ") + "--user-data-dir=\"" + Path.Combine(Program.Data, "sync", "window") + "\"") { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() };
        start.EnvironmentVariables["AVATAR_SYNC_DATA_ROOT"] = Path.Combine(Program.Data, "sync");
        start.EnvironmentVariables["AVATAR_SYNC_BRIDGE_PORT"] = SyncPort().ToString();
        start.EnvironmentVariables["AVATAR_SYNC_MANAGED"] = "1";   // Avatar starts it with Windows, it need not do so itself
        try { Process.Start(start).Dispose(); } catch (Exception e) { Log.Write("Avatar Sync did not start: " + e.Message); if (window) throw; }
        if (window) Program.Choices.Set("sync-opened", "yes").Save();
    }
}

/// Windows closes every program in a job when the job's owner goes, even after a crash.
class Job : IDisposable
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits info, int size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [StructLayout(LayoutKind.Sequential)]
    struct Limits
    {
        public long ProcessTime, JobTime; public uint Flags; public UIntPtr MinSet, MaxSet; public uint Active; public UIntPtr Affinity; public uint Priority, Scheduling;
        public ulong Io1, Io2, Io3, Io4, Io5, Io6; public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
    }
    readonly IntPtr handle = CreateJobObject(IntPtr.Zero, null);
    public Job()
    {
        var l = new Limits { Flags = 0x2000 };   // end everything when the job closes
        if (!SetInformationJobObject(handle, 9, ref l, Marshal.SizeOf(l))) Log.Write("Job not set");
    }
    public void Add(Process p) { AssignProcessToJobObject(handle, p.Handle); }
    public void Dispose() { CloseHandle(handle); }
}

static class Tools
{
    static string Quote(string s) { return "\"" + s.Replace("\"", "\\\"") + "\""; }
    public static ProcessStartInfo NodeStart(string script, params string[] args)
    {
        string file = Path.Combine(Program.Dir, "app", "run", script);
        return new ProcessStartInfo(Program.Node, string.Join(" ", new[] { file }.Concat(args).Select(Quote)))
        {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath(),
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8,
        };
    }
    /// Runs one of the small scripts and gives back the last line it printed.
    public static string Node(string script, string input, params string[] args)
    {
        using (var p = Process.Start(NodeStart(script, args)))
        {
            var errors = p.StandardError.ReadToEndAsync();
            if (input != null) { var b = Encoding.UTF8.GetBytes(input); try { p.StandardInput.BaseStream.Write(b, 0, b.Length); } catch (IOException) { } }
            try { p.StandardInput.Close(); } catch (IOException) { }
            string text = p.StandardOutput.ReadToEnd();
            p.WaitForExit();
            if (p.ExitCode != 0) { Log.Write(script + ": " + errors.Result); throw new Plain("Avatar could not be made ready. What went wrong is written in this folder:\n" + Log.Folder); }
            return text.Trim().Split('\n').Last().Trim();
        }
    }
    public static bool IsOwn(Process p)
    {
        // Process.MainModule would do, but it fails for a program that is just starting.
        IntPtr h = OpenProcess(0x1000, false, p.Id);
        if (h == IntPtr.Zero) return false;
        try
        {
            var name = new StringBuilder(2000); int size = name.Capacity;
            return QueryFullProcessImageName(h, 0, name, ref size) && name.ToString().StartsWith(Program.Dir + "\\", StringComparison.OrdinalIgnoreCase);
        }
        finally { CloseHandle(h); }
    }
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref int size);
    /// Ends programs that run from Avatar's own folder, and no others.
    public static void EndOwnPrograms()
    {
        int me = Process.GetCurrentProcess().Id;
        bool found = true;
        for (int round = 0; found && round < 5; round++)   // again, for programs that were started in the meantime
        {
            found = false;
            foreach (var p in Process.GetProcesses())
            {
                try { if (p.Id != me && IsOwn(p)) { found = true; p.Kill(); p.WaitForExit(5000); } }
                catch (System.ComponentModel.Win32Exception) { }
                catch (InvalidOperationException) { }
                finally { p.Dispose(); }
            }
        }
    }
}
