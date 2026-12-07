# AoL Website Bot

An AI assistant for the **Art of Living, Nandini Layout (Bengaluru)** course website. Parents and adults ask about programmes; the bot answers from **live business data**, not from guesses.

**Live:** deployed as a Cloudflare Worker · **Status:** in progress

## What it does
- Answers "when is the next batch?", "what's the fee?", "how do I register?"
- Reads batch dates, timings, fees and registration links **live from a Google Sheet** that the course teacher maintains
- Knows when a batch has already started and tells the parent to wait for the next one
- Gives the correct registration link for the matching age group

## How it works
```
Website visitor  →  Cloudflare Worker  →  OpenAI (gpt-4o-mini, tool calling)
                                     ↘  get_upcoming_batches → Google Sheet (CSV)
```
- **Agent loop:** the model decides when to call a tool; the Worker runs it and returns the result. Capped at 3 rounds so it can never loop forever.
- **Guardrails in the system prompt:** always call a tool before answering about dates or fees; never invent; never offer what the tools can't do.
- **Secrets:** the OpenAI key lives in Cloudflare encrypted secrets (and `.dev.vars` locally, which is git-ignored). It is never in the code or the browser.
- **Cost control:** hard monthly spend limit on the OpenAI account.

## Run locally
```bash
npm i -g wrangler        # or use npx
echo "OPENAI_API_KEY=sk-..." > .dev.vars
npx wrangler dev
curl -X POST http://localhost:8787 -H "Content-Type: application/json" \
  -d '{"message":"My daughter is 6. When can she join?"}'
```

## Deploy
```bash
npx wrangler secret put OPENAI_API_KEY
npx wrangler deploy --config ./wrangler.toml
```

## What I learned (so far)
- Without tools, the model gave fluent but **wrong** answers ("yes, your 10-year-old can join" when the batch had already started). With one tool reading the real sheet, the same question is answered correctly.
- A deploy tool's auto-configuration silently created a config file in a parent folder that overrode the project's own config. I found it from the tool's logs, contained it, and now pin the config path explicitly.

## Roadmap
- [x] Worker deployed with OpenAI key as an encrypted secret
- [x] Tool: live batch dates and registration links from Google Sheets
- [ ] Tool: WhatsApp hand-off to the teacher
- [ ] Tool: FAQ search (RAG over the website's FAQs)
- [ ] Lead capture into the teacher's CRM sheet (Apps Script endpoint)
- [ ] Chat bubble on the website, with origin lock and per-visitor rate limit

## Author
**Rakesh N Sharma** · [LinkedIn](https://www.linkedin.com/in/rakeshns)
