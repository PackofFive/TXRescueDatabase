export type ShelterReturnAction = "request" | "confirm" | "cancel";
export type ShelterReturnSide = "shelter" | "rescue";
export const shelterReturnIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function shelterReturnsPath(side: ShelterReturnSide) {
  return side === "shelter" ? "/shelter-express/returns" : "/portal/shelter-tags/returns";
}

export function shelterReturnHref(side: ShelterReturnSide, requestId: string) {
  return `${shelterReturnsPath(side)}?requestId=${encodeURIComponent(requestId)}`;
}

export function isShelterReturnDestination(path: string, portal: string) {
  const [pathname, parameter, id] = path.split(/\?(requestId|transferId)=/);
  if (!id || !shelterReturnIdPattern.test(id) || path !== `${pathname}?${parameter}=${id}`) return false;
  return (portal === "shelter" && pathname === shelterReturnsPath("shelter"))
    || (portal === "organization" && pathname === shelterReturnsPath("rescue"));
}
