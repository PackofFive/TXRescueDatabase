import assert from "node:assert/strict";

const modes = {
  shelter: "/api/shelter-express/partners/directory",
  rescue: "/api/rescue/directory-notes",
  "care-partner": "/api/care-partner/directory-notes",
  volunteer: "/api/volunteer/directory-notes",
  "pet-owner": "/api/pet-owner/directory-notes",
};
const mode = process.argv[2];
assert.ok(Object.hasOwn(modes, mode), "Choose shelter, rescue, care-partner, volunteer, or pet-owner.");

const {
  TEST_BASE_URL, TEST_DIRECTORY_ORG_ID, TEST_NOTE_MARKER,
  TEST_NOTE_OWNER_COOKIE, TEST_NOTE_OTHER_COOKIE,
} = process.env;
assert.ok(TEST_BASE_URL && TEST_DIRECTORY_ORG_ID && TEST_NOTE_MARKER?.trim()
  && TEST_NOTE_OWNER_COOKIE && TEST_NOTE_OTHER_COOKIE,
  "Set the test URL, listing ID, synthetic note marker, and two test session cookies locally.");
assert.match(TEST_DIRECTORY_ORG_ID, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
assert.ok(TEST_NOTE_OWNER_COOKIE !== TEST_NOTE_OTHER_COOKIE, "Use separate test sessions.");

const base = new URL(TEST_BASE_URL);
assert.ok(base.protocol === "https:" || (base.protocol === "http:" && base.hostname === "localhost"),
  "Use HTTPS or localhost for test sessions.");

async function get(path, cookie, expectedStatus = 200) {
  const response = await fetch(new URL(path, base), {
    headers: cookie ? { cookie } : {},
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, expectedStatus, `${path} returned an unexpected status`);
  return response;
}

const [owner, other] = await Promise.all(
  [TEST_NOTE_OWNER_COOKIE, TEST_NOTE_OTHER_COOKIE].map(async (cookie) => {
    const { user } = await (await get("/api/auth/me", cookie)).json();
    return user;
  })
);
assert.ok(owner?.id && other?.id && owner.id !== other.id, "Use two different signed-in test accounts.");
if (["shelter", "rescue", "care-partner"].includes(mode)) {
  assert.ok(owner.orgId && other.orgId && owner.orgId !== other.orgId, "Use separate test organizations.");
}

const path = `${modes[mode]}?organizationId=${TEST_DIRECTORY_ORG_ID}`;
const [ownerResponse, otherResponse, guestResponse] = await Promise.all([
  get(path, TEST_NOTE_OWNER_COOKIE),
  get(path, TEST_NOTE_OTHER_COOKIE),
  get(path, undefined, 401),
]);
for (const response of [ownerResponse, otherResponse, guestResponse]) {
  assert.match(response.headers.get("cache-control") ?? "", /\bno-store\b/i);
}
const [ownerData, otherData, guestData] = await Promise.all(
  [ownerResponse, otherResponse, guestResponse].map((response) => response.json())
);
const ownerNote = mode === "shelter" ? ownerData.note?.private_notes : ownerData.record?.note;
assert.ok(typeof ownerNote === "string" && ownerNote.includes(TEST_NOTE_MARKER),
  "The note owner should see the synthetic marker.");
assert.ok(!JSON.stringify(otherData).includes(TEST_NOTE_MARKER), "The other account should not see the marker.");
assert.ok(!JSON.stringify(guestData).includes(TEST_NOTE_MARKER), "Signed-out visitors should not see the marker.");

const publicPage = await get(`/organizations?open=${TEST_DIRECTORY_ORG_ID}`);
assert.ok(!(await publicPage.text()).includes(TEST_NOTE_MARKER), "The marker should not appear in public HTML.");
console.log(`Directory note privacy checks passed for ${mode}.`);
