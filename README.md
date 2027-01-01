# DingTalk (Unofficial) for Orca（钉钉）

English | [简体中文](README.zh-CN.md)

AI for your DingTalk: alerts while you work, replies while you're away, several companies at once.

![Copilot: the bot reports a new direct message in an Orca chat, and the three modes are open in the side panel](assets/shot-copilot.webp)

- Silent, Copilot, Autopilot: switch at any time
- Several DingTalk companies at once, alerts in one place
- Eight kinds of events, each with its own switch
- Scan a QR code to create a robot you can ask in DingTalk

<sub>Unofficial community plugin, not affiliated with or endorsed by DingTalk.</sub>

## Install

From Orca (once the plugin is listed): find “钉钉 DingTalk（非官方 Unofficial）” in the community directory and click install.

From the command line:

```
orca plugin install DuoWeiTree/dingtalk-orca-plugin
```

On Linux the command may be called `orca-ide`. The first run only lists what the plugin asks for and prints a second command with an approval code; run that one if you agree. It should ask for exactly two permissions, see [Permissions, privacy and local data](#permissions-privacy-and-local-data).

To update: `orca plugin update duoweitree.dingtalk`

Needs Orca 1.4.323 or later with at least one bot, and DingTalk on your phone. The interface comes in English and Chinese.

## First use

1. Click DingTalk in the status bar to open the panel.
2. If the computer has no `dws` (DingTalk's official command-line tool), the panel shows the version, size, source and location, and asks before downloading it.
3. Scan the code with DingTalk on your phone to sign in.
4. Click the button at the bottom left of the panel and choose a mode and a bot.
5. Optional: click Connect next to a bot to link a DingTalk robot.
6. Optional: open More settings → Other settings and install the AI skills.

Each step in detail, and what to do when something goes wrong, is in the [user guide](docs/user-guide.md).

## A closer look

**Three modes.** You choose how much the bot does with what reaches you in DingTalk, and you can change it at any time from the side panel.

**Silent** is the default. Nothing is listened to and no memory is used. When you need something, ask a bot to look it up.

![Silent is selected on the settings page](assets/shot-silent.webp)

**Copilot** is for working hours. New messages, approvals and so on go to the bot you choose, and it tells you about them in an Orca chat (picture at the top). The plugin sends nothing to DingTalk for it.

**Autopilot** is for days off. The bot decides, gets things done and reports in Orca afterwards: it replies in your name to direct messages and @mentions, and when a matter needs another colleague it contacts that colleague in your company, also in your name (not when the direct message comes from someone outside the company; then it only replies to them). Only a short list is left for you: paying, quoting a price, signing a contract, staffing decisions, approvals, giving out a password or access, deleting or anything else that cannot be undone, and anything that needs you in person. For these the bot first tells the other person "I'll confirm and get back to you", then leaves the decision to you.

You have to confirm before it starts, and one click stops it. How many replies an hour, when it does not contact colleagues, and which messages the plugin holds back are in the [user guide, under Autopilot](docs/user-guide.md#autopilot).

![Autopilot is running; the panel has a button to switch back](assets/shot-autopilot.webp)

**Several companies at the same time.** Sign in to more than one company and get reminders from all of them. Adding a company does not sign you out of the others. You can turn reminders off for a single company. If the same item arrives through two companies, you are told once.

![Two demo companies are signed in, each with its own reminder switch](assets/shot-accounts.webp)

**A switch for every kind of personal event.** Direct messages, group messages, @mentions, mail, calendar, approvals, to-dos and meetings each have their own switch and show whether they are being received.

![The eight kinds of personal events; two are switched off](assets/shot-events.webp)

**Create a DingTalk robot by scanning a code.** Click Connect next to a bot and scan the code with DingTalk on your phone. Pick a robot you already have or create a new one; there are no IDs or keys to fill in. Once it is connected, anyone who can find the robot in DingTalk can talk to this bot there, and send it pictures and files. A newly created robot can be found only by you; for colleagues to find it, your company's admin has to open it up in DingTalk. This part is optional.

![A QR code for connecting a robot is shown in the side panel](assets/shot-robot.webp)

**English or Chinese.** By default the plugin follows the language Orca is set to. To switch, open More settings → Other settings → 语言 / Language; the change applies at once. What switches and what does not is in the [user guide, under Language](docs/user-guide.md#language).

## Permissions, privacy and local data

- **Two permissions:** run its own program on your computer as you, and keep secrets in its own encrypted file. It also adds one panel, two commands and one status bar item.
- **The bot works with your account.** Everything the plugin and its bots do runs as you on this computer. Anyone who can message the robot is using that bot's access, so pick a separate bot for colleagues. The plugin's limits cover only what goes through the plugin; a bot can also use your DingTalk sign-in directly, and the plugin cannot stop that.
- **Where it connects:** DingTalk's servers, and `registry.npmmirror.com` only when you agree to download `dws`. The plugin has no server of its own and sends no usage data. The bot you choose sends what it reads to its own AI provider.
- **Local data:** settings, robot message records, attachments and logs are in `~/.dingtalk-orca`; your personal events are in `~/.dws/orca-dingtalk` and are kept for 180 days; the DingTalk sign-in is in `~/.dws`. None of these is deleted when you uninstall the plugin. Robot keys are in Orca's encrypted secret storage and are deleted on uninstall.
- **`dws` and the AI skills are both asked about first.** If the computer has no `dws`, the plugin downloads version 1.0.74 only after you agree, and saves nothing if the download does not match the checksum written in the plugin. The AI skills are not installed by default; they are installed only when you click Install.
- **To remove everything:** in More settings → Accounts and data, delete all settings and records; sign out; remove `dws`; uninstall the plugin; then delete `~/.dingtalk-orca`.

The details of each item are in the [user guide, under Permissions, privacy and local data](docs/user-guide.md#permissions-privacy-and-local-data).

## Requirements and known limits

- Orca 1.4.323 or later with at least one bot, and DingTalk on your phone.
- To sign in, your company must first enable “CLI data access” (“CLI 数据访问权限”) in the DingTalk admin console. This is DingTalk's rule for `dws`.
- Tested on Linux. Handling of `PATH`, and keeping DingTalk's authorisation page from opening by itself, have not been tried on real Windows or macOS computers.
- Copilot has been used with one real account. Autopilot (including contacting colleagues, new in 0.6.1), sending pictures and files, reading who can find the robot in DingTalk, and the English interface have only been tested with a simulated DingTalk, never with a real account.
- Each signed-in company uses about 200 MB of memory in Copilot and Autopilot.
- Messages sent to the robot while Orca is closed are not received later.

Each of these is explained in the [user guide, under Requirements and known limits](docs/user-guide.md#requirements-and-known-limits).

## License

[MIT](LICENSE). `src/vendor/qrcode.mjs` is Kazuhiko Arase's QR Code Generator, also MIT; its notice is at the top of the file.

**Development:** `npm install`, `npm run types`, then `npm run typecheck` and `npm test`.
