# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development commands

```bash
# Install dependencies (only express, used for local dev server)
npm install

# Run local dev server (port 3000, requires .env file)
npm start

# Run with hot-reload
npm run start:watch
```

There are no tests or linter configured.

## Architecture

This is a single-file AWS Lambda (`index.mjs`) with an Express wrapper (`server.mjs`) for local testing only.

**`index.mjs` — Lambda handler**

The exported `handler` function routes two endpoints:
- `GET /health` → returns status JSON
- `POST /search` → main flow: OpenSearch → GPT-4.1 → VAPI-formatted response

The `/search` handler accepts two input shapes:
1. **VAPI tool call**: `{ message: { toolCalls: [{ id, function: { arguments: { query, path? } } }] } }`
2. **Direct call**: `{ query, path? }` or `{ q, path? }`

The response always uses the VAPI `results[].toolCallId / result` envelope. When no answer is found, GPT returns the literal string `NO_ENCONTRADO` and the handler substitutes a fallback phrase.

**`server.mjs` — local proxy**

Wraps the Lambda handler with Express, converting HTTP requests to API Gateway event objects. Not deployed; only for local development.

## Environment variables

All four are required at runtime:

| Variable | Purpose |
|---|---|
| `OPENSEARCH_URL` | Base URL of the OpenSearch API Gateway |
| `OPENSEARCH_TOKEN` | Bearer token for OpenSearch |
| `OPENSEARCH_PATH` | Default knowledge base path (can be overridden per-request via `path` field) |
| `OPENAI_API_KEY` | OpenAI API key for GPT-4.1 synthesis |

## Deployment

The Lambda has **no production dependencies** — `express` is devDependencies only. Deploy by zipping `index.mjs` alone:

```bash
zip function.zip index.mjs
aws lambda update-function-code --function-name knowledge-search-handler --zip-file fileb://function.zip
```

The handler uses native `fetch` (Node 18+) — no HTTP client library needed.
