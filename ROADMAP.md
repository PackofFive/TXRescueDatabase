# Pack of Five roadmap

Updated December 21, 2026.

## Care Partner testing and rollout checks

Core live testing is complete. Coverage includes relationship approval, assignment visibility, expiration, suspension, custody transfer, care-note retention, document access, and audit privacy. Returned to Shelter closes the rescue case. The live custody handback requires the original shelter to confirm receipt.

Live checks passed for the CNC and Test Shelter baseline, Max’s care-notes-only assignment, note visibility on both sides, and denial after revocation. Keep session cookies out of GitHub and chat.

Live check, December 20, 2026: CNC requested a relationship with Test Shelter. GitHub commit `a2e6c6d` restored the shelter review route, Cloudflare deployed it, and Test Shelter approved CNC. The queue showed zero pending requests and confirmed no records were shared by the relationship approval.

Implemented locally: provider verification, relationship review, animal-specific permissions, limited medical summaries, care notes with addenda, private documents, and audit history. Expiration, relationship shutdown, and custody changes have access controls. The user confirmed finishing the latest GitHub handoff for the stale-page expiration fix. The signed-in expiration result is recorded below.

Local testing: `scripts/check-care-partner-assignment.mjs` now accepts `expired` alongside `active` and `revoked`. It checks that the shelter retains the test note, the Care Partner receives an access denial without note content, and the shelter has exactly one system-generated expiration audit event. Fixture-based tests passed for all three modes and caught simulated note leakage and duplicate expiration events. The script has not been run with live credentials.

Live check, December 20, 2026, after 6:33 p.m. Central: Birdie's old care-notes link denied access in CNC's signed-in session. Test Shelter's refreshed assignment history showed Birdie as expired, and the shelter could still open and read the original test note.

Live check, December 20, 2026: Test Shelter created a separate care-notes-only assignment for Birdie and CNC saved a non-clinical test note. Suspending the relationship revoked the new assignment. CNC's direct care-notes link denied access, while Test Shelter opened the revoked assignment and read the original test note. Test Shelter then restored the CNC relationship to active. Birdie's suspension-test assignment stayed revoked and a fresh load of the old link as CNC still denied access.

Use sample records and separate organization accounts:

1. Confirm the deployed code and relevant Neon migrations, especially assignment expiration and custody revocation.
2. Approve a relationship. Verify that the provider sees no animal until an assignment is created. Check that viewers can read permitted sections and contributors can add permitted notes and documents.
3. Verify denial when permission is missing and after expiration, relationship suspension, and custody transfer. Use a separate assignment for each lifecycle test. Verify that returning an animal requires fresh authorization.
4. Confirm the assigning organization retains its records and the audit shows why access ended. Check that private audit notes and staff email addresses are visible only to authorized organization reviewers.

Local custody check, December 20, 2026: A disposable PostgreSQL database ran the custody-revocation migration and the application's care-note read handler against a separate test assignment. Moving the animal to a test rescue revoked CNC's assignment and produced one system audit event. Test Shelter could read the original note throughout. Returning the animal left the assignment revoked and CNC's access denied. This check did not exercise production accounts or the live transfer interface.

Local permission check, December 20, 2026: A separate synthetic assignment exercised the medical summary, document, and audit handlers against disposable PostgreSQL with simulated sessions and storage. Medical and document permissions worked independently. A viewer could download but could not upload, a contributor could upload a private document, and unrelated accounts and unlinked files were denied. Revocation blocked the provider's medical and document access while the shelter retained the file. The shelter owner saw private audit details, the provider saw redacted history, and an unrelated provider was denied. Production sessions and storage were outside this check.

Live permission check, December 20, 2026: A separate time-limited Birdie assignment enabled only limited medical summary and document uploads for CNC. The limited summary loaded with no medical events or medications. A synthetic PNG saved and downloaded in both CNC and Test Shelter sessions. The upload form displayed a reset error after saving and showed the document after refresh. The shelter audit displayed actor emails and private notes, while CNC saw the event history with actors labeled Authorized user and private details omitted.

Live upload fix: GitHub commit `49633f5` passed the Cloudflare Pages deployment check. CNC uploaded a second synthetic PNG in Birdie's existing test assignment. The form cleared, showed a success message, and listed the new file without a page refresh.

Live revocation check: Test Shelter revoked Birdie's medical-and-document test assignment. CNC's direct medical-summary and retest PNG links denied access. Test Shelter downloaded the same PNG after revocation, and it matched the original.

Live audit privacy after revocation: CNC could still read all five events for Birdie's revoked medical-and-document assignment, with private notes and actor emails omitted from every event. Test Shelter could see the corresponding actor emails and the private revocation reason.

## Product decisions to carry forward

- One login can combine personal roles such as foster, volunteer, and pet owner with one organization. Portal navigation reflects actual access.
- Shelter Express handles shelter listings and urgent animals. Rescue Manager is for rescues. The public can offer help, while rescue tags require authorized rescue access and shelter approval.
- Shared directory listings use one source. Signed-in private notes and relationships are scoped to the authorized organization or account.
- Retain material records and their audit history. Use archival and addenda where the workflow calls for them.

## Donation pledges

Local first release implemented: eligible animal profiles offer a separate pledge form, accounts have a private My Pledges view, and rescue owners or administrators can request payment and record receipt in Donation Pledges. The existing donation or supplies offer is still available. Pledges use USD and allow a single record per account and animal to prevent repeat submissions. Supported payments are recorded after they arrive through the recipient's own donation channel. Local PostgreSQL checks covered recipient eligibility, duplicate submissions, cancellation, access boundaries, transfer, and receipt history. The production rollout and live checks are recorded below.

Today, “Donation or supplies” is a general help offer with contact information and a message. It has no structured amount, payment recipient, fulfillment status, or verified donor identity. Add a dedicated pledge flow and preserve the existing offers, including offers of supplies.

**Proposed first release.** A signed-in donor pledges a dollar amount from a public animal profile. The pledge form shows the intended recipient when known. For an urgent shelter animal awaiting placement, keep the pledge pending until an eligible recipient is confirmed. A completed rescue transfer provides a recorded receiving organization. Keep the actual recipient on the pledge once assigned so a later custody change cannot silently redirect it. The recipient requests and records payment made through its own donation channel.

**Private tracking.** Show the donor their own pledges and the receiving organization the pledges assigned to it. Record who changed each status and when. Track pledged, payment requested, received, and closed outcomes. A pledged amount and funds received should be reported separately.

**Follow-through.** Deployed to production. Payment instructions start a 14-day window, with an in-app reminder in My Pledges from day seven. Changing the instructions restarts the window. A receiving rescue owner or administrator may confirm non-fulfillment after the deadline and can record late payment to remove it from the count. Partial and disputed payments should stay open for the rescue to resolve. Two confirmed unfulfilled pledges in a rolling six months pause new pledges. Donors can request a private review in My Pledges, and a platform owner or case administrator can lift the restriction and clear prior counts while retaining the audit history. Existing open payment requests get a fresh window at migration. This release uses in-app reminders and does not schedule email. Payment remains with the receiving rescue. Local database and TypeScript checks passed. The production rollout and live checks are recorded below.

**First implementation slice.** Build pledge creation and private donor and recipient views through payment recording. Test that an unrelated organization cannot read or update a pledge, the recipient is assigned only once, repeated submissions do not create duplicate pledges, and closing an animal listing does not erase pledge history. Add restriction enforcement after the follow-through rules are confirmed.

Production rollout, December 20, 2026: Applied `db/migrations/20261220_animal_donation_pledges.sql` on Neon production and verified both tables exist. GitHub commit `e6e8d42` passed its Cloudflare Pages deployment check. Max's Test Shelter profile offered both the separate pledge action and the existing help form with Donation or supplies. A $1 test pledge appeared in My Pledges as Awaiting receiving rescue, and cancellation left an auditable Cancelled record. No payment was made. Recipient-side payment handling passed locally and was not exercised in this live shelter-listing test.

Live rescue-side check: Test Page - Pack Of Five was classified as Animal Rescue. CNC pledged $1 for Rosie. The rescue added clearly labeled test-only instructions and recorded a simulated receipt. CNC's My Pledges showed the instructions at Payment requested and again at Received. No money moved.

Shelter-to-rescue pledge check: A disposable PostgreSQL test found an ambiguous column reference in the checked-in transfer function. After applying the local fix in `db/migrations/20261220_fix_shelter_tag_transfer_column.sql`, the pledge stayed pending and hidden from the rescue through tag approval. Completing the transfer made it visible only to the receiving rescue, which could share test instructions with the donor. The competing tag closed as expected. No payment or receipt was recorded. The production transfer check is recorded below.

Live shelter-to-rescue check: Applied the column qualification, supported custody event, and neutral placement fixes in Neon. An approved synthetic tag did not expose the $1 pledge to Test Page - Pack Of Five. Confirming the transfer in Rescue Manager moved the synthetic animal into the test rescue, disabled its public listing, and made the pending pledge visible in Donation Pledges. The pledge was left pending for inspection. No payment request, receipt, or money transfer occurred.

Live transferred-pledge follow-up: Test Page - Pack Of Five added instructions explicitly marked as test-only. CNC saw the receiving rescue and those instructions at Payment requested. The rescue recorded a simulated receipt, and both accounts showed Received. No money moved.

Live follow-through checks: Applied `db/migrations/20261220_pledge_follow_through.sql` in Neon. GitHub commit `8b35c84` passed Cloudflare Pages deployment. The donor saw the day-seven reminder, and the rescue saw the unfulfilled confirmation control only on the overdue pledge. A rolled-back production database check rejected an early confirmation and a new pledge after two confirmed misses. In the live app, the donor requested review, an administrator approved it, and the donor saw the restriction lifted and saved a new $1 pledge. The test pledges were canceled and the synthetic listing unpublished. No money moved.

### Pledge regression checklist

Passed locally December 21, 2026, using the application pledge and review handlers with simulated sessions and a disposable PostgreSQL database. The checks used synthetic pledges and a simulated receipt. Production records were untouched.

- [x] Decline a review for a donor with two counted misses. Verify the donor endpoint returns the decision and a new pledge is still rejected.
- [x] Simulate the rescue recording full late payment on one of two counted misses. Verify the pledge switches to Received, the count drops to one, and the donor can pledge again.
- [x] Move one of two confirmed misses across the rolling six-month boundary in a disposable test fixture. Verify the count drops to one and the pledge stays in history.

Use synthetic pledges and simulated receipts for these checks.

## Live Care Partner custody verification

Test Shelter created a private synthetic animal and a separate care-notes-only assignment for CNC. CNC saved a non-clinical test note and both accounts could read it. Simulating custody transfer to the test rescue in production Neon automatically revoked the assignment. CNC’s direct care-notes link denied access while Test Shelter could still read the original note. After the synthetic animal returned to Test Shelter, the assignment remained revoked and CNC’s old link still denied access. Test Shelter retained the note. The custody changes were simulated in Neon and access was checked in both live portals.

Live screen check completed December 21, 2026. A separate care-notes-only assignment and note were created for the private synthetic animal. An approved synthetic tag was prepared in Neon so the draft could stay private. The test rescue used Confirm Animal Received in Rescue Manager, which revoked the assignment. The rescue then recorded Returned to Shelter, closing the rescue case without changing the custodian. CNC's original note link denied access both after transfer and after the outcome. In Shelter Express, Test Shelter confirmed that the exact assignment still showed Revoked and opened the original test note.

## Homepage portal layout

Verified on the live homepage December 21, 2026. The organization cards appear in the requested order: Rescue Manager, Volunteer Portal, Care Partner Portal, and Shelter Express. Pet Owner has a dedicated section and prominent sign-in button below the cards.

## Shelter custody handback

Implemented locally on December 21, 2026. For a completed shelter tag transfer, the rescue records Returned to Shelter and requests the return under Shelter Tags. Only an owner or administrator at the original shelter can confirm receipt. Confirmation creates a private shelter intake linked to an audited return and leaves the rescue's closed file and private records with the rescue. Prior Care Partner assignments remain revoked, and confirmation revokes any active assignment on the rescue file. Retries reuse the confirmed intake.

The application handlers and migration passed a disposable PostgreSQL test using a synthetic animal. The test covered organization boundaries, receipt before request, duplicate requests and confirmations, shelter intake privacy, a retained care note, old and active assignment revocation, and rejection of reopening the confirmed rescue case. Production Neon committed the migration before GitHub commit `1122f1b` deployed successfully through Cloudflare Pages.

Live portal check, December 21, 2026: Test Page - Pack Of Five requested the return of the existing private synthetic custody-test animal. While the request was pending, Neon showed rescue custody and no shelter intake. Test Shelter confirmed receipt in Shelter Express, and the linked private intake became available to Test Shelter. The rescue retained its closed case. CNC’s original care-note link still denied access, while Test Shelter opened the original note from the revoked assignment.

## Portal sign-in follow-up

Deployed and verified December 21, 2026. The Shelter Express sign-in accepts both the canonical shelter link and the longer shelter-express link used during live testing. The longer link now opens the Shelter Express form. Existing portal access checks still determine which account can enter the workspace. Verified the link handling for every existing portal and the default. Cloudflare deployed GitHub commit `7c210b9`. The live longer link displayed the Shelter Express heading and sign-in form. No Neon migration was required.

Account clarity follow-up deployed through Cloudflare in GitHub commit `c63fba8`. A live signed-in session showed the email immediately below the My Account title. TypeScript verification passed. No Neon migration was required.

Password-reset navigation follow-up deployed through Cloudflare in GitHub commit `ea2eaad`. Starting a reset from a portal sign-in keeps that portal on the request page, the email link, and the return to sign-in. Existing links without a portal continue to open the default sign-in. TypeScript and portal-link checks passed. The delivered CNC test email opened the reset form, and Back to Sign In returned to Care Partner. The test left the password unchanged. No Neon migration was required.

Password-reset confirmation deployed through Cloudflare in GitHub commit `ce3b0fd`. A live check confirmed that the page showed the entered test address and that Use a different email returned to a blank field. The same generic response still applies to every address. TypeScript passed.

Portal access follow-up deployed through Cloudflare in GitHub commit `8958e52`. The live Shelter Express access screen showed the signed-in test account's email. Go to My Account opened the account page, and signing out returned to the Shelter Express sign-in form. TypeScript passed. No Neon migration was required.

Portal navigation follow-up deployed through Cloudflare in GitHub commit `e35dd37`. The live sign-in link Choose another portal jumped to the homepage portal section and brought all five choices into that section. TypeScript passed. No Neon migration was required.

## Urgent listing walkthrough

Live test with synthetic Maple. A signed-out visitor found the public listing and submitted a foster offer. Test Shelter declined it and verified it in Closed. Test Page - Pack Of Five requested a rescue tag, which appeared in Pending Shelter Approval. Test Shelter used Move forward and verified Awaiting transfer. The rescue saw Approved for Transfer and the separate Confirm Animal Received action. The shelter withdrew the approval, declined the test request, and unpublished Maple. No custody transfer occurred.

The rescue tag form and shelter queue update is live through Cloudflare in GitHub commit `7f689a4`. The test rescue submitted a rescue contact and proposed pickup window for synthetic Juniper. Test Shelter saw the requesting rescue, contact, and pickup timing together, then used Approve tag. Both portals showed the approval awaiting transfer. The shelter withdrew approval, declined the test request, and unpublished Juniper. No custody transfer occurred. TypeScript passed, and no Neon migration was required. Private visitor offer status is live through Cloudflare in GitHub commit `389abf2`. A signed-out visitor saw the approved-rescue eligibility reminder and no tag action, while the test rescue saw Request Rescue Tag. A visitor offer on synthetic Juniper showed Received and then Declined after the shelter decision, with no contact details. The page without a token was unavailable. Juniper was unpublished and the private status still worked. TypeScript and local token validation passed. No Neon migration was required.

Visitor offer email receipts and shelter decision updates are live in GitHub commit `52e7b61`. Cloudflare uses the verified Pack of Five sender. Resend delivered both Juniper test emails with the same private link, which showed Declined when opened signed out. Juniper was unpublished after testing.

Shelter Express offers now separate rescue tags and help offers. Approved rescue tags display pickup timing and rescue contact with Confirm Animal Received. The public profile and urgent-list endpoints use fresh responses so approval and custody changes are reflected on the next view. Cloudflare deployed commit `b8dd183` on December 22, 2026. One live Juniper test verified the rescue-tag queue, public transfer-pending notice, pickup timing and rescue contact, and Confirm Animal Received. Juniper appeared in Animals in Our Care and disappeared from the public urgent list. No Neon migration was required.

Tag approval withdrawal asks for confirmation and allows an optional reason in private shelter activity. Rescue Manager displays Approval withdrawn and removes the receipt action while the request is back under review. Published listings reopen for eligible rescue tags once approval is withdrawn. Cloudflare deployed commit `5db1661` on December 22, 2026. One live Maple test confirmed that the shelter could read the reason in private activity, the reason was absent from the rescue and public screens, the receipt action disappeared, and Request Rescue Tag returned for the eligible rescue. Maple remained with Test Shelter and was unpublished afterward. No migration was required.

Rescues can withdraw a pending or approved tag before receipt. The request stays in both organizations’ history as Withdrawn by rescue. If approved, withdrawal removes the receipt action and reopens the public listing for eligible tag requests without changing custody. Cloudflare deployed commit `04c9fd3` on December 22, 2026. One live Maple test reused the existing request and confirmed the receipt action disappeared, the shelter saw Withdrawn by rescue in Closed, and an eligible rescue could reopen the tag request form. Maple was unpublished after the check. No Neon migration is required.

Shelter decisions email the rescue contact when a tag is approved, declined, or approval is withdrawn. Emails open the exact request in Shelter Tags and explain the next step without including shelter notes. Decisions remain recorded if email fails, and repeating the same decision does not send a duplicate. Cloudflare deployed commit `1ea8032` on December 22, 2026. Resend delivered one approval email for synthetic Maple. Its exact link opened only Maple’s request in Approved for Transfer with the proposed pickup window and receipt action. Test Shelter then withdrew approval, Resend delivered the withdrawal email, and Maple was unpublished. No Neon migration is required.

Shelter Express shows open request counts before resolving an urgent listing. Closeout removes the public listing, preserves open tags and help offers in history as Listing resolved, and leaves them closed on private reopen. Private visitor status links show the resolution without exposing notes. Cloudflare deployed commit `2cc650e` on December 22, 2026. One live Maple test verified public removal, Listing resolved in rescue history, and private reopening with the old tag still closed. The test used the Other resolution after production rejected No longer urgent under the existing animal_outcomes outcome-type constraint. Migration `20261222_allow_no_longer_urgent_outcome.sql` extends the existing outcome check to accept No longer urgent. Cloudflare deployed commit `090cd08`. The migration ran successfully on production Neon, and a single live Shelter Express test on December 23, 2026 confirmed synthetic Maple saved as No longer urgent and remained resolved after reload.

Automatic closure emails notify open visitor and rescue contacts when Shelter Express resolves a listing, and competing rescues when a transfer completes. Messages point to the existing status page or tag request. Failures are recorded in private shelter activity, and a repeated close or transfer does not resend. Cloudflare deployed commit `aab6c14`. A live check resolved synthetic Maple as No longer urgent after one visitor offer. Resend delivered one closure email, and the original offer status link in that email showed Listing resolved. Maple was left resolved and unpublished. Competing-tag email content and failure history were checked locally. No Neon migration is required.

Urgent listings have an optional editable deadline with the local time zone visible in Shelter Express. The public urgent card and profile show the deadline or Deadline passed. Deadline soonest sorts dated listings before listings without deadlines. Passing a deadline leaves the listing open. Older deadline text remains in existing listing descriptions. Applied the deadline migration in production Neon and deployed commit `8221dc3` on December 23, 2026. One live Maple test showed the same Central Time deadline on the card and profile, placed Maple first under Deadline soonest, and showed Deadline passed on both open pages while the listing remained open. Maple was unpublished afterward.

Shelter Express flags passed deadlines on the dashboard and links to a filtered Urgent Animals queue. Only published, unresolved urgent listings count. Each matching card links to its editable deadline, and extending or clearing a deadline removes it from the queue on the next visit. Cloudflare deployed commit `c1c6ab0`. One live Maple test confirmed the dashboard showed one passed deadline, the linked queue showed Maple with Review deadline, and extending the deadline reduced the queue to zero while Maple stayed publicly listed. Maple was unpublished afterward. No Neon migration is required.

Urgent listing share text uses saved public details, the shelter name, and the deadline with its time zone. Shelter staff can copy the post or link and select the same text if clipboard access is unavailable. Public animal links serve listing-specific social preview metadata while published and generic metadata after unpublishing. Cloudflare deployed commit `df5e04c`. One live Maple test showed copy success, verified the selectable text and link, and confirmed listing-specific Open Graph metadata switched to generic after unpublishing. The browser automation could not read back the page clipboard, so exact clipboard content, forced rejection, and the public-photo metadata branch were checked locally. No Neon migration is required.

Public urgent listings can be filtered by species and county alongside search, priority, and deadline sorting. The URL retains the filters, animal profiles link back to that view, and Clear filters keeps the directory’s shelter selection. Listings with no recorded county are available under County not listed. Cloudflare deployed commit `db602e7`. The live Test Shelter link restored Dog, County not listed, Max, and Deadline soonest in a new tab. Clearing filters restored the defaults and retained Test Shelter. The only public listing had no recorded county, so named-county matching was checked locally with mixed fixture data. No Neon migration is required.

Shelter Express can record structured help types alongside the public description. Urgent listing cards and profiles show those needs, and Help needed works with existing filters and shared URLs. Offer links preselect the corresponding visitor help type while rescue tag eligibility keeps its existing checks. Legacy descriptions remain usable. The migration ran in production Neon, and Cloudflare deployed commit `cd728e6` on December 23, 2026. One live Maple test verified that Transport filtered the list to Maple, persisted in the URL, and was preselected as Transportation when opening the offer form from the profile. The offer was left unsubmitted and Maple was unpublished.

Review offers on an urgent animal card opens the Shelter Express queue scoped to that animal, including when it only has closed offers. The animal remains selected across status tabs, and help offers can be narrowed by help type. Staff can clear either filter independently. Cloudflare deployed commit `8fa727f`. One live check opened Review offers from Maple’s card, retained Maple in Closed, and showed the existing offer under Foster care while Transport hid it. Both clear controls preserved the other filter. No listing or offer was changed. No Neon migration is required.

New offers and rescue tag requests on published urgent shelter listings notify one approved Shelter Express owner or administrator. The email includes the animal, offer type, and an authorized link to the exact offer. Submitter details stay in the shelter queue, and a notification failure leaves the offer saved. Cloudflare deployed commit `fc2b0e4`. One live Maple transport offer produced one delivered Test Shelter notification. Its exact link opened only that offer in Needs action using the existing shelter session, and the email omitted the test submitter details. Maple was unpublished afterward. No Neon migration is required.

Shelter staff can open Review help needed from a help offer, clear a confirmed need, and save the listing. Public help filters use the remaining needs. The original offer and its history remain in the shelter queue. Cloudflare deployed commit `3c0636b`. One live test opened the help editor from Maple’s existing Transport offer, removed Transport, and verified Maple disappeared from the Transport filter, remained under Foster care, and still had its original offer in Needs action. Maple was unpublished and no longer appeared in the public list. No Neon migration is required.

The Shelter Express dashboard opens the rescue-tag-only Awaiting transfer queue. On a listing with an approved tag, View approved tag opens the exact request with its rescue contact and proposed pickup timing. The receiving rescue confirms physical receipt to complete the custody transfer. No Neon migration is required.

## Private tools on the shared directory

Directory search follow-up deployed through Cloudflare in GitHub commit `dfc6e21`. A live no-results search with all three filters set confirmed that Clear search and filters cleared the fields and URL parameters, restored all 583 listings, and returned keyboard focus to Search organizations. TypeScript passed. No Neon migration was required.

Directory filter accessibility follow-up deployed through Cloudflare in GitHub commit `93c9dd8`. The live browser exposed distinct accessible names for region, species, and capability. Selecting Cat changed the count from 583 to 202 matches in the screen reader status region. Verified the accessibility markup and update without listening to speech output. TypeScript passed. No Neon migration was required.

Directory loading recovery deployed through Cloudflare in GitHub commit `27d75c8`. A live browser test blocked only the listings request, then restored it and used Retry loading directory. The listings reloaded with the original Austin search and region, species, and capability filters. The region control temporarily displayed All regions until its options loaded. TypeScript passed. No Neon migration was required.

Region display follow-up deployed through Cloudflare in GitHub commit `374a0c2`. A live browser test showed Central Texas selected during initial loading, after a simulated listings failure, while retrying, and after the listings returned. TypeScript passed. No Neon migration was required.

The directory reset for matching searches deployed through Cloudflare in GitHub commit `e8ebc83`. The button appeared beside the count for a live search with one match. Clicking it cleared the search, all three filters, and the URL parameters, restored all 583 listings, and returned focus to Search organizations. TypeScript passed. No Neon migration was required.

Copy search link deployed through Cloudflare in GitHub commit `a994e2b`. The live Chrome test copied a URL containing only the four search and filter parameters, then opened it in a new tab and confirmed Austin, Central Texas, Cat, and Owner Surrender were restored. TypeScript passed. No Neon migration was required.

Active directory filter chips deployed through Cloudflare in GitHub commit `17211b6`. A live browser test removed Cat and confirmed that Austin, Central Texas, and Owner Surrender stayed selected. The URL dropped only the species filter, and focus returned to Search organizations. TypeScript passed. No Neon migration was required.

The Organization type directory filter deployed through Cloudflare in GitHub commit `0069a1f`. Live testing confirmed that choosing a type narrowed the results, removing its chip preserved Austin and Central Texas, a copied link restored Animal Rescue in a new tab, and Clear search and filters reset the search and all four filters. TypeScript passed. No Neon migration was required.

The combined Animal Rescue filter deployed through Cloudflare in GitHub commit `e72c9f1`. Both legacy links returned the same 422 listings in the live directory, with Rescue and Animal Rescue labels still visible. TypeScript passed. No Neon migration was required.

Verified organizations only is live through Cloudflare in GitHub commit `dbf5e0e`. All three filtered listings displayed the Org-Verified badge. Removing the verification chip preserved Central Texas, and Clear search and filters reset both and returned focus to search. Copy search link showed its success message, and opening the equivalent URL in a fresh tab restored Animal Rescue and the verification checkbox. Browser automation could not read the copied clipboard text directly. TypeScript passed. No Neon migration was required.

Show all matching organizations is live through Cloudflare in GitHub commit `55270c0`. A live search for Austin in Central Texas went from zero to seven matches after clicking the button. The search and region stayed selected, only the verification parameter was removed, and focus returned to search. No Neon migration was required.

The Org-Verified explanation is live through Cloudflare in GitHub commit `40fb789`. The live directory displayed it beside Verified organizations only and associated it with the checkbox as its accessible description. No Neon migration was required.

Copy organization link is live through Cloudflare in GitHub commit `dbb1224`. The button reported success, and opening the equivalent direct URL in a fresh tab expanded only the 2 Bullies and A Blonde card. Browser automation could not read the copied clipboard text directly. No Neon migration was required.

The missing listing fallback is live through Cloudflare in GitHub commit `d52ce0d`. A synthetic missing organization link displayed the unavailable message. Browse directory opened the base directory URL, cleared the notice, and showed all 583 listings. No Neon migration was required.

Manual fallback for both copy buttons is live through Cloudflare in GitHub commit `e551a93`. With clipboard writes blocked, both buttons showed their exact URLs in read-only fields and selected the full URL on focus. No Neon migration was required.

The directory card keyboard fix is live through Cloudflare in GitHub commit `429288a`. Enter and Space toggled the focused test card. Space on Claim it left it expanded and Enter followed the link. Enter and Space on Copy organization link left the card expanded while the button handled the keypress. No Neon migration was required.

The directory details buttons are live through Cloudflare in GitHub commit `2401498`. Show details opened the 2 Bullies and A Blonde card and changed to Hide details. Hide details closed the card and restored Show details. No Neon migration was required.

Directory card keyboard focus outlines are live through Cloudflare in GitHub commit `fde772e`. Keyboard tabbing on the live directory showed a solid 3px outline on Show details, Hide details, Claim it, and Copy organization link. No Neon migration was required.

The directory card Escape shortcut is live through Cloudflare in GitHub commit `3f2f69c`. Pressing Escape from Copy organization link hid the expanded details and moved keyboard focus to Show details on the same card. No Neon migration was required.

Collapse all details is live through Cloudflare in GitHub commit `26aa9cd`. On the public directory, it was hidden with zero or one open card and appeared with two. Clicking it closed both cards and preserved the Austin search and Central Texas filter. No Neon migration was required.

Skip to directory results is live through Cloudflare in GitHub commit `15a344c`. Live keyboard testing confirmed that Tab revealed the link and Enter moved focus to the Directory results region. No Neon migration was required.

Directory search normalization is live through Cloudflare in GitHub commit `d6fdb7e`. Col Potter and Col.   Potter both matched Col. Potter Cairn Rescue Network in production. St Francis and St.   Francis matched a synthetic St. Francis listing locally, and both returned zero in production, where the listing is absent. No Neon migration was required.

Accent-insensitive directory search is live through Cloudflare in GitHub commit `b9bd4f9`. Austin and Áustin returned the same ten live listings with their original names. The public catalog had no Peña listing, so both requested spellings returned zero in production and matched the same synthetic Peña listing locally. No Neon migration was required.

Any-order directory search is live through Cloudflare in GitHub commit `6b0b5ba`. Boxer Austin and Austin Boxer both found Austin Boxer Rescue in the live directory. No Neon migration was required.

Exact-first search and accent-aware A–Z shortcuts are live through Cloudflare in GitHub commit `cec81dc`. A live Animal Hope search placed the exact listing first and kept A New Hope Animal Rescue and Project Hope Animal Rescue in alphabetical order. The live catalog had no names starting with accented letters, so locally tested shortcut mapping with sample names for A, E, and N. No Neon migration was required.

County filtering and Clear search text are live through Cloudflare in GitHub commit `2709c5d`. The exact URL from Copy search link’s manual fallback restored Austin, Central Texas, and Travis in a fresh tab. Removing the County chip kept Austin and Central Texas. Clear search text recovered six matches while preserving both location filters. Clear search and filters reset all fields and restored 583 listings. No Neon migration was required.

Linked location filters and Remove location filters are live through Cloudflare in GitHub commit `5956714`. Central Texas narrowed County from 61 choices to six, and Travis narrowed City from seven choices to Austin. Changing parents cleared incompatible selections. The shared URL from the manual copy field restored City and the other filters. The City chip cleared only City, and the full reset restored all 583 listings. Remove location filters recovered 81 Dallas matches while keeping the Dog filter. TypeScript passed. No Neon migration was required.

Responsive directory filters are live through Cloudflare in GitHub commit `e739fe8`. At 390 px, a shared search restored Filters (4) with the panel closed and search, chips, clear, and copy accessible. Tab reached Filters, Enter opened it, and Space closed it. Removing the City chip updated the count to three, Copy search link reported success, and clearing reset the search and count. At 1280 px, the filters stayed visible, City was editable, and the clear and copy actions were visible. TypeScript passed. No Neon migration was required.

The public directory uses one organization catalog. Shelter Express stores its private partner reviews separately in the same database. The first directory integration is live: expanding a saved partner's public listing while signed in to the owning shelter displays its private status, notes, and review date. Editing remains in Rescue Partners. The private lookup is scoped to an active, authorized membership and the viewing shelter's own record. Synthetic database checks passed for two shelters, unauthorized staff, a rescue account, and signed-out access. No migration is required. GitHub commit `400dac9` passed the Cloudflare Pages deployment check on December 21, 2026. Test Shelter saw its existing private note on the expanded Test Page - Pack Of Five listing. The signed-in test rescue and a signed-out private browser could see the public listing and received no shelter note from the private endpoint. The saved note was unchanged.

Rescue Manager’s private notes are live. Rescue owners and administrators can add, edit, or clear an organization note on the shared directory card. Notes are keyed by rescue and directory listing. PostgreSQL and application handler checks passed for separation between two rescues, same-rescue administrator access, signed-out and unauthorized accounts, stale edits, and clearing. Production Neon applied the migration before Cloudflare deployed GitHub commit `bd9a143`. The test rescue saved and reopened a labeled synthetic note on the Test Shelter listing. Test Shelter and a signed-out visitor could open the same public listing but could not read the rescue note in the directory or through the private endpoint. The synthetic note was left on the test listing for inspection.

Care Partner private directory notes are live after the Neon migration and Cloudflare deployment of `65aef29`. Owners and administrators of verified Care Partner organizations can add, edit, or clear notes on the shared directory listing. The signed-in organization and membership determine access. Live testing confirmed CNC could save and reopen a note after reload, and Test Shelter and signed-out visitors could open the shared listing but could not read the note through the directory or its API. Synthetic tests confirmed separation between two Care Partners and compatibility with existing Rescue Manager notes.

Volunteer Portal private directory notes are live after the production Neon migration and Cloudflare deployment of `014bc42`. Volunteers with an active portal approval can add, edit, or clear a note on a shared directory card. Notes are keyed to the signed-in user's account and the listing. Disposable PostgreSQL checks confirmed isolation between two volunteers, denial for signed-out or ineligible accounts, stale-edit handling, and compatibility with Rescue Manager and Care Partner notes. The live API accepted and returned a note for one synthetic volunteer, returned only an empty personal note for a second volunteer approved by the same rescue, and denied signed-out access. Both synthetic accounts were disabled after testing.

Pet Owner private directory notes are live after the production Neon migration and Cloudflare deployment of `66f4c5b`. Signed-in users with a linked Pet Owner profile can add, edit, or clear a note on a shared directory card. Notes are keyed to the account and directory listing. Disposable PostgreSQL checks passed for two pet owners, signed-out and ineligible accounts, stale edits, and existing portal notes. The production API saved and returned a note for one synthetic pet owner, returned a separate empty note for a second, and denied signed-out access. The public directory response contained no synthetic note. Both temporary accounts were disabled after testing.

### Remaining verification

- Reuse `scripts/check-directory-note-privacy.mjs` after changes to directory access, sign-in, or caching. It checks the private note endpoint for each portal and the signed-out directory HTML. All five modes passed against local fixtures, and the checker detected a simulated disclosure. GitHub commit `7e5a6bf` contains the checker. The minimal production check passed for all five portals: each private endpoint returned HTTP 401 with no note data and disabled caching. The full five-portal comparison with separate signed-in test accounts was deferred. Earlier portal-specific live results are recorded above.

### Completed follow-up checks

- The declined-review, simulated late-receipt, and six-month cutoff rules passed against production Neon in a rolled-back test. A decline preserved the two-miss block, a simulated receipt dropped the count to one and lifted the guard, and a miss stopped counting exactly at the cutoff while remaining in history. The cutoff used an existing disabled test account to avoid interference from a prior approval. All three original synthetic pledges remained cancelled after rollback. This check exercised database enforcement without going through the live screens or sending money.
- Birdie’s existing care-notes-only assignment passed the live expiration checks with CNC and Test Shelter. Test Shelter retained the original test note. CNC’s care-notes response denied access and omitted note data, and the medical summary and documents also denied access. The shelter audit showed one system-generated transition from Active to Expired. These assertions were checked using the two existing browser sessions, without exporting credentials to run the standalone script.

Run `node scripts/check-directory-note-privacy.mjs <portal>` with `shelter`, `rescue`, `care-partner`, `volunteer`, or `pet-owner`. Use a test listing with a unique synthetic note already saved in the first account. Set `TEST_BASE_URL`, `TEST_DIRECTORY_ORG_ID`, `TEST_NOTE_MARKER`, `TEST_NOTE_OWNER_COOKIE`, and `TEST_NOTE_OTHER_COOKIE` locally. Use accounts from different organizations for shelter, rescue, and Care Partner checks, and two eligible personal accounts for Volunteer and Pet Owner checks. The checker reads only and does not print note contents or session cookies. Keep session cookies out of GitHub and chat.
