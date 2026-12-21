const signInPortals = ["admin", "organization", "shelter", "care-partner", "pet-owner", "foster"] as const;
export type RequestedPortal = typeof signInPortals[number];

export function parseSignInPortal(value: unknown): RequestedPortal | undefined {
  if (value === "shelter-express") return "shelter";
  return signInPortals.find((portal) => portal === value);
}

export function signInPortalHref(path: "/login" | "/forgot-password", portal?: RequestedPortal) {
  return portal ? `${path}?portal=${portal}` : path;
}
