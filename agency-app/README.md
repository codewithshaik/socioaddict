# Agency

Your marketing agency as an app on your own computer: 17 agents in a 3D office who research, plan, write, design, check and, once you approve, post.

## Start it on a Mac

Open Terminal, paste this line and press Return:

```
curl -fsSL https://raw.githubusercontent.com/codewithshaik/socioaddict/HEAD/agency-app/install.sh | bash
```

Two files appear on the Desktop. **Agency practice** is free: made-up answers, never posts. **Agency** is the real one. Keep its window open while the agents work. Run the same line again to update.

In the real app, open Connections for keys and Settings for your brand:

1. A Claude key from the [Claude Console](https://platform.claude.com/settings/keys). You pay Anthropic for use. The app stops at your daily limit ($3 unless you change it).
2. Your brand: what you do, who it is for, and facts the agents may use.
3. A [Zernio](https://zernio.com) key, if you want to post and read results from the app.
4. A free YouTube key, if you want to follow other creators in Breakouts. The Connections screen links to it.

Keys are saved in `~/Agency` on your computer, readable only by your user account.

## What it does

- **Home and Wizard**: type what you want to one agent. It splits the job between the others, and each conversation becomes a project.
- **3D office and live tree**: walk into a department, click an agent, watch it work, answer its questions. The tree shows its real searches, the pages they returned, what it used or left out, and what it delivered.
- **Content**: board, month calendar with a theme for each weekday, media tracker and queue. One idea becomes up to 45 videos: 5 openings, 3 bodies and up to 3 treatments. Film each part once, or use moving text. Edit the script yourself, keep editing notes, and post several times a day.
- **Content Lab**: what research found, breakout videos of creators you follow, what worked for you, and which openings were tried.
- **Results**: a 3D city, tables, post ranking and audience groups, read from Zernio every day. Results go back to the agents.
- **Inbox and tasks**: questions from agents, comments and direct messages (through Zernio) with drafted replies that you send, and one list of work for you and the agents.
- **Business**: funnel, lead sources, deal journeys, lead magnets with tracking links, ads from a file, lead globe, deals and finances.
- **Agents**: performance, skills (write your own or bring in a SKILL.md), a blueprint of the whole system, and workflows you build by joining steps.
- **Brain**: one shared memory that every agent reads before it starts. Ask it a question and it shows the notes it used.
- **Usage and This computer**: spending and limits for each agent, safety copies, and a password to open the app on your phone.
- **Progress**: what is finished and what is still pending.

Nothing is posted without your approval. A change after approval needs a new check and a new approval.

## Limits

- The computer must be awake and the app open for daily work.
- Text videos have no sound. Filmed clips keep theirs. Agents check the script, not your footage.
- Email, Slack and bank accounts are not connected. Ad numbers come from a file, not a live link.
- Phone access on your home Wi-Fi is not encrypted. Use it only on Wi-Fi you trust, or through Tailscale.
- Platforms report audience groups, never people.

## Moving to a server later

Copy `~/Agency`, then start with `AGENCY_HOST`, `AGENCY_DOMAIN` and `AGENCY_PASSWORD` (12 characters or more) behind HTTPS. It will not open to other computers without a password.

## Working on the code

Node 22.13 or newer. `npm install`, `npm run practice`, `npm test`. Run `npm run build` only after changing `src3d/`.

Credits are in [NOTICE](NOTICE).
