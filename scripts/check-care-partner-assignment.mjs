import assert from "node:assert/strict";

const { TEST_BASE_URL, TEST_ASSIGNMENT_ID, TEST_CARE_PARTNER_COOKIE, TEST_SHELTER_COOKIE } = process.env;
const phase = process.argv[2];
assert.ok(["active", "revoked", "expired"].includes(phase), "Choose the active, revoked, or expired phase.");
const notePrefix = process.env.TEST_NOTE_PREFIX?.trim() ||
  (phase === "expired" ? "Internal expiration test only." : "Internal permission test only.");
assert.ok(TEST_BASE_URL && TEST_ASSIGNMENT_ID && TEST_CARE_PARTNER_COOKIE && TEST_SHELTER_COOKIE,
  "Set TEST_BASE_URL, TEST_ASSIGNMENT_ID, TEST_CARE_PARTNER_COOKIE and TEST_SHELTER_COOKIE locally.");
assert.notEqual(TEST_CARE_PARTNER_COOKIE, TEST_SHELTER_COOKIE, "Use separate test sessions.");
assert.match(TEST_ASSIGNMENT_ID, /^[0-9a-f-]{36}$/i);

const base = new URL(TEST_BASE_URL);
assert.ok(base.protocol === "https:" || (base.protocol === "http:" && base.hostname === "localhost"),
  "Use HTTPS or localhost for test sessions.");
const assignmentsPath = "/api/care-partner/assignments";
const detailPath = `${assignmentsPath}/${TEST_ASSIGNMENT_ID}`;

async function get(path, cookie, expectedStatus = 200) {
  const response = await fetch(new URL(path, base), { headers: { cookie }, redirect: "manual" });
  assert.equal(response.status, expectedStatus, `${path} returned an unexpected status`);
  return response.json();
}

const manager = await get(assignmentsPath, TEST_SHELTER_COOKIE);
const provider = await get(assignmentsPath, TEST_CARE_PARTNER_COOKIE);
assert.equal(manager.role, "manager");
assert.equal(provider.role, "care_partner");
const assignment = manager.assignments.find(({ id }) => id === TEST_ASSIGNMENT_ID);
assert.equal(assignment?.status, phase, "Shelter assignment status");
assert.equal(assignment.can_add_care_notes, true);
assert.equal(assignment.can_view_medical_summary, false);
assert.equal(assignment.can_upload_documents, false);
const listed = provider.assignments.find(({ id }) => id === TEST_ASSIGNMENT_ID);
if (phase === "active" || listed) assert.equal(listed?.status, phase, "Care Partner assignment status");
await get(`${detailPath}/medical-summary`, TEST_CARE_PARTNER_COOKIE, 403);
await get(`${detailPath}/documents`, TEST_CARE_PARTNER_COOKIE, 403);
const shelterNotes = await get(`${detailPath}/care-notes`, TEST_SHELTER_COOKIE);
const testNote = shelterNotes.notes.find(({ note_text }) => note_text.startsWith(notePrefix));
assert.ok(testNote,
  "The shelter can still read the test note.");
const providerNotes = await get(`${detailPath}/care-notes`, TEST_CARE_PARTNER_COOKIE, phase === "active" ? 200 : 403);
if (phase === "active") {
  assert.ok(providerNotes.notes.some(({ id }) => id === testNote.id), "The Care Partner can read the same test note.");
} else {
  assert.equal(providerNotes.notes, undefined, "The denial response must omit care notes.");
}

if (phase === "expired") {
  const audit = await get(`${detailPath}/audit`, TEST_SHELTER_COOKIE);
  assert.equal(audit.assignment.status, "expired", "Shelter audit assignment status");
  const expirationEvents = audit.events.filter(({ event_type }) => event_type === "assignment_expired");
  assert.equal(expirationEvents.length, 1, "Exactly one expiration audit event");
  assert.equal(expirationEvents[0].system_generated, true);
  assert.equal(expirationEvents[0].old_status, "active");
  assert.equal(expirationEvents[0].new_status, "expired");
}
console.log(`Care Partner assignment checks passed for the ${phase} phase.`);
