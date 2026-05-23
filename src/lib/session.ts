const SESSION_KEY = "gto_session_token";

export function getSessionToken(): string {
  if (typeof window === "undefined") return "";

  let token = localStorage.getItem(SESSION_KEY);
  if (!token) {
    token = `anon_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(SESSION_KEY, token);
  }
  return token;
}

export function clearSession() {
  if (typeof window !== "undefined") {
    localStorage.removeItem(SESSION_KEY);
  }
}
