// One small Windows program with two jobs:
//   Avatar-Setup.exe  carries all of Avatar inside it and puts it on the computer.
//   Avatar.exe        the same program without the load; the shortcuts use it to open, stop, change and remove Avatar.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;

static class Program
{
    // Where things are. A normal install uses the defaults; the options let a test run beside a real one.
    public static string Dir, Data, Name = "Avatar", Shortcuts = "", Auto = "", Shots = "";
    public static int Port;                       // 0 = the normal ports
    public static bool PrintOnly, NoBrowser;      // PrintOnly: Windows settings are written to a list, not changed
    public static bool IsSetup;

    [STAThread]
    static int Main(string[] args)
    {
        IsSetup = typeof(Program).Assembly.GetManifestResourceNames().Contains("payload.zip");
        string here = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        // A program that stays in its own folder would stop that folder from being replaced.
        Environment.CurrentDirectory = Path.GetTempPath();

        var a = args.ToList();
        string command = a.Count > 0 && !a[0].StartsWith("--") ? a[0] : (IsSetup ? "install" : "open");
        Dir = Option(a, "dir") ?? (IsSetup ? Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "Programs", "Avatar") : here);
        Dir = Path.GetFullPath(Dir).TrimEnd('\\');
        var kept = Settings.Read(Path.Combine(Dir, "install.txt"));
        Data = Path.GetFullPath(Option(a, "data") ?? kept.Get("data") ?? Path.Combine(Folder(Environment.SpecialFolder.UserProfile), "Avatar Data")).TrimEnd('\\');
        Name = Option(a, "name") ?? kept.Get("name") ?? Name;
        Shortcuts = Option(a, "shortcuts") ?? kept.Get("shortcuts") ?? "";
        int.TryParse(Option(a, "port") ?? kept.Get("port") ?? "0", out Port);
        PrintOnly = a.Contains("--print-only") || kept.Get("print-only") == "yes";
        NoBrowser = a.Contains("--no-browser") || kept.Get("no-browser") == "yes";
        Auto = Option(a, "auto") ?? "";
        Shots = Option(a, "shots") ?? "";

        try
        {
            if (command == "run") return Runner.Run();
            return Screens.Start(command);
        }
        catch (Exception e)
        {
            Log.Write("Stopped: " + e);
            if (command == "run") return 1;
            return Screens.Failed(e);
        }
    }

    static string Folder(Environment.SpecialFolder f) { return Environment.GetFolderPath(f); }
    static string Option(List<string> a, string name)
    {
        int i = a.IndexOf("--" + name);
        return i >= 0 && i + 1 < a.Count ? a[i + 1] : null;
    }
    public static string Exe { get { return Path.Combine(Dir, "Avatar.exe"); } }
    public static string Node { get { return Path.Combine(Dir, "runtime", "node.exe"); } }
    public static string SyncExe { get { return Path.Combine(Dir, "sync", "Avatar Sync.exe"); } }
    public static bool HasSync { get { return File.Exists(SyncExe); } }
    public static bool Installed { get { return File.Exists(Path.Combine(Dir, "version.txt")); } }
    public static Version InstalledVersion { get { return Version.Parse(File.ReadAllText(Path.Combine(Dir, "version.txt")).Trim()); } }
    /// The same for every program that uses this data folder, so only one copy of Avatar runs on it.
    public static string Id
    {
        get { using (var md5 = MD5.Create()) return BitConverter.ToString(md5.ComputeHash(Encoding.UTF8.GetBytes(Data.ToLowerInvariant()))).Replace("-", ""); }
    }
    public static Settings Choices { get { return Settings.Read(Path.Combine(Data, "choices.txt")); } }
}

/// A plain list of name=value lines.
class Settings
{
    readonly string file;
    readonly Dictionary<string, string> values = new Dictionary<string, string>();
    Settings(string f) { file = f; }
    public static Settings Read(string file)
    {
        var s = new Settings(file);
        for (int i = 0; ; i++)
        {
            try
            {
                if (File.Exists(file)) foreach (var line in File.ReadAllLines(file))
                { int at = line.IndexOf('='); if (at > 0) s.values[line.Substring(0, at)] = line.Substring(at + 1); }
                return s;
            }
            catch (IOException) { if (i > 20) throw; System.Threading.Thread.Sleep(50); }
        }
    }
    public string Get(string key) { string v; return values.TryGetValue(key, out v) && v != "" ? v : null; }
    public Settings Set(string key, string value) { values[key] = value ?? ""; return this; }
    public void Save()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        for (int i = 0; ; i++)
        {
            try
            {
                // Written beside and swapped in, so a power cut never leaves half a file.
                File.WriteAllLines(file + ".new", values.Select(v => v.Key + "=" + v.Value));
                if (File.Exists(file)) File.Replace(file + ".new", file, null); else File.Move(file + ".new", file);
                return;
            }
            catch (IOException) { if (i > 20) throw; System.Threading.Thread.Sleep(50); }
        }
    }
}

static class Log
{
    public static string Folder { get { return Path.Combine(Program.Data, "logs"); } }
    public static void Write(string text) { Add("setup.log", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + text); }
    public static void Add(string file, string text)
    {
        try { Directory.CreateDirectory(Folder); File.AppendAllText(Path.Combine(Folder, file), text + "\r\n"); } catch { }
    }
}

/// A message meant for the person at the computer.
class Plain : Exception { public Plain(string text) : base(text) { } }
