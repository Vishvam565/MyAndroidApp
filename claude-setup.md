# Claude Code default setup

Instructions for Claude. When asked to apply this file, do every step below on this machine, then report what changed.

## Step 1: write `~/.claude/settings.json`

Path on Windows: `%USERPROFILE%\.claude\settings.json`. If the file exists, merge these keys into it (keep unrelated keys, replace these). If it does not exist, create it with exactly this:

```json
{
  "model": "sonnet",
  "effortLevel": "medium",
  "extraKnownMarketplaces": {
    "caveman": { "source": { "source": "github", "repo": "JuliusBrussee/caveman" } },
    "ponytail": { "source": { "source": "github", "repo": "DietrichGebert/ponytail" } }
  },
  "enabledPlugins": {
    "caveman@caveman": true,
    "ponytail@ponytail": true
  },
  "env": {
    "CLAUDE_CODE_SUBAGENT_MODEL": "haiku",
    "DISABLE_NON_ESSENTIAL_MODEL_CALLS": "1",
    "CAVEMAN_DEFAULT_MODE": "ultra",
    "PONYTAIL_DEFAULT_MODE": "ultra"
  },
  "permissions": {
    "defaultMode": "default",
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Read(./node_modules/**)",
      "Read(./dist/**)",
      "Read(./build/**)",
      "Read(./.next/**)",
      "Read(./**/*.lock)",
      "Read(./package-lock.json)"
    ]
  },
  "attribution": { "commit": "", "pr": "" }
}
```

Validate the file parses as JSON after writing.

## Step 2: install plugins

Run in a shell:

```
claude plugin marketplace add JuliusBrussee/caveman
claude plugin install caveman@caveman
claude plugin marketplace add DietrichGebert/ponytail
claude plugin install ponytail@ponytail
```

If the CLI commands fail, tell the user to run these inside Claude Code instead:

```
/plugin marketplace add JuliusBrussee/caveman
/plugin install caveman@caveman
/plugin marketplace add DietrichGebert/ponytail
/plugin install ponytail@ponytail
```

## Step 3: set both plugins to ultra by default

Create these two files (overwrite if they exist), each containing exactly:

```json
{
  "defaultMode": "ultra"
}
```

- `%APPDATA%\caveman\config.json`
- `%APPDATA%\ponytail\config.json`

(On macOS/Linux use `~/.config/caveman/config.json` and `~/.config/ponytail/config.json`.)

## Step 4: write `~/.claude/CLAUDE.md`

Path on Windows: `%USERPROFILE%\.claude\CLAUDE.md`. If it exists, append this section; otherwise create it with:

```markdown
# Defaults (all projects)

## Model and modes
- Model: Sonnet, medium effort. Do not switch to Opus or raise effort unless the user asks in that conversation.
- Caveman (ultra) and ponytail (ultra) are active in every session.

## Token discipline
- Read only the files the task needs. Never read lockfiles, build output, node_modules or .env files.
- Ask for the specific file or error line instead of searching the whole repo when the location is unclear.
- Do not spawn subagents or workflows unless the user asks.
- When the user switches to an unrelated task, suggest `/clear`. When a session gets long, suggest `/compact`.
- For large tasks, propose a short plan first and wait for approval before writing code.

## Code
- Smallest working diff. Ask before large refactors or new dependencies.
- Never commit or push without the user's explicit yes.
- No AI attribution in commits, PRs or code comments.
```

## Step 5: verify and report

1. Confirm `settings.json`, `CLAUDE.md` and both plugin `config.json` files exist and are valid.
2. Confirm `caveman@caveman` and `ponytail@ponytail` show as installed (`claude plugin list`).
3. Tell the user to restart Claude Code, then run `/status` to see model Sonnet, effort medium. Session start should show `CAVEMAN MODE ACTIVE — level: ultra` and `PONYTAIL MODE ACTIVE — level: ultra`.
