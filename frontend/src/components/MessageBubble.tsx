import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Icon from "./Icon";
import type { Message, Source } from "../types";

function SourceCard({ s, index }: { s: Source; index: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`source ${open ? "open" : ""}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="num">{index + 1}</span>
        <span className="src-name">{s.source}</span>
        {s.page !== null && <span className="chip">p. {s.page}</span>}
        <span className="chev"><Icon name="chev" size={14} /></span>
      </button>
      {open && <p>{s.content}</p>}
    </div>
  );
}

function dedupe(sources: Source[]): Source[] {
  const seen = new Set<string>();
  return sources.filter((s) => {
    const k = `${s.source}|${s.page}|${s.content.slice(0, 60)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

interface Props {
  message: Message;
  isLast: boolean;
  onRegenerate: () => void;
}

export default function MessageBubble({ message: m, isLast, onRegenerate }: Props) {
  const [copied, setCopied] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const sources = m.sources ? dedupe(m.sources) : [];

  const copy = async () => {
    await navigator.clipboard.writeText(m.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={`msg ${m.role}`}>
      <div className="bubble">
        {m.role === "user" ? (
          <p className="plain">{m.content}</p>
        ) : (
          <>
            {m.streaming && !m.content && (
              <div className="typing"><i /><i /><i /><span className="muted small">Reading your documents…</span></div>
            )}
            {m.content && (
              <div className={`md ${m.streaming ? "caret" : ""}`}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
              </div>
            )}
            {m.error && <div className="error-box">{m.error}</div>}

            {!m.streaming && (
              <div className="actions">
                {m.content && <button onClick={copy}><Icon name={copied ? "check" : "copy"} size={13} /> {copied ? "Copied" : "Copy"}</button>}
                {isLast && <button onClick={onRegenerate}><Icon name="retry" size={13} /> Regenerate</button>}
                {sources.length > 0 && (
                  <button onClick={() => setShowSources(!showSources)}>
                    Sources ({sources.length})
                  </button>
                )}
              </div>
            )}
            {showSources && (
              <div className="sources">
                {sources.map((s, i) => <SourceCard key={i} s={s} index={i} />)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
