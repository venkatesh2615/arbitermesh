# Team release verification

Use Node 22, npm test, npm run check, npm run evals and npm run evals:live. Run the official Stage 1 and partner checks separately. A live Otari test requires a separate credential. The browser tests below use synthetic people and temporary holds only.

1. Open /?team=1. Submit the default brief. Decline. Expect zero provider requests. Repeat with consent and with optional Microsoft pre-reading. Check that each teamRates request contains only op and date and that each quote contains only its leg. The owner field is a digest of a random capability. No private cap or learner fields belong in a request.
2. For full availability expect 6+6 at $19,618.20. Simulate a price change and expect 5+7 at $19,647.90. Verify the prior approval cannot be reused. Before approving inspect both signatures, required lab count and fixed date. After approval open Records and verify the split. Use a later cohort for tests to avoid reducing first-date capacity.
3. In a test browser intercept the second hold with a 409 refusal after the first succeeds. Expect release calls at both providers and a fresh approval. Interrupt a release and reload. Reconcile both references before attempting another plan.
4. Set a cap of $10 and expect a refusal. Set a managed requirement above the team size and expect a local validation message. Set 6 people, all managed, and expect a single Orbit offer with sufficient capacity.
5. In Records run the voluntary time trial. Never use QA trials as human research results. Recruit independent participants and report all outcomes, order effects, failure and abandonment. No outcomes are uploaded automatically.
6. Exercise Connect a provider with an independently obtained public JWK, check the manifest, enable the role, and restore defaults. Use the reference example in the public kit for onboarding. The selected origin persists locally. Existing supplier records require the corresponding configured public key.

The current demo uses two related services. The Microsoft lesson is an external content dependency, not an external commercial supplier. Supplier adoption and participant outcomes require separate evidence.