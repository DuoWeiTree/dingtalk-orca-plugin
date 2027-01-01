# DingTalk (Unofficial) for Orca（钉钉）

English | [简体中文](README.zh-CN.md)

Connects DingTalk to [Orca](https://orca.dev): a bot you choose watches your DingTalk for you, and answers people who message a DingTalk robot.

**Unofficial community plugin. Not affiliated with or endorsed by DingTalk.**

The interface comes in English and Chinese. It follows Orca's language by default; see [Language](#language) to switch.

![The plugin in Copilot mode: the bot reports a new direct message in an Orca chat, and the mode menu is open in the side panel](assets/shot-copilot.webp)

## What it does

### 1. Three modes for your personal DingTalk events

You choose how much the bot does with what reaches you in DingTalk. Switch at any time from the side panel.

**Silent** is the default. Nothing is listened to and no memory is used. When you need something, ask a bot to look it up.

![Silent mode is selected on the settings page](assets/shot-silent.webp)

**Copilot** is for working hours. New messages, approvals and so on go to the bot you choose, and it tells you about them in an Orca chat (picture at the top). The plugin sends nothing to DingTalk for it.

**Autopilot** is for days off. The bot decides, gets things done and reports in Orca afterwards: it replies in your name to direct messages and to @mentions, and when a matter needs another colleague it contacts that colleague in your company, also in your name. You have to confirm before it starts, and one click stops it. At most 5 replies an hour go to the same conversation, and at most 6 messages an hour go to colleagues it contacts on its own. Only a short list is left for you: paying, quoting a price, signing a contract, staffing decisions, approvals, giving out a password or access, deleting or anything else that cannot be undone, and anything that needs you in person. For these the bot first tells the other person "I'll confirm and get back to you", then leaves you an item in Orca. If a message the bot wants to send really commits you to a payment, a price, a contract or a staffing decision, the plugin holds it and asks the bot to revise it once; you are told only if the revision still does. Merely mentioning a price, an invoice or "tomorrow" is not held. The plugin spots these by keywords, in Chinese and in English whichever language the interface uses, so it can miss some.

![Autopilot is running; a banner in the panel has a button to switch back](assets/shot-autopilot.webp)

### 2. Several DingTalk companies at the same time

Sign in to more than one company and get reminders from all of them. Adding a company does not sign you out of the others. You can turn reminders off for a single company. If the same item arrives through two companies, you are told once.

![Two demo companies are signed in, each with its own reminder switch](assets/shot-accounts.webp)

### 3. A switch for every kind of event

Direct messages, group messages, @mentions, mail, calendar, approvals, to-dos and meetings each have their own switch and show whether they are being received.

![The list of eight event kinds; two are switched off](assets/shot-events.webp)

### 4. Create a DingTalk robot by scanning a code

Click Connect next to a bot and scan the code with DingTalk on your phone. Pick a robot you already have or create a new one. There are no IDs or keys to fill in. Then you and your colleagues can talk to the bot in DingTalk, and send it pictures and files. This part is optional.

![A QR code for connecting a robot is shown in the side panel](assets/shot-robot.webp)

## Install

**From the Orca community directory** (once the plugin is listed there): find “钉钉 DingTalk（非官方 Unofficial）” and click install.

**From the command line:**

```
orca plugin install DuoWeiTree/dingtalk-orca-plugin
```

On Linux the command may be called `orca-ide`. The first run only lists what the plugin asks for and prints a second command with an approval code. Run that one if you agree. It should ask for exactly two things:

| Permission | Why |
|---|---|
| Run its own program on your computer as you | To stay connected to DingTalk and pass messages to and from the bot |
| Keep secrets in its own encrypted file | To store robot keys and DingTalk's temporary reply addresses |

It also adds one panel, two commands and one status bar item.

To update: `orca plugin update duoweitree.dingtalk`

## First use

1. Click DingTalk in the status bar to open the panel.
2. If the computer has no `dws` (DingTalk's official command-line tool), the panel shows the version, size, source and location, and asks before downloading it.
3. Scan the code with DingTalk on your phone to sign in.
4. Click the button at the bottom left of the panel and choose a mode and a bot.
5. Optional: click Connect next to a bot to link a DingTalk robot.
6. Optional: open More settings → Other settings and install the AI skills.

Details and troubleshooting are in the [user guide](docs/使用说明.md) (Chinese).

## Language

The plugin has an English and a Chinese interface. By default it follows the language Orca itself is set to, not the operating system's.

To switch, open More settings → Other settings → 语言 / Language and choose Follow Orca, 中文 or English. The change applies at once, with no restart. That row is written in both languages, so you can find it even when the interface is in the one you do not read.

- What switches: the panel, the settings page, the status bar, error messages, the letters the plugin writes to your bot, and the replies the robot sends to colleagues by itself. Text that was already sent or recorded stays as it was.
- What does not: the logs (always Chinese), the AI skill files, and your own content such as messages, group names and bot names.
- Command names in Orca's search box are written in both languages, for example “钉钉：打开面板 / DingTalk: Open panel”.
- After upgrading from 0.5.0 or earlier, the plugin stays in Chinese until you open the panel once. From then on it follows Orca.
- On a new install, the status bar uses the operating system's language until you open the panel once.

## Permissions, privacy and local data

**The bot works with your account.** Everything the plugin and its bots do runs as you on this computer. Anyone who can message the robot is using that bot's access, so pick a separate bot for colleagues. The limits described above cover what goes through the plugin. A bot can also use your DingTalk sign-in directly, and the plugin cannot stop that.

**Where it connects:** DingTalk's servers, and `registry.npmmirror.com` only when you agree to download `dws`. The plugin has no server of its own and sends no usage data. The bot you choose sends what it reads to its own AI provider.

**What is stored on your computer:**

| What | Where (`~` is your user folder) | When you uninstall |
|---|---|---|
| Settings, robot message records, attachments, logs | `~/.dingtalk-orca` | Kept |
| `dws`, if the plugin downloaded it | `~/.dingtalk-orca/bin` | Kept |
| Your personal events: messages, mail, calendar and so on, for 180 days | `~/.dws/orca-dingtalk` | Kept |
| DingTalk sign-in, managed by `dws` | `~/.dws` | Kept |
| Robot keys | Orca's encrypted secret storage | Deleted |
| AI skills, if you installed them | `~/.agents/skills`, and `~/.claude/skills` if `~/.claude` exists | Removed |

**About `dws`.** The plugin uses the `dws` you already have. Otherwise it offers to download version 1.0.74. The expected SHA-512 is written in the plugin; if the download does not match, nothing is saved. It is not added to your PATH.

**About AI skills.** They teach AI tools on this computer to use DingTalk. They are **not installed by default**. One button installs both sets:

- `orca-dingtalk`, which comes with the plugin
- the skills whose names start with `dingtalk-`, which come with `dws` (16 in version 1.0.74)

The settings page lists every path. A skill of the same name that is already there is left alone. The choice is saved in `~/.dingtalk-orca/ai-skill.json` as `{"install": true}` or `{"install": false}`; setup tools may write this file in advance. The skills are taken away whenever the plugin stops and put back when it starts.

**Upgrading from 0.4.2 or earlier.** Those versions installed skills and `dws` without asking. The old `orca-dingtalk` is removed. The old `dingtalk-` skills stay, because the plugin cannot tell who installed them; delete them by hand if you do not want them. If the plugin's logs show that it put `dws` in `~/.local/bin`, it offers to delete that copy.

**To remove everything:**

1. In More settings → Accounts and data, delete all settings and records. Tick the box to delete saved personal events too.
2. Sign out in the panel.
3. In Other settings, remove `dws`.
4. Run `orca plugin uninstall duoweitree.dingtalk`.
5. Delete the folder `~/.dingtalk-orca`.

Robots you created stay in DingTalk. Delete them in the [DingTalk developer console](https://open-dev.dingtalk.com).

## Requirements and known limits

- Orca 1.4.323 or later with at least one bot, and DingTalk on your phone.
- To sign in, your company must have enabled “CLI data access” in the DingTalk admin console (the Chinese console calls it “CLI 数据访问权限”). This is DingTalk's rule for `dws`. If it is off, you can send a request to the admin while signing in.
- Tested on Linux. Handling of `PATH`, and keeping DingTalk's authorisation page from opening by itself, have not been tried on real Windows or macOS computers.
- Copilot has been used with one real account, on Linux.
- Autopilot has only been tested with a simulated DingTalk, never with a real account. The same goes for contacting a colleague in your name, new in 0.6.1: the directory check and the direct message by staff ID follow `dws`'s own command reference and have not been run on a real account.
- Sending pictures and files has only been tested with a simulated DingTalk.
- Reading who can find the robot in DingTalk, new in 0.5.0, has not been run with a real account.
- The English interface, new in 0.6.0, has been checked in an isolated Orca with a simulated DingTalk, not with a real account. `dws` itself always runs in Chinese, so text that comes straight from `dws` or DingTalk stays in Chinese.
- Each signed-in company uses about 200 MB of memory in Copilot and Autopilot.
- Messages sent to the robot while Orca is closed are not received later.

## License

[MIT](LICENSE). `src/vendor/qrcode.mjs` is Kazuhiko Arase's QR Code Generator, also MIT; its notice is at the top of the file.

**Development:** `npm install`, `npm run types`, then `npm run typecheck` and `npm test`.
