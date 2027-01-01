# DingTalk plugin user guide

English | [简体中文](使用说明.md)

Unofficial community plugin, not affiliated with or endorsed by DingTalk.

AI for your DingTalk: alerts while you work, replies while you're away. You can also connect a DingTalk robot: people talk to the robot in DingTalk, and the bot you choose answers.

This guide explains how to do each step and what each rule is. If you only want to know what the plugin does, read the [README](../README.md).

Names in quotation marks are the labels of the English interface. A few texts come straight from DingTalk or `dws` and stay in Chinese; they are quoted as they appear.

## Connecting

You need Orca 1.4.323 or later with at least one bot, and DingTalk on your phone.

1. **Install the plugin.** Run `orca plugin install DuoWeiTree/dingtalk-orca-plugin` in a terminal. On Linux, if there is no `orca` command, use `orca-ide`. It first lists the permissions it asks for, which should be exactly two: run its own program on your computer as you, and keep secrets in its own encrypted file. It also adds one panel, two commands and one status bar item. If nothing else is listed, run the command with the approval code that it prints.
2. **Open the DingTalk panel on the right.** Click "DingTalk: …" in the status bar at the bottom, or search for "DingTalk" in the search box and choose "钉钉：打开面板 / DingTalk: Open panel". Whichever bot or project is open, the panel shows every connection of the Orca on this computer.
3. **Click "Connect" in the row of the bot you want to use,** and a QR code appears. If it will not scan, click the code to open it in a browser.
4. **Scan it with DingTalk on your phone** and confirm as the phone tells you.

While scanning, you can pick a robot you already have or create a new one on the phone. A new robot gets the bot's name by default.

When you see "Connected to DingTalk" it is done; send the robot a message in DingTalk to try it. There are no IDs or keys to fill in. It answers anyone who can find it in DingTalk. The owner is you, the person who uses this computer: if the DingTalk account signed in on the computer and the one that scanned are the same person, the plugin knows right after the scan. Someone else may scan for you, and that does not make them the owner; the row then says "No owner", see [The owner](#the-owner) below.

**What you may see after scanning:**

| The panel says | What to do |
|---|---|
| Waiting for the admin | Your organisation needs an admin to approve. Ask them; once approved it connects by itself. It keeps waiting if you close and reopen Orca. After the time shown in the panel you have to scan again |
| Can't connect: DingTalk did not create the robot | DingTalk gives no reason. It may have been cancelled on the phone, the admin may have refused, or the organisation may not let members create robots. Try again; if it still fails, ask the admin |
| QR code expired | Click "Get a new code" |
| Can't connect | The reason is written below it. Deal with that, then click "Scan again" |

**Nobody has yet tried whether an employee who is not an admin needs approval to scan, or whether it works at all.** DingTalk's documentation does not say either.

**Scanning again for a bot that is already connected:** if the same robot is chosen, the owner and the list stay as they are, whoever scans. If a different robot is chosen, the list and the earlier message records are cleared, and the panel says so. If it is the same robot but a different person now uses the computer, that person signs in to DingTalk and scans, becomes the new owner, and the list is cleared.

**One robot can be given to only one bot.** If you pick a robot that is already connected to another bot, you are told it could not connect, and the other connection is not affected.

**Updating the plugin:** run `orca plugin update duoweitree.dingtalk`. If the new version asks for no additional permissions, you need not approve again or scan again. If it asks for more, it stops and waits for your approval, and the old version keeps working until then.

**Moving to another computer:** scan again on the new computer. Disconnect on the old one first; do not use the same robot on two computers at the same time.

## Signing in to DingTalk

After you sign in, the bots on this computer can use your DingTalk to look up your calendar, to-dos, documents and so on. One sign-in covers the whole computer. **If you only want a robot to receive and send messages, you need not sign in;** click "Back" to go and connect a robot.

- **The first time you open the panel it shows a QR code.** Scan it with DingTalk on your phone and confirm as the phone tells you. If the DingTalk command-line tool (dws) is already signed in on this computer, your name is shown straight away and there is nothing to scan.
- If the computer has no dws, you are asked first whether to download it, with the version, size, source and destination written out. It is downloaded only after you click "Download", into `~/.dingtalk-orca/bin` (`%USERPROFILE%\.dingtalk-orca\bin` on Windows). The version is fixed, and the download is used only if it matches the checksum written in the plugin.
- This dws is not on the system's command path. Typing `dws` in a terminal will not find it; write the full path.
- Once you are signed in, open a new chat and the bot can use it.
- **Signing in to another company:** click "…" at the top right of the panel → "Add company", and choose that company when scanning. Companies that are already signed in stay signed in, and their reminders keep coming.
- **With several companies signed in,** the top of the panel has one row per company. The one marked "Default" is used when a bot does not say which company it means; click "…" in another company's row → "Make default" to change it.
- **Signing out:** with one company signed in, click "…" → "Sign out" → "Sign out" again to confirm. No bot on this computer can use your DingTalk until you sign in again. With several companies signed in, click "…" in that company's row → "Sign out"; the others carry on. Robots that are already connected are not affected.
- **Switching to another account:** sign in to the new one first, then sign out of the old one.

| The panel says | What to do |
|---|---|
| DingTalk didn't let you sign in | The box shows DingTalk's own words. You may have picked the wrong company, or this company has not enabled "CLI data access" ("CLI 数据访问权限"). Click "Use browser" to choose the company again or to send a request to the admin on the spot. Open it on the computer that runs Orca. It waits up to 6 minutes at a time; if that is not enough, sign in again after the admin has approved. This is DingTalk's rule for its command-line tool dws, and using dws directly is the same |
| No network connection | Check the network, then click "Retry" |
| This QR code has expired | Click "Get a new code" |
| Can't connect | The reason is written below it. Deal with that, then click "Retry" |

**When the sign-in is about to expire,** "Recent issues" reminds you 5 days ahead to scan again.

## Personal events: let a bot watch DingTalk for you

After you sign in to DingTalk, click "Personal events" at the bottom left of the panel and three modes open upwards. Silent and Copilot switch with one click; Autopilot asks you to confirm once more, see [Autopilot](#autopilot) below:

| Mode | When to use it | What it does |
|---|---|---|
| Silent | Normally | Nothing is listened to and no memory is used. When you need something, ask a bot to look it up in DingTalk |
| Copilot | Working hours | Messages, approvals and so on that you receive go to the bot you chose, and it tells you about them in an Orca chat. It only reminds you and does nothing for you |
| Autopilot | Days off | Everything you receive goes to the bot you chose. It decides and acts for you, and may reply in your name to direct messages and @mentions |

Copilot and Autopilot need a bot. The bot does not have to be connected to a DingTalk robot; the two things are independent. After you switch, all eight kinds are on. Turn off the ones you do not want on the "Personal events" page of the settings page:

| Switch | What it receives | When it goes to the bot |
|---|---|---|
| Direct messages | What people send to you alone, with pictures and files | 15 seconds after the sender stops, with a run of messages combined into one; if they keep talking, after one minute at most |
| @mentions | Group messages that @mention you | Same as above |
| Approvals, Meetings | New ones and changes | 15 seconds after they stop coming, combined into one; if they keep coming, after one minute at most |
| Group messages | Group messages that do not @mention you | Collected for 5 minutes and sent together with the kinds below |
| Mail | New mail in your DingTalk mailbox, with the body | Collected for 5 minutes |
| Calendar, To-dos | New ones and changes | Collected for 5 minutes |

- **Copilot's reminders all arrive in the same Orca chat,** so that is the only place to look. With several companies signed in, they all go to the same bot, in one chat per company.
- **In Copilot the plugin sends nothing to DingTalk for the bot,** and the letter also says it should only remind you and do nothing for you. That is only an instruction, though: the bot can use your DingTalk sign-in on this computer by itself, and the plugin cannot stop it.
- **What is not given to the bot:** what you sent yourself; what a robot on this computer answered to you; a conversation that contains only things like "OK" or "thanks"; who joined or left a meeting.
- **What could not be handed over is kept and handed over again,** so now and then you may see a reminder twice. While the bot is paused they are collected and handed over together when it resumes.
- **You can also ask the bot,** for example "What did Alex tell me today?". With Copilot or Autopilot on, it first looks at what is stored on this computer and then uses DingTalk for the rest. For the bot to know how, install the [AI skills](#ai-skills) first.
- **Where it is stored:** only on this computer, in `.dws/orca-dingtalk` under your home folder, one folder per DingTalk account, which only you can open. Meeting join credentials are not stored.
- **How long it is kept:** 180 days; change "Keep personal events for" in "Other settings". The original text DingTalk sends is kept for only 30 days. Expired data is cleared automatically.
- **While the network is down or Orca is closed:** chat messages are filled in by themselves once the connection is back, for the last 7 days at most, and handed to the bot in one go. Mail, calendar, approvals, to-dos and meetings cannot be filled in. Nothing is filled in for the time a switch was off because you turned it off.
- **Switching back to Silent:** receiving stops at once, what is stored stays, and what was not yet handed to the bot is not handed over. DingTalk's tool has one more background program that exits by itself after five to eight minutes.
- **How much memory:** about 200 MB per company, so that much again for each company you sign in to. The main kinds share one program; mail has its own.
- **The chosen bot is paused or deleted:** the panel turns red and says it is paused. What arrives while it is paused is stored; if it was deleted, listening stops. Choose another bot, or go back to Silent.
- **Signing out:** it stops first and everything received stays. When the same person signs in again, it carries on as before.
- **With several companies signed in:** by default every company is received, and the reminder says which company it is from. The mode and the eight switches are shared by all companies. To stop receiving one company, turn it off under "Companies that send reminders" on the "Personal events" page of the settings page.
- **If one company has a problem, only that company stops.** Its row in the panel says "Sign-in expired" or "Reminders stopped" with the reason; click the button next to it to deal with it. The other companies carry on.
- **If the same item arrives through two companies,** you are told once. This holds for messages, mail, calendar events, approvals, to-dos and meetings alike.
- **Upgrading from 0.3.4:** the mode, the switches and everything received carry on; there is nothing to click.
- **Going back to 0.3.4:** everything received is still there, but 0.3.4 knows only the default company and does not receive the others; signing in again in 0.3.4 signs you out of the default company.
- **Upgrading from 0.2.0:** what was on stops first, and everything stored stays. Choose a bot and switch to Copilot, and the kinds that were on before are received again.

### Autopilot

**Think it over before the first use:** the bot you chose will send messages in DingTalk in your name. The other person sees them as sent by you, with DingTalk's AI mark.

- **Turning it on:** click "Autopilot", choose a bot, tick "I understand and want it to act for me", then click "Turn on" (on the settings page: "Turn on Autopilot").
- **A company you sign in to later only reminds you at first.** It was not there when you confirmed Autopilot. Its row says "Remind only"; click it and confirm once more, and it is handled for you like the others.
- **Stopping:** the strip at the top of the panel says "Autopilot on". Click "Stop" on its right (on the settings page: "Back to Copilot") and it goes back to Copilot at once, without asking again. Who has not been answered yet is reported in the Orca chat.
- **DingTalk wants your authorisation first:** DingTalk may ask you to agree before it lets messages be sent in your name. Until you agree, Autopilot pauses by itself and only reminds you. Click "Retry", agree on the page that opens, then click "Retry" again to resume.
- **Not yet sure which messages are your own:** as soon as you sign in, the plugin asks DingTalk for your ID, which it uses to tell which messages you sent yourself. Until it has the answer, Autopilot pauses by itself and only reminds you; it resumes by itself once it knows.
- **What it replies to:** direct messages, and group messages that @mention you. It does not reply for you to group messages without an @mention, mail, approvals and so on.
- **It gets things done and reports afterwards:** the letter tells the bot that you have authorised it, that you are away, and that you will not read this soon. When information is missing it first looks in your chat history, calendar, documents and the directory; if that does not help, it asks the sender or a colleague concerned, not you. When it is done, it reports in the Orca chat what it did and on what grounds.
- **Only these are left for you:** paying, quoting or changing a price; signing a contract or accepting terms; hiring, dismissal, pay, approving leave; approvals; giving out a password, a verification code or access; deleting, or anything else that cannot be undone; anything you must attend or sign in for in person. When one of these comes up, the bot first tells the other person "I will confirm and get back to you", then creates an item in Orca for you to decide.
- **When the other person wants a time:** if your calendar, documents or something you said supports it, the bot may commit to it; without that it replies "I will confirm and let you know", and creates no item for this.
- **It contacts another colleague in your company for you:** when the matter needs another colleague, the bot first looks that colleague up, the plugin checks that they are in your company's directory, and then sends them a direct message in your name. When they answer, the plugin gives the bot the background with their message; when there is a result, it tells the person who asked in the same way. Groups and people outside the company are never contacted on its own initiative; such results only go into the report. When a direct message comes from someone outside the company, or it could not be checked whether the sender is in your company (the directory lookup failed), the bot does not contact colleagues for that letter: it only replies to the sender, puts who to contact and what to say in its report to you, and does not ask you because of this. If it still writes a message for a colleague, the plugin holds it back. Matters raised in a group are not limited by this rule. The same colleague gets at most 5 messages an hour (counted together with replies to them, and following the number in "Other settings"), all contacts on its own initiative add up to at most 6 an hour, and one letter can reach at most 2 colleagues.
- **What the plugin holds back:** if a message the bot wants to send really commits you to a payment, a price, a contract or a staffing decision, it is not sent and the bot is asked to revise it once; you are told only if the revision still does. Merely mentioning a price, an invoice or "tomorrow" is not held. The plugin spots these by keywords, in Chinese and in English whichever language the interface uses; a different wording may not be recognised.
- **What is not passed on:** what other people said in other chats or in mail is not repeated; people outside the company are told nothing internal. What is in your own calendar, documents and to-dos and directly concerns the matter may be used to answer colleagues in the same company.
- **At most 5 replies an hour go to the same conversation.** After that you are only reminded, and "Recent issues" says so. The number can be changed in "Other settings".
- **If you have already spoken in that conversation yourself,** the reply the bot wrote is not sent.
- **Text only.** Pictures and files are not sent for you.
- **Nothing is sent twice.** A message that got no response is retried with the same ID, and DingTalk counts it as one. A reply that still has not gone out after 30 minutes is dropped, and you are told.
- **What arrived while Orca was closed:** direct messages and @mentions from the last two hours are still answered; older ones only remind you.
- **Each conversation is its own chat in Orca,** so when you are back you can go through who said what, what was replied and what was done, one by one.

As in Copilot, the bot can use your DingTalk sign-in on this computer by itself. The rules above cover what is sent through the plugin; what the bot sends on its own the plugin cannot stop, it can only find out afterwards and tell you. So choose a bot you trust.

| Next to the switch it says | What to do |
|---|---|
| Another program on this computer is already receiving these | "Direct messages", "Group messages" and "@mentions" cannot be received by two programs at once; they would take each other's messages. Stop the other one first, then click "Retry" |
| Couldn't check whether another program is receiving these, so this stays off for now | Click "Retry" |
| 该组织未开通此事件 (DingTalk's own words: this organisation has not enabled this event) | The company has not enabled this kind. Ask your DingTalk admin, and click "Retry" once it is enabled. The other kinds are not affected |
| No DingTalk mailbox | This account has no DingTalk mailbox, so mail cannot be received |
| Can't connect to DingTalk. Retrying automatically | Check the network; it reconnects by itself. It is the same right after the computer starts, before the network is up; there is nothing to click |
| It says it will retry at a certain time | DingTalk's tool does not allow another try before that time, so clicking "Retry" earlier does not help. It tries by itself when the time comes |
| DingTalk sign-in expired. Scan the QR code to sign in again | Sign in again in the panel |

If "Recent issues" says "Another program on this computer is receiving these too, so both may miss some", another program started receiving after you turned this on. The plugin does not stop by itself; close one of the two.

## AI skills

They teach the AI tools on this computer how to use DingTalk. **They are not installed by default.** Click "Install" at the top of "Other settings" on the settings page, and two sets are installed at once:

| Skill | Where it comes from |
|---|---|
| `orca-dingtalk` | Comes with the plugin. It teaches AI tools to look up the messages stored on this computer and to answer letters that come from DingTalk |
| Those whose names start with `dingtalk-`, 16 at present | Come with dws. They teach AI tools to look up the calendar, send messages, write documents and so on. If the computer has no dws yet, they are installed once it has |

- **Where they go:** `~/.agents/skills`, and also `~/.claude/skills` if there is a `~/.claude` folder. The settings page lists every location.
- **A skill of the same name that is already there is left alone,** and the settings page says so.
- **Removing:** click "Remove". Only what the plugin put there is taken away. Anything that was changed after it was installed is not taken away either; it stays where it is.
- **They are taken away whenever the plugin stops,** and put back the next time it starts. Disabling, uninstalling and closing Orca all count as stopping.
- **Deciding in advance:** write `{"install": true}` or `{"install": false}` into `~/.dingtalk-orca/ai-skill.json`, and the plugin follows it when it starts. Without this file, nothing is installed.
- **Upgrading from 0.4.2 or earlier:** the `orca-dingtalk` that was installed automatically is taken away; click "Install" if you want it. The old skills whose names start with `dingtalk-` are left alone, because the plugin cannot tell whether it installed them or you did; delete them from the two folders above yourself if you do not want them.

## Reading the panel

Each bot has a row: the dot is its state, and after the arrow is the DingTalk robot it is connected to. A newly created bot appears by itself, without refreshing. Only the bots on this computer are shown; for bots on another computer, install the plugin in the Orca on that computer and connect there.

A green dot means all is well. Hover over the dot to see how long it has been connected and when the last message came in. Anything else is described in a few words; click them for the reason and what to do:

| State | Meaning |
|---|---|
| Reconnecting | The connection to DingTalk dropped and is being re-established automatically. When the network drops suddenly, this usually shows within about half a minute. Messages people send during this time are not received, and cannot be filled in later |
| Not receiving | DingTalk does not let this robot connect. It tries again by itself after a few minutes, or click "Retry now" |
| Reconnect | The robot was deleted in DingTalk, its key was changed, or this computer does not have its key. Click "Reconnect" and scan again |
| No owner | It is not yet known who the owner is, see [The owner](#the-owner) |
| Bot deleted | This bot has been deleted in Orca and only the connection is left. Click "Disconnect" if you no longer want it |
| Bot paused | The bot is paused in Orca. Messages that arrive now are not handled; the sender is asked to send again once it resumes |
| Check failed | Most likely there is no network. Click "Retry now" |

The yellow number at the top right is how many things need attention now.

- **"Copy invite":** copies a short text that tells colleagues how to find this robot and how to add it to a group.
- **"Copy ID":** copies the robot's ID, which only programs need.
- **"Settings", "More settings":** open the settings page in a browser. It opens only on this computer; after Orca is closed or the plugin is updated, open it from the panel again.

- **The block at the bottom left:** says which mode is on and which bot it goes to. Click it to change the mode, see "Personal events: let a bot watch DingTalk for you" above.

**Disconnecting:** click "Disconnect", then "Disconnect" again to confirm. This deletes the connection, the key and its message records on this computer. The robot still exists in DingTalk; delete it under "应用开发" (app development) in the [DingTalk developer console](https://open-dev.dingtalk.com) if you no longer want it.

## Using it in DingTalk

- **In a direct message,** just say it. **In a group,** add the robot to the group first, then @mention it.
- A run of messages is combined into one matter. If the bot thinks you have not finished, it waits 60 seconds; if nothing more comes, it answers what it has.
- It can read the pictures and files you send, and sees which message you quoted. Whether it gets files sent in a group depends on whether DingTalk passes them on.
- It does not answer if you only say things like "Are you there", "OK" or "thanks".
- You can ask it for pictures and files, simply by saying "send me that picture". See "Sending pictures and files" below.
- If the other person says something else before it has finished answering, the answer starts with "Replying to "…"".
- The same conversation is handed to the bot at most 20 times in 10 minutes; beyond that the other person is asked to wait a while.
- A message has to be answered within about 90 minutes; after that DingTalk no longer lets the answer be sent, and "Recent issues" says so.
- **Messages are not received while Orca is closed,** and cannot be filled in after it opens.

### Sending pictures and files

| | |
|---|---|
| What can be sent | Only what is in this bot's own folder. Its settings, notes and skills, and anything whose name starts with a dot, are not sent |
| Who can ask | The owner and the people on the list. On the settings page this can be changed to the owner only |
| Which kinds | Pictures: jpg, png, gif, bmp. Files: pdf, doc, docx, xlsx, zip, rar. This is DingTalk's rule; for anything else the bot can make a zip first |
| How large, how many | Up to 20 MB each, at most 5 at a time |
| In a group | Sent to the group, where **everyone in the group can see it** |

If something could not be sent, the other person is told which one and why. If "Recent issues" says there is no permission, open the robot's app in the [DingTalk developer console](https://open-dev.dingtalk.com) and enable the item it names under "权限管理" (permission management).

**One case that cannot be stopped:** the bot itself can read files elsewhere on the computer. If someone talks it into first copying a file into its own folder, the plugin cannot tell the difference. The letter tells it not to do this, but that is no guarantee. So for colleagues, choose a dedicated bot.

Each DingTalk conversation corresponds to one chat of this bot in Orca. Open it to see what the other person said and what was sent back.

**The bot's tab bar gets one more tab, "DingTalk".** It receives the answers, so please do not close it. Closing it does no harm, though: for the message that is waiting, the other person is asked to send it again, and a new tab opens by itself when the next message arrives.

The plugin does not change the bot's settings, and adds nothing to its tools or connectors.

## Choosing a bot

**Anyone who talks to this robot is in effect using this bot's access.** Orca's bots all act on the computer with your account and can use whatever you are signed in to.

- If only you use it: any bot will do.
- For colleagues: choose a separate, dedicated bot. Do not connect the one that can see your calendar, your mailbox and all your projects.
- Which tools it has, whether it must ask you before acting, and which projects it can enter are all in this bot's settings in Orca. Remove what it does not need.
- For what colleagues send, the plugin reminds the bot not to look things up with your own DingTalk sign-in, and anything that needs approval becomes an item for you to approve in Orca. This is a reminder, not a barrier.
- Telling the bot "do not talk about my schedule" is not reliable. If it can see it, it may say it.

## Settings for each connection

Once connected, click "Settings" in that row to open the settings page. Everything has a default and works without changes; a change takes effect at once.

| Setting | Default |
|---|---|
| Who can ask it to send files: "Only you" / "You and the list" | You and the list |

The list only governs sending files; everyone else gets text only. The list is shown below only when "You and the list" is chosen.

**Adding someone to the list:** first ask them to send the robot a message in DingTalk. Their name then appears under "Messaged it recently"; click "Add". You cannot type a name in, because only the identity DingTalk gives is reliable.

### Who can reach it, and what to do when colleagues cannot find it

**It answers anyone who can find it in DingTalk.** What you say it does directly; for what others say, anything that needs approval becomes an item of yours in Orca. It uses the DingTalk sign-in on this computer, so think about whom you give it to, see [Choosing a bot](#choosing-a-bot).

Whether it can be found is managed in DingTalk, where it is called the visible range ("可见范围"). A newly created robot can be found only by the person who created it; to widen or narrow that, ask your company's admin to change it in DingTalk. The plugin only reads it and never changes it.

Where to look: the settings page has a row "Who can find it in DingTalk". Click "Refresh" next to it to check once. After it has worked once, it is checked by itself on every start and whenever the settings are opened.

| It says | What to do |
|---|---|
| Whole company | It is already open. If colleagues still cannot find it, check that they search for the right name |
| Not checked yet | Click "Refresh" |
| Only you; a number of people and departments; Not opened to anyone else yet | For more colleagues to find it, ask your company's admin to open it up in DingTalk |
| Not published yet | Ask your company's admin to publish it and open it up in DingTalk |
| Others can't find it (hidden in DingTalk) | Ask your company's admin to look at its visible range settings |
| Not found | This robot's app cannot be seen in the company you are signed in to |
| Can't read | The reason follows; deal with it, then click "Refresh". When it says "DingTalk needs your authorization first", a DingTalk authorisation page opens; agree there. That page opens only when you click "Refresh", or right after you connect a robot by scanning |

**Upgrading from 0.4.2 or earlier:** those versions let you choose "owner only" or "the owner and people on the list" in the plugin; that choice no longer exists. If you had chosen one, "Recent issues" has an entry about it. If you do not want certain people to reach it, ask your company's admin to narrow it in DingTalk.

## Manual connection: using a robot you already have

This is only for people who have a robot ID and key. At the bottom of "Robot connections" on the settings page, open "Already have a robot ID and key? Connect manually", choose a bot, and fill in the robot ID and key. They are in the DingTalk developer console → 应用开发 (app development) → the app → 凭证与基础信息 (credentials and basic information), where they are called Client ID and Client Secret. The app needs the robot ("机器人") capability, with the message receiving mode set to Stream ("Stream 模式").

After connecting, the owner has to be recognised once, see below.

## The owner

This is needed only when the panel says "No owner", which happens with a manual connection, when someone else scanned for you, or when the computer is not signed in to DingTalk. Until the owner is recognised, everyone who speaks is treated as a colleague.

1. If the computer is signed in to DingTalk, send the robot a direct message from the same account, and it knows you.
2. If it is not signed in, or you are not recognised (for example because the robot is in another company), click "Settings" in that row, then "Get phrase", and send the phrase to the robot in a direct message from your own DingTalk.

Once recognised, it is settled, and stays so whoever signs in on the computer later. Connections made with 0.3.3 or earlier are checked once more after the update: at that time the person who scanned became the owner directly; if that person is in the same company as the account signed in on the computer but is not the same person, they are treated as a colleague instead. The list is not changed.

## Language

The interface comes in English and Chinese. By default it follows the language Orca itself is set to (not the operating system's). To switch: settings page → "Other settings" → "语言 / Language", and choose "跟随 Orca / Follow Orca", "中文" or "English". The change applies at once, with no restart.

- **What switches:** the panel, the settings page, the status bar, error messages, the letters the plugin writes to your bot, and the replies the robot sends to colleagues by itself. What was already sent or recorded is not changed.
- **What does not:** the logs (always Chinese), the AI skill files, and your own content (messages, group names, bot names). Text that comes straight from dws or DingTalk also stays in Chinese.
- **How Autopilot recognises "commits you to a payment, a price, a contract or a staffing decision":** it looks at the words in what the bot wants to send, in Chinese and in English, whichever language the interface uses.
- **Command names:** the commands in Orca's search box are written in both languages, for example "钉钉：打开面板 / DingTalk: Open panel".
- **Upgrading from 0.5.0 or earlier:** until you open the panel, Chinese is used; once the panel has been opened, it follows Orca's language. On a new computer where the panel has never been opened, the operating system's language is used at first.

## Other optional settings

| Setting | Name | Default | Where to change it |
|---|---|---|---|
| Pause that ends a run of messages | `quietSeconds` | 4 seconds | Settings page |
| Longest wait for an unfinished message | `holdSeconds` | 60 seconds | Settings page |
| Most handoffs to the bot per chat in 10 minutes | `askLimit` | 20 | Settings page |
| Keep messages and attachments for | `keepDays` | 7 days | Settings page |
| Keep personal events (your own messages, mail and so on) for | `personalDays` | 180 days | Settings page |
| Direct messages, @mentions, approvals, meetings: wait before sending to bot | `urgentSeconds` | 15 seconds | Settings page |
| Calendar, to-dos, mail, other group messages: send together every | `slowMinutes` | 5 minutes | Settings page |
| Autopilot: most replies per chat per hour | `autoLimit` | 5 | Settings page |
| Largest attachment | `maxFileMB` | 20 MB | Settings page |
| Interface language: `auto` follows Orca, `zh` Chinese, `en` English | `language` | `auto` | Settings page |
| Keep logs for | `logDays` | 14 days | Config file |
| DingTalk API address | `apiBase` | DingTalk's official address | Config file |
| DingTalk address for QR codes and file transfer | `scanBase` | DingTalk's official address | Config file |
| Location of the Orca command | `orcaCli` | Found automatically | Config file |
| Location of the dws sign-in tool | `dwsCli` | Found automatically; if it is not found, you are asked whether to download it | Config file |
| Address for downloading the sign-in tool | `npmBase` | A China mirror of npm | Config file |

Settings in the config file go under `options`, for example `"options": { "logDays": 30 }`. After changing it, choose "钉钉：重新检查设置 / DingTalk: Recheck settings" in Orca's search box.

## Permissions, privacy and local data

**The permissions asked for at install time** should be exactly two:

| Permission | Why |
|---|---|
| Run its own program on your computer as you | To stay connected to DingTalk, hand messages to the bot and fetch its answers |
| Keep secrets in its own encrypted file | To store robot keys and the temporary reply addresses DingTalk gives |

It also adds one panel, two commands and one status bar item.

**The bot works with your account.** Everything the plugin and its bots do runs as you on this computer. Anyone who can message the robot is in effect using that bot's access, so choose a separate bot for colleagues, see [Choosing a bot](#choosing-a-bot). The limits described in this guide cover what goes through the plugin. A bot can also use your DingTalk sign-in directly, and the plugin cannot stop that.

**Where it connects:** DingTalk's servers, and `registry.npmmirror.com` only when you agree to download `dws`. The plugin has no server of its own and sends no usage data. The bot you choose sends what it reads to its own AI provider.

**What is stored on your computer:**

| What | Where (`~` is your user folder) | When you uninstall the plugin |
|---|---|---|
| Settings, robot message records, attachments, logs | `~/.dingtalk-orca` | Kept |
| `dws`, if the plugin downloaded it | `~/.dingtalk-orca/bin` | Kept |
| Your personal events: messages, mail, calendar and so on, for 180 days | `~/.dws/orca-dingtalk` | Kept |
| DingTalk sign-in, managed by `dws` | `~/.dws` | Kept |
| Robot keys | Orca's encrypted secret storage | Deleted |
| AI skills, if you installed them | `~/.agents/skills`, and `~/.claude/skills` if `~/.claude` exists | Taken away |

What each file in `~/.dingtalk-orca` is, see [Where things are stored](#where-things-are-stored) below.

**About `dws`.** If the computer already has one, it is used. Otherwise you are asked whether to download version 1.0.74. Its SHA-512 is written in the plugin; if the download does not match, nothing is saved. It is not added to the system's PATH.

**About the AI skills.** They teach the AI tools on this computer how to use DingTalk. They are **not installed by default**; they are installed only when you click "Install". Which ones, where they go and how to decide in advance is in [AI skills](#ai-skills) above.

**Upgrading from 0.4.2 or earlier.** Those versions installed the skills and `dws` without asking. The old `orca-dingtalk` is taken away. The old skills whose names start with `dingtalk-` stay, because the plugin cannot tell who installed them; delete them yourself if you do not want them. If the plugin's logs show that it was the one that put `dws` in `~/.local/bin`, it asks whether to delete that copy.

**To remove everything:** follow [When you stop using it](#when-you-stop-using-it) below step by step. The robots you created stay in DingTalk; delete them in the [DingTalk developer console](https://open-dev.dingtalk.com) if you no longer want them.

## Where things are stored

Everything is in the `.dingtalk-orca` folder under your home folder, which only you can open. The plugin's own folder contains only code.

| Location | What is in it |
|---|---|
| `config.json` | Settings. No keys |
| `data/` | One folder per connection: message records, attachments, progress |
| `logs/` | Logs, one file a day, with keys masked |
| `issues.json` | Recent issues, and when they recovered |
| `last-run.json` | When it last started and how it stopped, used to explain why it restarted |
| `ai-skill.json` | Whether to install the AI skills. Absent until you click one of the buttons |
| `skill.json` | Where the skills were put, used when taking them away. Gone once they are taken away |
| `dws-skills/` | The skills that come with dws, extracted here and then linked into the skill folders |
| `bin/` | The dws the plugin downloaded |

Robot keys and the temporary reply addresses DingTalk gives are not here. They are in Orca's secret storage, encrypted by the system keyring. When the keyring cannot be used, the plugin stops and says so; it does not save keys as files.

**To use a different location:** make `.dingtalk-orca` a link to somewhere else. The code also reads the environment variable `DINGTALK_ORCA_HOME`, but Orca does not pass it on when it starts the plugin, so for now it is only useful in the automated tests.

Your own received messages, mail, calendar and so on are not here; they are in `.dws/orca-dingtalk` under your home folder.

## Requirements and known limits

- Orca 1.4.323 or later with at least one bot, and DingTalk on your phone.
- To sign in, your company must first enable "CLI data access" ("CLI 数据访问权限") in the DingTalk admin console. This is DingTalk's rule for `dws`. If it is not enabled, you can send a request to the admin on the spot while signing in.
- Tested on Linux. Handling of `PATH`, and keeping DingTalk's authorisation page from opening by itself, have not been tried on real Windows or macOS computers.
- Copilot has been used with one real account, on Linux.
- Autopilot has only been tested with a simulated DingTalk, never with a real account. The same goes for "contacting a colleague in your company in your name", new in 0.6.1: the directory check and the direct message by staff ID follow `dws`'s own command reference and have not been run on a real account.
- Sending pictures and files has only been tested with a simulated DingTalk.
- "Who can find it in DingTalk", new in 0.5.0, has not been run on a real account.
- The English interface, new in 0.6.0, has only been looked at in an isolated Orca with a simulated DingTalk, not with a real account. `dws` itself always runs in Chinese, so text that comes straight from `dws` or DingTalk stays in Chinese.
- With Copilot or Autopilot on, each company uses about 200 MB of memory.
- Messages sent to the robot while Orca is closed are not received later either.

## When something goes wrong

**Checking the version:** at the top of the panel and at the top left of the settings page, the version installed on this computer is written after "DingTalk", for example `v0.6.1`.

First look at the yellow number at the top right of the panel and at "Recent issues" on the settings page; both give the reason. If that is not enough, read the day's log in `logs/`: every connection to DingTalk and every question to Orca is recorded with who was contacted, how long it took and how it failed. The logs do not contain chat content, only how many characters. Sending a file records who asked, which file, how large, and whether it worked. Every start of the plugin records why it started this time: Orca was reopened, a file changed, it was reinstalled, or it hit an error itself.

When there is no answer, check in this order: is the dot in the panel green → hover over the dot and see whether the time of the last received message has moved → is there a yellow number → look at this bot's chat in Orca.

## When you stop using it

**Delete first, then uninstall.**

1. Click "More settings" at the bottom of the panel, and under "Accounts and data" click "Delete all settings and records", tick the boxes, then click "Delete all". Connections, keys, settings, message records, attachments, logs and the AI skills are all deleted, and the "DingTalk" tab is closed. Your own received messages, mail and so on are deleted only if you tick "Also delete saved personal events".
2. If you do not want to keep the DingTalk sign-in, sign out in the panel first. The sign-in and dws's own files are in `~/.dws`.
3. In "Other settings", click "Remove" for the dws the plugin downloaded.
4. Uninstall the plugin: run `orca plugin uninstall duoweitree.dingtalk`.
5. The `.dingtalk-orca` folder left under your home folder can simply be deleted.
6. Delete the robots you no longer want in the DingTalk developer console. The plugin does not delete them for you.

**If you uninstall directly:** the plugin itself, the robot keys and the AI skills it put in place are deleted. Settings, message records, attachments, logs and the dws the plugin downloaded are still in `.dingtalk-orca`; simply delete that folder.

If the plugin happens to be stuck while it is being uninstalled, the skills may not be taken away, and broken links are left in `~/.agents/skills` and `~/.claude/skills`. They do no harm; delete them by hand. On Windows, where links may not be possible and copies are used instead, folders are left behind.

## For people changing the code

Run `npm install` and `npm run types` first, then check types with `npm run typecheck`. Automated tests: `npm test`. One of them specifically checks that no account, personal name, ID, path or port is hard-coded in the code.
