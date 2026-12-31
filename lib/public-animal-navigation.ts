const urgentListPath = "/urgent-animals";
const localOrigin = "https://packoffive.invalid";

function getReturnUrl(value: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, localOrigin);
    return url.origin === localOrigin && !url.pathname.startsWith("//") ? url : null;
  } catch {
    return null;
  }
}

export function animalListingNavigation(value: string | null) {
  const returnUrl = getReturnUrl(value);
  const returnTo = returnUrl ? `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}` : null;
  const urgentReturn = returnUrl?.pathname === urgentListPath || returnUrl?.pathname === `${urgentListPath}/`;
  return {
    returnTo,
    urgentHref: urgentReturn && returnTo ? returnTo : urgentListPath,
    urgentLabel: urgentReturn ? "Back to urgent shelter animals" : "Browse urgent shelter animals",
  };
}

export function withAnimalReturn(path: string, returnTo: string | null) {
  if (!returnTo) return path;
  return `${path}${path.includes("?") ? "&" : "?"}${new URLSearchParams({ returnTo })}`;
}
