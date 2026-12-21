import { privateDirectoryNoteHandlers } from "@/lib/private-directory-notes";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export const { GET, PATCH } = privateDirectoryNoteHandlers("carePartner");
