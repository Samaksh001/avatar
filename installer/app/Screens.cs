// The windows the person sees. Each page is a heading, a few words and one or two buttons.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

static class Screens
{
    static Window window;
    static StackPanel body, buttons;
    static TextBlock heading;
    static int result, shot;
    static bool busy;
    static Button main;               // what Enter does, and what an automatic test presses
    static bool Testing { get { return Program.Auto != ""; } }

    public static int Start(string command)
    {
        Open();
        window.Dispatcher.BeginInvoke(new Action(() => Guard(() => First(command))), DispatcherPriority.Loaded);
        new Application { ShutdownMode = ShutdownMode.OnMainWindowClose }.Run(window);
        return result;
    }
    public static int Failed(Exception e)
    {
        if (window == null) Open();
        MessageBox.Show(Words(e), "Avatar", MessageBoxButton.OK, MessageBoxImage.Warning);
        return 1;
    }

    static void First(string command)
    {
        switch (command)
        {
            case "install": Welcome(); break;
            case "books": Choose(); break;
            case "phones": Phones(); break;
            case "sync": Work("Opening Avatar Sync", () => Runner.StartSync("own", true), End); break;
            case "stop": Work("Stopping Avatar", () => { Runner.Stop(); Tools.EndOwnPrograms(); }, () => Done("Avatar is stopped", "It starts again when you open Avatar, or the next time you sign in to Windows.")); break;
            case "remove": RemoveAsk(); break;
            case "remove-now": Work("Removing Avatar", Installer.Remove, Removed); break;
            default: OpenAvatar(); break;
        }
    }

    // ---- setup ----
    static void Welcome()
    {
        bool update = Program.Installed;
        Page(update ? "Update Avatar" : "Install Avatar");
        if (update) Text("Avatar " + Program.InstalledVersion + " is on this computer. This changes it to version " + Build.Version + ".\n\nYour data stays. A safe copy of it is made first, and if the new version does not start, the older one is put back.");
        else Text("Orders, dues, stock, dispatch and service for a business that keeps its books in Tally.\n\nAvatar goes into your own Windows account, so no administrator password is needed.");
        Small("Your business data is kept in this folder:\n" + Program.Data);
        Primary(update ? "Update" : "Install", () =>
        {
            Page(update ? "Updating Avatar" : "Installing Avatar");
            var bar = new ProgressBar { Height = 8, Maximum = 1, Margin = new Thickness(0, 14, 0, 12), Style = (Style)window.Resources["bar"] };
            body.Children.Add(bar);
            var line = Small("Copying Avatar to this computer");
            Snap();
            Do(() => Installer.Install((p, words) => window.Dispatcher.Invoke(() => { bar.Value = p; line.Text = words; })), () =>
            {
                string mode = Program.Choices.Get("mode");
                if (mode == null) Choose();
                else if (update) Started();
                else if (mode == "own") OwnBooks();      // Avatar was removed earlier and its data was kept
                else Switch(mode, null);
            });
        });
        Second("Cancel", End);
        Ready();
    }

    static void Choose()
    {
        string mode = Program.Choices.Get("mode");
        Page("Which books do you want to open?");
        var row = new UniformGrid { Columns = 2, Margin = new Thickness(-6, 10, -6, 14) };
        var demo = Card("Try with made-up books", "Look around with an invented company, its shops, bills and orders. Nothing you do there is real.", mode == "demo", () => Switch("demo", null));
        var own = Card("Use my own Tally books", "Start empty. Avatar Sync then copies your books out of Tally on this computer.", mode == "own", OwnBooks);
        row.Children.Add(demo); row.Children.Add(own);
        body.Children.Add(row);
        Small("You can change this later: Start menu, Avatar, Change books. The two never mix.");
        if (mode != null) Second("Cancel", End);
        main = Program.Auto == "own" ? own : demo;
        Ready();
    }
    static void OwnBooks()
    {
        Page("Getting your own copy ready");
        Waiting();
        string answer = null;
        Do(() => answer = Tools.Node("first-login.mjs", null, "check", Program.Data), () => { if (answer == "needed") Password(); else Switch("own", null); });
    }
    static void Password()
    {
        Page("Choose your password");
        Text("You sign in to Avatar as admin, with this password. Write it down: nobody else knows it, and it cannot be looked up.");
        var one = Field("Password"); var two = Field("The same password again");
        var wrong = Small(""); wrong.Foreground = Brush("#b3261e"); wrong.MinHeight = 20;
        AutomationProperties.SetLiveSetting(wrong, AutomationLiveSetting.Assertive);
        Primary("Start Avatar", () =>
        {
            string chosen = one.Password;
            if (chosen != two.Password) { wrong.Text = "The two passwords are not the same."; two.Focus(); return; }
            if (chosen.Length < 8) { wrong.Text = "Use at least 8 letters or numbers."; one.Focus(); return; }
            string answer = null;
            Do(() => answer = Tools.Node("first-login.mjs", chosen, "set", Program.Data),
                () => { if (answer == "done") Switch("own", chosen); else { wrong.Text = answer; one.Focus(); } });
        });
        Second("Back", Choose);
        one.Focus();
        if (Testing) { one.Password = "admin123"; two.Password = "admin123"; Press(main); Later(() => { Snap(); one.Password = two.Password = Environment.GetEnvironmentVariable("AVATAR_SETUP_PASSWORD") ?? ""; Press(main); }); return; }
        Ready();
    }
    static void Switch(string mode, string password)
    {
        Page("Starting Avatar");
        Waiting(mode == "demo" ? "The first time, the made-up books are written. This takes about a minute." : "This takes a moment.");
        Snap();
        Do(() =>
        {
            Runner.Stop();
            Tools.EndOwnPrograms();   // Avatar Sync too: it belongs to the own books only
            Program.Choices.Set("mode", mode).Save();
            Runner.Start();
            if (mode == "own" && Program.HasSync && Program.Choices.Get("sync-opened") != "yes") Runner.StartSync("own", true);
        }, () => { Browse(); Started(); });
    }
    static void Started()
    {
        bool demo = Runner.State.Get("mode") == "demo";
        Page("Avatar is running");
        Text(demo ? "It has opened in your browser with the made-up books. Sign in as admin with the password admin123."
            : "It has opened in your browser. Sign in as admin with the password you chose.");
        string books = Path.Combine(Program.Data, "sync", "companies");
        if (!demo && !(Directory.Exists(books) && Directory.EnumerateFileSystemEntries(books).Any())) Text(Program.HasSync
            ? "Next: open Tally and your company in it. Then, in the Avatar Sync window, press the button to copy your books."
            : "This package has no Avatar Sync, so your Tally books cannot be copied yet.");
        Small("Address on this computer: " + Runner.Address + "\nAvatar starts by itself when you sign in to Windows." + Note());
        Primary("Close", End);
        Second("Open Avatar", () => Browse());
        Ready();
    }
    static string Note() { string n = Runner.State.Get("note"); return n == null ? "" : "\n" + n + "."; }

    // ---- every day ----
    static void OpenAvatar()
    {
        if (Program.Choices.Get("mode") == null) { Choose(); return; }
        if (Runner.Active && Runner.State.Get("state") == "running") { Browse(); End(); return; }
        Work("Starting Avatar", () => Runner.Start(), () => { Browse(); if (Runner.State.Get("note") != null) Started(); else End(); });
    }
    static void Browse()
    {
        if (Program.NoBrowser) Log.Add("would-change.log", "open " + Runner.Address); else Process.Start(Runner.Address);
    }

    static void Phones()
    {
        if (Program.Choices.Get("mode") == null) { Choose(); return; }
        bool on = Program.Choices.Get("phones") == "yes";
        string ip = OfficeAddress();
        Page(on ? "Phones can connect" : "Let phones connect");
        if (ip == null) { Text("This computer is not on a network. Connect it to the office Wi-Fi or cable, then open this window again."); Primary("Close", End); Ready(); return; }
        if (!on)
        {
            Text("Phones on the same office Wi-Fi can then open Avatar. Everybody still needs their own user name and password.\n\nWindows will ask for permission once. Press Yes.");
            Small("Use this only on a network you trust, never on public Wi-Fi. It is off until you turn it on here.");
            Primary("Let phones connect", () => Work("Opening Avatar for phones", () =>
            {
                if (!Installer.OpenFirewall()) throw new Plain("Windows did not get permission, so phones cannot connect. Nothing was changed.");
                Program.Choices.Set("phones", "yes").Save();
                Runner.Stop(); Runner.Start();
            }, Phones));
            Second("Cancel", End);
            Ready();
            return;
        }
        string address = null, picture = Path.Combine(Path.GetTempPath(), "avatar-qr-" + Program.Id + ".png");
        Waiting();
        Do(() => { Runner.Start(); address = "http://" + ip + ":" + Runner.State.Get("port") + "/m"; Tools.Node("qr.mjs", null, address, picture); }, () =>
        {
            Page("Phones can connect");
            var row = new DockPanel { Margin = new Thickness(0, 8, 0, 8) };
            var image = new Image { Source = Picture(File.ReadAllBytes(picture)), Width = 200, Height = 200, Margin = new Thickness(0, 0, 26, 0) };
            AutomationProperties.SetName(image, "Code for the phone camera");
            File.Delete(picture);
            DockPanel.SetDock(image, Dock.Left); row.Children.Add(image);
            var side = new StackPanel { VerticalAlignment = VerticalAlignment.Center }; row.Children.Add(side);
            var outer = body; body.Children.Add(row); body = side;
            Text("1. Connect the phone to the office Wi-Fi.\n2. Point its camera at this code.\n3. Sign in.");
            Text("Or type this address in the phone's browser:");
            var box = new TextBox { Text = address, IsReadOnly = true, BorderThickness = new Thickness(0), FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = Brush("#1f2330"), Background = Brushes.Transparent, Padding = new Thickness(0), TextWrapping = TextWrapping.Wrap };
            AutomationProperties.SetName(box, "Address for phones"); side.Children.Add(box);
            body = outer;
            Small("If the phone stops finding Avatar, open this window again: the address may have changed." + (Runner.State.Get("mode") == "demo" ? "\nThe passwords of the made-up books are known to everybody." : ""));
            Primary("Close", End);
            Second("Stop phones", () => Work("Closing Avatar for phones", () => { Program.Choices.Set("phones", "").Save(); Runner.Stop(); Runner.Start(); }, () => Done("Phones can no longer connect", "Avatar opens only on this computer now.")));
            Ready();
        });
    }
    /// The address other machines in the office use for this computer.
    static string OfficeAddress()
    {
        return NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel)
            .Where(n => n.GetIPProperties().GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && g.Address.ToString() != "0.0.0.0"))
            .OrderBy(n => n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211 ? 0 : n.NetworkInterfaceType == NetworkInterfaceType.Ethernet ? 1 : 2)
            .SelectMany(n => n.GetIPProperties().UnicastAddresses).Select(u => u.Address)
            .Where(a => a.AddressFamily == AddressFamily.InterNetwork).Select(a => a.ToString()).FirstOrDefault(a => !a.StartsWith("169.254."));
    }

    static void RemoveAsk()
    {
        Page("Remove Avatar?");
        Text("The program and its shortcuts are removed from this computer.\n\nYour business data is not deleted. It stays here:");
        Text(Program.Data);
        Primary("Remove", () =>
        {
            // A program cannot delete its own folder, so a copy in the temporary folder does it.
            string copy = Path.Combine(Path.GetTempPath(), "avatar-remove-" + Guid.NewGuid().ToString("N") + ".exe");
            File.Copy(Program.Exe, copy);
            string more = " remove-now --dir \"" + Program.Dir + "\"" + (Testing ? " --auto " + Program.Auto : "") + (Program.Shots != "" ? " --shots \"" + Program.Shots + "\"" : "");
            Process.Start(new ProcessStartInfo(copy, more.Trim()) { UseShellExecute = false }).Dispose();
            End();
        });
        Second("Keep Avatar", End);
        Ready();
    }
    static void Removed()
    {
        string me = Process.GetCurrentProcess().MainModule.FileName;
        if (Path.GetFileName(me).StartsWith("avatar-remove-"))   // the temporary copy deletes itself a moment after it closes
            window.Closed += (s, e) => Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 4 127.0.0.1 >nul & del \"" + me + "\"") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath() }).Dispose();
        Done("Avatar is removed", "Your business data is still in this folder:\n" + Program.Data + "\n\nInstall Avatar again to go on with it, or delete the folder yourself if you no longer need it.");
    }

    // ---- small helpers ----
    static void Done(string title, string text) { Page(title); Text(text); Primary("Close", End); Ready(); }
    static void Work(string title, Action work, Action then) { Page(title); Waiting(); Snap(); Do(work, then); }
    static void Do(Action work, Action then)
    {
        busy = true; buttons.IsEnabled = false;
        Task.Run(work).ContinueWith(t => window.Dispatcher.Invoke(() =>
        {
            busy = false; buttons.IsEnabled = true;
            if (t.Exception != null) Problem(t.Exception.InnerException); else Guard(then);
        }));
    }
    static void Guard(Action a) { try { a(); } catch (Exception e) { Problem(e); } }
    static string Words(Exception e) { return e is Plain ? e.Message : "Something went wrong. The details are written in this folder:\n" + Log.Folder; }
    static void Problem(Exception e)
    {
        Log.Write("Problem: " + (e is Plain ? e.Message : e.ToString()));
        result = e is RolledBack ? 2 : 1;
        Page(e is RolledBack ? "The older version is back" : "This did not work");
        Text(Words(e));
        Primary("Close", End);
        Ready();
    }
    static void End() { if (!busy) window.Close(); }

    static void Page(string title) { heading.Text = title; body.Children.Clear(); buttons.Children.Clear(); main = null; }
    static TextBlock Text(string text) { return Put(text, 15, "#393f4f", 12); }
    static TextBlock Small(string text) { return Put(text, 13, "#66708b", 8); }
    static TextBlock Put(string text, double size, string colour, double below)
    {
        var t = new TextBlock { Text = text, FontSize = size, Foreground = Brush(colour), TextWrapping = TextWrapping.Wrap, LineHeight = size * 1.45, Margin = new Thickness(0, 0, 0, below) };
        body.Children.Add(t);
        return t;
    }
    static void Waiting(string text = "This takes a moment.")
    {
        body.Children.Add(new ProgressBar { Height = 8, IsIndeterminate = !Testing, Margin = new Thickness(0, 14, 0, 12), Style = (Style)window.Resources["bar"] });
        Small(text);
    }
    static PasswordBox Field(string label)
    {
        var box = new PasswordBox { FontSize = 15, Padding = new Thickness(8, 7, 8, 7), Margin = new Thickness(0, 4, 0, 10), BorderBrush = Brush("#8590a8"), MaxLength = 100, Width = 300, HorizontalAlignment = HorizontalAlignment.Left };
        body.Children.Add(new Label { Content = label, Target = box, FontSize = 13, Padding = new Thickness(0), Foreground = Brush("#393f4f") });
        body.Children.Add(box);
        return box;
    }
    static Button Make(string text, string style, Action act)
    {
        var b = new Button { Content = text, Style = (Style)window.Resources[style] };
        b.Click += (s, e) => Guard(act);
        return b;
    }
    static void Primary(string text, Action act) { main = Make(text, "main", act); main.IsDefault = true; buttons.Children.Add(main); }
    static void Second(string text, Action act) { buttons.Children.Insert(0, Make(text, "second", act)); }
    static Button Card(string title, string text, bool now, Action act)
    {
        var b = Make("", "card", act);
        var p = new StackPanel();
        p.Children.Add(new TextBlock { Text = title, FontSize = 16, FontWeight = FontWeights.SemiBold, Foreground = Brush("#1f2330"), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 0, 0, 6) });
        p.Children.Add(new TextBlock { Text = text, FontSize = 13.5, LineHeight = 20, Foreground = Brush("#515a72"), TextWrapping = TextWrapping.Wrap });
        if (now) p.Children.Add(new TextBlock { Text = "Open now", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = Brush("#7a4788"), Margin = new Thickness(0, 8, 0, 0) });
        b.Content = p;
        AutomationProperties.SetName(b, title + ". " + text);
        return b;
    }
    static Brush Brush(string c) { return (Brush)new BrushConverter().ConvertFromString(c); }
    static BitmapImage Picture(byte[] bytes)
    {
        var b = new BitmapImage();
        b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.StreamSource = new MemoryStream(bytes); b.EndInit();
        return b;
    }

    static void Open()
    {
        byte[] icon;
        using (var s = typeof(Program).Assembly.GetManifestResourceStream("icon.png")) using (var m = new MemoryStream()) { s.CopyTo(m); icon = m.ToArray(); }
        window = (Window)XamlReader.Parse(Look);
        window.Icon = Picture(icon);
        ((Image)window.FindName("logo")).Source = Picture(icon);
        heading = (TextBlock)window.FindName("heading"); body = (StackPanel)window.FindName("body"); buttons = (StackPanel)window.FindName("buttons");
        window.Title = Program.IsSetup ? "Avatar Setup" : "Avatar";
        window.Closing += (s, e) => { if (busy) e.Cancel = true; };
        if (Testing) { window.WindowStartupLocation = WindowStartupLocation.Manual; window.Left = -4000; window.Top = 100; window.ShowActivated = false; window.ShowInTaskbar = false; }
    }
    const string Look = @"<Window xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
  Width='640' Height='470' ResizeMode='CanMinimize' WindowStartupLocation='CenterScreen' Background='White' FontFamily='Segoe UI' UseLayoutRounding='True' TextOptions.TextFormattingMode='Display'>
  <Window.Resources>
    <Style x:Key='bar' TargetType='ProgressBar'><Setter Property='Foreground' Value='#7a4788'/><Setter Property='Background' Value='#eceef2'/><Setter Property='BorderThickness' Value='0'/></Style>
    <Style x:Key='focus'><Setter Property='Control.Template'><Setter.Value><ControlTemplate><Rectangle Margin='-3' RadiusX='8' RadiusY='8' Stroke='#1f2330' StrokeThickness='2'/></ControlTemplate></Setter.Value></Setter></Style>
    <Style x:Key='base' TargetType='Button'>
      <Setter Property='FontSize' Value='15'/><Setter Property='MinHeight' Value='38'/><Setter Property='Padding' Value='20,7'/><Setter Property='Margin' Value='10,0,0,0'/>
      <Setter Property='FocusVisualStyle' Value='{StaticResource focus}'/><Setter Property='Cursor' Value='Hand'/><Setter Property='BorderThickness' Value='1'/>
      <Setter Property='Template'><Setter.Value><ControlTemplate TargetType='Button'>
        <Border Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' CornerRadius='6' Padding='{TemplateBinding Padding}'>
          <ContentPresenter HorizontalAlignment='{TemplateBinding HorizontalContentAlignment}' VerticalAlignment='{TemplateBinding VerticalContentAlignment}'/></Border>
        </ControlTemplate></Setter.Value></Setter>
      <Style.Triggers><Trigger Property='IsEnabled' Value='False'><Setter Property='Opacity' Value='0.45'/></Trigger></Style.Triggers>
    </Style>
    <Style x:Key='main' TargetType='Button' BasedOn='{StaticResource base}'><Setter Property='Background' Value='#7a4788'/><Setter Property='BorderBrush' Value='#7a4788'/><Setter Property='Foreground' Value='White'/>
      <Style.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter Property='Background' Value='#653a70'/></Trigger></Style.Triggers></Style>
    <Style x:Key='second' TargetType='Button' BasedOn='{StaticResource base}'><Setter Property='Background' Value='White'/><Setter Property='BorderBrush' Value='#b0b8c9'/><Setter Property='Foreground' Value='#1f2330'/>
      <Style.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter Property='Background' Value='#eceef2'/></Trigger></Style.Triggers></Style>
    <Style x:Key='card' TargetType='Button' BasedOn='{StaticResource base}'><Setter Property='Background' Value='White'/><Setter Property='BorderBrush' Value='#b0b8c9'/><Setter Property='Margin' Value='6'/><Setter Property='Padding' Value='18,16'/>
      <Setter Property='HorizontalContentAlignment' Value='Stretch'/><Setter Property='VerticalContentAlignment' Value='Top'/>
      <Style.Triggers><Trigger Property='IsMouseOver' Value='True'><Setter Property='BorderBrush' Value='#7a4788'/><Setter Property='Background' Value='#faf6fb'/></Trigger></Style.Triggers></Style>
  </Window.Resources>
  <DockPanel>
    <Border DockPanel.Dock='Bottom' Background='#f6f7f9' BorderBrush='#eceef2' BorderThickness='0,1,0,0' Padding='32,14'><StackPanel x:Name='buttons' Orientation='Horizontal' HorizontalAlignment='Right' MinHeight='38'/></Border>
    <Grid Margin='32,28,32,16'><Grid.RowDefinitions><RowDefinition Height='Auto'/><RowDefinition/></Grid.RowDefinitions>
      <DockPanel Margin='0,0,0,18'><Image x:Name='logo' Width='40' Height='40' Margin='0,0,14,0' RenderOptions.BitmapScalingMode='HighQuality'/><TextBlock x:Name='heading' FontSize='24' FontWeight='SemiBold' Foreground='#1f2330' VerticalAlignment='Center' TextWrapping='Wrap' AutomationProperties.HeadingLevel='Level1'/></DockPanel>
      <ScrollViewer Grid.Row='1' VerticalScrollBarVisibility='Auto' Focusable='False'><StackPanel x:Name='body'/></ScrollViewer>
    </Grid>
  </DockPanel>
</Window>";

    // ---- only for the automatic test: take a picture of each page and press its main button ----
    static void Ready()
    {
        if (!Testing) { if (main != null) main.Focus(); return; }
        Later(() => { Snap(); Press(main); });
    }
    static void Press(Button b) { if (b != null) b.RaiseEvent(new RoutedEventArgs(ButtonBase.ClickEvent)); }
    static void Later(Action a)
    {
        var t = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(100) };
        t.Tick += (s, e) => { if (busy) return; t.Stop(); a(); };
        t.Start();
    }
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr w, IntPtr dc, int how);
    static void Snap()
    {
        if (Program.Shots == "") return;
        window.UpdateLayout();
        window.Dispatcher.Invoke(() => { }, DispatcherPriority.ApplicationIdle);
        var zoom = PresentationSource.FromVisual(window).CompositionTarget.TransformToDevice.M11;
        Thread.Sleep(150);
        using (var b = new System.Drawing.Bitmap((int)(window.ActualWidth * zoom), (int)(window.ActualHeight * zoom)))
        {
            using (var g = System.Drawing.Graphics.FromImage(b)) { var dc = g.GetHdc(); PrintWindow(new WindowInteropHelper(window).Handle, dc, 2); g.ReleaseHdc(dc); }
            // Windows draws only the frame of a window outside the screen, so the inside is drawn here.
            var inside = (FrameworkElement)window.Content;
            var corner = inside.PointToScreen(new Point(0, 0)); var at = new Point(window.Left * zoom, window.Top * zoom);
            var draw = new RenderTargetBitmap((int)(inside.ActualWidth * zoom), (int)(inside.ActualHeight * zoom), 96 * zoom, 96 * zoom, PixelFormats.Pbgra32); draw.Render(inside);
            var png = new PngBitmapEncoder(); png.Frames.Add(BitmapFrame.Create(draw));
            using (var m = new MemoryStream()) { png.Save(m); using (var part = new System.Drawing.Bitmap(m)) using (var g = System.Drawing.Graphics.FromImage(b)) g.DrawImage(part, new System.Drawing.Rectangle((int)(corner.X - at.X), (int)(corner.Y - at.Y), part.Width, part.Height)); }
            Directory.CreateDirectory(Program.Shots);
            string name = new string(heading.Text.ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : '-').ToArray()).Trim('-');
            b.Save(Path.Combine(Program.Shots, (++shot).ToString("00") + "-" + name + ".png"), ImageFormat.Png);
        }
    }
}
