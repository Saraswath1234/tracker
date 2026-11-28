// Thin fetch wrapper: attaches the JWT, normalises FastAPI errors into readable messages.
const TOKEN_KEY = "defecttrack.token";

// In production (Vercel), point to the Railway backend via VITE_API_BASE_URL.
// In dev, stays empty so the Vite proxy handles /api and /uploads.
const BASE_URL = import.meta.env.VITE_API_BASE_URL || "";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(message, status, fieldErrors = {}) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

function parseError(status, body) {
  const detail = body?.detail;
  if (Array.isArray(detail)) {
    const fieldErrors = {};
    for (const err of detail) {
      const field = err.loc?.[err.loc.length - 1];
      if (field && !fieldErrors[field]) fieldErrors[field] = String(err.msg).replace(/^Value error, /, "");
    }
    const n = Object.keys(fieldErrors).length;
    return new ApiError(n === 1 ? Object.values(fieldErrors)[0] : "Some fields need attention.", status, fieldErrors);
  }
  if (typeof detail === "string") return new ApiError(detail, status);
  if (status >= 500) return new ApiError("The server ran into a problem. Try again in a moment.", status);
  return new ApiError(`Request failed (${status}).`, status);
}

export async function request(path, { method = "GET", body, headers = {}, raw = false } = {}) {
  const token = tokenStore.get();
  const isForm = body instanceof FormData;
  const url = BASE_URL ? `${BASE_URL}${path}` : path;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(isForm || body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the DefectTrack server. Check that the backend is running.", 0);
  }
  if (res.status === 401 && token) {
    tokenStore.clear();
    window.dispatchEvent(new Event("defecttrack:unauthorized"));
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw parseError(res.status, data);
  }
  if (method !== "GET") setTimeout(() => window.dispatchEvent(new Event("defecttrack:changed")), 300);
  if (raw) return res;
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  get: (p) => request(p),
  post: (p, body) => request(p, { method: "POST", body }),
  put: (p, body) => request(p, { method: "PUT", body }),
  patch: (p, body) => request(p, { method: "PATCH", body }),
  del: (p) => request(p, { method: "DELETE" }),
};

/** Download a file from an authenticated endpoint. */
export async function downloadFile(path, fallbackName) {
  const res = await request(path, { raw: true });
  const blob = await res.blob();
  const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "");
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: match?.[1] || fallbackName });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Fetch an authenticated file as an object URL (for <img> previews). */
export async function blobUrl(path) {
  const res = await request(path, { raw: true });
  return URL.createObjectURL(await res.blob());
}
