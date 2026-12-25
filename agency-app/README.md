# Agency

Your marketing agency as an app on your own computer: 17 agents in a 3D office who research, plan, write, design, check and, once you approve, post.

## Start it on a Mac

Open Terminal, paste this line and press Return:

```
curl -fsSL https://raw.githubusercontent.com/codewithshaik/socioaddict/HEAD/agency-app/install.sh | bash
```

Two apps appear on the Desktop and in the Applications folder of your home folder. **Agency practice** is free: made-up answers, never posts. **Agency** is the real one. It keeps working after you close the browser. To stop it, use This computer in the app. Run the same line again to update.

In the real app, open Connections for keys and Settings for your brand:

1. Your own Claude plan (Pro, Max or Ultra). The agents run through [Claude Code](https://code.claude.com/docs/en/setup) on your computer, signed in with your plan. There is no key and no extra bill. The Connections screen shows the two lines to paste in Terminal and checks the result.
2. Your brand: what you do, who it is for, and facts the agents may use.
3. A [Zernio](https://zernio.com) key, if you want to post and read results from the app. Two social accounts are free.
4. Anything else you want to use: a free YouTube key, Auto Clipper, email, Slack or Meta. The Connections screen links to each.

The Setup page shows the next step until everything is done.

Keys are saved in `~/Agency` on your computer, readable only by your user account.

## What it does

- **Home and Wizard**: type what you want to one agent. It splits the job between the others, and each conversation becomes a project.
- **3D office and live tree**: walk into a department, click an agent, watch it work, answer its questions. The tree shows its real searches, the pages they returned, what it used or left out, and what it delivered.
- **Live**: a map of all agents where light moves only when an agent is really working, with its words, searches and pages as they arrive, a time line, and a label on every result: real answer from Claude, or practice.
- **Is it real?** (on the Live page): one button gives each agent a small task with a known right answer, some with a mistake hidden inside, and shows what passed. It uses about 15 runs of your Claude plan. In practice nothing counts as proven.
- **Content**: board, month calendar with a theme for each weekday, media tracker and queue. One idea becomes up to 45 videos: 5 openings, 3 bodies and up to 3 treatments. Film each part once, or use moving text. Edit the script yourself, keep editing notes, and post several times a day.
- **Footage**: every clip in one searchable library, with links to Auto Clipper and Style My Video. Videos can be made in the background, with quiet parts cut out.
- **Content Lab**: A/B tests, what research found, breakout videos of creators you follow, what worked for you, and which openings were tried.
- **Results**: a 3D city, tables, post ranking and audience groups, read from Zernio every day. Results go back to the agents.
- **Inbox and tasks**: questions from agents, comments and direct messages (through Zernio) and emails with drafted replies that you send, and one list of work for you and the agents.
- **Business**: funnel, lead sources, deal journeys, lead magnets with tracking links, ads from Meta or a file, a bank file, lead globe, deals and finances.
- **Tools and skills**: what each agent can use and what it knows, with a switch for each. 25 free tools that only read (open a page, news, trending searches, YouTube search and comments, research papers, your own results, caption, script and image checks) and 33 skills written for this app. One button asks every internet tool a question from your computer, without using your Claude plan.
- **Agents**: performance, agents of your own, skills of your own (write one or bring in a SKILL.md), a blueprint of the whole system, and workflows you build by joining steps.
- **Brain**: one shared memory that every agent reads before it starts, with your notes, PDFs and Word files. Ask it a question and it shows the notes it used.
- **Usage and This computer**: runs and limits for each agent, safety copies, and a password to open the app on your phone.
- **Your team**: each person has their own sign-in. Editors cannot see clients, money or spending, or approve posts.
- **Progress**: what is finished and what is still pending.

Nothing is posted without your approval. A change after approval needs a new check and a new approval.

## Limits

- The computer must be awake and the app open for daily work.
- Background videos need Chrome, Edge or Brave on the computer.
- Agents check the script, not your footage.
- YouTube search and comments need a free YouTube key. The app keeps to 60 searches a day.
- Some sites do not let programs read them. The agent then says so and goes on without that page.
- No voice-over: we found no voice service that is free for business use, so text videos have no sound.
- No posting to X, because Zernio passes on a charge for each post there.
- Outlook.com and Hotmail mailboxes do not allow this kind of sign-in. Bank lines and Google Ads come from a file.
- Phone access on your home Wi-Fi is not encrypted. Use it only on Wi-Fi you trust, or through Tailscale.
- Platforms report audience groups, never people.

## What agents can touch

Agents run with Claude's web search and the tools on the Tools and skills page, nothing else. They cannot run programs, read your files, post, send, pay, change or delete.

- They open only addresses that a search, a tool, your task or an opened page gave them, never this computer or your home network. So a web page cannot make an agent carry your words out in a link.
- Agents that read the web, comments or messages do not get your client notes from the Brain search.
- Each run gets its own secret for its tools, and it stops working when the run ends. One run can use its tools 12 times and open 6 pages.
- Searches go to the service that answers them: GDELT, Google Trends, Hacker News, Wikipedia, Crossref, Openverse and YouTube. They get the search words, and no name, email or key except your YouTube key for YouTube.

## What it costs

Nothing on top of the Claude plan you already have. Agents use the same limits as your chats. The app:

- never takes a Claude key, and refuses to start when Claude Code is signed in with a paid API account
- stops when Claude Code reports that the plan is used up or that paid extra use has begun, and waits for the reset. One run can slip through, so also turn usage credits off in your [Claude settings](https://claude.ai/settings/usage)
- stops at 60 agent runs a day, unless you change it. One post takes about 14

A Claude plan is for one person. Only the owner can start agents. Team members can still read, edit and comment. To offer this app to other people as a product, use API keys under Anthropic's commercial terms.

## On a server that is always on

A server costs money and is not needed on a Mac. The files here do not install Claude Code, so agents do not run on a server yet.

You need a server with Docker and a domain name that points to it. Copy this folder to it, write a file called `.env` beside `compose.yaml`, then run `docker compose up -d`:

```
DOMAIN=agency.example.com
PASSWORD=a-long-password-of-your-own
TZ=Asia/Kolkata
```

HTTPS is set up by itself. To move your work over, stop the app on the Mac and copy `agency.db`, `keys.json` and `files` from `~/Agency` into the `agency` volume. The app does not open to other computers without a password.

## Working on the code

Node 22.13 or newer. `npm install`, `npm run practice`, `npm test`. Run `npm run build` only after changing `src3d/`.

Credits are in [NOTICE](NOTICE).
