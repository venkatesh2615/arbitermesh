# ArbiterMesh release guide

## Production topology

| Site | Hosted service | Data |
| --- | --- | --- |
| [Desk](https://arbitermesh-desk.pages.dev/) | Browser agent network, policy checks, /api/verify | Browser history, optional personal keys, buyer receipts and pending status |
| [SkillForge](https://skillforge-academy.pages.dev/) | Catalog, MCP, bridge, optional lab | D1 arbitermesh-supplier, supplier signing key |
| [Orbit](https://arbitermesh-orbit.pages.dev/) | Managed lab supplier, MCP, bridge | D1 arbitermesh-orbit, independent signing key |

Orbit is a separate test tenant built from Academy by apps/orbit-labs/brand.mjs. The local port 8082 page is a fixture. Publishing that folder directly omits the full production site. The two hosted suppliers are operated by this project. LicenseLedger is an independent optional bridge read. Only MIT and Apache-2.0 matrix entries are available in this flow. The answer describes a same-license comparison and cannot establish course rights or clearance.

## Deploy

1. Use Node 22. Run npm run sync:kit, npm run build, npm run check, npm test and npm run evals. Review generated changes, including the synced vendor files. The official runtime stays unchanged.
2. Apply scripts/supplier.sql to both D1 databases. Apply scripts/guest.sql to arbitermesh-limits. The LIMITS binding uses only that isolated database across all three sites. Only supplier apps receive their own inventory binding.
3. Provision GUEST_GEMINI as a production Pages secret on all three projects. Provision independent SIGNING_JWK private P-256 signing keys for the two suppliers. Never regenerate those on normal releases. Never store private values in this repository. To rotate signing keys, plan historical verification first. Compare the public JWK files in the Desk directory to the pins in packages/arbiter-kit/supplier.mjs, update in a coordinated release and sync the kit. The deployment needs LIMITS_D1_ID, SUPPLIER_D1_ID and ORBIT_D1_ID in the staging environment.
4. Use README deployment instructions. Deploy the suppliers first. A site switching versions may serve different routes briefly. Verify the public manifest, network and guest service after propagation. Use the package audit command for each supplier. Roll back through Cloudflare Pages to a compatible version if verification fails. A Pages rollback does not revert D1 data or keys.
5. Run both check_production modes. Each --demo-hold run temporarily allocates one seat in the last cohort. The suite checks duplicate confirmations, pinned signatures, edge verification and an altered copy. Run check_guest separately. Each successful guest check consumes one model request.
6. Run the official check_site script for all three public domains. Use the upstream check_partner script from a full upstream checkout. The standalone tools copy lacks the runtime import. Document model skips accurately.

## Guest controls

The guest origin accepts same-origin JSON requests without an Authorization header. It calls one fixed Google endpoint and model. It rejects non-text message content and limits request bytes to 65,536, messages to 48, tools to 40 and output tokens to 1,536. Atomic D1 buckets limit calls to 18 per IP per minute and 80 per UTC day. Shared caps are 40 per minute and 400 per UTC day. A temporary 502, 503 or 504 before streaming gets one retry charged against the same caps. One multi-step turn may spend multiple calls. A day's IP bucket uses a dated digest. Expired counters are removed on subsequent successful requests. These are application limits, independent of Google project quotas and billing. They cannot prevent every misuse or limit costs from other applications using this key. Configure upstream budget alerts, monitor quota usage and disable the hosted secret to suspend funding if needed. The manual purchase flow works without AI.

Personal keys persist in the provider vault in that browser. Use guest AI switches the router and preserves saved entries. Remove Key deletes a saved entry. Revocation is separate. Avoid shared machines. Do not paste budgets or customer data into chat. Guest prompts are processed by Google.

## Evidence boundaries

Run node evals/leakage_benchmark.mjs for Gemini and add --otari only with an Otari credential. Twelve independent synthetic tasks compare intentionally exposed test fields with omission plus the egress scanner. Counts are exact test-string matches and exact total presence. No draft is sent to a seller. This is a controlled privacy regression, not a general model-security score.

Run node scripts/check_production.mjs --orbit for six invalid reply fixtures. The ?rogue=1 Desk query requests a changed price on Orbit after consent. Also supported are date, seats, license, lab and signature. Only the reply changes. Stored terms stay intact.

POST a synthetic exported receipt as JSON to /api/verify to check the buyer digest and pinned supplier terms. This route reports historical integrity only. Prefer local verification for private records. Buyer identity is self-generated. Approval tokens stay out of the supplier proof. The browser may retain historical records made before this release. Treat those exports and all hold links as private.
