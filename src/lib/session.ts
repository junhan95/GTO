const SESSION_KEY = "gto_session_token";

export function getSessionToken(): string {
  if (typeof window === "undefined") return "";

  let token = localStorage.getItem(SESSION_KEY);
  if (!token) {
    const rand = crypto.getRandomValues(new Uint32Array(3));
    token = `anon_${Array.from(rand).map(n => n.toString(36)).join("")}`;
    localStorage.setItem(SESSION_KEY, token);
  }
  return token;
}

export function clearSession() {
  if (typeof window !== "undefined") {
    localStorage.removeItem(SESSION_KEY);
  }
}
