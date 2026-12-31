# Agent flows and release checks

The [Open Agentic Web runtime](https://github.com/cognizant-ai-labs/agentic-web) runs these networks in the browser. The public HOCON source compiles into each app's network. Website actions expose narrowly scoped JavaScript tools. The separate [Neuro SAN Python framework](https://github.com/cognizant-ai-lab/neuro-san) includes other deployment options. This project does not require Python services, NSFlow or Studio to run.

## AI procurement

Use website_screen_ai_offers on Desk to inspect an explicit buying request with consent. Each supplier publishes website_read_ai_terms, a read-only bridge action and an MCP read_ai_terms tool. Desk verifies the two independently signed price sheets, the pinned upstream files and every candidate combination in JavaScript. Only the human can approve the two-part temporary reservation. See [verification and exclusions](docs/AI-PROCUREMENT.md).

## Team planning

The coordinator calls website_plan_team_allocation for explicit team planning requests. The visitor approves live rates, quote requests and one possible replan. The team action receives no private limit. The browser solves a bounded allocation problem in cents. The agent never executes the team hold. On approval the browser rechecks each signed statement, then places holds sequentially. Cross-site writes use compensating releases and a browser recovery record. There is no distributed atomic transaction. Team history checks provider signatures and the aggregate, while the single-provider path also signs a buyer receipt.

## Boundaries

| Surface | What happens | Evidence to inspect |
| --- | --- | --- |
| Desk coordinator | Reads public state and delegates requests | Open chat with a configured model and compare two tracks |
| Catalog scout | Reads course data and can query SkillForge MCP | Inspect the tool row and the returned course ID |
| Terms auditor | Simulates bundles or stages a requested draft | Check version change and review the workspace |
| Settlement clerk | Requests an explicitly reviewed supplier offer with version and total locks | Change price before confirmation and verify refusal |
| Academy concierge | Reads catalog, quotes a bundle and selects a track | Compare the displayed total with the calculator |
| Seat registrar | Validates the request, obtains approval and requests a demo hold | Check the supplier reference |
| Production guest | Runs Gemini with shared, capped requests | Inspect model label and grounded actions without a personal key |
| Local guide | Uses local rules and public catalog math | It should identify itself as local and make zero model requests |

## Interaction contract

The [AG-UI event categories](https://docs.ag-ui.com/concepts/events) guide the local event adapter. Tools and delegated agents have distinct lifecycle events. The UI derives step labels, elapsed time and completion status from observed events. The trace download includes metadata only. Do not put credentials, private amounts or personal data in prompts. The local model vault uses browser storage and is unsuitable for shared computers.

The runtime renders CRUSE presentations. The shared calculator also works offline once the site is loaded. Its actions can edit a draft, open course review or request a read-only MCP check. A displayed estimate never authorizes a hold. History saves text and progress summaries. Recalculate to refresh an old quote.

SkillForge serves [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) on /mcp with list_skillforge_tracks, compute_bundle_quote and verify_attribution_policy. The buyer calculator asks for consent, initializes a session, sends notifications/initialized and calls compute_bundle_quote. It accepts JSON or an SSE result. The separate /exchange endpoint handles quote expiry and conditional inventory writes. Holds and receipts are simulated and have no payment authority.

## Before submission

- Run the commands in README.md. Start both apps using the same host spelling, 127.0.0.1.
- Check both origins with the challenge conformance script using --local-site locally. Repeat over public HTTPS after provisioning D1. The hosted manifests use publisher-funded Gemini and designate Otari as the default personal router. A scripted pass does not certify account access or a working provider key.
- The browser calculator and quote workflow use local supplier URLs in development. The published network's peer and MCP URLs target the Pages deployment. Recheck remote MCP, peer consent and registry discovery there.
- Use the organization-approved key and a fresh browser profile for a live trial. Do not share a trace, recording or screenshot containing real credentials.
- Validate phone rotation and keyboard focus, provider setup, refusal, cancellation, changed price, inventory contention, recovery, receipt verification and export. A self-signed receipt verifies content integrity and does not attest to supplier identity.

