# Pack of Five roadmap

Updated December 20, 2026.

## Current milestone: verify Care Partner access

Live permission checks passed for the CNC and Test Shelter baseline, Max’s care-notes-only assignment, and note visibility on both sides. The shelter still showed the assignment as active after the attempted revocation. An inline revocation form and a read-only regression script are prepared locally. Deploy the form, then run the script against separate test sessions before and after revocation using `node scripts/check-care-partner-assignment.mjs active` and `node scripts/check-care-partner-assignment.mjs revoked`. Keep session cookies out of GitHub and chat.

Live check, December 20, 2026: CNC signed into the verified Care Partner portal and requested a relationship with Test Shelter. Production had the provider handler at the shelter review endpoint. GitHub commit `a2e6c6d` restored the shelter review route, Cloudflare deployed it successfully, and Test Shelter approved CNC. The queue showed zero pending requests and confirmed no records were shared. CNC's signed-in Assigned Work check is still pending.

Implemented locally: provider verification, relationship review, animal-specific permissions, limited medical summaries, care notes with addenda, private documents, and audit history. Expiration, relationship shutdown, and custody changes have access controls. The user confirmed finishing the latest GitHub handoff for the stale-page expiration fix. The deployed revision, production migration status, and signed-in results still need verification.

Local testing: `scripts/check-care-partner-assignment.mjs` now accepts `expired` alongside `active` and `revoked`. It checks that the shelter retains the test note, the Care Partner receives an access denial without note content, and the shelter has exactly one system-generated expiration audit event. Fixture-based tests passed for all three modes and caught simulated note leakage and duplicate expiration events. The script has not been run with live credentials.

Live check, December 20, 2026, after 6:33 p.m. Central: Birdie's old care-notes link denied access in CNC's signed-in session. Test Shelter's refreshed assignment history showed Birdie as expired, and the shelter could still open and read the original test note.

Use sample records and separate organization accounts:

1. Confirm the deployed code and relevant Neon migrations, especially assignment expiration and custody revocation.
2. Approve a relationship. Verify that the provider sees no animal until an assignment is created. Check that viewers can read permitted sections and contributors can add permitted notes and documents.
3. Verify denial when permission is missing and after expiration, relationship suspension, and custody transfer. Use a separate assignment for each lifecycle test. Verify that returning an animal requires fresh authorization.
4. Confirm the assigning organization retains its records and the audit shows why access ended. Check that private audit notes and staff email addresses are visible only to authorized organization reviewers.

## Product decisions to carry forward

- One login can combine personal roles such as foster, volunteer, and pet owner with one organization. Portal navigation reflects actual access.
- Shelter Express handles shelter listings and urgent animals. Rescue Manager is for rescues. The public can offer help, while rescue tags require authorized rescue access and shelter approval.
- Shared directory listings use one source. Signed-in private notes and relationships are scoped to the authorized organization or account.
- Retain material records and their audit history. Use archival and addenda where the workflow calls for them.

## Next larger feature: donation pledges

Design a pledge as a commitment, with a clear recipient and tracking for promised, requested, and received funds. Keep repeat non-fulfillment restrictions private and provide a contact route for review and reinstatement. Working proposal: two unfulfilled pledges in twelve months. Confirm how a pledge becomes unfulfilled and how disputes or late payments affect eligibility before launch.
