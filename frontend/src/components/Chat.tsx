import { useEffect, useRef, useState } from "react";
import type { Message, Store } from "../types";
import Icon from "./Icon";
import MessageBubble from "./MessageBubble";

const SUGGESTIONS = [
  "Summarize the main ideas in the documents.",
  "What are the most important concepts I should learn?",
  "Compare the key approaches discussed in the documents.",
];

interface Props {
  store: Store | null;
  messages: Message[];
  busy: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onRegenerate: () => void;
  onNew: () => void;
  onMenu: () => void;
  providerLabel: string;
}

export default function Chat({ store, messages, busy, onSend, onStop, onRegenerate, onNew, onMenu, providerLabel }: Props) {
  const [text, setText] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  // Auto-scroll while streaming, unless the user scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Auto-grow textarea.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 180) + "px";
  }, [text]);

  const submit = () => {
    const t = text.trim();
    if (!t || busy || !store) return;
    stick.current = true;
    onSend(t);
    setText("");
  };

  return (
    <main className="chat">
      <header className="topbar">
        <button className="icon-btn menu" onClick={onMenu} aria-label="Open menu"><Icon name="menu" size={20} /></button>
        <div className="pills">
          <span className="pill">{store ? store.name : "No collection selected"}</span>
          <span className="pill">{providerLabel}</span>
        </div>
      </header>

      <div
        className="scroller" ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {!store ? (
          <div className="empty">
            <h2>Read less. Ask more.</h2>
            <p className="muted">Add PDF, TXT, DOCX or CSV files as a collection, then question them. Every answer points back to the passage it came from.</p>
            <button className="btn primary" onClick={onNew}><Icon name="plus" /> Add documents</button>
            <ol className="how">
              <li><b>01 Index</b>Documents are split into passages and embedded.</li>
              <li><b>02 Retrieve</b>Your question finds the closest passages.</li>
              <li><b>03 Answer</b>The model replies from those passages only, with sources.</li>
            </ol>
          </div>
        ) : messages.length === 0 ? (
          <div className="empty">
            <h2>{store.name}</h2>
            <p className="muted">{store.document_count} document(s), {store.chunk_count} passages indexed. Start with:</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => onSend(s)} disabled={busy}>{s}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="thread">
            {messages.map((m, i) => (
              <MessageBubble key={m.id} message={m} isLast={i === messages.length - 1 && !busy} onRegenerate={onRegenerate} />
            ))}
          </div>
        )}
      </div>

      <div className="composer">
        <div className="box">
          <textarea
            ref={area} rows={1} value={text}
            disabled={!store}
            placeholder={store ? "Ask a question…" : "Choose or add a collection to begin"}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {busy ? (
            <button className="send stop" onClick={onStop} aria-label="Stop generating" title="Stop"><Icon name="stop" /></button>
          ) : (
            <button className="send" onClick={submit} disabled={!text.trim() || !store} aria-label="Send"><Icon name="send" /></button>
          )}
        </div>
      </div>
    </main>
  );
}
