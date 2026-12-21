# 05 — Multi-Provider API Vault & Dynamic Model Discovery

## Goal: Zero Hardcoded Pretend Lists — Configure ALL Keys at Once
Users can store API keys for **multiple providers simultaneously** in their browser's local vault (`localStorage` key `am-provider-vault-v2` + synced active profile into `runtime/byok.js`), click **Verify & Fetch Models**, and pick ANY live model from ANY configured provider via the **VS Code Copilot-style composer dropdown** (or enable **Auto-Route**!).

## Supported Providers & Live `/models` Endpoints
| Provider | Key Prefix Auto-Detect | Live Model Discovery Endpoint | Chat Base URL | Browser CORS Strategy |
|---|---|---|---|---|
| **Google Gemini** | `AIza`, `AQ.` | `GET https://generativelanguage.googleapis.com/v1beta/openai/models` (Bearer key; fallback `.../v1beta/models?key=`) | `https://generativelanguage.googleapis.com/v1beta/openai` | Direct browser (`runtime/` PR #34/#145) |
| **Mozilla Otari (US)** | `otk_` | `GET https://api.otari.ai/api/v1/models` (Bearer key) | `https://api.otari.ai/api/v1` | Direct browser (Default per spec) |
| **Mozilla Otari (EU)** | `otk_v1_eu_` | `GET https://eu.api.otari.ai/api/v1/models` (Bearer key) | `https://eu.api.otari.ai/api/v1` | Direct browser |
| **OpenRouter** | `sk-or-` | `GET https://openrouter.ai/api/v1/models?supported_parameters=tools` (public CORS!) | `https://openrouter.ai/api/v1` | Direct browser |
| **Anthropic Claude** | `sk-ant-` | `GET https://api.anthropic.com/v1/models` (`x-api-key`, `anthropic-version: 2023-06-01`, `anthropic-dangerous-direct-browser-access: true`) | `https://api.anthropic.com/v1` | Direct browser (`runtime/` PR #13) |
| **OpenAI** | `sk-proj-`, `sk-svcacct-` | `GET https://api.openai.com/v1/models` (fallback via user-opted `/api/llm-relay/openai/...` if browser CORS blocks) | `https://api.openai.com/v1` | Direct browser first; Edge relay fallback option |
| **Azure OpenAI / Foundry** | Custom | User enters Endpoint + Deployment(s) + API Version; optionally probes `/openai/deployments` | `/api/llm-relay/azure/<host>/<deployment>/<apiVersion>` | Stateless Edge relay (`api-key` header + SSRF allowlist) |
| **Custom / Ollama / LiteLLM** | Any | `GET <baseUrl>/models` | User-specified URL (`http://localhost:11434/v1` etc.) | Direct browser |

## Filtering & Grouping Returned Models
- Automatically strip non-chat models (embeddings, TTS, whisper, imagen, moderation, babbage, davinci) from the default list, while providing a `"Show all (N)"` toggle.
- Preserve real provider metadata when returned: context window, pricing tier, tool-calling support badge.
- Persist the last live-fetched list per provider in `localStorage` with `fetchedAt` timestamp + **Refresh Models** button.
- Never fabricate model IDs when a fetch fails: show the exact HTTP/CORS reason and let the user enter a custom model ID manually.

## Google Gemini Special Handling (First-Class Testing Target)
- Accepts BOTH legacy `AIza...` and newer `AQ....` AI Studio keys.
- Calls `v1beta/openai/models` with `Authorization: Bearer <key>` first; if a browser/key format expects native REST, falls back automatically to `v1beta/models?key=<key>` and filters for `supportedGenerationMethods` containing `generateContent`, mapping `models/gemini-...` cleanly for `runtime/llm.js`.
- Verified live with **Test Chat Ping** (`max_tokens: 8` + HTTP status + `ms` latency).

## Auto-Router Mode (VS Code Copilot-Style `"Auto (Best Configured)"`)
When the user selects **Auto** in the composer dropdown:
- Inspects every configured, verified provider key in the vault.
- Scores available models by capability & task intent (reasoning/negotiation → strongest configured model; quick catalog lookup → fastest flash/mini model; fallback chain if a provider returns `429` or `5xx`).
- Displays the chosen model pill transparently in the turn header (`Routed → Gemini · gemini-2.5-flash`).

## Security Contract
- All API keys live ONLY in browser `localStorage` / `sessionStorage`.
- Stage 1 `check_site.mjs` sends its stand-in Otari key only to `api.otari.ai` (`P6` invariant preserved).
- Never print keys in traces, HAR exports, error messages, or DOM outside masked password inputs.
