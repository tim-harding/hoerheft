import React, { useState, useEffect, useMemo, useCallback } from "react";
import { Ear, Layers, MessageCircle, BookOpen, Trash2, Plus, Check, Loader2, ArrowRight, X } from "lucide-react";
import { api } from "./api.js";
import "./App.css";

// ————————————————————————————————————————————————
// Hörheft — a field notebook for words heard in Schwäbisch Gmünd
// Squared German school paper, Duden-style entries, königsblau ink.
// ————————————————————————————————————————————————

const DAY = 86400000;

// ——— Scheduling preview (actual scheduling happens server-side) ———
function schedule(card, rating) {
  const now = Date.now();
  let ease = card.ease ?? 2.5;
  let interval = card.interval ?? 0;
  let reps = card.reps ?? 0;

  if (rating === "again") return { ...card, interval: 0 };
  if (rating === "hard") {
    ease = Math.max(1.3, ease - 0.15);
    interval = reps === 0 || interval < 1 ? 0.021 : interval * 1.2;
  } else if (rating === "good") {
    interval = reps === 0 || interval < 1 ? 1 : interval * ease;
  } else {
    ease = ease + 0.1;
    interval = reps === 0 || interval < 1 ? 3 : interval * ease * 1.4;
  }
  return { ...card, interval: Math.round(interval * 100) / 100 };
}

function previewInterval(card, rating) {
  if (rating === "again") return "5 min";
  const s = schedule(card, rating);
  return fmtSpan(s.interval);
}

function fmtSpan(days) {
  if (days <= 0) return "5 min";
  if (days < 1 / 12) return Math.round(days * 1440) + " min";
  if (days < 1) return Math.round(days * 24) + " h";
  return Math.round(days) + " d";
}

function fmtDue(due) {
  const diff = due - Date.now();
  if (diff <= 0) return "due now";
  if (diff < 3600000) return "in " + Math.max(1, Math.round(diff / 60000)) + " min";
  if (diff < DAY) return "in " + Math.round(diff / 3600000) + " h";
  return "in " + Math.round(diff / DAY) + " d";
}

// ——— WhatsApp export cleanup ———
function cleanChat(raw) {
  const junk =
    /(ende-zu-ende|end-to-end|<medien ausgeschlossen>|image omitted|video omitted|audio omitted|sticker omitted|GIF omitted|Nachricht wurde gelöscht|This message was deleted|verpasster (Sprach|Video)anruf|missed voice call|missed video call)/i;
  const lines = raw
    .split("\n")
    .map((l) =>
      l
        .replace(/^\[?\d{1,2}[./]\d{1,2}[./]\d{2,4},?\s+\d{1,2}:\d{2}(:\d{2})?\]?\s*[-–]?\s*/, "")
        .trim()
    )
    .filter((l) => l && !junk.test(l));
  let text = lines.join("\n");
  if (text.length > 2800) text = text.slice(-2800);
  return text;
}

// ——— Dictionary-style entry (the notebook's signature element) ———
function Entry({ card, compact }) {
  return (
    <div className="entry">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="headword">{card.german}</span>
        {card.dialect && <span className="tag-dialekt">schwäbisch</span>}
      </div>
      <div className="meaning">{card.meaning}</div>
      {card.grammar && <div className="grammar">{card.grammar}</div>}
      {!compact && card.example && (
        <div className="example">
          <span className="ex-de">{card.example}</span>
          {card.exampleEn && <span className="ex-en">{card.exampleEn}</span>}
        </div>
      )}
      {!compact && card.dialect && <div className="dialect-note">{card.dialect}</div>}
      {!compact && card.phonetic && (
        <div className="scribble">
          you wrote: <span className="mono">“{card.phonetic}”</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [cards, setCards] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState("review");

  // review
  const [direction, setDirection] = useState("en-de"); // production first: he wants to speak
  const [revealed, setRevealed] = useState(false);
  const [tick, setTick] = useState(0); // re-check due queue occasionally
  const [rating, setRatingBusy] = useState(false);

  // heard
  const [phonetic, setPhonetic] = useState("");
  const [context, setContext] = useState("");
  const [decoding, setDecoding] = useState(false);
  const [candidates, setCandidates] = useState(null);
  const [decodeError, setDecodeError] = useState("");
  const [addedKeys, setAddedKeys] = useState({});

  // chat
  const [chatText, setChatText] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [chatResult, setChatResult] = useState(null);
  const [chatError, setChatError] = useState("");
  const [picked, setPicked] = useState({});

  // browse
  const [search, setSearch] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [mWord, setMWord] = useState("");
  const [mMeaning, setMMeaning] = useState("");
  const [mGrammar, setMGrammar] = useState("");

  // ——— load from server ———
  useEffect(() => {
    (async () => {
      try {
        const data = await api.getCards();
        setCards(data);
      } catch (e) {
        setLoadError(true);
      }
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30000);
    return () => clearInterval(t);
  }, []);

  // ——— derived ———
  const dueQueue = useMemo(() => {
    const now = Date.now();
    return cards.filter((c) => c.due <= now).sort((a, b) => a.due - b.due);
  }, [cards, tick]);

  const current = dueQueue[0] || null;

  const nextUp = useMemo(() => {
    const future = cards.filter((c) => c.due > Date.now()).sort((a, b) => a.due - b.due);
    return future[0] || null;
  }, [cards, tick]);

  const addCards = useCallback(async (newOnes) => {
    const created = await api.addCards(newOnes);
    if (created.length) {
      setCards((prev) => [...created, ...prev]);
    }
    return created;
  }, []);

  const rate = async (ratingValue) => {
    if (!current || rating) return;
    setRatingBusy(true);
    try {
      const updated = await api.rateCard(current.id, ratingValue);
      setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setRevealed(false);
    } catch (e) {
      // leave the card in place; user can retry
    }
    setRatingBusy(false);
  };

  // ——— heard: decode ———
  const decode = async () => {
    if (!phonetic.trim()) return;
    setDecoding(true);
    setDecodeError("");
    setCandidates(null);
    setAddedKeys({});
    try {
      const data = await api.decode(phonetic.trim(), context.trim());
      if (!data.candidates || !data.candidates.length) throw new Error("empty");
      setCandidates(data.candidates);
    } catch (e) {
      setDecodeError("Couldn't decode that one. Try again, or add a word of context (what was happening?).");
    }
    setDecoding(false);
  };

  const addCandidate = async (cand, i) => {
    await addCards([
      {
        german: cand.german,
        meaning: cand.meaning,
        grammar: cand.grammar || "",
        example: cand.example || "",
        exampleEn: cand.exampleEn || "",
        dialect: cand.dialect || null,
        phonetic: phonetic.trim(),
        source: "heard",
      },
    ]);
    setAddedKeys((p) => ({ ...p, [i]: true }));
  };

  // ——— chat: analyze ———
  const analyze = async () => {
    const cleaned = cleanChat(chatText);
    if (cleaned.length < 20) {
      setChatError("Paste a chunk of the exported chat first (Group chat → ⋮ → More → Export chat → Without media).");
      return;
    }
    setAnalyzing(true);
    setChatError("");
    setChatResult(null);
    try {
      const data = await api.analyzeChat(cleaned);
      if (!data.items || !data.items.length) throw new Error("empty");
      setChatResult(data);
      const all = {};
      data.items.forEach((_, i) => (all[i] = true));
      setPicked(all);
    } catch (e) {
      setChatError("Analysis failed — try again, or paste a smaller chunk.");
    }
    setAnalyzing(false);
  };

  const addPicked = async () => {
    if (!chatResult) return;
    const toAdd = chatResult.items
      .filter((_, i) => picked[i])
      .map((it) => ({
        german: it.german,
        meaning: it.meaning,
        grammar: it.grammar || "",
        example: it.quote || "",
        exampleEn: "",
        dialect: it.note || null,
        source: "chat",
      }));
    await addCards(toAdd);
    setChatResult(null);
    setChatText("");
  };

  const addManual = async () => {
    if (!mWord.trim() || !mMeaning.trim()) return;
    await addCards([{ german: mWord.trim(), meaning: mMeaning.trim(), grammar: mGrammar.trim() }]);
    setMWord("");
    setMMeaning("");
    setMGrammar("");
    setShowManual(false);
  };

  const removeCard = async (id) => {
    setCards((prev) => prev.filter((x) => x.id !== id));
    try {
      await api.deleteCard(id);
    } catch (e) {
      // reload on failure to resync
      const data = await api.getCards().catch(() => null);
      if (data) setCards(data);
    }
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const list = [...cards].sort((a, b) => b.created - a.created);
    if (!q) return list;
    return list.filter(
      (c) => c.german.toLowerCase().includes(q) || c.meaning.toLowerCase().includes(q)
    );
  }, [cards, search]);

  // ————————————————— render —————————————————
  return (
    <div className="app">
      <div className="wrap">
        <header className="hd">
          <div>
            <div className="brand">
              Hör<em>heft</em>
            </div>
            <div className="sub">field notes · Schwäbisch Gmünd</div>
          </div>
          <div className={"duechip" + (dueQueue.length ? "" : " zero")}>
            {dueQueue.length ? dueQueue.length + " due" : cards.length + " words"}
          </div>
        </header>

        {loadError && (
          <div className="err" style={{ marginBottom: 10 }}>
            Couldn't reach the server just now — your notebook may not be up to date.
          </div>
        )}

        {!loaded ? (
          <div className="empty">
            <Loader2 className="animate-spin" style={{ margin: "0 auto 8px" }} size={22} />
            Opening your notebook…
          </div>
        ) : (
          <>
            {/* ————— REVIEW ————— */}
            {tab === "review" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "6px 0 12px" }}>
                  <div className="seg" role="group" aria-label="review direction">
                    <button className={direction === "en-de" ? "on" : ""} onClick={() => { setDirection("en-de"); setRevealed(false); }}>
                      Sprechen EN→DE
                    </button>
                    <button className={direction === "de-en" ? "on" : ""} onClick={() => { setDirection("de-en"); setRevealed(false); }}>
                      Verstehen DE→EN
                    </button>
                  </div>
                </div>

                {current ? (
                  <div className="panel">
                    {!revealed ? (
                      <>
                        <div className="hint">{direction === "en-de" ? "say it in German" : "what does it mean?"}</div>
                        <div className="prompt-side">
                          {direction === "en-de" ? current.meaning : current.german}
                        </div>
                        {direction === "de-en" && current.phonetic && (
                          <div className="scribble">
                            you heard it as <span className="mono">“{current.phonetic}”</span>
                          </div>
                        )}
                        <button className="btn btn-blue btn-full" style={{ marginTop: 16 }} onClick={() => setRevealed(true)}>
                          Aufdecken <ArrowRight size={16} />
                        </button>
                      </>
                    ) : (
                      <>
                        <Entry card={current} />
                        <div className="rate">
                          <button className="r-again" onClick={() => rate("again")} disabled={rating}>
                            Nochmal<span className="iv">5 min</span>
                          </button>
                          <button className="r-hard" onClick={() => rate("hard")} disabled={rating}>
                            Schwer<span className="iv">{previewInterval(current, "hard")}</span>
                          </button>
                          <button className="r-good" onClick={() => rate("good")} disabled={rating}>
                            Gut<span className="iv">{previewInterval(current, "good")}</span>
                          </button>
                          <button className="r-easy" onClick={() => rate("easy")} disabled={rating}>
                            Leicht<span className="iv">{previewInterval(current, "easy")}</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="panel">
                    <div className="empty">
                      {cards.length === 0 ? (
                        <>
                          <div className="big">Your notebook is empty.</div>
                          Catch a word at the dinner table — go to <b>Gehört</b> and type it the way it sounded. Or paste the family chat under <b>Chat</b>.
                        </>
                      ) : (
                        <>
                          <div className="big">Nothing due. Geh raus!</div>
                          {nextUp ? (
                            <>Next word comes back {fmtDue(nextUp.due)} (<i>{nextUp.german}</i>).</>
                          ) : (
                            <>All caught up.</>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

                {current && dueQueue.length > 1 && (
                  <div style={{ textAlign: "center", marginTop: 10, fontSize: 12.5, color: "var(--mut)" }} className="mono">
                    {dueQueue.length - 1} more in queue
                  </div>
                )}
              </div>
            )}

            {/* ————— HEARD ————— */}
            {tab === "heard" && (
              <div>
                <div className="panel" style={{ marginTop: 6 }}>
                  <div className="hint">caught in conversation</div>
                  <label className="lbl" htmlFor="ph">How it sounded (any spelling)</label>
                  <input
                    id="ph"
                    type="text"
                    className="mono-in"
                    placeholder="e.g. fry-lish, gell, hocke-bly-ba"
                    value={phonetic}
                    onChange={(e) => setPhonetic(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !decoding && decode()}
                  />
                  <label className="lbl" htmlFor="ctx" style={{ marginTop: 12 }}>
                    What was happening? (optional, helps a lot)
                  </label>
                  <input
                    id="ctx"
                    type="text"
                    placeholder="e.g. Oma said it about the weather"
                    value={context}
                    onChange={(e) => setContext(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !decoding && decode()}
                  />
                  <button className="btn btn-blue btn-full" style={{ marginTop: 14 }} onClick={decode} disabled={decoding || !phonetic.trim()}>
                    {decoding ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Decoding…
                      </>
                    ) : (
                      <>Was war das?</>
                    )}
                  </button>
                  {decodeError && <div className="err">{decodeError}</div>}
                </div>

                {candidates && (
                  <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
                    <div className="hint" style={{ marginLeft: 4 }}>
                      “<span className="mono">{phonetic}</span>” → probably:
                    </div>
                    {candidates.map((c, i) => (
                      <div className="panel" key={i}>
                        <div className="rowcard">
                          <Entry card={c} />
                          <button
                            className="btn btn-ghost"
                            style={{ flexShrink: 0, padding: "8px 12px" }}
                            onClick={() => addCandidate(c, i)}
                            disabled={!!addedKeys[i]}
                            aria-label={addedKeys[i] ? "added" : "add to notebook"}
                          >
                            {addedKeys[i] ? <Check size={18} color="var(--green)" /> : <Plus size={18} />}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ————— CHAT ————— */}
            {tab === "chat" && (
              <div>
                <div className="panel" style={{ marginTop: 6 }}>
                  <div className="hint">family group chat</div>
                  <p style={{ fontSize: 13.5, color: "var(--mut)", margin: "0 0 10px" }}>
                    In WhatsApp: open the group → ⋮ → More → <b>Export chat</b> → Without media. Then paste a chunk here. You'll get a summary of what's going on plus words worth keeping.
                  </p>
                  <textarea
                    rows={6}
                    placeholder="Paste exported chat text…"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    aria-label="WhatsApp chat text"
                  />
                  <button className="btn btn-blue btn-full" style={{ marginTop: 12 }} onClick={analyze} disabled={analyzing}>
                    {analyzing ? (
                      <>
                        <Loader2 size={16} className="animate-spin" /> Reading the chat…
                      </>
                    ) : (
                      <>Was ist los?</>
                    )}
                  </button>
                  {chatError && <div className="err">{chatError}</div>}
                </div>

                {chatResult && (
                  <>
                    <div className="panel" style={{ marginTop: 14 }}>
                      <div className="hint">what's going on</div>
                      <div className="summary">{chatResult.summary}</div>
                    </div>
                    <div className="hint" style={{ margin: "16px 4px 8px" }}>worth keeping — tap to include</div>
                    <div style={{ display: "grid", gap: 10 }}>
                      {chatResult.items.map((it, i) => (
                        <div className="panel" key={i}>
                          <div
                            className="checkline"
                            role="checkbox"
                            aria-checked={!!picked[i]}
                            tabIndex={0}
                            style={{ width: "100%", textAlign: "left", cursor: "pointer" }}
                            onClick={() => setPicked((p) => ({ ...p, [i]: !p[i] }))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setPicked((p) => ({ ...p, [i]: !p[i] }));
                              }
                            }}
                          >
                            <span className={"cb" + (picked[i] ? " on" : "")}>{picked[i] && <Check size={14} />}</span>
                            <span>
                              <Entry card={{ german: it.german, meaning: it.meaning, grammar: it.grammar, dialect: null }} compact />
                              {it.quote && <div className="quote">{it.quote}</div>}
                              {it.note && <div className="dialect-note" style={{ marginTop: 6 }}>{it.note}</div>}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <button className="btn btn-blue btn-full" style={{ margin: "14px 0 6px" }} onClick={addPicked} disabled={!Object.values(picked).some(Boolean)}>
                      <Plus size={16} /> Add {Object.values(picked).filter(Boolean).length} to notebook
                    </button>
                  </>
                )}
              </div>
            )}

            {/* ————— WORDS ————— */}
            {tab === "words" && (
              <div>
                <div style={{ display: "flex", gap: 8, margin: "6px 0 12px" }}>
                  <input type="text" placeholder="Search words…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="search" />
                  <button className="btn btn-ghost" style={{ flexShrink: 0 }} onClick={() => setShowManual((s) => !s)} aria-label="add a word manually">
                    {showManual ? <X size={18} /> : <Plus size={18} />}
                  </button>
                </div>

                {showManual && (
                  <div className="panel" style={{ marginBottom: 12 }}>
                    <div className="hint">add by hand</div>
                    <input type="text" placeholder="German — e.g. die Kehrwoche" value={mWord} onChange={(e) => setMWord(e.target.value)} />
                    <input type="text" placeholder="Meaning" style={{ marginTop: 8 }} value={mMeaning} onChange={(e) => setMMeaning(e.target.value)} />
                    <input type="text" placeholder="Grammar note (optional)" style={{ marginTop: 8 }} value={mGrammar} onChange={(e) => setMGrammar(e.target.value)} />
                    <button className="btn btn-blue btn-full" style={{ marginTop: 10 }} onClick={addManual} disabled={!mWord.trim() || !mMeaning.trim()}>
                      <Plus size={16} /> Add
                    </button>
                  </div>
                )}

                {filtered.length === 0 ? (
                  <div className="empty">
                    <div className="big">{cards.length === 0 ? "No words yet." : "No matches."}</div>
                    {cards.length === 0 && <>Words you decode or pull from the chat land here.</>}
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: 10 }}>
                    {filtered.map((c) => (
                      <div className="panel" key={c.id}>
                        <div className="rowcard">
                          <div>
                            <Entry card={c} compact />
                            <div className="scribble mono" style={{ marginTop: 8 }}>
                              {c.source === "heard" ? "heard" : c.source === "chat" ? "from chat" : "by hand"} · {fmtDue(c.due)}
                              {c.reps > 0 && <> · seen {c.reps}×</>}
                            </div>
                          </div>
                          <button
                            style={{ color: "var(--mut)", padding: 6, flexShrink: 0 }}
                            onClick={() => removeCard(c.id)}
                            aria-label={"delete " + c.german}
                          >
                            <Trash2 size={17} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ————— TAB BAR ————— */}
      <nav className="tabbar" aria-label="sections">
        <button className={tab === "review" ? "on" : ""} onClick={() => { setTab("review"); setRevealed(false); }}>
          {dueQueue.length > 0 && tab !== "review" && <span className="dot" />}
          <Layers size={20} />
          Üben
        </button>
        <button className={tab === "heard" ? "on" : ""} onClick={() => setTab("heard")}>
          <Ear size={20} />
          Gehört
        </button>
        <button className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>
          <MessageCircle size={20} />
          Chat
        </button>
        <button className={tab === "words" ? "on" : ""} onClick={() => setTab("words")}>
          <BookOpen size={20} />
          Wörter
        </button>
      </nav>
    </div>
  );
}
