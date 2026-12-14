import Icon from "./Icon";
import { useEffect, useRef, useState } from "react";

interface Props {
  extensions: string[];
  maxMb: number;
  busy: boolean;
  onSubmit: (name: string, files: File[]) => void;
  onClose: () => void;
}

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function UploadDialog({ extensions, maxMb, busy, onSubmit, onClose }: Props) {
  const [name, setName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const add = (list: FileList | null) => {
    if (!list) return;
    const ok = Array.from(list).filter((f) => extensions.some((e) => f.name.toLowerCase().endsWith(e)));
    setFiles((prev) => [...prev, ...ok.filter((f) => !prev.some((p) => p.name === f.name && p.size === f.size))]);
  };

  const total = files.reduce((s, f) => s + f.size, 0);
  const tooBig = total > maxMb * 1048576;
  const valid = name.trim() && files.length > 0 && !tooBig;

  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="New collection">
        <h2>New collection</h2>

        <label>
          Name
          <input
            autoFocus
            value={name}
            placeholder="e.g. machine_learning_notes"
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />
        </label>

        <div
          className={`dropzone ${drag ? "drag" : ""}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
        >
          <div className="drop-icon"><Icon name="upload" size={26} /></div>
          <p><b>Drop files here</b> or click to browse</p>
          <p className="muted small">{extensions.join("  ")} · up to {maxMb} MB total</p>
          <input
            ref={input} type="file" multiple hidden
            accept={extensions.join(",")}
            onChange={(e) => { add(e.target.files); e.target.value = ""; }}
          />
        </div>

        {files.length > 0 && (
          <ul className="file-list">
            {files.map((f) => (
              <li key={f.name + f.size}>
                <span><Icon name="file" size={14} /> {f.name}</span>
                <span className="muted small">{fmtSize(f.size)}</span>
                <button className="icon-btn" disabled={busy} aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles(files.filter((x) => x !== f))}><Icon name="close" size={14} /></button>
              </li>
            ))}
          </ul>
        )}
        {tooBig && <p className="error-text">Total size exceeds {maxMb} MB.</p>}

        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => onSubmit(name.trim(), files)}>
            {busy ? <><span className="spinner" /> Indexing…</> : "Build collection"}
          </button>
        </div>
        {busy && <p className="muted small">Loading, chunking, embedding and indexing — this can take a minute for large files.</p>}
      </div>
    </div>
  );
}
