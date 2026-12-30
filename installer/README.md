# The setup file

`node installer/build-installer.mjs` makes `installer/dist/Avatar-Setup-<version>.exe` and its `.sha256`. It needs Windows 10 or 11 and Node.js, nothing else: the C# compiler is a part of Windows. The version comes from `package.json`. `--no-build` skips building the screens.

| File | Job |
|---|---|
| `build-installer.mjs` | packs everything into one file |
| `package-files.mjs` | the list of what goes in, and the check that stops the build when a database, a key, a folder of your own computer or a private word is among it |
| `app/` | the Windows program: setup, shortcuts, background start, phones, update, removal |
| `run/` | small Node scripts that program starts |
| `test-installer.mjs` | proves the real file in a test folder, without touching Windows settings |

Private words: one per line in `avatar-private-words.txt` beside (not inside) this project, or name another file in `AVATAR_PRIVATE_WORDS`.

Avatar Sync goes along when `sync/release/Avatar Sync/Avatar Sync.exe` exists. Build it first (`sync/README.md`).

## On the user's computer

- Program: `%LOCALAPPDATA%\Programs\Avatar`. Data: `%USERPROFILE%\Avatar Data` (`own`, `demo`, `sync`, `backups`, `logs`), never deleted by an update or by removing Avatar.
- `Avatar.exe` alone opens Avatar. Other words after it: `run` (background), `stop`, `sync`, `phones`, `books`, `remove`.
- For a test beside a real install: `--dir --data --port --name --shortcuts <folder> --print-only --no-browser`.

## Signing

Without a signature Windows shows a warning (see `INSTALL.md`). With a code signing certificate, sign the finished file and make the `.sha256` again:

    signtool sign /fd SHA256 /tr <time server of your certificate company> /td SHA256 Avatar-Setup-<version>.exe
