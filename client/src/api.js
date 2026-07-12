const BASE = "/api";

async function request(path, options) {
  const res = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `request failed: ${res.status}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  getCards: () => request("/cards"),
  addCards: (cards) => request("/cards", { method: "POST", body: JSON.stringify({ cards }) }),
  rateCard: (id, rating) =>
    request(`/cards/${id}/rate`, { method: "PATCH", body: JSON.stringify({ rating }) }),
  deleteCard: (id) => request(`/cards/${id}`, { method: "DELETE" }),
  decode: (phonetic, context) =>
    request("/claude/decode", { method: "POST", body: JSON.stringify({ phonetic, context }) }),
  analyzeChat: (chatText) =>
    request("/claude/analyze-chat", { method: "POST", body: JSON.stringify({ chatText }) }),
};
