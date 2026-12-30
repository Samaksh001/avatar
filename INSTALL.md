# Put Avatar on your computer

You need a computer with Windows 10 or 11. To use your own books, choose the computer that runs Tally.

## Install

1. Double-click **Avatar-Setup** (the file you downloaded).
2. If a blue box says **Windows protected your PC**, read the next part first.
3. Press **Install** and wait. It takes from half a minute to a few minutes. No administrator password is needed.
4. Choose your books:
   - **Try with made-up books**: an invented company to look around in. Sign in as `admin` with the password `admin123`.
   - **Use my own Tally books**: starts empty. Choose a password for the user `admin` and write it down.
5. Avatar opens in your browser.

With your own books, a second window opens: **Avatar Sync**. Open Tally with your company in it, tick the company in Avatar Sync and press Start. The first copy can take a while when the books are big.

## The blue box "Windows protected your PC"

Windows shows it for programs that carry no paid publisher signature, or that few people have used yet. This file has no signature, so Windows cannot say who made it. The box does not mean that Windows found a virus, and it does not mean that the file is safe.

- Go on only if you got the file from the official Avatar download page: https://github.com/Samaksh001/avatar/releases/latest
- To be sure it is the same file, compare its number with the one on that page. Open the Start menu, type `powershell`, press Enter, and type `Get-FileHash ` with a space after it. Drag the file into the window and press Enter.
- Then press **More info**, and **Run anyway**.

For whoever publishes Avatar: buy a code signing certificate from a certificate company (they check who you are first) and sign the file with it. `installer/README.md` says how. The box can still appear for a while, until enough people have used the signed file.

## Every day

Avatar starts by itself, out of sight, when you sign in to Windows. In the Start menu, under **Avatar**:

| Name | What it does |
|---|---|
| Open Avatar | opens it in your browser |
| Avatar Sync | shows how the copying from Tally is going |
| Let phones connect | lets phones in the office open Avatar |
| Change books | goes from the made-up books to your own, or back. The two never mix |
| Stop Avatar | stops it until you open it again or sign in to Windows |
| Remove Avatar | takes it off the computer |

**Open Avatar** and **Avatar Sync** are on the desktop too.

## Phones

1. Choose **Let phones connect** in the Start menu.
2. Windows asks for permission. Press **Yes**. If it asks for an administrator password, ask the person who looks after the computer.
3. Connect the phone to the office Wi-Fi, point its camera at the code on the screen and sign in.

Good to know:

- Phones stay shut out until you do this. **Stop phones** in the same window shuts them out again.
- It works only on the office network, and only while this computer is on. For people outside the office, Avatar must run on your company's own server, or be reached through a secure tunnel, with a web address that starts with `https`. Ask a technical person. Do not simply open your internet router to it.
- Phone browsers allow the camera and the location only on an `https` address. On the office Wi-Fi address, scanning with the camera and marking a visit by location do not work.
- The loyalty app also opens only on this computer until it has its own `https` address.

## Update

Run the newer Avatar-Setup file. Your data stays. Avatar first makes a safe copy of its databases, and puts the older version back if the new one does not start.

## Where your data is

In the folder **Avatar Data** in your own Windows user folder. Neither an update nor removing Avatar deletes it. Copy that folder to another disk now and then: use **Stop Avatar** first, copy, then **Open Avatar**. On another computer, type your WhatsApp, payment and AI keys in again: a copied folder does not open them, for safety.

## Remove

Choose **Remove Avatar** in the Start menu, or in Windows Settings, Apps. Your data stays in **Avatar Data**. Delete that folder yourself only if you never need it again.

## If something goes wrong

- **The page does not open**: choose **Open Avatar** in the Start menu, not an old bookmark. If another program took Avatar's place, Avatar moves to a new address and tells you.
- **A phone cannot find Avatar**: check that it is on the office Wi-Fi, then open **Let phones connect** again. The address may have changed.
- **"Avatar could not start"**: the folder named in the message holds notes about what went wrong. Send them to the person who helps you. They can contain names from your books, so do not put them on the internet.
- **No books appear**: open Tally with your company in it, then look at the Avatar Sync window.
