export type ShelterReturnAction = "request" | "confirm" | "cancel";
export type ShelterReturnSide = "shelter" | "rescue";
export const shelterReturnIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function shelterReturnsPath(side: ShelterReturnSide) {
  return side === "shelter" ? "/shelter-express/returns" : "/portal/shelter-tags/returns";
}

export function shelterReturnHref(side: ShelterReturnSide, transferId: string) {
  return `${shelterReturnsPath(side)}?transferId=${encodeURIComponent(transferId)}`;
}

export function isShelterReturnDestination(path: string, portal: string) {
  const [pathname, query] = path.split("?transferId=");
  if (!query || !shelterReturnIdPattern.test(query) || path !== `${pathname}?transferId=${query}`) return false;
  return (portal === "shelter" && pathname === shelterReturnsPath("shelter"))
    || (portal === "organization" && pathname === shelterReturnsPath("rescue"));
}
