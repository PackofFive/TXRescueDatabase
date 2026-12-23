"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  useSearchParams,
} from "next/navigation";

import { isShelterReturnDestination } from "@/lib/shelter-return-links";
import { parseSignInPortal, signInPortalHref, type RequestedPortal } from "@/lib/sign-in-portal";

export const runtime =
  "edge";

const COLORS = {
  navy: "#1E3A5F",
  coral: "#E85C56",
  pink: "#F2D6DC",
  peach: "#FBE3DA",
  mint: "#DCF0E8",
  muted: "#4A5D75",
  border: "#DCE4EC",
  white: "#FFFFFF",
  page: "#FFFDFC",
};

type AuthUser = {
  id?: string;
  email?: string;
  role?: string;
  status?: string;
  orgId?: string | null;
  fosterId?: string | null;
  petOwnerId?: string | null;
  availablePortals?: string[];
};

type PortalConfig = {
  title: string;
  description: string;
  accent: string;
  accountNote: string;
};

const PORTALS:
  Record<
    RequestedPortal,
    PortalConfig
  > = {
    admin: {
      title:
        "Pack of Five Administration",
      description:
        "Sign in to manage organizations, requests, claims, and platform operations.",
      accent:
        COLORS.navy,
      accountNote:
        "Approved Pack of Five administrators only.",
    },

    organization: {
      title:
        "Rescue Manager",
      description:
        "Sign in to your rescue organization's private Pack of Five workspace.",
      accent:
        COLORS.pink,
      accountNote:
        "Approved rescue organization accounts only. Shelters use Shelter Express.",
    },

    shelter: {
      title: "Shelter Express",
      description: "Sign in to quickly publish and manage animals needing urgent rescue help.",
      accent: COLORS.peach,
      accountNote: "Available to approved shelter organization accounts.",
    },

    "care-partner": {
      title: "Care Partner Portal",
      description: "Sign in to your verified professional provider workspace.",
      accent: "#E6EEF7",
      accountNote: "Available to approved members of verified Care Partner organizations.",
    },

    "pet-owner": {
      title:
        "Pet Owner Portal",
      description:
        "Sign in with your Pack of Five account to access or create your Pet Owner profile.",
      accent:
        COLORS.peach,
      accountNote:
        "Pet Owner access can be added to an existing Pack of Five account.",
    },

    foster: {
      title:
        "Volunteer Portal",
      description:
        "Sign in to access approved foster relationships, animals, and foster tools.",
      accent:
        COLORS.mint,
      accountNote:
        "Approved foster relationships can use this portal.",
    },
  };

export default function LoginPage() {
  const searchParams =
    useSearchParams();
  const requestedPortal =
    useMemo(
      () =>
        parseSignInPortal(searchParams.get("portal")) ?? "organization",
      [searchParams]
    );

  const nextPath = searchParams.get("next") ?? "";
  const returnPath = nextPath === "/pledges" || /^\/pet\/[0-9a-f-]{36}\/pledge$/i.test(nextPath)
    || /^\/portal\/shelter-tags\?request=[0-9a-f-]{36}$/i.test(nextPath)
    || /^\/shelter-express\/offers\?offerId=[0-9a-f-]{36}$/i.test(nextPath)
    || (requestedPortal === "shelter" && /^\/shelter-express\/transfers\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(nextPath))
    || isShelterReturnDestination(nextPath, requestedPortal)
    ? nextPath
    : null;

  const portal =
    PORTALS[
      requestedPortal
    ];

  const [
    email,
    setEmail,
  ] =
    useState(() => searchParams.get("email")?.trim() ?? "");

  const verifiedNotice =
    searchParams.get("verified") === "1"
      ? "Your email is verified. Sign in with the password you chose."
      : null;

  const [
    password,
    setPassword,
  ] =
    useState("");

  const [
    showPassword,
    setShowPassword,
  ] =
    useState(false);

  const [
    status,
    setStatus,
  ] =
    useState<
      string | null
    >(null);

  const [
    checking,
    setChecking,
  ] =
    useState(true);

  const [
    submitting,
    setSubmitting,
  ] =
    useState(false);

  const [signedInUser, setSignedInUser] = useState<AuthUser | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const portalAccessBlocked = Boolean(signedInUser && status);
  const canSubmit = email.trim().length > 0 && password.length > 0;

  useEffect(() => {
    fetch(
      "/api/auth/me",
      {
        cache:
          "no-store",
      }
    )
      .then(
        (r) =>
          r.json()
      )
      .then(
        (data) => {
          const user =
            data.user as
              | AuthUser
              | null;

          if (!user) {
            return;
          }

          setSignedInUser(user);

          if (returnPath) {
            window.location.href = returnPath;
            return;
          }
          routeSignedInUser(
            user,
            requestedPortal,
            setStatus
          );
        }
      )
      .finally(
        () =>
          setChecking(
            false
          )
      );
  }, [
    requestedPortal,
    returnPath,
  ]);

  async function handleLogin(
    e:
      React.FormEvent
  ) {
    e.preventDefault();

    setStatus(null);
    setSubmitting(true);

    try {
      const res =
        await fetch(
          "/api/auth/login",
          {
            method:
              "POST",

            headers: {
              "Content-Type":
                "application/json",
            },

            body:
              JSON.stringify({
                email,
                password,
              }),
          }
        );

      const data =
        await res.json();

      if (!res.ok) {
        setStatus(
          data.error ??
            "Login failed."
        );

        return;
      }

      const me =
        await fetch(
          "/api/auth/me",
          {
            cache:
              "no-store",
          }
        );

      const meData =
        await me.json();

      const user =
        meData.user as
          | AuthUser
          | null;

      if (!user) {
        setStatus(
          "Signed in, but the account could not be loaded."
        );

        return;
      }

      setSignedInUser(user);

      if (returnPath) {
        window.location.href = returnPath;
        return;
      }
      routeSignedInUser(
        user,
        requestedPortal,
        setStatus
      );
    } catch {
      setStatus(
        "Couldn't sign in. Please try again."
      );
    } finally {
      setSubmitting(
        false
      );
    }
  }

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out failed.");
      window.location.replace(signInPortalHref("/login", requestedPortal));
    } catch {
      setSignOutError("Couldn’t sign out. Please try again.");
      setSigningOut(false);
    }
  }

  if (checking) {
    return (
      <main
        style={{
          minHeight:
            "100vh",
          display:
            "grid",
          placeItems:
            "center",
          background:
            COLORS.page,
          color:
            COLORS.muted,
          fontSize:
            14,
        }}
      >
        Loading…
      </main>
    );
  }

  return (
    <main
      style={{
        minHeight:
          "100vh",
        background:
          COLORS.page,
        display:
          "grid",
        placeItems:
          "center",
        padding:
          "28px 18px",
        boxSizing:
          "border-box",
      }}
    >
      <section
        style={{
          width:
            "100%",
          maxWidth:
            430,
        }}
      >
        <nav aria-label="Sign-in navigation" style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", marginBottom: 24 }}>
          <a href="/" style={{ color: COLORS.muted, fontSize: 12.5, fontWeight: 650 }}>
            ← Back to Pack of Five
          </a>
          <a href="/#portals" style={{ color: COLORS.navy, fontSize: 12.5, fontWeight: 750 }}>
            Choose another portal
          </a>
        </nav>

        <div
          style={{
            marginBottom:
              20,
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display:
                "block",
              width:
                42,
              height:
                7,
              background:
                portal.accent,
              marginBottom:
                13,
            }}
          />

          <p
            style={{
              margin:
                "0 0 7px",
              color:
                COLORS.coral,
              fontSize:
                11.5,
              fontWeight:
                800,
              letterSpacing:
                ".1em",
              textTransform:
                "uppercase",
            }}
          >
            Sign In
          </p>

          <h1
            style={{
              margin:
                0,
              color:
                COLORS.navy,
              fontSize:
                31,
              lineHeight:
                1.1,
              letterSpacing:
                "-.025em",
            }}
          >
            {portal.title}
          </h1>

          <p
            style={{
              margin:
                "10px 0 0",
              color:
                COLORS.muted,
              fontSize:
                14,
              lineHeight:
                1.55,
            }}
          >
            {portal.description}
          </p>
        </div>

        {portalAccessBlocked ? (
          <section aria-label="Portal access" style={portalAccessStyle}>
            {signedInUser?.email ? (
              <p style={{ margin: "0 0 8px", overflowWrap: "anywhere" }}>
                Signed in as <strong>{signedInUser.email}</strong>
              </p>
            ) : null}
            <p role="alert" style={{ margin: 0 }}>{status}</p>
            <div style={signedInActionsStyle}>
              <a href="/account" style={accountLinkStyle}>Go to My Account</a>
              <button type="button" onClick={signOut} disabled={signingOut} style={signOutButtonStyle}>
                {signingOut ? "Signing out…" : "Sign out to use a different login"}
              </button>
            </div>
            {signOutError ? <p role="alert" style={{ color: "#B23B2E" }}>{signOutError}</p> : null}
          </section>
        ) : (
        <form
          onSubmit={
            handleLogin
          }
          style={{
            background:
              COLORS.white,
            border:
              `1px solid ${COLORS.border}`,
            padding:
              20,
          }}
        >
          {verifiedNotice && !status ? (
            <div role="status" style={verifiedNoticeStyle}>
              {verifiedNotice}
            </div>
          ) : null}

          <label
            htmlFor="email"
            style={
              labelStyle
            }
          >
            Email
          </label>

          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) =>
              setEmail(
                e.target.value
              )
            }
            style={inputStyle}
          />

          <label
            htmlFor="password"
            style={{
              ...labelStyle,
              marginTop:
                14,
            }}
          >
            Password
          </label>

          <input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) =>
              setPassword(
                e.target.value
              )
            }
            style={inputStyle}
          />

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              marginTop: 9,
              flexWrap: "wrap",
            }}
          >
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 7,
                color: COLORS.navy,
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              <input
                type="checkbox"
                checked={showPassword}
                onChange={(event) => setShowPassword(event.target.checked)}
              />
              Show password
            </label>
            <a
              href={signInPortalHref("/forgot-password", requestedPortal)}
              style={{
                color: COLORS.navy,
                fontSize: 12.5,
                fontWeight: 750,
              }}
            >
              Forgot password?
            </a>
          </div>

          <button
            type="submit"
            disabled={
              submitting || !canSubmit
            }
            style={{
              width:
                "100%",
              marginTop:
                16,
              padding:
                "10px 16px",
              background:
                COLORS.navy,
              color:
                "#fff",
              border:
                "none",
              fontWeight:
                800,
              fontSize:
                14,
              cursor:
                submitting || !canSubmit
                  ? "not-allowed"
                  : "pointer",
              opacity:
                submitting || !canSubmit
                  ? 0.65
                  : 1,
            }}
          >
            {submitting
              ? "Signing In…"
              : "Sign In"}
          </button>

          {status && (
            <div
              role="alert"
              style={{
                color:
                  "#B23B2E",
                fontSize:
                  13,
                margin:
                  "12px 0 0",
                lineHeight:
                  1.5,
              }}
            >
              <p style={{ margin: 0 }}>{status}</p>
            </div>
          )}
        </form>
        )}

        <div
          style={{
            display:
              "flex",
            justifyContent:
              "space-between",
            gap:
              14,
            marginTop:
              14,
            flexWrap:
              "wrap",
          }}
        >
          <span
            style={{
              color:
                COLORS.muted,
              fontSize:
                11.5,
            }}
          >
            {portal.accountNote}
          </span>

          {requestedPortal ===
          "organization" ? (
            <a
              href="/claim"
              style={{
                color:
                  COLORS.coral,
                textDecoration:
                  "none",
                fontSize:
                  11.5,
                fontWeight:
                  700,
              }}
            >
              Claim an organization
            </a>
          ) : requestedPortal === "pet-owner" ? (
            <a href="/register?portal=pet-owner" style={{ color: COLORS.coral, textDecoration: "none", fontSize: 11.5, fontWeight: 700 }}>Create a Pet Owner account</a>
          ) : null}
        </div>
      </section>
    </main>
  );
}

function routeSignedInUser(
  user: AuthUser,
  requestedPortal:
    RequestedPortal,
  setStatus: (
    value: string
  ) => void
) {
  const portals =
    Array.isArray(
      user.availablePortals
    )
      ? user.availablePortals
      : [];

  if (
    requestedPortal ===
    "admin"
  ) {
    if (
      portals.includes(
        "admin"
      ) &&
      user.status ===
        "approved"
    ) {
      window.location.href =
        "/admin";
      return;
    }

    setStatus(
      "This account does not have Pack of Five administrator access."
    );
    return;
  }

  if (
    requestedPortal ===
    "organization"
  ) {
    if (
      portals.includes(
        "organization"
      )
    ) {
      window.location.href =
        "/portal";
      return;
    }

    if (
      user.role ===
        "org" &&
      user.status ===
        "pending"
    ) {
      setStatus(
        "Your organization account is still pending approval."
      );
      return;
    }

    setStatus(
      "This account does not currently have access to Rescue Manager."
    );
    return;
  }

  if (requestedPortal === "shelter") {
    if (portals.includes("shelter")) {
      window.location.href = "/shelter-express";
      return;
    }

    setStatus("This account does not currently have access to Shelter Express.");
    return;
  }

  if (requestedPortal === "care-partner") {
    if (portals.includes("care-partner")) {
      window.location.href = "/care-partner";
      return;
    }

    setStatus("This account does not currently have access to the Care Partner Portal. The organization and your membership must both be approved.");
    return;
  }

  if (
    requestedPortal ===
    "foster"
  ) {
    if (
      portals.includes(
        "foster"
      )
    ) {
      window.location.href =
        "/foster";
      return;
    }

    setStatus(
        "This account does not currently have access to the Volunteer Portal."
    );
    return;
  }

  if (
    requestedPortal ===
    "pet-owner"
  ) {
    if (
      portals.includes(
        "pet-owner"
      )
    ) {
      window.location.href =
        "/pet-owner";
    } else {
      window.location.href =
        "/pet-owner/setup";
    }

    return;
  }

  setStatus(
    "This account does not have an available workspace."
  );
}

const labelStyle:
  React.CSSProperties =
{
  display:
    "block",
  fontSize:
    13,
  fontWeight:
    700,
  marginBottom:
    6,
  color:
    COLORS.navy,
};

const inputStyle:
  React.CSSProperties =
{
  width:
    "100%",
  boxSizing:
    "border-box",
  padding:
    "10px 11px",
  border:
    `1px solid ${COLORS.border}`,
  borderRadius:
    6,
  fontSize:
    14,
  background:
    "#fff",
  color:
    "#1C1B19",
  fontFamily:
    "inherit",
};

const verifiedNoticeStyle: React.CSSProperties = {
  marginBottom: 16,
  padding: 12,
  background: COLORS.mint,
  color: COLORS.navy,
  fontSize: 13,
  fontWeight: 700,
  lineHeight: 1.45,
};

const portalAccessStyle: React.CSSProperties = {
  background: COLORS.white,
  border: `1px solid ${COLORS.border}`,
  color: COLORS.navy,
  padding: 20,
  lineHeight: 1.5,
};

const signedInActionsStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  flexWrap: "wrap",
  marginTop: 11,
};

const accountLinkStyle: React.CSSProperties = {
  padding: "8px 11px",
  background: COLORS.navy,
  color: COLORS.white,
  textDecoration: "none",
  fontWeight: 800,
};

const signOutButtonStyle: React.CSSProperties = {
  padding: "8px 11px",
  border: `1px solid ${COLORS.navy}`,
  background: COLORS.white,
  color: COLORS.navy,
  font: "inherit",
  fontWeight: 800,
  cursor: "pointer",
};
