# Flow Cards

A swipe-through reviewer for your [Anki](https://apps.ankiweb.net) cards that runs in any modern browser and installs like an app on iPhone, Android, Windows, macOS and Linux.

It reads your due cards from Anki desktop through the **AnkiConnect** add-on and works offline once the day's cards are downloaded. Every answer is written back to Anki's real scheduler, so your progress stays in Anki and syncs to AnkiWeb, AnkiMobile and AnkiDroid as usual.

**No computer?** It also works on a phone alone: import an Anki deck file and it schedules your cards itself and keeps your progress on the phone. See [On a phone with no computer](#on-a-phone-with-no-computer).

**Use it here:** <https://milo-griffiths.github.io/AddictiveFlashcards/>. You don't need to install or build anything, or have an account. The page only ever talks to *your own* Anki.

| Gesture | Action |
|---|---|
| Tap, or swipe ↑ | Flip the card |
| Swipe ↑ | Good |
| Swipe → | Easy |
| Swipe ← | Again (the card comes back after its learning step) |
| Swipe ↓ | Hard |
| ↶ (top right) | Undo the last answer(s), up to ~12 s after each swipe |

**Warm-up.** Each session (the first cards after an hour or more away) opens with up to three cards you know well, marked *Warm-up*, then carries on in the usual order. They're picked from the cards already due today: ones with an interval of 3 weeks or more and at most one miss first, then ones with a week or more and none. So you never get extra cards, and the daily limits and Anki's schedule stay as they are. If none of today's cards are that well known, there's no warm-up.

**Echo cards.** A card you miss normally comes back in the same session through Anki's learning steps, and getting it right then is enough. If the steps won't bring it back before the session ends (a long step, or a deck with none), it's shown once more after your last card, marked *Echo*, so you finish on a right answer. Miss it again and it stays until you get it. An echo is only practice: it isn't sent to Anki or counted in your reviews, and the card still comes back when Anki says.

On a computer you can use the keyboard: **Space** flips, **arrow keys** grade, **Z** or **Backspace** undoes, **E** opens the explanation, and **R** plays the card's sound again.

As you drag, the card shows the grade and the next interval Anki would give it. A streak of correct answers builds a combo (×N) with bigger particle bursts. Every 5 in a row is a milestone with its own effect and sound, each grander than the last: ×5 a comet, ×10 fireworks, ×15 lightning, ×20 a supernova, ×25 a galaxy bigger than the screen (stars fall in from far off, the arms turn, and in most themes a second galaxy collides with it), ×30 an aurora, ×35 a wall of fire, ×40 a thunderstorm, ×45 a meteor storm, and ×50 the legendary rainbow finale (the card's border turns rainbow from then on). Past 50 the cycle starts again, stronger each lap. Losing a streak hurts in step with it: under 5 the combo just drops off the header. From 5 the number cracks in two, from 10 it shatters like glass, from 20 a black hole swallows it, from 35 it burns to ash, and at 50 or more the screen cracks, the colour drains away and the number glitches apart ("Legend fallen"). After a big loss, the explanation waits for the animation to finish before opening.

---

## What you need

- **Anki desktop** on a Windows, macOS or Linux computer, with the **AnkiConnect** add-on. Anki must be open whenever you want to download cards or send answers. In between, you can review offline.
- A **browser** on the device you'll review on: Safari, Chrome, Edge or Firefox.
- To review on a **phone, tablet or another computer**, you also need [Tailscale](https://tailscale.com) (free), so that device can reach Anki securely. See step 2.

There's a **demo deck** in settings (⚙︎ → *Try demo deck*) if you just want to see how it feels first.

No computer? Skip all of this and see the next section.

---

## On a phone with no computer

You only need the phone and a deck file. Nothing to install from the App Store, no account.

### Setting it up on an iPhone

1. **Open the app in Safari:** go to <https://milo-griffiths.github.io/AddictiveFlashcards/>.
2. **Add it to your Home Screen:** tap the **Share** button (the square with an arrow), scroll down, tap **Add to Home Screen**, then **Add**. Open it from the new **Flow** icon from now on. This matters: Safari can clear a website's saved data if you don't visit it for a while, but it keeps everything for apps on the Home Screen.
3. **Get a deck file** and save it to the Files app:
   - A friend who uses Flow can send you theirs: in settings they pick the deck and tap **Share**, then **Send**, and choose AirDrop, Messages, WhatsApp or anything else. See [Sharing a deck](#sharing-a-deck).
   - Someone with Anki on a computer can send you one: in Anki, **File → Export…**, choose **Anki Deck Package (.apkg)**, tick **Include scheduling information** if you want their progress too, and send it by AirDrop, Messages or email. On the iPhone, open it and tap **Save to Files**.
   - Or download a free shared deck from [AnkiWeb](https://ankiweb.net/shared/decks): open a deck, tap **Download**, and it goes to **Files → Downloads**.
   - Or make your own list: a text or CSV file (from Notes, Numbers, Google Sheets, or a Quizlet export) with the question, a tab or comma, then the answer, one card per line.
4. **Import it:** open Flow. The first time, settings open by themselves with **On this phone** picked (otherwise tap ⚙︎ and choose **On this phone**). Tap **Import a deck file**, pick the file, and wait a moment. Close settings and start swiping.

To add more decks, tap ⚙︎ → **Import another deck**. Importing a newer copy of a deck you already have only adds the new cards and updates changed ones; your progress is kept. **Remove** (tap it twice) deletes a deck and its progress from the phone.

### How it works

- Cards are scheduled on the phone with **FSRS**, the same scheduler Anki uses, with Anki's default settings. Answers work exactly as with Anki: Again and Hard bring a card back after its learning steps (1 and 10 minutes for new cards), and Good / Easy push it out by days or months. Settings → **New cards** and **Review cap** set the daily limits.
- If the deck file came with scheduling information, cards carry on from where they were in Anki.
- Everything works the same as with Anki on a computer: stats, practice, search, learn-by dates, suspending, reports and reminders. Reports and suspended cards are saved on the phone.
- Pictures and sounds on cards are imported. Video isn't (the app doesn't play it), and **Image Occlusion** cards are left out because they need Anki's own drawing code.
- Your progress stays on the phone and doesn't sync anywhere. Deleting the Home Screen app, or clearing Safari's website data, deletes it.
- You can switch between **Anki on a computer** and **On this phone** in settings at any time. Each keeps its own cards, progress and stats.

### Sharing a deck

Settings → **Decks and topics** → pick a deck under **Which deck**, then go to Settings → **Share decks** → **Share “…”**. Flow packs that deck's cards, explanations, key-word notes and pictures into one Anki file (.apkg); then tap **Send “….apkg”** to open the share sheet (on a computer it downloads instead). Your schedule, answers, stats and reports stay with you: in the file every card is new. Suspended cards are left out.

Your friend saves the file, opens Flow, and taps ⚙︎ → **Card source** → **On this phone** → **Import a deck file**. It also imports into Anki itself. Each card is sent as it looks in Flow (its question and its answer), so it works whatever note type it came from. If you edit the deck and share it again, importing the new file updates the text of the cards your friend already has and keeps their progress.

**By QR code, link or code:** once the deck is packed, tap **Make a QR code**. In Flow, your friend goes to Settings → **Share decks** → **Scan a QR code**, or types the 8-letter code shown under it. **Send link** sends a link instead. On an iPhone, a link (or a QR code scanned with the Camera app) opens in Safari, which can't add cards to the Home Screen app, so it shows the code to type there.

A deck shared this way is stored on the reminder server (below) for 30 days, and anyone with the code can add it. **Stop sharing** deletes it straight away. Sharing the same deck again updates it under the same code. Decks over 24 MB can only go as a file. Anything in a received deck that could run as code (scripts, event handlers) is taken out before it's added.

---

## Setup

### 1. Install AnkiConnect and allow the app

1. In Anki: **Tools → Add-ons → Get Add-ons…**, enter code **`2055492159`**, then restart Anki.
2. **Tools → Add-ons →** select *AnkiConnect* **→ Config**. Add the address you'll open the app from to `webCorsOriginList`. For the hosted version:

   ```json
   "webCorsOriginList": ["http://localhost", "https://milo-griffiths.github.io"]
   ```

   The entry is the site's *origin*: scheme, host and port, with no path. If you run your own copy (option B below) or your own fork, add that origin instead, e.g. `"http://localhost:8000"` or `"https://yourname.github.io"`. The port must match exactly.
3. Click **OK** and **restart Anki** so the change takes effect.

### 2. Connect the app to Anki

Pick whichever fits how you want to review.

#### A. On the same computer as Anki (simplest)

Open the hosted app in your browser, then open settings (⚙︎), tap **Card source** and set **Your computer's Anki address** to `http://localhost:8765`. Choose **Connect**.

Most browsers allow an https page to talk to `localhost`. Some ask you to allow access to devices on your local network, which you should allow. If it still says it can't reach Anki, use option B, which always works.

#### B. Run your own copy on the computer (works everywhere, offline-friendly)

The app is plain HTML, CSS and JavaScript with no build step, so any static file server works.

1. Download this repository (green **Code** button → **Download ZIP**, then unzip), or run `git clone https://github.com/Milo-Griffiths/AddictiveFlashcards.git`.
2. In a terminal, go into the folder and start a server:

   ```bash
   python3 -m http.server 8000
   ```

   On Windows, use `py -m http.server 8000`, or `python -m http.server 8000` (get Python from [python.org](https://www.python.org) or the Microsoft Store). With Node.js installed, `npx serve -l 8000` also works.
3. Add `"http://localhost:8000"` to `webCorsOriginList` (step 1) and restart Anki.
4. Open <http://localhost:8000> and set the Anki address (Settings → Card source) to `http://localhost:8765`.

#### C. On a phone, tablet or another computer (via Tailscale)

The hosted app uses HTTPS, so phones won't let it call a plain `http://192.168…` address. [Tailscale](https://tailscale.com) gives the computer running Anki a private HTTPS address that only your own devices can reach, from anywhere, not just home Wi-Fi.

1. Install Tailscale on **the computer running Anki** and on **your phone** (App Store or Google Play), and sign in to the same account on both.
2. In the [Tailscale admin console → DNS](https://login.tailscale.com/admin/dns), make sure **MagicDNS** is on and **enable HTTPS certificates**.
3. On the Anki computer, open a terminal and run:

   | OS | Command |
   |---|---|
   | macOS | `tailscale serve --bg 8765`. If `tailscale` isn't found (App Store version), use `/Applications/Tailscale.app/Contents/MacOS/Tailscale serve --bg 8765` |
   | Windows | `tailscale serve --bg 8765` in PowerShell or Command Prompt |
   | Linux | `sudo tailscale serve --bg 8765` |

   It prints an address like `https://my-computer.tailXXXX.ts.net`. That address only works for devices on your Tailscale account.
4. On the phone, open the app, go to settings (⚙︎) → **Card source**, paste that address as **Your computer's Anki address**, and choose **Connect**.

To stop sharing later, run `tailscale serve --https=443 off` (or `tailscale serve reset`).

> **Security:** `tailscale serve` is private to your own devices. Never expose AnkiConnect to the public internet (for example with `tailscale funnel` or port forwarding) unless you also set an `apiKey` in the AnkiConnect config and enter the same key in the app's settings. Otherwise anyone could read and edit your collection.

### 3. Install it like an app (optional)

| Device | How |
|---|---|
| iPhone / iPad | Open the app in **Safari** → Share → **Add to Home Screen** |
| Android | Open it in **Chrome** → ⋮ menu → **Add to Home screen** / **Install app** |
| Windows, macOS, Linux | In **Chrome** or **Edge**, click the install icon in the address bar (or ⋮ → *Install Flow Cards*). Firefox and Safari on desktop just use it as a normal tab. |

Installed, it opens full-screen and keeps working offline.

---

## Settings

Settings is a list of pages in four sections. Each row shows one line saying how it's set; tap it to open its page, and the arrow at the top goes back to the list. **Find a setting** at the top searches every setting by name or by a similar word ("dark", "haptic", "notification"), and tapping a result opens its page with that setting marked. Every change saves straight away, and anything that changes which cards you get (deck, daily numbers, the Anki address) fetches the day's cards again when you close Settings.

| Page | What's in it |
|---|---|
| **Cards** | |
| **Card source** | **Anki on a computer** (through AnkiConnect) or **On this phone** (decks imported on the phone, see above; switching keeps each one's cards and progress separate). For Anki: **Your computer's Anki address** (see step 2), a **Password** (only if you set `apiKey` in AnkiConnect) and **Connect**, which checks the address and loads your cards. For the phone: **Import a deck file** (an Anki `.apkg` / `.colpkg`, or a text / CSV list; Remove, tapped twice, deletes a deck and its progress). |
| **Decks and topics** | **Which deck** (one, several or all) and what **Topics come from**. |
| **Study without Anki** | **Keep the whole deck on this phone**, or how many weeks ahead each sync downloads (see [below](#up-to-four-weeks-offline)). Only with Anki on a computer. |
| **Share decks** | Add a friend's deck by code or QR code, and share yours. |
| **Studying** | |
| **Cards each day** | **New cards a day** and **Most reviews a day**: upper limits for the day. With Anki, its own daily limits from your deck options also apply; on the phone these are the limits. If you don't finish a day's reviews, the next day starts with cards you got wrong lately, then the ones waiting longest, so every card gets its turn. **Mix topics in new cards** deals new cards round-robin across topics. |
| **Goal and reminders** | Daily goal: finish today's cards (default), or a number of reviews. Reaching a number gets a small celebration, and reminders say how far off it you are. **Remind me at / And again at**: when the daily reminder comes (see below). |
| **Explanations** | **Show the explanation by itself** after Hard or Again (default), after Again only, or never. **Not if I already read it for that card** (on by default). The **"In words" reading speed** slider shows once one of your cards has a written reading. Each piece is timed by the syllables it takes to say, symbols and numbers included. |
| **Look and sound** | |
| **Look** | **Theme:** Classic (the original dark look), Paper (an index card on cream paper), Print (black and red on warm white), Terminal (amber monospace), Graphite (a quiet flat dark), Chalk (a blackboard), Blueprint (white line work on a blue grid), Riso (pink and blue risograph), Letterpress (ink pressed into card stock), Status (a glowing game status window), LCD (an old green handheld screen) or Cork (a sticky note on a cork board). Changes at once. **Effects:** **Celebrate streaks and comebacks** (the milestone effects, and a small one-time flourish when you get right a card you've missed 3 or more times, after 4 or more days away), **Slow changes** and **Wear and tear**. |
| **Sound and vibration** | Sound (on iPhone it follows the silent switch), **Play sounds on cards by themselves** (see [Maths, sounds and colours](#maths-sounds-and-colours-on-cards)), and Vibration and how strong (needs Android, or iOS 18+). |
| **Maths and code** | Maths layout and code colours for each topic, tag or deck. |
| **Keep it safe** | |
| **Back up your progress** | Make or restore a backup file, and **Back up to AnkiWeb after studying** (asks Anki desktop to sync with AnkiWeb after your answers are sent). |

## Daily reminders

A notification at the time you choose, written on the phone from what it knows about today: how many cards are due, roughly how long they'll take, your day streak, and the nearest learn-by date. Once today's goal is done, that day's reminders are skipped. The Home Screen icon also shows how many cards are left today.

On iPhone this needs iOS 16.4 or later, and Flow added to the Home Screen and opened from there. Then **Settings → Goal and reminders → Turn on reminders**, and allow notifications. **Send a test** checks it works. That's all a phone needs, so it works the same for anyone using your copy of Flow.

### The reminder server (once, for whoever hosts Flow)

A static site can't send notifications, so a small free server in `worker/` sends them. It runs on Cloudflare's free plan and keeps only each phone's push address, reminder times, time zone and whether today's goal is done. The only cards on it are decks someone chose to share by QR code, for 30 days (`MAX_DECKS`, default 30, caps how many at once).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Milo-Griffiths/AddictiveFlashcards/tree/main/worker)

1. Tap the button, and sign up or sign in to Cloudflare (free). Connect GitHub when it asks: it copies the server into a new repo of yours.
2. Keep the defaults and tap **Create and deploy**. It makes the storage and the hourly schedule by itself.
3. Copy the address it gives you (`https://addictiveflashcards.<you>.workers.dev`) and put it in `REMIND_SERVER` at the top of `remind.js`.

If you host Flow somewhere other than `milo-griffiths.github.io`, set `ALLOWED_ORIGINS` in the Worker's settings to your site. `MAX_PHONES` (default 20) caps how many phones it sends to.

## Up to four weeks offline

Open the app once while Anki is reachable, and it downloads the whole day's cards, including learning cards due later. After that you can review with the computer closed. Cards you get wrong, and new or learning cards, come back after their real Anki step delay (from your deck options, e.g. 1 min then 10 min). If nothing else is left, they can come up to 20 minutes early, like Anki's "learn ahead". Answers wait on the device and are sent the next time Anki can be reached. Anki schedules them as of that moment, so intervals can be off by about a day.

Each sync also downloads **the days ahead**: the reviews Anki has due on each day, plus each day's share of new cards (your daily limit, with learn-by pacing). Each day's cards appear on that day (Anki's day starts at 4am), so you can study without reaching the computer. How far ahead is set in Settings → Study without Anki → *Study without Anki for up to*: 1 week (the default), 2 weeks or 4 weeks. Longer windows make the first sync a little slower and keep more on the phone. The "All caught up" screen says how many cards are ready for tomorrow.

Syncing is quick: the requests go to Anki together (a sync is a couple of round trips, not dozens), pictures are kept on the phone and only new ones are downloaded, and cards already downloaded that day are only downloaded again if Anki says the card, its note or its note type changed. Pictures that came from the phone are checked against Anki in the background after a sync, so a picture changed in Anki still shows up.

**Offline repeats.** If you answer a card offline and Anki said it would come back within the window (e.g. Good → 3 days), the app shows it again on that day, marked *offline repeat*. New and learning cards that graduate offline come back after the deck's graduating interval (1 day for Good, 4 for Easy by default), cards you relearn come back the next day, and repeats keep coming back with the gap since you last saw them grown roughly the way Anki would (Hard ×1.2, Good ×2.5, Easy ×3.5), so weeks away still keep cards you've seen in rotation. Only a card's first answer is sent to Anki. AnkiConnect stamps every answer with the moment it arrives, so sending two answers for one card at once would wreck its schedule. Repeat answers count in your streak and stats but stay on the device. The next successful sync replaces everything downloaded ahead with Anki's real schedule. The longer you go between syncs, the further Anki's schedule drifts: it only sees each card's first answer, dated the day it arrives, so after a few weeks away some cards come back early or late until a review or two puts them right.

**Settings work offline too.** Everything in Settings and the learn-by dates can be changed with Anki closed, and takes effect at once from the cards already on the phone: a higher new-card number brings later days' cards forward, a lower one moves them back. The new settings are used for a full sync as soon as Anki answers. What has to be downloaded first waits for that: a deck that was never on the phone, or more days ahead. Anki's own daily limit still applies, and Settings says so when it's the lower one. Editing, adding and deleting cards offline needs the whole deck on the phone (below).

The dot next to the cards-left count (top left) shows the state: **green** synced, **blinking blue** syncing, **amber** answers waiting (shown as e.g. **↑3**; on a narrow screen this note is hidden, but the count always shows), **grey** offline. Tap it to sync and see how it's going.

**The Sync box** at the top of Settings says when you last synced, how far a sync has got, or what went wrong and how to fix it. **Check** goes through the connection one step at a time (phone online, address, computer, Anki, speed, storage) and stops at the step that fails. **Details** keeps a log of recent syncs, with a button to copy it. If your computer is asleep or Anki is shut, it says which, and syncs by itself once Anki answers. A sync that loses its connection tries again, and one that was cut short carries on from the cards it already has.

## The whole deck on the phone (no time limit)

Settings → Study without Anki → **Keep the whole deck on this phone** downloads every card of the chosen deck once (then only what changed at each sync) and schedules each answer on the phone exactly as Anki would: the same FSRS or SM-2 maths, your deck's own options (steps, limits, desired retention, FSRS parameters, leeches, burying siblings) and Anki's interval fuzz. You can study for as long as you like with Anki closed, and new days bring in their own due and new cards. While it's on, the days-ahead choice above isn't needed and is hidden.

At the next sync with Anki open, every answer goes back with its real time and the time you took, and each card gets the schedule the phone gave it, so Anki ends up as if you had studied there. Tags, suspends, leech tags and edits go too. It needs a recent AnkiConnect (the one on AnkiWeb). With one too old to take the answers back, the app says so and goes back to the days ahead. Things to know:

- **Reviewed in Anki or AnkiDroid too?** If a card was studied in Anki since the last sync as well as on the phone, Anki's schedule wins and the phone's answer is still added to the card's history. Anki can then give that card one interval a little longer than it would have, once.
- **Cards in their learning steps** (with today's AnkiConnect) send their answers to Anki's history at every sync, but Anki only gets their next date once they leave their steps, usually the same or next day. Until then Anki on the computer shows such a card as it was before, and the Sync box says how many there are. Finish them on the phone.
- **FSRS:** the phone keeps each card's exact memory state. Anki rebuilds it from the review history at the sync (a few thousandths off at most), and nothing in Anki is reset or asks for a full AnkiWeb sync.
- **Editing a card** (the faint pencil on a flipped card) works without Anki too: the card shows the new text straight away and the change goes to Anki at the next sync. If the same note was also changed in Anki after your edit, Anki's change is kept.
- Turning it off sends anything still waiting first, then removes the copy from the phone.

## Maths, sounds and colours on cards

Cards don't have to be written for Flow. These work on any deck:

- **LaTeX:** `\( … \)` and `\[ … \]`, and the older `[$]…[/$]`, `[$$]…[/$$]` and `[latex]…[/latex]`, are drawn with [KaTeX](https://katex.org), chemistry (`\ce{H2O}`) included. It's kept on the phone, so it works offline. A long formula breaks after an = or +, or is made smaller to fit. Anything KaTeX can't read shows as it was written.
- **Sounds:** each `[sound:…]` is a button on the card, and plays by itself when its side comes up (turn that off in Settings → Sound and vibration). They're downloaded with the cards, so they play offline. Text-to-speech tags and video aren't played.
- **Colours:** black text or a white background pasted in from a web page gives way to the theme's own ink. A colour chosen on purpose stays, and is only made lighter or darker as far as it takes to read it.
- **Hints, links and typed answers:** a `{{hint:…}}` field is a button that shows the hint, and a link opens in a new page; neither flips the card. A "type in the answer" card shows the answer when you flip it, with nothing to type.
- **Wide tables** are made smaller to fit the card.
- **Safety:** nothing on a card can run. Scripts, frames and event handlers are left out as the card is drawn, wherever the deck came from. The card itself isn't changed.
- **Fractions:** `n/2` or `1/2` typed as plain text is stacked on cards about maths. Elsewhere two plain numbers stay as typed (120/80, 24/7). A card counts as maths if its topic or deck says so, or its own words or symbols do.

## Proofs on cards

Numbered proof lines on a card (`1 Assume p`, `2 Assume ¬p`, `3 ⊥ by ¬ elimination on 1, 2`, `4 ¬¬p by ¬ introduction on 2, 3`, each on its own line) are lined up with their numbers on the left, and the lines inside an assumption's scope are indented until the rule that discharges it. The app works this out from the rule names and the line numbers they cite, so the card's text in Anki stays as it is. An assumption that's never discharged counts as a premise and isn't indented.

## Topics and practice mode

- **Tags** are chips in the Edit card and New card sheets. × takes one off; typing finds the ones you already use or makes a **New topic** or **New tag**. A card has one topic, so a new one takes the old one's place. Spaces are saved as `_`, since Anki's tags can't hold them.
- **Maths and code for each topic or tag:** tap a tag's name in that sheet, or Settings → **Maths and code**. *Maths layout* (stacked fractions, limits, powers) is Auto, On or Off, and *Code colours* is Automatic (from the topic's name, such as Python), None, a language, or *Mixed, work it out*. LaTeX is always drawn. Your choice applies to every card with that tag; a plain tag beats a lecture, and a lecture beats a topic.
- **Topics** come from note tags of the form `Topic::Name` (e.g. `Topic::Biology`). Tap the **All topics ▾** button at the top to review one topic at a time (it then shows that topic's name). Notes without a topic tag still appear under *All topics*.
- **Lectures:** notes can also carry a lecture tag, `Lecture::<Topic>::<NN>_<Title>` (e.g. `Lecture::C::11_Pointers`). In the **Review** tab, choosing a topic keeps the sheet open and lists its lectures that have cards today, so you can narrow to one (the button then reads e.g. *C · L11*). In **Practice**, picking exactly one topic shows its lectures as chips: pick any number, or none for the whole topic.
- **Lecture map:** the **Map** tab next to Review and Practice shows a tile for every lecture, grouped by topic. A tile fills from the bottom as its cards are learned (out of their first learning steps), and gets darker the bigger the share of its cards you keep missing (Again on two or more days in the last 30). Tap a tile to study the whole lecture. The map is saved on the phone after each sync and counts answers still waiting to be sent, so it works with no connection.
- **Practice:** **All topics ▾** → **Practice** tab. While practising, the button reads **Practice ▾**. Choose **Random**, **Fading** or **Hardest**, pick topics (or none for all), and how many cards (20, 50, 100 or all). **Nothing from practice is sent to Anki**, and today's review stats aren't touched. Again brings a card back a few cards later, Hard a little later. Your review session is parked and comes back exactly as it was when you tap *End practice*. Practised cards are kept on the device, so you can practise them offline later.
  - **Random:** a shuffled set, whether or not the cards are due. You can include cards you haven't studied yet.
  - **Fading:** the cards you're most likely to have forgotten right now, including ones that aren't due yet. It uses Anki's FSRS retrievability (the chance you'd recall the card today): every studied card under 95% is picked, lowest first, and each shows its band (e.g. "fading · under 60%"). Each topic's count shows how many of its cards are fading. Good for the run-up to an exam. The bands are saved, so this also works offline with the cards already on the device.
  - **Hardest:** the cards you've been missing, worst first. Each studied card is scored from its last 12 answers in Anki's review log. Recent answers count most (each older one counts ×0.75), Hard counts as 0.6 of an Again, answers while first learning a card count half, and a card needs several misses to rank high. Cards with no recent misses are left out, and each card shows why it was picked (e.g. "missed 5 of last 6"). The ranking is saved, so this also works offline using the cards already on the device. Since practice isn't sent to Anki, practising a card doesn't lower its score. Answering it well in a real review does.
- **Today's mistakes:** every card you press Again on today (in reviews or practice) is saved on the phone. Once you're caught up, **Replay today's mistakes · N** appears on the "All caught up" screen, and the same button is in the **Practice** tab. It replays them shuffled, as practice, so nothing is sent to Anki. Undoing an Again takes the card back off the list, and the list empties when Anki's day rolls over at 4am.

## Small touches

- **First try:** a new card you get right (Good or Easy) the very first time you see it carries a tiny *1st* in its footer the next time it comes up, that once. Again or Hard first doesn't earn it, and undoing the answer takes it back.
- **Unstuck nudge:** after 30 seconds on a card without revealing it, the key words in its question glow faintly, as a reminder that tapping one opens a hint. Opening one, or revealing the card, stops it. Cards with no key word in the question don't change.

Both are kept on the phone and work with no connection (`touches.js`, `touches.css`).

## Stats and learn-by dates

Tap the **chart icon** at the top (or *See your stats* on the "All caught up" screen). Everything comes from Anki's own review log, so reviews you do in Anki desktop count too. The last result is kept on the device, so the page opens instantly and still works offline (it says how old it is).

The page has three tabs and always opens on **Now**.

**Now**

- **Today:** cards reviewed and the share you got right, your day streak (it glows once you've reviewed today), and what's due today and tomorrow.
- **Lectures to practise:** up to three weak lectures, counting only ones you've mostly started. Tap one to start a random practice round of just its cards.
- **Cards you keep missing:** the cards you've pressed Again on most (3+ times): the top three, with the rest behind **Show all**. Tap one to see it with its explanation.
- **Coming up:** reviews due over the next 7 or 30 days, what tomorrow is made up of, and the busiest day of the 30.

**Topics**

- **Topics:** for each `Topic::` tag, a bar of *known* (next review in 3+ weeks), *learning* and *new*, with the share known, seen, and recalled in the last 30 days. Tap a topic to open it: the card counts, its learn-by date and its lectures. One is open at a time, and it's remembered.
- **Lectures:** inside each topic, how well you know each lecture (from the `Lecture::` tags): the same bar, % known, % recalled in the last 30 days, and how many of its cards you're struggling with (missed 3+ times). A lecture you've seen less than half of shows *"3 of 40 seen"* instead. Tap a lecture to practise just its cards.
- **Learn-by dates:** open a topic to set the date you want to have learned it by. Its new cards are spread evenly over the days until then (the date itself is left for review), so you've seen every one by that day: e.g. 140 new cards and 14 days left is 10 a day. They come first each day, in the order they were added, and count towards your daily new-card limit. Turn on **Weakest lecture first** (under the topics, once one has a date) to deal them from the lecture you know least instead: each lecture's mastery is roughly the average chance you'd recall one of its cards today (FSRS retrievability, with unseen cards counting as 0), so a lecture you've barely started comes before one you mostly know, and untouched lectures follow in course order. Each topic then shows the order when it's open, e.g. *"Weakest first: L7 Pointers (4% known), then L8 Structs, L9 Memory and 3 more"*. It updates on every sync. The topic's row shows its date, opening it shows its daily share, and the top of the Topics list adds every goal together: if they need more than your daily limit, it says so and gives the earliest date that would keep you at your limit. The date box also says how long the topic would take at your usual limit, to help pick a date. Exam dates set before this update became learn-by dates on the same day. Today's cards update when you close the page.

**History**

- **Activity:** a 26-week heatmap and the last 30 days as bars. Tap any day for its count, time and recall. Time studied today, this week and in total. AnkiConnect logs 0 seconds for answers sent from the app, so the app times its own answers (capped at 60 s, like Anki). Older app answers count as about 10 s each.
- **Term in review:** five cards to swipe through for each term: total reviews, longest streak, hardest lecture (lowest recall, at least 10 reviews), most improved topic (recall in the second half of its reviews against the first) and all four together. Once a term ends, a button for it shows on the "All caught up" screen for three weeks, until you open it. Stats lists every term, with the current one as "so far". Terms follow the University of Bristol's dates (`yearTerms` in `recap.js`). The numbers are saved on the phone, so it works offline.
- **How you grade:** how often you pressed Again, Hard, Good and Easy in the last 30 days, with a tip if the mix looks off.
- **Records and goals:** all-time reviews, longest streak and best combo, each with the next goal to reach, and your best day. A small fanfare plays the first time you reach a new goal.

## Explanations (optional)

**Write them in the app.** Flip a card, tap the pencil and fill in **Explanation** under its text (New card has the box too), or tap **Edit it** at the bottom of an explanation that's open. Emptying the box takes the explanation away. It shows at once, works with no connection, and is added to the file below at the next sync without touching anyone else's entries.

Each card can have a short explanation that appears behind an **Explain** button after you flip it, and opens by itself after Hard or Again. Explanations live in **one JSON file in Anki's media folder**, so they sync through AnkiWeb with your collection, and you don't need to change any note type or field:

- File name: `_flowcards_explanations.json` (the leading underscore stops Anki's *Check Media* from deleting it).
- Contents: an object mapping **note IDs** (as strings) to an HTML snippet. Simple tags work best: `<p> <b> <i> <code> <pre> <ul> <ol> <li> <table> <tr> <th> <td>`. Inline `<svg>` diagrams work too: give lines `class="w"`, shapes `class="g"`, and highlights `class="a"`, and they'll follow the app's colours. Tap a diagram to zoom. Anything that could run code (scripts, `on…` attributes, `javascript:` links) is stripped before display.

```json
{
  "1700000000000": "<p>Each comparison <b>halves</b> the search range, so it takes about log₂ n steps.</p>"
}
```

You can find a note's ID in Anki's browser: select a card and open **Card Info** (Ctrl+Shift+I, or Cmd+Shift+I on a Mac). AnkiConnect's `findNotes` action also returns them. To store the file, put it in your profile's `collection.media` folder (Tools → *Check Media* → *View Files* opens it), or send it with AnkiConnect's `storeMediaFile` action. The app picks it up on its next full sync.

**Bad explanation?** At the bottom of the explanation sheet, this tags the note `FlowCards::BadExplanation` in Anki, so you can find ones to rewrite with the search `tag:FlowCards::BadExplanation`. Tap again to remove the flag.

**Mirror cards.** A few definition cards you know well come back later the same day the other way round: you see the answer and name the term (*"In Haskell, what is a functor?"* becomes *"In Haskell, what's the term for this?"*). They're made on the phone from the card's own text, so there's nothing to write and they work offline. Only questions that plainly ask what one named thing is (*What is…*, *Define…*, *What does … mean / do / stand for?*) and whose answer describes it without giving the name away are used. It's a bonus on a day you've already reviewed the card: the grade is never sent to Anki, isn't counted in your stats and can't end a streak. At most 5 a day, only cards with an interval of a week or more, and the same card at most once every three weeks. Turn it off in Settings → Cards each day.

**Suspend a card.** Once a card is flipped, a faint pause button sits beside the report flag (or press `@`, like in Anki). Tapping it takes the card out of today's reviews and the week ahead, and suspends it in Anki on the next sync, using AnkiConnect's `suspend` action. Like answers, it's held back for 12 seconds first, so Undo brings the card straight back. Suspends made offline are sent with your answers. Unsuspend it from Anki's browser (`is:suspended`).

**Report a card.** Once a card is flipped, a faint flag sits in its bottom-right corner. Tap it to report a *Wrong answer*, an *Unclear question*, a *Confusing image* (on cards with a diagram), an *Unhelpful note* (on cards with gold words) or a *Bad explanation*. Each one tags the note in Anki (`FlowCards::Report::WrongAnswer`, `::UnclearQuestion`, `::ConfusingImage`, `::BadNote`, or `FlowCards::BadExplanation`), so `tag:FlowCards::Report::*` finds everything reported. A reported card's flag turns red. Tap an option again to undo. Reports made offline are sent with your answers.

## Interactive cards

Explanations can use three kinds of interaction, all written as plain `data-*` attributes (nothing in a card ever runs code). Notes are the one in use on the deck; step-throughs and switches are available for an explanation that really needs one.

**Step-through diagrams** (in an explanation). Give parts of an inline `<svg>` a `data-step`, and the app adds **‹ 1 / 4 ›** buttons under it. On a computer, ← and → step too.

| Attribute | Shows the part |
|---|---|
| `data-step="2"` | from step 2 on |
| `data-step="2-3"` | on steps 2 and 3 only |
| `data-step="-1"` | on step 1 only (e.g. an old value that gets replaced) |
| `data-say="…"` | captions the step this part starts on |

For text, wrap the steps in `<div data-steps>`: each child (usually a `<pre>`) is one step, revealed one at a time with the earlier ones dimmed. `data-steps="one"` shows only the current step.

```html
<div data-steps>
  <pre data-say="Take the head, fold the rest">foldr (+) 0 [1,2] = 1 + foldr (+) 0 [2]</pre>
  <pre>= 1 + (2 + 0)</pre>
</div>
```

**Switches** (in an explanation's `<svg>`). `data-in="A"` makes a part tappable: it flips the input `A` between 0 and 1 (`data-init="1"` starts it at 1). Any part with `data-on="expression"` lights up green while the expression is true, and `data-val="expression"` writes its value into a `<text>`. Add `class="if"` to show a part only while its `data-on` is true. Inputs are shared within the `<svg>`, or within a `<div data-scope>` if a table beside it should react too (rows with `data-on` are highlighted).

Expressions use `~ ! '` (not), `& | ^`, `&& ||`, `+ - * / %`, `<< >>`, `== != < > <= >=`, `( )` and `c ? a : b`. So a mux is `S ? B : A`, a full adder's carry is `A&B | Cin&(A^B)`, and a 4-bit two's-complement value is `-8*b3 + 4*b2 + 2*b1 + b0`.

```html
<g data-in="A"><rect class="g" x="16" y="34" width="48" height="32" rx="8"/><text x="40" y="55" text-anchor="middle" data-val="A">0</text></g>
<path class="w" data-on="A &amp; B" d="M64 50 H180"/>
```

**Notes on parts of an answer.** The gold words on a flipped card. A second file in Anki's media folder, `_flowcards_glosses.json`, maps note IDs to a list of `[text, note]` pairs. The first place each text appears in the card's question and in its answer is underlined (notes in the question can be tapped before you flip the card), and tapping it shows the note in a small bubble (`` `backticks` `` become code). The text can span highlighted code. In an explanation you can also write `<span data-note="…">…</span>` directly.

```json
{
  "1700000000000": [["(a -> b)", "The function you pass in: it turns one `a` into one `b`"]]
}
```

**Code formatting:** multi-line `<code>` on cards becomes a left-aligned code block, and `` `backticks` `` in card text become inline code. Cards tagged `Topic::C` or `Topic::Haskell` also get syntax colouring.

## Making good cards

The app works best with cards built like this. A full card has four parts: a **question and answer**, **tags**, an **explanation**, and sometimes an **image**.

### 1. The question and answer (Basic note type: Front / Back)

- **One fact per card.** If the answer needs "and", consider two cards. Swiping is fast, so many small cards beat a few big ones.
- **Give the context in the question.** Start with the subject so the card makes sense on its own, in any order and among other topics: *"In Verilog, …"*, *"In Git, …"*, *"In Haskell, …"*, *"In the context of a function from A to B, …"*.
- **Ask for exactly one thing**, phrased so only one answer fits. *"What does the literal 8'd17 represent?"* is better than *"Tell me about Verilog literals"*.
- **Keep answers short**: a phrase, a sentence or one line of code. Put the reasoning in the explanation instead.
- **Syntax cards:** use *"provide an example of code in use to …"* and answer with just the line, e.g. `output wire [3:0] z;`.
- **Contrast cards** for things that get mixed up: *"What is the difference between X and Y?"* answered as *"X does …, whereas Y does …"*.
- **Lists:** only when the list *is* the fact (e.g. the three properties of an equivalence relation). Keep them to about five items, or accept "any five".
- Avoid yes/no questions, and questions whose wording gives the answer away.

### 2. Tags

- `Topic::Name` (e.g. `Topic::Architecture`, `Topic::Haskell`): drives the topic picker, practice mode, topic mixing of new cards, and code colouring for `Topic::C` and `Topic::Haskell`. Give every note exactly one.
- Optionally, a source tag such as `CS1::Architecture::01-2_Boolean_Algebra` (course, topic, lecture) so you can find all the cards from one lecture.

### 3. The explanation

Shown behind **Explain**, and automatically after Hard or Again, so write it for the moment you got the card wrong. See *Explanations* above for the file format.

**It must add something the card doesn't already say.** Before writing, ask: what would help someone who just got this wrong, that isn't on the card? If the honest answer is "nothing" (a plain definition, a name, a flag whose answer already spells it out), write no explanation, or two sentences at most. Never restate the question or answer in other words.

Use only the parts that add something, and drop the rest. There is no fixed structure:

- **Why, not just what**, in plain language. Usually 40–150 words, shorter is fine.
- **A small example** (a `<pre>` code block, a worked step or a short table) when it shows something the answer alone doesn't.
- **A trap, only when there's a real one**: a mistake people actually make with this fact, or a thing it's genuinely confused with. Don't invent one, don't add a "Trap:" heading to every card, and leave it out if it just says "don't forget X" where X is the answer.
- **The neighbouring idea** in one line, only if it helps place the fact (e.g. "the counterpart operator is concatenation `{ }`").

### 4. Notes: only for something the explanation doesn't say

A note (in `_flowcards_glosses.json`) earns its place only if it tells you something that is **not already in the card's answer or explanation**. Good notes are short facts that explanations rarely include:

- what a flag or abbreviation stands for (`-i` is `--ignore-case`, sftp is SSH File Transfer Protocol)
- another way the same thing is written (Xᶜ for a complement, `[] Int` for `[Int]`)
- a trap the explanation doesn't mention (why `CUBE`'s argument is bracketed)
- where a name comes from (endianness and Gulliver's Travels)

One or two per card at most, each under about 20 words. If the explanation already says it, leave it out.

### 5. Images: only when the picture explains something### 5. Images: only when the picture explains something

An image earns its place when **seeing it makes the answer easier to understand or remember** than reading it. That means there's structure, movement or change to show, such as:

- **Structure:** circuits and gates, memory layout, stack frames, linked lists, module/instance, trees.
- **Things over time:** waveforms, clock edges, delays, `initial` vs `always`.
- **Relationships:** sets and arrows for functions and relations, Venn diagrams, Hasse diagrams, git commit graphs.
- **A worked transformation:** data going in and out, e.g. `tr`, `map`/`filter` unrolled, a fold, a list comprehension.

**Don't add one** when it would only redraw the text: a line of syntax (`output wire [3:0] z;`), a command or flag name, a type signature, a list of laws or names, a plain definition, or an answer that already spells out every step.

**How images are added here:**

- Each image is a **self-contained SVG** named `fc_<noteId>.svg`, stored in Anki's media folder (AnkiConnect `storeMediaFile`).
- It's appended to the end of the **Back** field as `<br><img src="fc_<noteId>.svg">`, and the note is tagged `FlowCards::Image` so they're easy to find or remove.
- **Style:** draw it in Classic's palette and the app redraws it in the chosen theme's colours (the dark panel drops away, greys follow the theme's ink, and gold, green, red and blue become the theme's own shades of them). So use an always-dark rounded background `#1c1c24` with text `#f2f2f5` and dimmed text `#8b8b99`. Highlights are gold `#ffc94d`, with green `#57e39b` for good/true, red `#ff5c7a` for bad/false and blue `#5cc8ff` for a second highlight. Fonts are the system sans-serif and monospace for code.
- **Size:** about 520 px wide. The app caps card images at 38% of the screen height, so keep diagrams wide rather than tall, and keep text at 12 px or larger so it reads on a phone.
- One short caption line at the bottom saying what to notice.
- The app downloads card images with the cards (they work offline) on its next full sync.

#### Making diagrams that follow the theme

The app redraws a card's SVG in the theme you've picked. It does this only when the SVG uses the colours below, so stick to them exactly.

- **Start with the panel.** The first shape is a rounded `<rect>` filling the whole picture with `fill="#1c1c24"`. That colour is how the app knows the picture is one of its diagrams. An SVG without `#1c1c24` (or `#15151b`) is shown exactly as drawn.
- **Use only these colours,** written as hex (`#ffc94d`), `rgb()` or `rgba()`:

  | Use it for | Colour | Becomes, in each theme |
  | --- | --- | --- |
  | Panel, box fills | `#1c1c24`, `#15151b` | see-through (the card shows through) |
  | Text, lines, outlines | `#f2f2f5` | the theme's ink |
  | Captions, secondary text | `#8b8b99` | the theme's dim ink |
  | Main highlight | `#ffc94d` gold | the theme's own gold |
  | Good, true, "after" | `#57e39b` green | the theme's own green |
  | Bad, false, errors | `#ff5c7a` red | the theme's own red |
  | Second highlight | `#5cc8ff` blue | the theme's own blue |

  A grey between the panel and the text, such as `#2a2a35` for a subtle fill, becomes the same mix of the theme's card and ink. Each theme has its own shade of the four highlights, darker on light cards so they stay readable, and all one ink on LCD. Any other bright colour snaps to the nearest of the four by hue, so orange turns gold and purple turns red. Keep to the four.
- **Tint with transparency.** For a soft highlight behind something, use `rgba(255,201,77,.15)` or `fill-opacity`. The see-through amount is kept.
- **Draw light on dark.** Put light text and lines on the panel and outline boxes instead of filling them. Never write text in `#1c1c24` or another dark colour (for example dark text on a gold button), because dark colours become see-through and the text vanishes.
- **Don't hide things behind boxes.** Box fills become see-through, so a line drawn under a box shows through it. End lines at the box edge.
- **Keep it self-contained.** Use system fonts (`system-ui, sans-serif`, and `ui-monospace, Menlo, monospace` for code) and no `<image>`, web fonts or links. The app's CSS classes (`w`, `g`, `a`) only work in inline `<svg>` in explanations, not in card images.
- **Check it** by flipping the card and switching themes in Settings → Look. Try one light theme (Paper or Cork) and one dark one (Classic or Blueprint).

A minimal diagram:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 150" width="520" height="150">
  <rect width="520" height="150" rx="16" fill="#1c1c24"/>
  <rect x="30" y="40" width="160" height="50" rx="8" fill="#15151b" stroke="#f2f2f5" stroke-width="2"/>
  <rect x="330" y="40" width="160" height="50" rx="8" fill="#15151b" stroke="#57e39b" stroke-width="2"/>
  <path d="M190 65h132" stroke="#ffc94d" stroke-width="2"/><path d="M322 59l8 6-8 6z" fill="#ffc94d"/>
  <g font-family="system-ui, sans-serif" font-size="14" text-anchor="middle">
    <text x="110" y="70" fill="#f2f2f5">working dir</text>
    <text x="410" y="70" fill="#57e39b">repository</text>
    <text x="260" y="130" fill="#8b8b99" font-size="12">what to notice, in one line</text>
  </g>
</svg>
```

### Asking an AI to make cards

To make new cards from lecture notes, give the AI the notes and the rules above, plus something like:

> Make Anki Basic cards from these notes, one fact per card. Start each question with its context ("In Verilog, …"). Keep answers to a phrase or one line of code. Tag each with `Topic::<Name>` and `<Course>::<Topic>::<Lecture>`. For each card, also write a short HTML explanation (`<p>`, `<b>`, `<code>`, `<pre>`, `<ul>`) only where it adds something the card doesn't say: why it works, a small example, or a mistake people really make. Mention a trap only when there is a genuine common mistake, never as a fixed section. If a card needs no explanation, skip it rather than restating the answer. Suggest an image only where a diagram shows structure, change over time, relationships or a worked transformation. Never for syntax, command names, type signatures or lists. Add a note for `_flowcards_glosses.json` only where it says something the explanation doesn't, such as what a flag stands for.

Then import the cards with AnkiConnect (`addNotes`), add the explanations to `_flowcards_explanations.json` and any notes to `_flowcards_glosses.json` under each new note ID, and add images as described above.

## Troubleshooting

| Message or symptom | Fix |
|---|---|
| *Can't reach Anki right now* | Is Anki open? Is the URL right? On a phone, check Tailscale is connected on both devices, and that `tailscale serve` is still running (`tailscale serve status`). |
| A sync stops part way, or is stuck on one percentage | Open Settings and tap **Check**. Usually the computer has gone to sleep or Anki has a window open. On a Mac, update AnkiConnect (Tools → Add-ons → Check for Updates) and restart Anki: older versions let macOS pause Anki in the background. Then tap **Try again**; it carries on from where it got to. |
| Flow is slow to open with a weak signal | It waits about 3 seconds for an update, then opens the copy on the phone. |
| Works on the computer but not the phone | `localhost` on a phone means the phone itself. Use the Tailscale `https://….ts.net` address. |
| *iOS blocks plain http from an https page* | Use an `https://` address (Tailscale, option C) or run your own copy (option B). |
| Browser console says *blocked by CORS policy* | The app's origin isn't in `webCorsOriginList`, or Anki wasn't restarted. The origin must match exactly, port included. |
| *Couldn't load the importer* | Importing needs an internet connection the first time, to download the file reader. |
| A deck I imported has vanished | Safari clears saved website data after a while if you don't use the site. Add the app to the Home Screen and open it from there. |
| An old version keeps loading | Close the app fully and reopen it, twice if needed. It checks for updates on launch. |

## Privacy

There's no server, account or analytics (daily reminders, if you turn them on, come from a small server of your own on Cloudflare and carry no card data, and a deck you share by QR code is kept there for 30 days). The page is static files. Your cards and answers travel only between your browser and your own AnkiConnect, and they're cached in the browser's local storage on your device. Decks imported on the phone are read on the phone and never leave it unless you share them.

## Files

`index.html`, `style.css`, `themes.css` and `fonts/` (the Look themes), `app.js` (all the logic), `net.js` (every request to Anki: time limits, retries and the sync log), `syncui.js` (the Sync box and connection check), `taps.js` (making sure a tap on a button counts), `tint.js` (the status bar's colour), `local.js` (decks kept on the phone: FSRS scheduling and the AnkiConnect requests answered locally), `apkg.js` and `vendor/` (reading deck files on the phone), `interact.js` (steps, switches and notes), `sw.js` (offline cache and reminder notifications), `remind.js` and `remind-text.js` (daily goal and reminders), `qrshare.js` (sharing by QR code), `worker/` (the reminder server, which also holds decks shared by QR code), `manifest.webmanifest`, and `icons/`. There's no build step. To host your own copy on GitHub Pages: fork the repo, then **Settings → Pages → Deploy from a branch → `main` / root**, and add your Pages origin to `webCorsOriginList`.

## Tests

`node --test tests/*.test.js` runs the tests. The browser ones use Playwright with Chromium and are skipped if Playwright isn't installed.
