import admin from "firebase-admin";

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "food-vingo";

function getFirebaseApp() {
  if (admin.apps.length) return admin.apps[0];

  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (saJson) {
    try {
      const parsed = JSON.parse(saJson);
      return admin.initializeApp({
        credential: admin.credential.cert(parsed),
        projectId: parsed.project_id || FIREBASE_PROJECT_ID,
      });
    } catch {
      // Fall through to projectId-only init if JSON is malformed
    }
  }

  return admin.initializeApp({ projectId: FIREBASE_PROJECT_ID });
}

/**
 * Verifies a Firebase ID token using Firebase Admin SDK.
 * Checks cryptographic signature, issuer, audience, expiration, and email_verified.
 */
export async function verifyGoogleIdentity({ idToken, fullname }) {
  if (!idToken || typeof idToken !== "string") {
    return { ok: false, status: 401, message: "Verified Firebase ID token is required" };
  }

  try {
    const app = getFirebaseApp();
    const checkRevoked = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    const decoded = await admin.auth(app).verifyIdToken(idToken, checkRevoked);

    const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
    if (decoded.iss !== expectedIssuer || decoded.aud !== FIREBASE_PROJECT_ID) {
      return { ok: false, status: 401, message: "Invalid token issuer or audience" };
    }

    if (!decoded.exp || decoded.exp * 1000 <= Date.now()) {
      return { ok: false, status: 401, message: "Firebase token has expired" };
    }

    const verifiedEmail = String(decoded.email || "").trim().toLowerCase();
    if (!verifiedEmail || decoded.email_verified !== true) {
      return { ok: false, status: 401, message: "Google email is not verified" };
    }

    return {
      ok: true,
      email: verifiedEmail,
      fullname: String(decoded.name || fullname || verifiedEmail.split("@")[0]).trim(),
    };
  } catch (err) {
    const code = err?.code || "";
    const msg =
      code === "auth/id-token-expired"
        ? "Google session expired. Please sign in again."
        : "Invalid or unverified Google ID token";
    return { ok: false, status: 401, message: msg };
  }
}
