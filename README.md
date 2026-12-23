<p align="center">
  <img src="https://raw.githubusercontent.com/streamyfin/.github/refs/heads/main/streamyfin-github-banner.png" alt="Streamyfin" width="100%">
</p>

<h1 align="center">Discord bot</h1>

<p align="center">
  The bot of the Streamyfin Discord server. It links the server with GitHub and answers common questions.
</p>

<p align="center">
  <a href="https://github.com/streamyfin/streamyfin-discord-bot/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/streamyfin/streamyfin-discord-bot?style=flat-square&color=9334E9"></a>
  <a href="https://discord.streamyfin.app"><img alt="Discord" src="https://img.shields.io/badge/Discord-join-5865F2?style=flat-square&logo=discord&logoColor=white"></a>
</p>

## Commands

### GitHub

| Command | What it does |
| --- | --- |
| `/createissue` | Creates an issue, step by step in a private thread |
| `/closeissue` | Closes and locks the issue of the current thread (Developer and Administrator roles) |
| `/featurerequest` | Sends a feature request and opens a thread to discuss it |
| `/issue` | Shows an issue, or lists them |
| `/repo` | Shows a repository, or lists those of the organization |
| `/roadmap` | Links to the roadmap |
| `/stats` | Shows the top contributors and the numbers of the project |

### Help and community

| Command | What it does |
| --- | --- |
| `/help` | Lists the commands |
| `/support` | Explains how to ask for help |
| `/logs` | Explains how to share the logs of a Jellyfin server |
| `/paste` | Links to the paste tool, for long logs |
| `/docs` | Links to the Jellyfin documentation |
| `/beta` | Explains how to join the beta |
| `/donate` | Explains how to support the project |
| `/piracy` | Reminds the piracy rules |
| `/wyci` | Answers "when will you add this feature?" |
| `/jfc` | Links to the JellyfinCommunity Discord and subreddit |
| `/remindme` | Sets a personal reminder |
| `Report Message` | In the menu of a message: reports it to the moderators |

## Run it

You need a Discord bot token, a GitHub token and Redis.

### With Docker

1. Copy `example.docker-compose.yml` to `docker-compose.yml`. It starts the bot and Redis.
2. Fill in the values under `environment`.
3. Run `docker compose up -d`.

### On your machine

You need Node.js 24, the version of the Dockerfile, and a Redis server.

1. Copy `.env.example` to `.env`, and fill it in. Add `REDIS_URL` if Redis does not run on `localhost:6379`.
2. Install and start:

   ```bash
   npm install
   npm start
   ```

## Contribute

Each command is one file in `commands/bot/` or `commands/github/`. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): a merge to `main` can publish a release.

## Questions and bugs

[Open an issue](https://github.com/streamyfin/streamyfin-discord-bot/issues) here for the bot. For the app, use the [Streamyfin repository](https://github.com/streamyfin/streamyfin/issues).
