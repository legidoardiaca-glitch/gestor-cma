import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toPng } from "html-to-image";

/* =====================================================================
   Informe final de la Capitalitat
   - L'informe es construeix com una llista de blocs a partir de les dades
     del gestor (facts) i de les edicions de la persona que el redacta.
   - Les edicions (xifres, textos, taules i blocs amagats) es desen al
     navegador i es poden exportar/importar en un fitxer.
   - Exportació: PDF (impressió en una finestra a part), Word (.docx, que
     Google Drive obre com a Google Doc) i PNG de cada gràfic.
   ===================================================================== */

const STORAGE_KEY = "gestorCma.informeFinal.v1";
const EMPTY_EDITS = { values: {}, texts: {}, tables: {}, hidden: {}, updatedAt: "" };

export const INFORME_COLORS = {
  pink: "#e2437e",
  brown: "#8a7549",
  lightPink: "#ee6e9e",
  ink: "#1a1a1a",
  grey: "#6b6b6b",
  beige: "#f0ebe6",
};
const KPI_TONES = [INFORME_COLORS.pink, INFORME_COLORS.brown, INFORME_COLORS.lightPink, "#977549"];

/* ---------- Format ---------- */

export function fmtValue(value, fmt = "n") {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string" && fmt !== "n" && fmt !== "eur" && fmt !== "pct") return value;
  const number = typeof value === "number" ? value : Number(String(value).replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(number)) return String(value);
  if (fmt === "eur") return `${number.toLocaleString("ca-ES", { maximumFractionDigits: 0 })} €`;
  if (fmt === "eur2") return `${number.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  if (fmt === "pct") return `${number.toLocaleString("ca-ES", { maximumFractionDigits: 1 })}%`;
  if (fmt === "dec") return number.toLocaleString("ca-ES", { maximumFractionDigits: 2 });
  return Math.round(number).toLocaleString("ca-ES");
}

function parseEditedNumber(text) {
  const clean = String(text).trim().replace(/[€%\s]/g, "");
  if (!clean) return null;
  // Format català: 1.234,5
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/\.(?=\d{3}(\D|$))/g, "");
  const number = Number(normalized);
  return Number.isFinite(number) ? number : String(text).trim();
}

/* ---------- Edicions desades ---------- */

function loadEdits() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_EDITS;
    const parsed = JSON.parse(raw);
    return { ...EMPTY_EDITS, ...parsed };
  } catch (error) {
    return EMPTY_EDITS;
  }
}

function useEdits() {
  const [edits, setEdits] = useState(loadEdits);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(edits));
    } catch (error) {
      console.warn("No s'han pogut desar les edicions de l'informe", error);
    }
  }, [edits]);
  const update = useCallback((section, key, value) => {
    setEdits((current) => {
      const next = { ...current, [section]: { ...current[section] }, updatedAt: new Date().toISOString() };
      if (value === undefined) delete next[section][key];
      else next[section][key] = value;
      return next;
    });
  }, []);
  return [edits, setEdits, update];
}

/* ---------- Blocs: construcció ---------- */

/**
 * Crea el context que fan servir els capítols: V(id, calculat) retorna la xifra editada
 * si n'hi ha, i si no la calculada. Com que els capítols calculen percentatges i totals a
 * partir de V(), editar una xifra base recalcula la resta.
 */
function makeContext(facts, edits) {
  const V = (id, computed) => (Object.prototype.hasOwnProperty.call(edits.values, id) ? edits.values[id] : computed);
  const N = (id, computed) => {
    const value = V(id, computed);
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : 0;
  };
  return { facts, V, N, edits };
}

/* ---------- Gràfics (SVG) ---------- */

function mixColor(a, b, t) {
  const pa = a.match(/\w\w/g).map((x) => parseInt(x, 16));
  const pb = b.match(/\w\w/g).map((x) => parseInt(x, 16));
  return `#${pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

function BarsChart({ items, fmt = "n", max: forcedMax }) {
  const rows = items.filter((item) => item && item.value !== undefined);
  const labelWidth = Math.min(260, Math.max(110, ...rows.map((item) => String(item.label).length * 6.6)));
  const width = 640;
  const rowHeight = 26;
  const height = rows.length * rowHeight + 10;
  const max = forcedMax || Math.max(1, ...rows.map((item) => Number(item.value) || 0));
  const barSpace = width - labelWidth - 90;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" className="ifSvg" role="img">
      {rows.map((item, i) => {
        const value = Number(item.value) || 0;
        const w = Math.max(1, (value / max) * barSpace);
        const color = mixColor(INFORME_COLORS.pink.slice(1), INFORME_COLORS.brown.slice(1), rows.length > 1 ? i / (rows.length - 1) : 0);
        const y = 5 + i * rowHeight;
        const label = String(item.label);
        return (
          <g key={`${label}-${i}`}>
            <text x={labelWidth - 8} y={y + 15} textAnchor="end" className="ifSvgLabel">{label.length > 42 ? `${label.slice(0, 40)}…` : label}</text>
            <line x1={labelWidth} x2={labelWidth} y1={y} y2={y + rowHeight - 4} stroke="#999" strokeWidth="0.6" />
            <rect x={labelWidth} y={y + 3} width={w} height={rowHeight - 10} fill={color} />
            <text x={labelWidth + w + 6} y={y + 15} className="ifSvgValue">{fmtValue(value, fmt)}</text>
          </g>
        );
      })}
    </svg>
  );
}

function ColumnsChart({ items, fmt = "n" }) {
  const width = 640;
  const height = 240;
  const pad = { l: 10, r: 10, t: 22, b: 30 };
  const max = Math.max(1, ...items.map((item) => Number(item.value) || 0));
  const step = (width - pad.l - pad.r) / Math.max(1, items.length);
  const barWidth = Math.min(46, step * 0.7);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" className="ifSvg" role="img">
      <line x1={pad.l} x2={width - pad.r} y1={height - pad.b} y2={height - pad.b} stroke="#999" strokeWidth="0.6" />
      {items.map((item, i) => {
        const value = Number(item.value) || 0;
        const h = (value / max) * (height - pad.t - pad.b);
        const x = pad.l + step * i + (step - barWidth) / 2;
        const color = mixColor(INFORME_COLORS.pink.slice(1), INFORME_COLORS.brown.slice(1), items.length > 1 ? i / (items.length - 1) : 0);
        return (
          <g key={item.label}>
            <rect x={x} y={height - pad.b - h} width={barWidth} height={h} fill={color} />
            <text x={x + barWidth / 2} y={height - pad.b - h - 6} textAnchor="middle" className="ifSvgValue">{fmtValue(value, fmt)}</text>
            <text x={x + barWidth / 2} y={height - 10} textAnchor="middle" className="ifSvgLabel">{item.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function DonutChart({ value, label }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  const r = 70;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 220 200" width="260" className="ifSvg" role="img">
      <circle cx="110" cy="100" r={r} fill="none" stroke="#eadfd3" strokeWidth="34" />
      <circle
        cx="110"
        cy="100"
        r={r}
        fill="none"
        stroke={INFORME_COLORS.pink}
        strokeWidth="34"
        strokeDasharray={`${(pct / 100) * c} ${c}`}
        transform="rotate(-90 110 100)"
      />
      <text x="110" y="104" textAnchor="middle" className="ifDonutValue">{fmtValue(pct, "pct")}</text>
      <text x="110" y="122" textAnchor="middle" className="ifSvgLabel">{label}</text>
    </svg>
  );
}

/* ---------- Edició inline ---------- */

function EditableValue({ id, value, fmt, edited, editing, onChange }) {
  const [draft, setDraft] = useState(null);
  if (!editing) return <>{fmtValue(value, fmt)}</>;
  if (draft !== null) {
    return (
      <input
        className="ifInlineInput"
        autoFocus
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          const parsed = parseEditedNumber(draft);
          onChange(parsed === null ? undefined : parsed);
          setDraft(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(null);
        }}
      />
    );
  }
  return (
    <button type="button" className={`ifEditable ${edited ? "edited" : ""}`} title="Clica per editar la xifra" onClick={() => setDraft(typeof value === "number" ? String(value).replace(".", ",") : String(value ?? ""))}>
      {fmtValue(value, fmt)}
    </button>
  );
}

function EditableText({ id, text, edited, editing, onChange, tag = "p", className = "" }) {
  const Tag = tag;
  if (!editing) return <Tag className={className}>{text}</Tag>;
  return (
    <Tag
      className={`${className} ifEditableText ${edited ? "edited" : ""}`}
      contentEditable
      suppressContentEditableWarning
      onBlur={(event) => {
        const next = event.currentTarget.innerText.replace(/\n{3,}/g, "\n\n").trim();
        if (next !== text) onChange(next);
      }}
    >
      {text}
    </Tag>
  );
}

/* ---------- Render de blocs ---------- */

function BlockTools({ block, editing, hidden, edited, onHide, onRestore, onExportPng }) {
  if (!editing && !onExportPng) return null;
  return (
    <div className="ifBlockTools">
      {onExportPng && (
        <button type="button" onClick={onExportPng} title="Descarrega aquest gràfic en PNG">PNG</button>
      )}
      {editing && edited && (
        <button type="button" onClick={onRestore} title="Torna als valors calculats">↺ Restaurar</button>
      )}
      {editing && (
        <button type="button" onClick={onHide} title={hidden ? "Torna a mostrar el bloc" : "Amaga el bloc a l'informe i a les exportacions"}>
          {hidden ? "Mostrar" : "Amagar"}
        </button>
      )}
    </div>
  );
}

function TableBlock({ block, rows, editing, onChangeRows }) {
  const setCell = (r, c, value) => {
    const next = rows.map((row) => [...row]);
    next[r][c] = value;
    onChangeRows(next);
  };
  return (
    <div className="ifTableWrap">
      <table className={`ifTable ${block.compact ? "compact" : ""}`}>
        <thead>
          <tr>{block.head.map((cell, i) => <th key={i}>{cell}</th>)}{editing && block.manual && <th className="ifRowTools" />}</tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className={block.totalRow && r === rows.length - 1 ? "ifTotalRow" : ""}>
              {row.map((cell, c) => (
                <td key={c} className={block.align?.[c] === "r" ? "r" : ""}>
                  {editing ? (
                    <span
                      contentEditable
                      suppressContentEditableWarning
                      className="ifCellEdit"
                      onBlur={(event) => {
                        const next = event.currentTarget.innerText.trim();
                        if (next !== String(cell ?? "")) setCell(r, c, next);
                      }}
                    >
                      {String(cell ?? "")}
                    </span>
                  ) : (
                    String(cell ?? "")
                  )}
                </td>
              ))}
              {editing && block.manual && (
                <td className="ifRowTools">
                  <button type="button" title="Elimina la fila" onClick={() => onChangeRows(rows.filter((_, i) => i !== r))}>×</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {editing && block.manual && (
        <button type="button" className="ifAddRow" onClick={() => onChangeRows([...rows, block.head.map(() => "")])}>+ Afegir fila</button>
      )}
    </div>
  );
}

export function resolveTableRows(block, edits) {
  return edits.tables[block.id] || block.rows;
}

function Block({ block, ctx, editing, update, chapterRefs }) {
  const { edits } = ctx;
  const hidden = Boolean(edits.hidden[block.id]);
  const nodeRef = useRef(null);
  if (hidden && !editing) return null;

  const hide = () => update("hidden", block.id, hidden ? undefined : true);
  const exportPng = async () => {
    const node = nodeRef.current?.querySelector(".ifChartArea") || nodeRef.current;
    if (!node) return;
    const dataUrl = await toPng(node, { pixelRatio: 3, backgroundColor: "#ffffff" });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${block.id.replace(/[^a-z0-9]+/gi, "-")}.png`;
    a.click();
  };

  let content = null;
  let edited = false;
  let restore = () => {};

  switch (block.t) {
    case "h1":
      content = (
        <h1 className="ifH1" ref={(node) => { if (node && chapterRefs) chapterRefs.current[block.id] = node; }}>
          {block.number ? `${block.number}. ` : ""}{block.text}
        </h1>
      );
      break;
    case "h2":
      content = <h2 className="ifH2">{block.text}</h2>;
      break;
    case "h3":
      content = <h3 className="ifH3">{block.text}</h3>;
      break;
    case "p": {
      const text = edits.texts[block.id] ?? block.text;
      edited = edits.texts[block.id] !== undefined;
      restore = () => update("texts", block.id, undefined);
      content = <EditableText id={block.id} text={text} edited={edited} editing={editing} onChange={(value) => update("texts", block.id, value)} className="ifP" />;
      break;
    }
    case "list": {
      const text = edits.texts[block.id] ?? block.items.join("\n");
      edited = edits.texts[block.id] !== undefined;
      restore = () => update("texts", block.id, undefined);
      content = editing ? (
        <EditableText id={block.id} text={text} edited={edited} editing onChange={(value) => update("texts", block.id, value)} className="ifListEdit" tag="div" />
      ) : (
        <ul className="ifList">{text.split("\n").filter(Boolean).map((item, i) => <li key={i}>{item}</li>)}</ul>
      );
      break;
    }
    case "kpis": {
      edited = block.items.some((item) => edits.values[item.id] !== undefined);
      restore = () => block.items.forEach((item) => update("values", item.id, undefined));
      content = (
        <div className="ifKpis" style={{ "--cols": block.items.length }}>
          {block.items.map((item, i) => {
            const value = ctx.V(item.id, item.value);
            const itemEdited = edits.values[item.id] !== undefined;
            return (
              <div key={item.id} className={`ifKpi ${item.pending && !itemEdited ? "pending" : ""}`} style={{ background: KPI_TONES[(block.offset || 0) + i] || KPI_TONES[i % KPI_TONES.length] }}>
                <strong>
                  <EditableValue id={item.id} value={value} fmt={item.fmt} edited={itemEdited} editing={editing} onChange={(next) => update("values", item.id, next)} />
                </strong>
                <span>{item.label}</span>
                {item.prev !== undefined && item.prev !== null && <em>1S: {fmtValue(item.prev, item.fmt)}</em>}
                {editing && item.pending && !itemEdited && <i className="ifPendingTag">Pendent d'actualitzar</i>}
              </div>
            );
          })}
        </div>
      );
      break;
    }
    case "table": {
      const rows = resolveTableRows(block, edits);
      edited = Boolean(edits.tables[block.id]);
      restore = () => update("tables", block.id, undefined);
      content = (
        <>
          {block.title && <p className="ifCaption">{block.title}</p>}
          <TableBlock block={block} rows={rows} editing={editing} onChangeRows={(next) => update("tables", block.id, next)} />
        </>
      );
      break;
    }
    case "bars":
    case "columns":
    case "donut": {
      const items = block.items;
      content = (
        <div className="ifChartArea">
          {block.title && <p className="ifChartTitle">{block.title}</p>}
          {block.t === "bars" && <BarsChart items={items} fmt={block.fmt} />}
          {block.t === "columns" && <ColumnsChart items={items} fmt={block.fmt} />}
          {block.t === "donut" && <div className="ifDonutWrap"><DonutChart value={block.value} label={block.label} /></div>}
        </div>
      );
      break;
    }
    case "note": {
      const text = edits.texts[block.id] ?? block.text;
      edited = edits.texts[block.id] !== undefined;
      restore = () => update("texts", block.id, undefined);
      content = (
        <div className="ifNote">
          <EditableText id={block.id} text={`Metodologia: ${text}`.replace(/^Metodologia: Metodologia: /, "Metodologia: ")} edited={edited} editing={editing} onChange={(value) => update("texts", block.id, value.replace(/^Metodologia:\s*/, ""))} tag="p" />
        </div>
      );
      break;
    }
    case "callout": {
      const text = edits.texts[block.id] ?? block.text;
      edited = edits.texts[block.id] !== undefined;
      restore = () => update("texts", block.id, undefined);
      content = (
        <div className={`ifCallout ${block.tone || ""}`}>
          <strong>{block.title}</strong>
          <EditableText id={block.id} text={text} edited={edited} editing={editing} onChange={(value) => update("texts", block.id, value)} />
        </div>
      );
      break;
    }
    case "quote":
      content = (
        <blockquote className="ifQuote">
          <p>“{block.text}”</p>
          <footer><b>{block.author}</b>{block.role ? `, ${block.role}` : ""}{block.source ? <><br /><span>Font: {block.source}</span></> : null}</footer>
        </blockquote>
      );
      break;
    case "pagebreak":
      content = <div className="ifPageBreak" />;
      break;
    default:
      content = null;
  }

  const isChart = ["bars", "columns", "donut"].includes(block.t);
  const toolsAllowed = !["h1", "h2", "h3", "pagebreak"].includes(block.t) || editing;
  return (
    <div ref={nodeRef} className={`ifBlock ifBlock-${block.t} ${hidden ? "isHidden" : ""} ${edited ? "isEdited" : ""}`} data-block={block.id}>
      {toolsAllowed && (
        <BlockTools
          block={block}
          editing={editing}
          hidden={hidden}
          edited={edited}
          onHide={hide}
          onRestore={restore}
          onExportPng={isChart ? exportPng : null}
        />
      )}
      {content}
    </div>
  );
}

/* ---------- Component principal ---------- */

export function InformeFinal({ facts, buildChapters, statusLines = [], onRecalculate, recalculating, reportDate }) {
  const [edits, setEdits, update] = useEdits();
  const [editing, setEditing] = useState(true);
  const [busy, setBusy] = useState("");
  const chapterRefs = useRef({});
  const docRef = useRef(null);
  const fileRef = useRef(null);

  const ctx = useMemo(() => makeContext(facts, edits), [facts, edits]);
  const chapters = useMemo(() => buildChapters(ctx), [ctx, buildChapters]);

  const stats = useMemo(() => {
    let pending = 0;
    let editedCount = Object.keys(edits.values).length + Object.keys(edits.texts).length + Object.keys(edits.tables).length;
    chapters.forEach((chapter) => chapter.blocks.forEach((block) => {
      if (block.t === "kpis") block.items.forEach((item) => { if (item.pending && edits.values[item.id] === undefined) pending += 1; });
    }));
    return { pending, editedCount, hidden: Object.keys(edits.hidden).length };
  }, [chapters, edits]);

  const scrollTo = (id) => chapterRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });

  const saveFile = () => {
    const blob = new Blob([JSON.stringify({ ...edits, app: "gestor-cma-informe-final", version: 1 }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `informe-final-edicions-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const loadFile = async (file) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      setEdits({ ...EMPTY_EDITS, values: parsed.values || {}, texts: parsed.texts || {}, tables: parsed.tables || {}, hidden: parsed.hidden || {}, updatedAt: new Date().toISOString() });
    } catch (error) {
      alert("Aquest fitxer no és un fitxer d'edicions de l'informe.");
    }
  };

  const exportPdf = () => {
    const node = docRef.current;
    if (!node) return;
    const clone = node.cloneNode(true);
    clone.querySelectorAll(".ifBlockTools, .ifAddRow, .ifRowTools, .ifPendingTag, .isHidden").forEach((el) => el.remove());
    clone.querySelectorAll("[contenteditable]").forEach((el) => el.removeAttribute("contenteditable"));
    clone.classList.remove("isEditing");
    clone.querySelectorAll(".ifEditable").forEach((el) => el.replaceWith(document.createTextNode(el.textContent)));
    const win = window.open("", "_blank");
    if (!win) {
      alert("El navegador ha bloquejat la finestra. Permet les finestres emergents per a aquesta web i torna-ho a provar.");
      return;
    }
    win.document.write(`<!DOCTYPE html><html lang="ca"><head><meta charset="utf-8"><base href="${window.location.origin}/"><title>Informe final Capitalitat ${reportDate}</title><style>${INFORME_CSS}${PRINT_CSS}</style></head><body class="ifPrint">${clone.outerHTML}</body></html>`);
    win.document.close();
    const images = Array.from(win.document.images);
    Promise.all(images.map((img) => (img.complete ? null : new Promise((resolve) => { img.onload = resolve; img.onerror = resolve; })))).then(() => {
      setTimeout(() => { win.focus(); win.print(); }, 300);
    });
  };

  const exportWord = async () => {
    setBusy("Preparant el document Word…");
    try {
      const { exportInformeDocx } = await import("./informe-final-docx.js");
      await exportInformeDocx({ chapters, ctx, docNode: docRef.current, reportDate });
    } catch (error) {
      console.error(error);
      alert(`No s'ha pogut generar el Word: ${error.message}`);
    } finally {
      setBusy("");
    }
  };

  const resetAll = () => {
    if (window.confirm("Segur que vols esborrar totes les edicions i tornar a les dades calculades?")) setEdits({ ...EMPTY_EDITS });
  };

  return (
    <div className="ifRoot">
      <aside className="ifIndex">
        <p className="ifIndexKicker">Informe final</p>
        <h2>Capitalitat 2026</h2>
        <ol>
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <button type="button" onClick={() => scrollTo(chapter.id)}>
                <span>{chapter.number}</span>
                <b>{chapter.title}</b>
                <i className={`ifSource ${chapter.source}`}>{chapter.source === "auto" ? "Auto" : chapter.source === "mix" ? "Mixt" : "Manual"}</i>
              </button>
            </li>
          ))}
        </ol>
        <div className="ifIndexStats">
          <span><b>{stats.editedCount}</b> edicions</span>
          <span><b>{stats.pending}</b> xifres pendents</span>
          <span><b>{stats.hidden}</b> blocs amagats</span>
        </div>
      </aside>

      <section className="ifMain">
        <div className="ifToolbar">
          <div className="ifToolbarGroup">
            <button type="button" className={editing ? "active" : ""} onClick={() => setEditing((value) => !value)}>
              {editing ? "✎ Mode edició" : "👁 Vista neta"}
            </button>
            <button type="button" onClick={onRecalculate} disabled={recalculating}>{recalculating ? "Recalculant…" : "↻ Recalcular dades"}</button>
          </div>
          <div className="ifToolbarGroup">
            <button type="button" className="primary" onClick={exportPdf}>PDF</button>
            <button type="button" className="primary" onClick={exportWord} disabled={Boolean(busy)}>{busy ? "Word…" : "Word / Google Docs"}</button>
          </div>
          <div className="ifToolbarGroup">
            <button type="button" onClick={saveFile}>Desar edicions</button>
            <button type="button" onClick={() => fileRef.current?.click()}>Carregar edicions</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(event) => { loadFile(event.target.files?.[0]); event.target.value = ""; }} />
            <button type="button" className="danger" onClick={resetAll}>Restablir</button>
          </div>
        </div>
        {(statusLines.length > 0 || busy) && (
          <div className="ifStatus">
            {busy && <span>{busy}</span>}
            {statusLines.map((line) => <span key={line.text} className={line.tone || ""}>{line.text}</span>)}
          </div>
        )}
        {editing && (
          <p className="ifHelp">
            Clica qualsevol xifra, text o cel·la per editar-la. Les xifres editades queden marcades en groc i els percentatges i totals que en depenen es recalculen sols.
            Les edicions es desen automàticament en aquest navegador{edits.updatedAt ? ` (darrera: ${new Date(edits.updatedAt).toLocaleString("ca-ES")})` : ""}; fes «Desar edicions» per tenir-ne una còpia.
          </p>
        )}

        <div className={`ifDoc ${editing ? "isEditing" : ""}`} ref={docRef}>
          <div className="ifRunningHeader">Barcelona 2026 · Informe final · Document intern</div>
          <div className="ifCover">
            <img src="/logo.png" alt="Barcelona 2026 Capital Mundial de l'Arquitectura" />
            <h1>INFORME FINAL</h1>
            <h2>Barcelona 2026, Capital Mundial de l'Arquitectura</h2>
            <p className="ifCoverSub">Període febrer–desembre 2026 · Tancament a 31 de desembre de 2026</p>
            <p className="ifCoverFoot">Ajuntament de Barcelona · Fundació Mies van der Rohe<br /><i>Document de treball intern — {reportDate}</i></p>
          </div>
          <div className="ifTocPage">
            <h1 className="ifH1">Índex de continguts</h1>
            <ol className="ifToc">
              {chapters.map((chapter) => (
                <li key={chapter.id}>
                  <b>{chapter.number}. {chapter.title}</b>
                  {chapter.subtitle && <span>{chapter.subtitle}</span>}
                </li>
              ))}
            </ol>
          </div>
          {chapters.map((chapter) => (
            <div className="ifChapter" key={chapter.id}>
              {chapter.blocks.map((block) => (
                <Block key={block.id} block={block} ctx={ctx} editing={editing} update={update} chapterRefs={chapterRefs} />
              ))}
            </div>
          ))}
        </div>
      </section>
      <style>{INFORME_CSS}</style>
    </div>
  );
}

/* ---------- Estil (el mateix que l'informe semestral) ---------- */

export const INFORME_CSS = `
.ifRoot { display: grid; grid-template-columns: 250px minmax(0, 1fr); gap: 22px; align-items: start; }
.ifIndex { position: sticky; top: 76px; background: #fff; border: 1px solid #e6e3dd; border-radius: 18px; padding: 18px 14px; max-height: calc(100vh - 100px); overflow: auto; font-family: Montserrat, Arial, sans-serif; }
.ifIndexKicker { margin: 0; font-size: 10.5px; font-weight: 850; letter-spacing: .14em; text-transform: uppercase; color: #8a867f; }
.ifIndex h2 { margin: 2px 0 12px; font-size: 19px; font-weight: 900; letter-spacing: -.03em; }
.ifIndex ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.ifIndex button { width: 100%; display: grid; grid-template-columns: 22px 1fr auto; gap: 6px; align-items: center; border: 0; background: transparent; padding: 7px 8px; border-radius: 10px; text-align: left; cursor: pointer; font: inherit; }
.ifIndex button:hover { background: #f3f1ec; }
.ifIndex button span { font-size: 11px; font-weight: 850; color: #a39e95; }
.ifIndex button b { font-size: 12.5px; font-weight: 750; line-height: 1.2; }
.ifSource { font-style: normal; font-size: 9.5px; font-weight: 850; padding: 2px 6px; border-radius: 999px; }
.ifSource.auto { background: #e5f4e8; color: #1d6b34; }
.ifSource.mix { background: #fdf0d5; color: #8a5a00; }
.ifSource.manual { background: #f1ecf7; color: #5b3d86; }
.ifIndexStats { display: grid; gap: 4px; margin-top: 14px; padding-top: 12px; border-top: 1px solid #eee; font-size: 12px; color: #77736c; }
.ifIndexStats b { color: #111; }

.ifMain { min-width: 0; }
.ifToolbar { position: sticky; top: 64px; z-index: 20; display: flex; flex-wrap: wrap; gap: 10px; justify-content: space-between; padding: 10px; background: rgba(247,247,245,.92); backdrop-filter: blur(10px); border: 1px solid #e6e3dd; border-radius: 16px; margin-bottom: 12px; font-family: Montserrat, Arial, sans-serif; }
.ifToolbarGroup { display: flex; gap: 6px; flex-wrap: wrap; }
.ifToolbar button { border: 1px solid #dcd8d1; background: #fff; border-radius: 10px; padding: 8px 12px; font-weight: 800; font-size: 12.5px; cursor: pointer; }
.ifToolbar button:hover { border-color: #111; }
.ifToolbar button.active { background: #111; color: #fff; border-color: #111; }
.ifToolbar button.primary { background: ${INFORME_COLORS.pink}; color: #fff; border-color: ${INFORME_COLORS.pink}; }
.ifToolbar button.danger { color: #b3261e; }
.ifToolbar button:disabled { opacity: .5; cursor: wait; }
.ifStatus { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; font-family: Montserrat, Arial, sans-serif; }
.ifStatus span { font-size: 12px; font-weight: 750; background: #fff; border: 1px solid #e6e3dd; border-radius: 999px; padding: 5px 10px; }
.ifStatus span.warn { background: #fff6e0; border-color: #f1d79c; }
.ifStatus span.ok { background: #eaf6ec; border-color: #bfe2c7; }
.ifHelp { font-family: Montserrat, Arial, sans-serif; font-size: 12.5px; color: #6b6760; margin: 0 0 12px; }

.ifDoc { font-family: Verdana, Geneva, sans-serif; font-size: 13px; line-height: 1.62; color: #1a1a1a; background: #fff; max-width: 820px; margin: 0 auto; padding: 56px 64px 80px; box-shadow: 0 10px 40px -20px rgba(0,0,0,.25); border-radius: 4px; }
.ifRunningHeader { text-align: right; color: #8a8a8a; font-size: 10px; margin-bottom: 24px; }
.ifCover { min-height: 820px; display: flex; flex-direction: column; justify-content: center; gap: 10px; border-bottom: 1px dashed #ddd; margin-bottom: 40px; padding-bottom: 40px; }
.ifCover img { width: 130px; margin-bottom: 40px; }
.ifCover h1 { margin: 0; font-size: 34px; font-weight: 700; letter-spacing: .02em; }
.ifCover h2 { margin: 0; font-size: 22px; color: ${INFORME_COLORS.pink}; font-weight: 700; }
.ifCoverSub { margin: 0; color: #555; font-size: 13px; }
.ifCoverFoot { margin-top: 60px; font-size: 12px; color: #444; }
.ifTocPage { border-bottom: 1px dashed #ddd; margin-bottom: 40px; padding-bottom: 30px; }
.ifToc { list-style: none; padding-left: 0; display: grid; gap: 10px; }
.ifToc b { display: block; font-size: 14px; }
.ifToc span { display: block; color: #7a7a7a; font-size: 11.5px; line-height: 1.5; }
.ifChapter { border-top: 1px dashed #ddd; padding-top: 30px; margin-top: 30px; }
.ifH1 { font-size: 24px; font-weight: 700; margin: 0 0 16px; padding-bottom: 6px; border-bottom: 2px solid ${INFORME_COLORS.pink}; scroll-margin-top: 140px; }
.ifH2 { font-size: 17px; font-weight: 700; color: ${INFORME_COLORS.pink}; margin: 26px 0 8px; }
.ifH3 { font-size: 14.5px; font-weight: 700; color: ${INFORME_COLORS.brown}; margin: 22px 0 6px; }
.ifP { margin: 0 0 12px; white-space: pre-wrap; }
.ifList { margin: 0 0 12px; padding-left: 26px; }
.ifList li { margin-bottom: 4px; }
.ifListEdit { white-space: pre-wrap; padding: 6px 8px; margin-bottom: 12px; }
.ifKpis { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); border: 1.5px solid #111; margin: 16px 0; }
.ifKpi { color: #fff; text-align: center; padding: 14px 8px 12px; display: grid; gap: 2px; align-content: center; border-right: 1.5px solid #111; position: relative; }
.ifKpi:last-child { border-right: 0; }
.ifKpi strong { font-size: 20px; font-weight: 700; line-height: 1.2; }
.ifKpi span { font-size: 10.5px; line-height: 1.3; }
.ifKpi em { font-size: 9.5px; opacity: .85; }
.ifDoc.isEditing .ifKpi.pending { outline: 3px dashed #f5b800; outline-offset: -5px; }
.ifPendingTag { font-style: normal; font-size: 9px; font-weight: 700; background: #f5b800; color: #111; border-radius: 4px; padding: 1px 4px; justify-self: center; }
.ifTableWrap { margin: 12px 0 14px; overflow-x: auto; }
.ifTable { width: 100%; border-collapse: collapse; font-size: 11.5px; line-height: 1.4; }
.ifTable th { background: #1a1a1a; color: #fff; font-weight: 700; text-align: left; padding: 7px 8px; border: 1px solid #1a1a1a; }
.ifTable td { padding: 6px 8px; border: 1px solid #bdbdbd; vertical-align: top; }
.ifTable.compact { font-size: 10px; }
.ifTable.compact td { padding: 3px 6px; word-break: break-word; }
.ifTable td.r { text-align: right; white-space: nowrap; }
.ifTable tbody tr:nth-child(even) td { background: #f6f3ef; }
.ifTable .ifTotalRow td { font-weight: 700; background: #eadfd3 !important; }
.ifCaption { font-size: 11px; color: #6b6b6b; font-style: italic; margin: 14px 0 4px; }
.ifChartArea { margin: 10px 0; }
.ifChartTitle { text-align: center; font-weight: 700; font-size: 12px; margin: 0 0 6px; }
.ifSvg { display: block; margin: 0 auto; max-width: 640px; }
.ifSvgLabel { font-family: Verdana, sans-serif; font-size: 10.5px; fill: #222; }
.ifSvgValue { font-family: Verdana, sans-serif; font-size: 10.5px; fill: #333; }
.ifDonutValue { font-family: Verdana, sans-serif; font-size: 22px; font-weight: 700; fill: #111; }
.ifDonutWrap { display: flex; justify-content: center; }
.ifNote { border-left: 3px solid ${INFORME_COLORS.brown}; padding: 2px 0 2px 10px; margin: 8px 0 16px; }
.ifNote p { margin: 0; font-size: 10.5px; font-style: italic; color: #6b6b6b; line-height: 1.45; white-space: pre-wrap; }
.ifCallout { background: ${INFORME_COLORS.beige}; border: 1.5px solid #111; border-left: 6px solid ${INFORME_COLORS.brown}; padding: 12px 16px; margin: 14px 0; }
.ifCallout strong { display: block; margin-bottom: 4px; }
.ifCallout p { margin: 0; white-space: pre-wrap; }
.ifCallout.todo { background: #fff6e0; border-left-color: #f5b800; }
.ifQuote { margin: 14px 0; padding: 12px 16px; background: ${INFORME_COLORS.beige}; border-left: 4px solid ${INFORME_COLORS.pink}; }
.ifQuote p { margin: 0 0 6px; font-style: italic; color: #333; }
.ifQuote footer { font-size: 11px; color: #555; }
.ifQuote footer span { color: #888; }

.ifBlock { position: relative; }
.ifDoc.isEditing .ifBlock:hover { outline: 1px dashed #c9c4bb; outline-offset: 4px; }
.ifBlock.isHidden { opacity: .28; }
.ifBlock.isHidden::after { content: "Amagat a l'informe"; position: absolute; left: 0; top: -2px; font-family: Montserrat, Arial, sans-serif; font-size: 10px; font-weight: 800; background: #111; color: #fff; border-radius: 4px; padding: 1px 6px; }
.ifBlockTools { position: absolute; right: -6px; top: -14px; display: none; gap: 4px; z-index: 5; font-family: Montserrat, Arial, sans-serif; }
.ifBlock:hover > .ifBlockTools { display: flex; }
.ifBlockTools button { border: 1px solid #111; background: #fff; border-radius: 6px; font-size: 10.5px; font-weight: 800; padding: 2px 7px; cursor: pointer; }
.ifBlockTools button:hover { background: #111; color: #fff; }
.ifEditable { border: 0; background: transparent; color: inherit; font: inherit; padding: 0 2px; cursor: text; border-bottom: 1px dashed rgba(255,255,255,.7); }
.ifEditable.edited { background: #f5b800; color: #111; border-radius: 3px; }
.ifInlineInput { width: 100%; max-width: 160px; font: inherit; font-size: 16px; text-align: center; border: 2px solid #111; border-radius: 4px; padding: 2px; color: #111; }
.ifEditableText { outline: none; border-radius: 4px; }
.ifEditableText:hover, .ifEditableText:focus { background: #fffbea; box-shadow: 0 0 0 1px #f0d78a; }
.ifEditableText.edited { box-shadow: inset 3px 0 0 #f5b800; padding-left: 6px; }
.ifCellEdit { display: block; min-height: 1.2em; outline: none; }
.ifCellEdit:focus { background: #fffbea; }
.isEdited .ifTable { box-shadow: 0 0 0 2px #f5b800; }
.ifRowTools { width: 28px; text-align: center; background: transparent !important; border: 0 !important; }
.ifRowTools button { border: 0; background: #eee; border-radius: 50%; width: 20px; height: 20px; cursor: pointer; }
.ifAddRow { margin-top: 6px; border: 1px dashed #999; background: #fff; border-radius: 8px; padding: 4px 10px; font-size: 11px; font-weight: 700; cursor: pointer; font-family: Montserrat, Arial, sans-serif; }

@media (max-width: 1100px) {
  .ifRoot { grid-template-columns: 1fr; }
  .ifIndex { position: static; max-height: none; }
  .ifDoc { padding: 30px 22px; }
}
`;

const PRINT_CSS = `
@page { size: A4; margin: 20mm 18mm 18mm;
  @top-right { content: "Barcelona 2026 · Informe final · Document intern"; font-family: Verdana, sans-serif; font-size: 8pt; color: #8a8a8a; }
  @bottom-center { content: counter(page); font-family: Verdana, sans-serif; font-size: 8pt; color: #8a8a8a; }
}
@page :first { @top-right { content: none; } @bottom-center { content: none; } }
body.ifPrint { margin: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body.ifPrint .ifDoc { box-shadow: none; padding: 0; max-width: none; font-size: 10.5pt; }
body.ifPrint .ifRunningHeader { display: none; }
body.ifPrint .ifCover { min-height: 245mm; border: 0; margin: 0; padding: 0; break-after: page; }
body.ifPrint .ifTocPage { border: 0; break-after: page; }
body.ifPrint .ifChapter { border: 0; margin: 0; padding: 0; break-before: page; }
body.ifPrint .ifH2, body.ifPrint .ifH3 { break-after: avoid; }
body.ifPrint .ifKpis, body.ifPrint .ifChartArea, body.ifPrint .ifCallout, body.ifPrint .ifQuote { break-inside: avoid; }
body.ifPrint .ifTable tr { break-inside: avoid; }
`;
