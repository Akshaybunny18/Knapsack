# Knapsack

**Pack everything for each course or project into one bag.**

Students and developers keep their work spread everywhere: browser tab groups, a chat with themselves, screenshots in the camera roll, PDFs in five folders, and deadlines in their heads. Knapsack gives each course, project or part of your life one **bag** that holds all of it:

- **Todos** with due dates, kinds (assignment, exam, contest, workout…) and short- or long-term horizons
- **Habits**: todos that repeat on chosen days, with streaks (gym Mon/Wed/Fri, daily DSA practice)
- **Links**: paste several at once and their titles are fetched. *Open all* reopens them as a fresh browser window, in Chrome, Brave, Edge, Firefox or your default browser.
- **Notes**: pinned and searchable, with clickable links
- **Files**: drop files or paste screenshots. Pick the important PDFs from a project folder so they're always at hand, without copying them.
- **Folders**: open a bag's folders in your file manager or VS Code in one click
- **Timetable**: weekly blocks, with today's shown and ticked off on the Today page

And across all bags: **Today** (timetable, habits, overdue, next 7 days, long-term goals), **All todos** grouped by bag or date, **search** over everything (Ctrl+K), and **Codeforces** (upcoming contests and your rating; add a contest to your todos with one click).

It runs entirely on your computer. No account, no cloud, no tracking. Your data is plain JSON you can read, back up or edit.

## Install

Knapsack runs on **Windows, macOS and Linux**. It needs [Node.js](https://nodejs.org) 18 or newer and nothing else: there is nothing to `npm install`. See [requirements.txt](requirements.txt) for the full list.

```sh
git clone https://github.com/Akshaybunny18/Knapsack.git
cd Knapsack
npm start
```

`npm start` starts the server and opens Knapsack as its own app window: a Chrome, Edge, Brave or Chromium window with no tabs or address bar, which you can pin to your taskbar or dock. Without one of those browsers it opens in a normal tab.

### Windows

Double-click `Knapsack.vbs` to start it with no console window. To add Desktop and Start-menu shortcuts:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1
```

### Ubuntu and other Linux

Check `node --version` first. **Ubuntu's own `apt install nodejs` is often older than 18**, and Knapsack won't start on it. Install a current Node instead:

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

(or use [nvm](https://github.com/nvm-sh/nvm): `nvm install 22`). Then:

```sh
./start.sh                     # start Knapsack
sh scripts/install-linux.sh    # optional: add it to your applications menu and Desktop
```

### macOS

Install Node with `brew install node` or from nodejs.org. Then double-click `Knapsack.command` in Finder, or run `./start.sh`. The first time, macOS may block the file; right-click it and choose **Open**.

### Stopping

Go to Settings → Stop Knapsack. Starting it again while it's running just brings up a window.

> Developed and tested on Windows. The macOS and Linux paths follow each platform's standard tools (`open`, `xdg-open`) but have had less testing, so please [open an issue](https://github.com/Akshaybunny18/Knapsack/issues) if something doesn't work.

## Your data

Everything lives in `data/` next to the app. It is listed in `.gitignore`, so it is never committed.

| Path | What it is |
| --- | --- |
| `data/db.json` | Bags, todos, links, notes, timetable and settings, as plain JSON |
| `data/files/<bag>/` | Files you dropped into a bag that has no linked folder |
| `data/backups/` | A copy of `db.json` for each day it changed (the last 30 are kept) |
| `data/trash/` | Deleted files and the files of deleted bags |

Files dropped into a bag that has a linked folder are saved **into that folder**, so they sit with the rest of your project. Files picked with *From folder* stay where they are. Removing them from a bag never deletes them.

To put your data elsewhere (for example a synced folder), set `KNAPSACK_DATA=/path/to/folder`. To use another port, set `KNAPSACK_PORT`.

You can edit `db.json` while Knapsack is running, yourself or with an AI coding assistant. The server notices and reloads it.

## Privacy and security

- The server listens on `127.0.0.1` only. Other devices on your network can't reach it.
- Requests from other websites are refused (the host and origin are checked).
- The only outside requests are the ones you trigger: the Codeforces API, and fetching a page's title when you add a link.
- Uploaded HTML and SVG files are served sandboxed, so they can't run script inside Knapsack.

## Roadmap

Ideas for problems most students and developers run into. Contributions are welcome.

- [ ] More contest sites: LeetCode, CodeChef and AtCoder contests and ratings
- [ ] GitHub: a bag's repo with open issues, PRs and CI status
- [ ] Calendar export (`.ics`) of deadlines and the timetable
- [ ] Import a timetable from a CSV or a college PDF
- [ ] Browser extension: send the current tab or tab group to a bag
- [ ] Phone capture over the local network (opt-in), for photos of whiteboards and notes
- [ ] Pomodoro / focus timer that logs time per bag
- [ ] Exam mode: syllabus checklist, past papers and a revision plan per course
- [ ] Attendance tracker per course
- [ ] Spaced-repetition flashcards from notes
- [ ] Reminders through desktop notifications
- [ ] Optional sync through a folder you already sync (OneDrive, Dropbox, Syncthing)
- [ ] Packaged desktop builds (Tauri or Electron) for people without Node.js

## Contributing

Knapsack is deliberately small: one Node file (`server.js`) and three front-end files (`public/`), in plain JavaScript with no build step.

1. Fork and clone, then run `node server.js`.
2. Make your change. Keep it dependency-free if you can.
3. Open a pull request saying what problem it solves.

Please don't commit anything from `data/`.

## License

[MIT](LICENSE)
