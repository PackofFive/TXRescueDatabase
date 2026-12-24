export async function uploadShelterProfilePhoto(animalPath: string, photo: File, title: string, visibility: "public" | "private") {
  const form = new FormData();
  form.set("file", photo);
  form.set("title", title);
  form.set("category", "other");
  form.set("source", "Shelter Express");
  form.set("visibility", visibility);
  const response = await fetch(`${animalPath}/documents`, { method: "POST", body: form });
  const uploaded = await response.json().catch(() => null);
  if (!response.ok) throw new Error(uploaded?.error || "The photo could not be uploaded.");
  const documentId = uploaded?.document?.id;
  if (typeof documentId !== "string" || !documentId) throw new Error("The uploaded photo could not be identified.");
  return documentId;
}

export async function selectShelterProfilePhoto(animalPath: string, documentId: string, draftOnly = false) {
  const response = await fetch(`${animalPath}/documents/profile-photo`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentId, draftOnly }),
  });
  const selected = await response.json().catch(() => null);
  if (!response.ok || selected?.primaryPhotoDocumentId !== documentId) {
    throw new Error(selected?.error || "The profile photo could not be confirmed.");
  }
}

export function shelterProfilePhotoUrl(animalPath: string, documentId: string) {
  return `${animalPath}/documents?documentId=${encodeURIComponent(documentId)}`;
}
