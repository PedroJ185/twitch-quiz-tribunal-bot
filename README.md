<div align="center">

# Twitch Quiz & Tribunal Bot

**A Twitch chat bot for my CS2 streams: AI-generated quiz questions, a "tribunal" where viewers vote on who's to blame for a bad play, and a punishment roulette on screen.**

![Node.js](https://img.shields.io/badge/Node.js-20+-339933?logo=nodedotjs&logoColor=white)
![tmi.js](https://img.shields.io/badge/tmi.js-Twitch_chat-9146FF?logo=twitch&logoColor=white)
![Gemini API](https://img.shields.io/badge/Google-Gemini_API-4285F4?logo=googlegemini&logoColor=white)
![OBS](https://img.shields.io/badge/OBS-Browser_Source-302E31?logo=obsstudio&logoColor=white)
![Built with AI assistance](https://img.shields.io/badge/built_with-AI_assistance-8A2BE2)

<img src="docs/roulette-spin.gif" alt="Punishment roulette spinning in the OBS overlay" width="720">

</div>

> I built this for my own Twitch streams with heavy help from AI tools. See [Built with AI assistance](#built-with-ai-assistance).

It's three interactive pieces in one bot:

- **Quiz**: I type `!quiz`, an LLM (Google Gemini) writes a fresh trivia question, and the first viewer to answer correctly in chat wins.
- **Tribunal**: after a missed spray or a bad play, I open a "trial" with `!tribunal`. For 30 seconds viewers vote on who's to blame: me, my PC, the internet, the servers, my teammates, bad luck... The verdict goes into a permanent "criminal record".
- **Punishment roulette**: when the chat finds **me** guilty, the bot draws a punishment, announces it in chat, and a roulette wheel spins in OBS and lands on that same punishment. If the verdict blames the internet, the servers or a teammate, I escape the roulette.

All chat messages and the overlay are in Portuguese, the language of my streams.

---

## Table of Contents

1. [Chat Commands](#chat-commands)
2. [How It Works](#how-it-works)
3. [Tech Stack](#tech-stack)
4. [Getting Started](#getting-started)
5. [Environment Variables](#environment-variables)
6. [OBS Setup](#obs-setup)
7. [Project Structure](#project-structure)
8. [Known Limitations and Future Work](#known-limitations-and-future-work)
9. [Built with AI Assistance](#built-with-ai-assistance)

---

## Chat Commands

| Command | Who | What it does |
|---|---|---|
| `!quiz` | Streamer | Generates a question with Gemini and starts a round (90 s by default) |
| `!quizstop` | Streamer | Ends the current round |
| *(any message)* | Viewers | Answers the active question. The first correct answer wins |
| `!tribunal` | Streamer | Opens a new case. Voting lasts 30 s |
| `!culpado <category>` | Viewers | Votes on who's guilty (one vote per viewer per case) |
| `!culpado` | Anyone | Lists the categories you can vote for |
| `!crimes` | Anyone | Shows the "criminal record": guilty verdicts per category |
| `!ultimocaso` | Anyone | Shows the result of the last case |

**Tribunal categories:** `pozy` (me, the streamer) · `pc` (my PC) · `net` (the internet) · `server` (the game servers) · `bait` (I got baited) · `mate` (a teammate) · `skill` (lack of skill) · `azar` (bad luck)

Example of a case in chat (illustrative):

```
streamer: !tribunal
bot:      ⚖️ TRIBUNAL DO POZY — CASO #12! Quem é o culpado? !culpado pozy | !culpado pc | ... — 1 voto por pessoa; têm 30s!
viewer1:  !culpado pozy
bot:      @viewer1 votou em pozy. ⚖️
viewer2:  !culpado net
...
bot:      ⚖️ VEREDICTO DO CASO #12: CULPADO — pozy! 5/7 votos. pozy já soma 9 crime(s) no registo criminal!
bot:      🎡 A roleta decidiu: Karaoke obrigatório!
```

<img src="docs/tribunal-verdict.png" alt="Tribunal overlay showing the applied sentence" width="720">

## How It Works

```mermaid
flowchart LR
    chat["Twitch chat<br/>(IRC)"] <-- "tmi.js" --> bot["index.js<br/>quiz + command router"]
    bot -- "generateContent<br/>(JSON response)" --> gemini["Google Gemini API"]
    bot --> trib["tribunal.js<br/>votes and verdicts"]
    trib -- "atomic write" --> db[("tribunal.json<br/>criminal record")]
    bot -- "POST /spin" --> bridge["Local HTTP bridge<br/>127.0.0.1:8765"]
    overlay["overlay.html<br/>OBS Browser Source"] -- "GET /event<br/>(every 500 ms)" --> bridge
```

**Quiz:** the bot sends Gemini a system prompt asking for a short, factual question in European Portuguese and requests a strict JSON response (`question`, `answer`, `accepted_answers`). The response is validated before it's used. Viewer answers are **normalised** (accents, case, punctuation and extra spaces removed) and compared against the accepted answers, so `Lisboa`, `lisboa` and `LISBOA!` all count. The bot's own messages never count as answers. A cooldown stops rounds from being spammed.

**Tribunal:** votes are kept in memory, one per username. When the 30 seconds are up, a single category with the most votes means a **guilty** verdict. A tie, or no votes at all, means the case is **inconclusive** and nothing is added to the record. Every case is saved to `tribunal.json` by writing a temporary file and renaming it, so a crash in the middle of a write can't corrupt the record.

**Roulette:** when the guilty category is one of the roulette categories (by default only `pozy`, the streamer; configurable with `TRIBUNAL_ROULETTE_CATEGORIES`), the bot draws one of 10 punishments and sends it to a tiny local HTTP bridge (`POST /spin`). The OBS overlay polls that bridge (`GET /event`). When it sees a new event, it shows itself, spins the wheel for about 7 seconds with an ease-out animation, stops on the chosen punishment and hides again after 18 seconds. The bridge listens only on `127.0.0.1`.

## Tech Stack

| Area | Technology |
|---|---|
| Runtime | Node.js 20+ (built-in `fetch` and `http`) |
| Twitch chat | [tmi.js](https://github.com/tmijs/tmi.js) |
| AI questions | Google Gemini API (`generateContent`, JSON response mode) |
| Config | `dotenv` (`.env` file) |
| Persistence | JSON file (`tribunal.json`) |
| Overlay | HTML + CSS + vanilla JavaScript, OBS Browser Source |

## Getting Started

### Prerequisites

- **Node.js 20** or newer
- A **Twitch account for the bot** (a separate account is recommended) and a chat **OAuth token** for it (`oauth:...`, with `chat:read` and `chat:edit` scopes). See Twitch's [chat bot authentication docs](https://dev.twitch.tv/docs/irc/authenticate-bot/).
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/)
- **OBS Studio** (for the roulette)

### Install and run

```bash
git clone https://github.com/PedroJ185/twitch-quiz-tribunal-bot.git
cd twitch-quiz-tribunal-bot
npm install

cp .env.example .env      # Windows: copy .env.example .env
# edit .env and fill in your credentials

npm start
```

Expected output:

```
Ponte da roleta ativa em http://127.0.0.1:8765
Ligado à Twitch em irc-ws.chat.twitch.tv:443 — canal: #<your_channel>
O broadcaster pode usar !quiz e !quizstop.
```

Keep the window open during the stream.

## Environment Variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `TWITCH_BOT_USERNAME` | yes | | Bot account login |
| `TWITCH_OAUTH_TOKEN` | yes | | Bot chat token, `oauth:...` |
| `TWITCH_CHANNEL` | yes | | Channel to join (login name, without `#`) |
| `GEMINI_API_KEY` | yes | | Google Gemini API key |
| `GEMINI_MODEL` | no | `gemini-3.8-flash` | Gemini model used to write questions |
| `QUIZ_TIMEOUT_SECONDS` | no | `90` | Time to answer (minimum 15) |
| `QUIZ_COOLDOWN_SECONDS` | no | `10` | Minimum gap between rounds |
| `OVERLAY_PORT` | no | `8765` | Port of the local roulette bridge |
| `TRIBUNAL_ROULETTE_CATEGORIES` | no | `pozy` | Comma-separated tribunal categories that trigger the roulette when found guilty (e.g. `pozy,skill`) |

`.env` is git-ignored. **Never commit it**: it contains your Twitch token and API key.

## OBS Setup

1. Add a **Browser** source.
2. Tick **Local file** and select `overlay.html` from this folder.
3. Set the size to **1920 × 1080**.
4. Keep `roleta_tribunal_pozy.png` in the same folder as `overlay.html`.
5. Leave the bot running. The overlay stays invisible until the streamer is found guilty.

**Visual test without Twitch:** open `overlay.html?spin=1` in a browser to see a random spin.

> **Port note:** my [FACEIT Win Streak Overlay](https://github.com/PedroJ185/faceit-win-streak-overlay) also uses port `8765` by default. To run both at the same time, set `"port": 8766` in that project's `config.json` (and use `http://127.0.0.1:8766/` in OBS).

### About the punishments

The punishment list lives in `index.js` (`wheelConsequences`, used for the draw and the chat message) and in `overlay.html` (`punishments`, used for the on-screen text). Both lists must stay in the same order as the slices of `roleta_tribunal_pozy.png`. They're meant as light-hearted stream challenges. Avoid anything unsafe: no raw eggs (Salmonella risk) and no large amounts of olive oil, and adapt those to safe alternatives.

## Project Structure

```
twitch-quiz-tribunal-bot/
├── index.js                  # Twitch connection, quiz (Gemini), command router, roulette bridge
├── tribunal.js               # tribunal: voting, verdicts, criminal record (tribunal.json)
├── overlay.html              # OBS overlay: roulette animation and sentence panel
├── roleta_tribunal_pozy.png  # roulette wheel image (10 slices)
├── .env.example              # template for your .env
├── package.json
└── docs/                     # GIF and screenshot used in this README
```

## Known Limitations and Future Work

- Quiz and voting state are kept in memory. Restarting the bot during a round cancels it. The criminal record is persistent.
- One channel per bot instance.
- `overlay.html` polls port `8765`. If you change `OVERLAY_PORT`, update the URL in `overlay.html` too.
- The punishment list is duplicated in `index.js` and `overlay.html`. A single shared source would be cleaner.
- The result is posted in chat when the wheel starts, so chat sees it before the animation ends. Posting it after the spin would keep the suspense.
- Possible next steps: a scoreboard for quiz winners, quiz categories, and automated tests for the tribunal logic.

## Built with AI Assistance

I want to be upfront about this: **most of this project's code was written with the help of AI tools.**

My part was the idea and the rules (the quiz, the tribunal categories that fit my CS2 streams, the punishments and how the roulette should be triggered), guiding the development by describing and refining the behaviour, setting up Twitch, the Gemini API and OBS, and using it live on my own streams. The documentation and the clean-up for this public repository were also prepared with AI assistance, including two bug fixes found while preparing it: the overlay now lands on the same punishment that's announced in chat, and it now shows the punishment's name.

I'm keeping it in my portfolio because it's a real tool my community interacts with, and it shows how I use AI as a development tool: from idea to a working product.

---

**Author:** Pedro ([@PedroJ185](https://github.com/PedroJ185)), BSc in Computer Engineering, Polytechnic University of Bragança (IPB)
