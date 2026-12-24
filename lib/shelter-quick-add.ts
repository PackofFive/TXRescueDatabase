import { selectShelterProfilePhoto, uploadShelterProfilePhoto } from "./shelter-profile-photo";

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
      // The public photo endpoint also requires a published animal and this selected document.
      progress.photoDocumentId = await uploadShelterProfilePhoto(
        animalPath, options.photo, options.photoTitle, options.publish ? "public" : "private",
      );
    }

    progress.photoSelectionAttempted = true;
    await selectShelterProfilePhoto(animalPath, progress.photoDocumentId);
    progress.photoSelected = true;
  }

  if (options.publish) {
    progress.stage = "publish";
    await saveJson(animalPath, "PATCH", "The listing could not be published.", { publicShareEnabled: true });
  }
  return progress.animalId;
}
