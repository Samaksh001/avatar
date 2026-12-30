// Puts Avatar on the computer, replaces an older one, and takes it away again. Business data is never deleted here.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using Microsoft.Win32;

static class Installer
{
    static string New { get { return Program.Dir + ".new"; } }
    static string Old { get { return Program.Dir + ".old"; } }

    /// Says how far it is: a number from 0 to 1 and a few words.
    public static void Install(Action<double, string> tell)
    {
        // An update that was cut off by a power failure: put the older copy back first.
        if (!Directory.Exists(Program.Dir) && Directory.Exists(Old)) Move(Old, Program.Dir);
        bool update = Program.Installed;
        var mine = Version.Parse(Build.Version);
        if (update && Program.InstalledVersion > mine) throw new Plain("A newer Avatar (" + Program.InstalledVersion + ") is already on this computer. Nothing was changed.");
        if (!update && Directory.Exists(Program.Dir) && Directory.EnumerateFileSystemEntries(Program.Dir).Any())
            throw new Plain("This folder is already used by something else, so nothing was changed:\n" + Program.Dir);
        Log.Write((update ? "Update from " + Program.InstalledVersion + " to " : "Install ") + Build.Version + " in " + Program.Dir);

        tell(0, "Copying Avatar to this computer");
        RemoveFolder(New);
        Unpack(p => tell(p * (update ? 0.8 : 0.95), "Copying Avatar to this computer"));
        var keep = Settings.Read(Path.Combine(New, "install.txt")).Set("data", Program.Data).Set("name", Program.Name).Set("shortcuts", Program.Shortcuts)
            .Set("print-only", Program.PrintOnly ? "yes" : "").Set("no-browser", Program.NoBrowser ? "yes" : "");
        if (Program.Port > 0) keep.Set("port", Program.Port.ToString());
        keep.Save();
        Directory.CreateDirectory(Program.Data);

        if (!update)
        {
            if (Directory.Exists(Program.Dir)) Directory.Delete(Program.Dir);
            Move(New, Program.Dir);
            Register();
            tell(1, "Avatar is on this computer");
            return;
        }

        string from = Program.InstalledVersion.ToString();
        tell(0.82, "Closing the older Avatar");
        Runner.Stop();
        Tools.EndOwnPrograms();
        string backup;
        try
        {
            tell(0.85, "Making a safe copy of your data");
            backup = Backup(from);
            tell(0.9, "Changing to the new version");
            Move(Program.Dir, Old);
        }
        catch
        {
            RemoveFolder(New);
            if (Program.Choices.Get("mode") != null) try { Runner.Start(); } catch (Plain) { }
            throw;
        }
        try
        {
            Move(New, Program.Dir);
            tell(0.93, "Checking that the new version works");
            if (Program.Choices.Get("mode") != null) Runner.Start();
        }
        catch (Exception e)
        {
            Log.Write("The new version did not work, going back: " + e.Message);
            tell(0.95, "The new version did not start. Going back to the older one");
            Runner.Stop();
            Tools.EndOwnPrograms();
            if (Directory.Exists(Old)) { RemoveFolder(Program.Dir); Move(Old, Program.Dir); }
            Restore(backup);
            RemoveFolder(New);
            Register();
            Runner.Start();
            Log.Write("Version " + from + " is running again");
            throw new RolledBack("The new version did not start on this computer, so the older one (" + from + ") was put back. Your data is as it was before.");
        }
        Register();
        RemoveFolder(Old);
        Log.Write("Update finished");
        tell(1, "Avatar is updated");
    }

    static void Unpack(Action<double> tell)
    {
        using (var stream = typeof(Program).Assembly.GetManifestResourceStream("payload.zip"))
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
        {
            long all = zip.Entries.Sum(e => e.Length), done = 0;
            NeedSpace(Program.Dir, all + 200000000);
            foreach (var e in zip.Entries)
            {
                string to = Path.GetFullPath(Path.Combine(New, e.FullName.Replace('/', '\\')));
                if (!to.StartsWith(New + "\\")) throw new InvalidDataException(e.FullName);
                Directory.CreateDirectory(Path.GetDirectoryName(to));
                using (var read = e.Open()) using (var write = File.Create(to, 1 << 16)) read.CopyTo(write, 1 << 16);
                done += e.Length;
                tell((double)done / all);
            }
        }
    }
    static void NeedSpace(string where, long bytes)
    {
        var drive = new DriveInfo(Path.GetPathRoot(where));
        if (drive.AvailableFreeSpace < bytes) throw new Plain("Drive " + drive.Name + " is too full. Avatar needs " + (bytes / 1000000 + 1) + " MB free. Nothing was changed.");
    }

    // ---- safe copy of the databases before an update ----
    static readonly string[] Kinds = { ".db", ".db-wal", ".db-shm", ".sqlite", ".sqlite3", ".sqlite-wal", ".sqlite-shm", ".json" };
    static IEnumerable<string> DataFiles(string root)
    {
        foreach (var part in new[] { "own", "sync", "demo" })
        {
            string folder = Path.Combine(root, part);
            if (!Directory.Exists(folder)) continue;
            foreach (var f in Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories))
                if (Kinds.Contains(Path.GetExtension(f).ToLowerInvariant()) && f.IndexOf("\\backups\\", folder.Length, StringComparison.OrdinalIgnoreCase) < 0) yield return f;
        }
    }
    static string BackupHome { get { return Path.Combine(Program.Data, "backups"); } }
    static string Backup(string version)
    {
        var files = DataFiles(Program.Data).ToList();
        NeedSpace(Program.Data, files.Sum(f => new FileInfo(f).Length) + 50000000);
        string to = Path.Combine(BackupHome, "before-update-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-from-" + version);
        foreach (var f in files)
        {
            string copy = to + f.Substring(Program.Data.Length);
            Directory.CreateDirectory(Path.GetDirectoryName(copy));
            File.Copy(f, copy);
        }
        Directory.CreateDirectory(to);
        Log.Write("Safe copy of " + files.Count + " files in " + to);
        foreach (var old in Directory.GetDirectories(BackupHome, "before-update-*").OrderByDescending(d => d).Skip(3)) RemoveFolder(old);
        return to;
    }
    static void Restore(string backup)
    {
        // Half-written changes of the new version must not be read into the older database.
        foreach (var f in DataFiles(Program.Data).Where(f => f.EndsWith("-wal") || f.EndsWith("-shm")).ToList()) File.Delete(f);
        foreach (var f in DataFiles(backup).ToList()) File.Copy(f, Program.Data + f.Substring(backup.Length), true);
    }

    // ---- shortcuts and Windows settings ----
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    static string AppKey { get { return @"Software\Microsoft\Windows\CurrentVersion\Uninstall\" + Program.Name; } }
    static string MenuFolder { get { return Path.Combine(Program.Shortcuts != "" ? Path.Combine(Program.Shortcuts, "Start menu") : Environment.GetFolderPath(Environment.SpecialFolder.Programs), Program.Name); } }
    static string DesktopFolder { get { return Program.Shortcuts != "" ? Path.Combine(Program.Shortcuts, "Desktop") : Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory); } }
    static Dictionary<string, string> Links
    {
        get
        {
            var l = new Dictionary<string, string> { { "Open Avatar", "open" }, { "Avatar Sync", "sync" }, { "Let phones connect", "phones" }, { "Change books", "books" }, { "Stop Avatar", "stop" }, { "Remove Avatar", "remove" } };
            if (!File.Exists(Program.SyncExe)) l.Remove("Avatar Sync");
            return l;
        }
    }
    static readonly string[] OnDesktop = { "Open Avatar", "Avatar Sync" };

    static void Register()
    {
        Directory.CreateDirectory(MenuFolder); Directory.CreateDirectory(DesktopFolder);
        foreach (var l in Links)
        {
            Shortcut.Write(Path.Combine(MenuFolder, l.Key + ".lnk"), Program.Exe, l.Value);
            if (OnDesktop.Contains(l.Key)) Shortcut.Write(Path.Combine(DesktopFolder, l.Key + ".lnk"), Program.Exe, l.Value);
        }
        string run = "\"" + Program.Exe + "\" run";
        Change(@"set HKCU\" + RunKey + " : " + Program.Name + " = " + run, () => { using (var k = Registry.CurrentUser.CreateSubKey(RunKey)) k.SetValue(Program.Name, run); });
        long size = new DirectoryInfo(Program.Dir).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) / 1024;
        var values = new Dictionary<string, object> {
            { "DisplayName", Program.Name }, { "DisplayVersion", Program.InstalledVersion.ToString() }, { "Publisher", "Avatar" }, { "DisplayIcon", Program.Exe }, { "InstallLocation", Program.Dir },
            { "UninstallString", "\"" + Program.Exe + "\" remove" }, { "EstimatedSize", (int)size }, { "NoModify", 1 }, { "NoRepair", 1 } };
        foreach (var v in values)
            Change(@"set HKCU\" + AppKey + " : " + v.Key + " = " + v.Value, () => { using (var k = Registry.CurrentUser.CreateSubKey(AppKey)) k.SetValue(v.Key, v.Value); });
    }
    /// Changes a Windows setting, or in a test only writes down what it would change.
    static void Change(string what, Action change)
    {
        if (Program.PrintOnly) Log.Add("would-change.log", what); else change();
    }

    /// Phones may come in only from the same office network, and only to Avatar. Windows asks for permission first.
    public static bool OpenFirewall()
    {
        if (Program.Choices.Get("firewall") == "yes") return true;
        if (!Netsh("add rule name=\"" + Program.Name + " phones\" dir=in action=allow protocol=TCP profile=any remoteip=localsubnet program=\"" + Program.Node + "\"")) return false;
        Program.Choices.Set("firewall", "yes").Save();
        return true;
    }
    static bool Netsh(string rule)
    {
        string args = "advfirewall firewall " + rule;
        if (Program.PrintOnly) { Log.Add("would-change.log", "as administrator: netsh " + args); return true; }
        try
        {
            using (var p = Process.Start(new ProcessStartInfo("netsh.exe", args) { UseShellExecute = true, Verb = "runas", WindowStyle = ProcessWindowStyle.Hidden })) { p.WaitForExit(); return p.ExitCode == 0; }
        }
        catch (Win32Exception) { return false; }   // the person pressed No
    }

    // ---- taking it away ----
    public static void Remove()
    {
        if (!Program.Installed) throw new Plain("Avatar is not in this folder:\n" + Program.Dir);
        Log.Write("Remove " + Program.Dir);
        Runner.Stop();
        Tools.EndOwnPrograms();
        if (Program.Choices.Get("firewall") == "yes" && Netsh("delete rule name=\"" + Program.Name + " phones\"")) Program.Choices.Set("firewall", "").Set("phones", "").Save();
        foreach (var l in new[] { "Open Avatar", "Avatar Sync", "Let phones connect", "Change books", "Stop Avatar", "Remove Avatar" })
            foreach (var folder in new[] { MenuFolder, DesktopFolder }) File.Delete(Path.Combine(folder, l + ".lnk"));
        if (Directory.Exists(MenuFolder) && !Directory.EnumerateFileSystemEntries(MenuFolder).Any()) Directory.Delete(MenuFolder);
        Change(@"delete HKCU\" + RunKey + " : " + Program.Name, () => { using (var k = Registry.CurrentUser.OpenSubKey(RunKey, true)) if (k != null) k.DeleteValue(Program.Name, false); });
        Change(@"delete HKCU\" + AppKey, () => Registry.CurrentUser.DeleteSubKeyTree(AppKey, false));
        RemoveFolder(Program.Dir);
        RemoveFolder(Old);
        Log.Write("Removed. The data stays in " + Program.Data);
    }

    static void Move(string from, string to) { Try(() => Directory.Move(from, to)); }
    static void RemoveFolder(string folder)
    {
        if (Directory.Exists(folder)) Try(() => { if (Directory.Exists(folder)) Directory.Delete(folder, true); });
    }
    /// Virus scanners and Explorer hold files for a moment, so wait a little before giving up.
    static void Try(Action act)
    {
        for (int i = 0; ; i++)
        {
            try { act(); return; }
            catch (Exception e)
            {
                if (!(e is IOException || e is UnauthorizedAccessException)) throw;
                if (i >= 30) { Log.Write(e.Message); throw new Plain("Windows is still using some of Avatar's files. Close other windows, or restart the computer, and try again."); }
                Thread.Sleep(500);
            }
        }
    }
}

class RolledBack : Plain { public RolledBack(string text) : base(text) { } }

static class Shortcut
{
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
    [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
    interface IShellLinkW
    {
        void GetPath(IntPtr a, int b, IntPtr c, int d); void GetIDList(out IntPtr a); void SetIDList(IntPtr a);
        void GetDescription(IntPtr a, int b); void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetWorkingDirectory(IntPtr a, int b); void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetArguments(IntPtr a, int b); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string a);
        void GetHotkey(out short a); void SetHotkey(short a); void GetShowCmd(out int a); void SetShowCmd(int a);
        void GetIconLocation(IntPtr a, int b, out int c); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string a, int b);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string a, int b); void Resolve(IntPtr a, int b);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string a);
    }
    public static void Write(string file, string program, string args)
    {
        var link = (IShellLinkW)new ShellLink();
        link.SetPath(program); link.SetArguments(args);
        link.SetIconLocation(args == "sync" ? Program.SyncExe : program, 0);
        link.SetWorkingDirectory(Path.GetTempPath());
        ((IPersistFile)link).Save(file, true);
        Marshal.ReleaseComObject(link);
    }
}
