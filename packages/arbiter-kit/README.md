# Arbiter kit

Run `node packages/arbiter-kit/bin/audit.mjs audit https://skillforge-academy.pages.dev/` from the checkout to verify the published network, front agent and configured supplier key. This is a read-only companion to the official conformance suite.

```js
import {defineArbiterBadge,verifyProvenanceReceipt,verifySupplierReceipt} from "@arbitermesh/arbiter-kit"
defineArbiterBadge()
document.querySelector("arbiter-receipt-badge").receipt = record
const buyer = (await verifyProvenanceReceipt(record)).valid
const supplier = await verifySupplierReceipt(record)
```

The badge checks buyer integrity. Verify the supplier separately before relying on signed terms. A valid historical statement can refer to released inventory. Check current status privately. The public pin set lives in supplier.mjs. Review key changes out of band. Do not publish private keys, quote capabilities or real buyer records.

## Independent demo supplier

After extracting the tarball, run `node package/bin/audit.mjs audit https://skillforge-academy.pages.dev/` with Node 22. The reference folder contains an exchange service for Cloudflare Pages. Deploy it alongside your own Open Agentic Web network and manifest. Apply supplier.sql to a private D1 binding named DB. Provision SIGNING_JWK as a private P-256 signing key in the service secrets. Use PROVIDER=orbit for managed pricing or omit for buyer cloud. Replace the matching demo vendor name in functions/exchange.js with your own name. Keep these group constraints, demo terms and no-payment behavior. The reference uses unmodified base catalog pricing.

Publish a CORS-readable agent-manifest.json with networks and an exchange entry. For example, use `{"endpoint":"/exchange","program":"team-v1","managed":false,"provider":"Example Academy","key":"/.well-known/supplier-signing-key.json"}` as exchange. Set managed=true for managed pricing. Publish only the public JWK. Share it with buyers independently. On Desk open Records and Connect a provider, enter the origin and public JWK, check the manifest and explicitly enable the provider. Verify both a changed quote and a temporary hold. No registry write is needed. Do not run the reference service against real money or real training inventory.

## AI procurement

Verify the two supplier statements and recorded policy in a Desk export offline with `node package/bin/audit.mjs verify-ai review.json`. The public exports evaluateAI, aiCatalog, modelSources, reviewTasks and verifyPacket support reproducible screening. Pass an explicit policy with integer cap in cents, use ("evaluation" or "commercial"), region ("EU" or "any"), days (0 or 30), personal and publicFacing booleans. Closed evaluation requires synthetic data. The signed packet binds a salted policy without the spending limit. It proves neither the buyer identity nor legal entitlement. Historical decisions need separate verification against current law, provider operations and license changes. Rates are synthetic.
