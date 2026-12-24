export type QuickAddProgress = {
  animalId?: string;
  detailsSaved?: boolean;
  photoDocumentId?: string;
  photoSelected?: boolean;
  photoSelectionAttempted?: boolean;
  stage: "create" | "details" | "photo" | "publish";
};

type QuickAddResponse = {
  animal?: { id?: string };
  document?: { id?: string };
  primaryPhotoDocumentId?: string;
  error?: string;
};

async function saveJson(url: string, method: "POST" | "PATCH" | "DELETE", error: string, body?: Record<string, unknown>) {
  return readResult(await fetch(url, {
    method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  }), error);
}

async function readResult(response: Response, error: string): Promise<QuickAddResponse> {
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || error);
  return data;
}

export async function saveShelterQuickAdd(progress: QuickAddProgress, options: {
  intake: Record<string, unknown>;
  details: Record<string, unknown>;
  photo: File | null;
  photoTitle: string;
  publish: boolean;
  skipPhoto: boolean;
}) {
  if (!progress.animalId) {
    progress.stage = "create";
    const created = await saveJson("/api/animals", "POST", "The urgent listing could not be created.", options.intake);
    if (!created.animal?.id) throw new Error("The new animal record could not be identified.");
    progress.animalId = created.animal.id;
  }

  const animalPath = `/api/animals/${encodeURIComponent(progress.animalId)}`;
  if (!progress.detailsSaved) {
    progress.stage = "details";
    await saveJson(animalPath, "PATCH", "The draft details could not be saved.", {
      ...options.details,
      publicShareEnabled: false,
    });
    progress.detailsSaved = true;
  }

  progress.stage = "photo";
  const profilePhotoPath = `${animalPath}/documents/profile-photo`;
  if (options.skipPhoto && progress.photoSelectionAttempted) {
    await saveJson(profilePhotoPath, "DELETE", "The profile photo could not be cleared.");
    progress.photoSelectionAttempted = false;
    progress.photoSelected = false;
  }
  if (!options.skipPhoto && options.photo && !progress.photoSelected) {
    if (!progress.photoDocumentId) {
      const form = new FormData();
      form.set("file", options.photo);
      form.set("title", options.photoTitle);
      form.set("category", "other");
      form.set("source", "Shelter Express");
      // The public photo endpoint also requires a published animal and this selected document.
      form.set("visibility", options.publish ? "public" : "private");
      const uploaded = await readResult(await fetch(`${animalPath}/documents`, { method: "POST", body: form }), "The photo could not be uploaded.");
      if (!uploaded.document?.id) throw new Error("The uploaded photo could not be identified.");
      progress.photoDocumentId = uploaded.document.id;
    }

    progress.photoSelectionAttempted = true;
    const selected = await saveJson(profilePhotoPath, "POST", "The profile photo could not be set.", {
      documentId: progress.photoDocumentId,
    });
    if (selected.primaryPhotoDocumentId !== progress.photoDocumentId) throw new Error("The profile photo could not be confirmed.");
    progress.photoSelected = true;
  }

  if (options.publish) {
    progress.stage = "publish";
    await saveJson(animalPath, "PATCH", "The listing could not be published.", { publicShareEnabled: true });
  }
  return progress.animalId;
}
