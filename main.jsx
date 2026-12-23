import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  ComposedChart,
  Bar,
  Line,
  Legend,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
} from "recharts";
import { toJpeg, toPng } from "html-to-image";
import jsPDF from "jspdf";
import { createRoot } from "react-dom/client";
import { InformeFinal } from "./informe-final.jsx";
import { buildInformeChapters } from "./informe-final-capitols.js";

const DATA_URL = "/api/data";

const INSCRIPCIONS_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vTbsKEA9-L8F1dlF2WPYWZ89k316qr1jlwELa9RAhvvXLyBobVeUuUmm6mEuw_PmbMN3VJGdJZxpqXh/pub?gid=0&single=true&output=csv";

const ESPAIS_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWPBpxuBECSh1kLS1Vm-gdmOQhWw6_aBUUsjrX3wMZlaL17IsIkhFrSa8ovmbMR-uFL07SeX5ClGOM/pub?gid=1125496422&single=true&output=csv";

const PARTICIPACIO_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWPBpxuBECSh1kLS1Vm-gdmOQhWw6_aBUUsjrX3wMZlaL17IsIkhFrSa8ovmbMR-uFL07SeX5ClGOM/pub?gid=953396512&single=true&output=csv";

const PARTICIPACIO_API_URL = "/api/participacio";

const NOU_FULL_PUB_BASE =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWPBpxuBECSh1kLS1Vm-gdmOQhWw6_aBUUsjrX3wMZlaL17IsIkhFrSa8ovmbMR-uFL07SeX5ClGOM/pub";
const PARTICIPACIO_RESUM_CSV_URL = `${NOU_FULL_PUB_BASE}?gid=1556947269&single=true&output=csv`;
const PARTICIPACIO_PROPOSTA_CSV_URL = `${NOU_FULL_PUB_BASE}?gid=19840348&single=true&output=csv`;

const CLIPPING_SUPABASE_URL = import.meta.env.VITE_CLIPPING_SUPABASE_URL || "";
const CLIPPING_SUPABASE_KEY = import.meta.env.VITE_CLIPPING_SUPABASE_KEY || "";
const CLIPPING_APP_URL = import.meta.env.VITE_CLIPPING_APP_URL || "";

const CHART_COLORS = [
  "#5AA9E6",
  "#7FC8F8",
  "#FFE45E",
  "#FF6392",
  "#B9FBC0",
  "#F9C6D1",
  "#CDB4DB",
  "#A2D2FF",
  "#FDFFB6",
  "#BDE0FE",
];

function downloadDataUrl(dataUrl, fileName) {
  const link = document.createElement("a");
  link.download = fileName;
  link.href = dataUrl;
  link.click();
}


function normalizeLooseText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}


function getManagerKey(value) {
  return normalizeLooseText(value)
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function getManagerLabel(value) {
  const key = getManagerKey(value);
  if (!key) return "Sense encarregada";

  const known = {
    LAIDA: "LAIDA",
    MARC: "MARC",
    ROGER: "ROGER",
    HOTARU: "HOTARU",
    CRISTIAN: "CRISTIAN",
    NEDA: "NEDA",
  };

  return known[key] || key;
}

function getModalitatKey(value) {
  const text = normalizeLooseText(value).toUpperCase();
  if (!text) return "";
  const match = text.match(/\b([ABC])\b/) || text.match(/^([ABC])/);
  return match ? match[1] : text;
}

function formatCompactDate(dateString) {
  if (!dateString || dateString === "—") return "—";
  const date = new Date(`${dateString}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;

  return date.toLocaleDateString("ca-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function toChartEntries(data, limit = 10) {
  return Object.entries(data)
    .filter(([name]) => name && name !== "Sense dades")
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, value], index) => ({
      name,
      value,
      color: CHART_COLORS[index % CHART_COLORS.length],
    }));
}

function loadJsonp(url) {
  return new Promise((resolve, reject) => {
    const callbackName = `callback_${Date.now()}_${Math.round(Math.random() * 100000)}`;
    const script = document.createElement("script");
    const separator = url.includes("?") ? "&" : "?";
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Temps d'espera esgotat carregant l'API"));
    }, 25000);

    function cleanup() {
      clearTimeout(timeout);
      delete window[callbackName];
      script.remove();
    }

    window[callbackName] = (data) => {
      cleanup();
      resolve(data);
    };

    script.onerror = () => {
      cleanup();
      reject(new Error("No s'ha pogut carregar l'API"));
    };

    script.src = `${url}${separator}callback=${callbackName}`;
    document.body.appendChild(script);
  });
}

function detectCsvDelimiter(text) {
  const candidates = [",", ";", "\t"];
  const counts = candidates.reduce((acc, delimiter) => ({ ...acc, [delimiter]: 0 }), {});
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && insideQuotes && next === '"') {
      i++;
      continue;
    }

    if (char === '"') {
      insideQuotes = !insideQuotes;
      continue;
    }

    if (!insideQuotes && (char === "\n" || char === "\r")) break;

    if (!insideQuotes && candidates.includes(char)) {
      counts[char] += 1;
    }
  }

  return candidates.sort((a, b) => counts[b] - counts[a])[0] || ",";
}

function parseCsv(text) {
  const rows = parseCsvMatrix(text);

  if (!rows.length) return [];

  const headers = rows[0].map(normalizeCsvHeader);

  return rows.slice(1).map((values, rowIndex) => {
    const obj = { _row: rowIndex + 2 };

    headers.forEach((header, index) => {
      obj[header] = values[index] || "";
    });

    return obj;
  });
}

function parseCsvMatrix(text) {
  const delimiter = detectCsvDelimiter(text);
  const rows = [];
  let row = [];
  let cell = "";
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"' && insideQuotes && next === '"') {
      cell += '"';
      i++;
    } else if (char === '"') {
      insideQuotes = !insideQuotes;
    } else if (char === delimiter && !insideQuotes) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !insideQuotes) {
      if (cell || row.length) {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      }
      if (char === "\r" && next === "\n") i++;
    } else {
      cell += char;
    }
  }

  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

function normalizeCsvHeader(header) {
  return String(header)
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function rowsToObjects(headers, rows, startRow = 2) {
  return rows.map((row, rowIndex) => {
    const obj = {
      _row: startRow + rowIndex,
    };

    headers.forEach((header, index) => {
      obj[header] = row[index] ?? "";
    });

    return obj;
  });
}

async function loadPassisFromIndex() {
  const response = await fetch(DATA_URL, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`Error carregant dades: ${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data.rows)) {
    throw new Error("La resposta de /api/data no conté rows.");
  }

  return data.rows;
}


async function loadInscripcionsFromCsv() {
  const response = await fetch(INSCRIPCIONS_CSV_URL, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`Error carregant inscripcions: ${response.status}`);
  }

  const csvText = await response.text();
  return parseCsv(csvText);
}


const INSCRIPCIONS_ANON_URL = "/data/inscripcions/inscripcions-anon.json";

const INSCRIPCIO_ESTATS = {
  confirmada: "Confirmada",
  promocionada: "Promocionada",
  cancellada: "Cancel·lada",
  espera: "Llista d'espera",
  altres: "Altres",
};

function isInscripcioConfirmada(row) {
  return row.estat === "confirmada" || row.estat === "promocionada";
}

async function loadInscripcionsAnon() {
  const response = await fetch(INSCRIPCIONS_ANON_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`Error carregant inscripcions: ${response.status}`);
  const payload = await response.json();
  const columns = payload.columnes || [];
  const col = (name) => columns.indexOf(name);
  const index = {
    activitat: col("activitat"),
    dataSessio: col("dataSessio"),
    estat: col("estat"),
    entrades: col("entradesConfirmades"),
    entradesDemanades: col("entradesDemanades"),
    genere: col("genere"),
    arquitecte: col("arquitecte"),
    canal: col("canal"),
    idioma: col("idioma"),
    zona: col("zona"),
    persona: col("persona"),
    dataAlta: col("dataAlta"),
  };
  const activitats = payload.activitats || [];
  const zones = payload.zones || {};

  const rows = (payload.files || []).map((values, position) => {
    const activitat = activitats[values[index.activitat]] || {};
    const zonaKey = values[index.zona] || "sense";
    const zona = zones[zonaKey] || { ambit: "Sense codi postal", nom: "Sense codi postal" };
    const estat = values[index.estat] || "altres";
    const idioma = values[index.idioma] || "";

    return {
      _row: position + 1,
      id: String(activitat.idIntern || "").split("_")[0],
      idIntern: activitat.idIntern || "",
      idWeb: activitat.idWeb || "",
      titolWeb: activitat.titol || "",
      categoria: activitat.categoria || "Sense lligar",
      districteActivitat: activitat.districte || "",
      dataSessio: values[index.dataSessio] || "",
      mesSessio: (values[index.dataSessio] || "").slice(0, 7),
      estat,
      estatLabel: INSCRIPCIO_ESTATS[estat] || estat,
      entrades: Number(values[index.entrades]) || 0,
      entradesDemanades: Number(values[index.entradesDemanades]) || 0,
      genereText: values[index.genere] || "Sense resposta",
      genere: normalizeGender(values[index.genere]),
      esArquitecte: values[index.arquitecte] || "Sense resposta",
      comEnsConeix: values[index.canal] || "Sense resposta",
      idioma: { ca: "Català", es: "Castellà", en: "Anglès" }[idioma] || idioma || "Sense dada",
      zona: zonaKey,
      zonaNom: zona.nom,
      ambit: zona.ambit,
      lat: zona.lat,
      lon: zona.lon,
      persona: Number(values[index.persona]) || 0,
      dataAlta: values[index.dataAlta] || "",
      // Compatibilitat amb la resta de pantalles
      procedenciaDistricte: zona.ambit === "Barcelona" ? zona.nom : zona.ambit === "Resta de Catalunya" ? `Fora de Barcelona · ${zona.nom}` : zona.nom,
      barri: zona.nom,
      ciutat: zona.ambit === "Barcelona" ? "Barcelona" : zona.nom,
      codiPostal: "",
      nom: "",
      cognom: "",
    };
  });

  return { rows, meta: { exportat: payload.exportat, generat: payload.generat, resum: payload.resum || {}, zones } };
}

async function loadEspaisFromCsv() {
  const response = await fetch(ESPAIS_CSV_URL, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`Error carregant espais: ${response.status}`);
  }

  const csvText = await response.text();
  return parseCsv(csvText);
}


async function loadParticipacioFromCsv() {
  const sources = [PARTICIPACIO_API_URL, PARTICIPACIO_CSV_URL];
  let lastError = null;

  for (const source of sources) {
    try {
      const response = await fetch(source, { cache: "no-store" });

      if (!response.ok) {
        throw new Error(`Error carregant participació des de ${source}: ${response.status}`);
      }

      const csvText = await response.text();

      if (!csvText || !csvText.trim()) {
        throw new Error(`Participació buida des de ${source}`);
      }

      const rows = parseCsv(csvText);

      if (!rows.length) {
        throw new Error(`Participació sense files interpretables des de ${source}`);
      }

      return rows;
    } catch (error) {
      lastError = error;
      console.warn("Font de participació fallida", source, error);
    }
  }

  throw lastError || new Error("No s'ha pogut carregar participació");
}

function parseSheetNumber(value) {
  const text = String(value ?? "").trim().replace(/\s/g, "");
  if (!text) return 0;
  const clean = text.replace(/\./g, "").replace(",", ".").replace(/[^\d.-]/g, "");
  const number = Number(clean);
  return Number.isFinite(number) ? number : 0;
}

function parseParticipacioResum(matrix) {
  const result = {
    total: 0,
    propostesAmbDades: 0,
    propostesSenseDades: 0,
    propostesTotal: 0,
    propostesPendents: 0,
    origen: [],
    formats: [],
    inscritsTitle: "",
    inscrits: {},
    revisar: [],
    nota: "",
  };

  const cell = (row, index) => String((row && row[index]) ?? "").trim();
  let section = "";
  let tableName = "";

  matrix.forEach((row) => {
    const a = cell(row, 0);
    const b = cell(row, 1);
    const c = cell(row, 2);
    const upper = a.toUpperCase();

    if (!a && !b) {
      tableName = "";
      return;
    }

    if (upper.startsWith("XIFRES GENERALS")) { section = "general"; return; }
    if (upper.startsWith("SEGONS L'ORIGEN")) { section = "origen"; return; }
    if (upper.startsWith("PER FORMAT")) { section = "format"; return; }
    if (upper.startsWith("INSCRITS A LA WEB")) { section = "inscrits"; result.inscritsTitle = a; return; }
    if (upper.startsWith("A REVISAR")) { section = "revisar"; return; }
    if (upper.startsWith("SENSE LES INSCRIPCIONS")) { result.nota = a; return; }

    if (section === "general") {
      if (upper.startsWith("PARTICIPACIÓ TOTAL")) result.total = parseSheetNumber(b);
      else if (upper.startsWith("PROPOSTES AMB DADES")) {
        result.propostesAmbDades = parseSheetNumber(b);
        const match = c.match(/de\s+([\d.]+)\s+propostes/i);
        if (match) result.propostesTotal = parseSheetNumber(match[1]);
      } else if (upper.startsWith("PROPOSTES SENSE DADES")) result.propostesSenseDades = parseSheetNumber(b);
      else if (upper.startsWith("PROPOSTES PENDENTS")) result.propostesPendents = parseSheetNumber(b);
      return;
    }

    if (section === "origen") {
      if (upper === "TOTAL") return;
      result.origen.push({ name: a, value: parseSheetNumber(b), note: c });
      return;
    }

    if (section === "format") {
      if (upper.startsWith("SUMA DELS FORMATS")) return;
      result.formats.push({ name: a, value: parseSheetNumber(b), note: c });
      return;
    }

    if (section === "inscrits") {
      if (!tableName) {
        tableName = a;
        result.inscrits[tableName] = { columns: row.slice(1).map((value) => String(value || "").trim()).filter(Boolean), rows: [] };
        return;
      }
      if (upper === "TOTAL") {
        result.inscrits[tableName].total = row.slice(1).map(parseSheetNumber);
        return;
      }
      result.inscrits[tableName].rows.push({ name: a, values: row.slice(1).map(parseSheetNumber) });
      return;
    }

    if (section === "revisar") {
      if (upper === "ID") return;
      result.revisar.push({ id: a, inscripcions: parseSheetNumber(b), formulari: parseSheetNumber(c), titol: cell(row, 3) });
    }
  });

  if (!result.propostesTotal) result.propostesTotal = result.propostesAmbDades + result.propostesSenseDades;
  if (!result.total && result.origen.length) {
    result.total = result.origen.reduce((sum, item) => sum + item.value, 0);
    result.totalEstimat = true;
  }

  return result;
}

function normalizeParticipacioProposta(row) {
  return {
    id: String(row.id || "").trim(),
    titol: String(row.titol || "").trim(),
    encarregada: String(row.encarregada || "").trim(),
    passisAmbDades: parseSheetNumber(row.passis_amb_dades),
    passisSenseDades: parseSheetNumber(row.passis_sense_dades),
    inscripcionsTotal: parseSheetNumber(row.inscripcions_total),
    formulariTotal: parseSheetNumber(row.formulari_total),
    criteri: String(row.criteri_aplicat || row.criteri_automatic || "").trim(),
    xifra: parseSheetNumber(row.xifra_que_compta),
  };
}

const SHEET_LOADING_PATTERN = /cargando|loading|carregant/i;

async function fetchPublishedCsv(url, label, attempts = 4) {
  let lastText = "";

  for (let attempt = 0; attempt < attempts; attempt++) {
    const separator = url.includes("?") ? "&" : "?";
    let response;
    try {
      response = await fetch(`${url}${separator}_=${Date.now()}`, { cache: "no-store" });
    } catch (error) {
      if (attempt === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
      continue;
    }
    if (!response.ok) {
      if (response.status >= 500 && attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        continue;
      }
      throw new Error(`Error carregant ${label}: ${response.status}`);
    }
    lastText = await response.text();
    if (!SHEET_LOADING_PATTERN.test(lastText)) return lastText;
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }

  return lastText;
}

async function loadParticipacioOficial() {
  let resumText = "";
  let propostaText = "";
  const errors = [];

  // 1) Servidor de Vercel (amb reintents i memòria cau)
  try {
    const response = await fetch("/api/participacio-oficial", { cache: "no-store" });
    if (response.ok || response.status === 502) {
      const payload = await response.json();
      resumText = payload.resum || "";
      propostaText = payload.proposta || "";
      if (payload.errors?.resum) errors.push(`PARTICIPACIÓ: ${payload.errors.resum}`);
      if (payload.errors?.proposta) errors.push(`PARTICIPACIÓ PER PROPOSTA: ${payload.errors.proposta}`);
    }
  } catch (error) {
    console.warn("Servidor de participació oficial no disponible", error);
  }

  // 2) Lectura directa del full per al que hagi faltat
  const [resumDirect, propostaDirect] = await Promise.allSettled([
    resumText ? Promise.resolve(resumText) : fetchPublishedCsv(PARTICIPACIO_RESUM_CSV_URL, "PARTICIPACIÓ"),
    propostaText ? Promise.resolve(propostaText) : fetchPublishedCsv(PARTICIPACIO_PROPOSTA_CSV_URL, "PARTICIPACIÓ PER PROPOSTA"),
  ]);

  if (resumDirect.status === "fulfilled") resumText = resumDirect.value;
  if (propostaDirect.status === "fulfilled") propostaText = propostaDirect.value;

  if (!resumText && !propostaText) {
    throw new Error(errors.join(" · ") || "El full de Capitalitat no respon");
  }

  const resum = resumText ? parseParticipacioResum(parseCsvMatrix(resumText)) : null;
  const propostes = propostaText
    ? parseCsv(propostaText).map(normalizeParticipacioProposta).filter((row) => row.id || row.titol)
    : [];

  return {
    resum,
    propostes,
    warning: !resumText
      ? "No s'ha pogut llegir la pestanya PARTICIPACIÓ (xifres generals)."
      : !propostaText
        ? "No s'ha pogut llegir la pestanya PARTICIPACIÓ PER PROPOSTA (rànquing i formularis)."
        : "",
  };
}

function normalizeBool(value) {
  const text = String(value ?? "").toLowerCase().trim();
  return value === true || ["true", "sí", "si", "yes", "1"].includes(text);
}

function normalizeDate(value) {
  if (!value) return "";
  const text = String(value).trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

  const ddmmyyyy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyyyy) {
    const [, d, m, y] = ddmmyyyy;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }

  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function normalizeTime(value) {
  if (!value) return "";
  const text = String(value);
  if (/^\d{1,2}:\d{2}/.test(text)) return text.slice(0, 5);
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  return date.toTimeString().slice(0, 5);
}


function getDriveFileId(url) {
  const text = String(url || "").trim();

  if (!text.includes("drive.google.com")) return "";

  const fileMatch = text.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  if (fileMatch) return fileMatch[1];

  const idMatch = text.match(/[?&]id=([^&#]+)/);
  if (idMatch) return idMatch[1];

  const ucMatch = text.match(/drive\.google\.com\/uc\?[^#]*id=([^&#]+)/);
  if (ucMatch) return ucMatch[1];

  return "";
}

function uniqueValues(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function getImageUrls(url) {
  const text = String(url || "").trim();

  if (!text) return [];

  const driveId = getDriveFileId(text);

  if (driveId) {
    return uniqueValues([
      `https://drive.google.com/thumbnail?id=${driveId}&sz=w1600`,
      `https://drive.google.com/uc?export=view&id=${driveId}`,
      `https://drive.google.com/uc?id=${driveId}`,
      text,
    ]);
  }

  return [text];
}

function normalizeImageUrl(url) {
  return getImageUrls(url)[0] || "";
}

function getDrivePreviewUrl(url) {
  const driveId = getDriveFileId(url);
  return driveId ? `https://drive.google.com/file/d/${driveId}/preview` : "";
}

function getSafeFileName(value) {
  return String(value || "activitat")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 70) || "activitat";
}


function parseEntrades(value) {
  const text = String(value ?? "").trim();

  if (!text) return 1;

  const number = Number(text.replace(",", "."));
  return Number.isFinite(number) && number > 0 ? number : 1;
}

function normalizeGender(value) {
  const text = String(value ?? "").trim().toLowerCase();

  if (["f", "femeni", "femení", "female", "dona", "woman"].includes(text)) {
    return "♀ Femení";
  }

  if (["m", "masculi", "masculí", "male", "home", "man"].includes(text)) {
    return "♂ Masculí";
  }

  return "○ Sense resposta / altres";
}


function normalizeDistrictForCompare(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^\d+\s*/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sameDistrictData(rows) {
  let mateix = 0;
  let diferent = 0;
  let senseDades = 0;

  rows.forEach((row) => {
    const origen = normalizeDistrictForCompare(row.procedenciaDistricte);
    const activitat = normalizeDistrictForCompare(row.districteActivitat);

    if (!origen || !activitat) {
      senseDades += 1;
      return;
    }

    if (origen === activitat || origen.includes(activitat) || activitat.includes(origen)) {
      mateix += 1;
    } else {
      diferent += 1;
    }
  });

  return {
    "Mateix districte": mateix,
    "Districte diferent": diferent,
    "Sense dades": senseDades,
  };
}

function translateMeetUs(value) {
  const text = String(value ?? "").trim();
  const key = text.toLowerCase();

  const dictionary = {
    "official website": "Web oficial",
    "website": "Web oficial",
    "web": "Web oficial",
    "newsletter / email": "Butlletí / correu",
    "newsletter": "Butlletí / correu",
    "email": "Butlletí / correu",
    "social media": "Xarxes socials",
    "social networks": "Xarxes socials",
    "instagram": "Xarxes socials",
    "facebook": "Xarxes socials",
    "x / twitter": "Xarxes socials",
    "friends / acquaintances": "Amics o coneguts",
    "friends": "Amics o coneguts",
    "word of mouth": "Amics o coneguts",
    "posters or brochures": "Cartells o fullets",
    "posters": "Cartells o fullets",
    "brochures": "Cartells o fullets",
    "press / media": "Premsa o mitjans",
    "press": "Premsa o mitjans",
    "media": "Premsa o mitjans",
    "others": "Altres",
    "other": "Altres",
    "altre": "Altres",
    "altres": "Altres",
  };

  return dictionary[key] || text || "Sense resposta";
}

function normalizeRow(row) {
  return {
    _row: row._row || row._rowNumber || "",
    _sheetName: row._sheetName || "API PASSIS",
    cancelada: normalizeBool(row.cancelada),
    id: String(row.id || ""),
    idIntern: String(row.idIntern || ""),
    idWeb: String(row.idWeb || ""),
    encarregada: String(row.encarregada || "").toUpperCase(),
    titol: String(row.titol || row.titolWeb || ""),
    titolWeb: String(row.titolWeb || row.titol || ""),
    categoria: String(row.categoria || ""),
    agrupador: String(row.agrupador || ""),
    modalitat: String(row.modalitat || ""),
    dataInici: normalizeDate(row.dataInici),
    horaInici: normalizeTime(row.horaInici),
    dataFinal: normalizeDate(row.dataFinal),
    horaFinal: normalizeTime(row.horaFinal),
    espai: String(row.espai || ""),
    districte: String(row.districte || ""),
    imatge: String(row.imatge || ""),
    importAmbIva: String(row.importAmbIva || ""),
    importar: normalizeBool(row.importar),
    autores: String(row.autores || ""),
    contacteAutores: String(row.contacteAutores || ""),
    presencialitat: String(row.presencialitat || ""),
    franjaHoraria: String(row.franjaHoraria || ""),
    dataEscritaCat: String(row.dataEscritaCat || ""),
    municipi: String(row.municipi || ""),
    entrada: String(row.entrada || ""),
    infoInscripcio: String(row.infoInscripcio || ""),
    enllacInscripcions: String(row.enllacInscripcions || ""),
    aforament: String(row.aforament || ""),
    entradetaCat: String(row.entradetaCat || ""),
    voluntaris: normalizeBool(row.voluntaris),
    idiomaCatala: normalizeBool(row.idiomaCatala),
    idiomaCastella: normalizeBool(row.idiomaCastella),
    idiomaAngles: normalizeBool(row.idiomaAngles),
    idiomaFrances: normalizeBool(row.idiomaFrances),
    accessRadioGuia: normalizeBool(row.accessRadioGuia),
    accessSubtitulacio: normalizeBool(row.accessSubtitulacio),
    accessLlenguaSignes: normalizeBool(row.accessLlenguaSignes),
    accessBraille: normalizeBool(row.accessBraille),
    accessLecturaFacil: normalizeBool(row.accessLecturaFacil),
    accessMobilitatReduida: normalizeBool(row.accessMobilitatReduida),
    accessDetalls: String(row.accessDetalls || ""),
  };
}


function normalizeInscripcio(row) {
  return {
    _row: row._row || "",
    id: String(row.id || ""),
    idIntern: String(row.id_intern || ""),
    idWeb: String(row.id_web || ""),
    titolWeb: String(row.titol_activitat_web || ""),
    categoria: String(row.categoria || ""),
    districteActivitat: String(row.districte || ""),
    nom: String(row.nom || ""),
    cognom: String(row.cognom || ""),
    entrades: parseEntrades(row.entrades),
    codiPostal: String(row.codi_postal || ""),
    procedenciaDistricte: String(row.barri || ""),
    barri: String(row.barri || ""),
    ciutat: String(row.ciutat || ""),
    genere: normalizeGender(row.genere || row.g_nere),
    esArquitecte: String(row.for_statistical_purposes_we_would_like_to_know_whether_you_are_an_architect || ""),
    comEnsConeix: translateMeetUs(row.how_did_you_meet_us),
  };
}

function normalizeSpace(row) {
  const lat = String(row.latitud || "").replace(",", ".").trim();
  const lon = String(row.longitud || "").replace(",", ".").trim();

  return {
    id: String(row.z || row.id || row._row || ""),
    title: String(row.title_ca || row.title || row.name || ""),
    title_ca: String(row.title_ca || row.title || row.name || ""),
    title_es: String(row.title_es || ""),
    title_en: String(row.title_en || ""),
    body_ca: String(row.body_ca || row.body || ""),
    body_es: String(row.body_es || ""),
    body_en: String(row.body_en || ""),
    adreca: String(row.adreca || ""),
    barri_m: String(row.barri_m || ""),
    districte_m: String(row.districte_m || ""),
    coordenades_m: String(row.coordenades_m || ""),
    adrecaSearch: String(row.adreca_search || ""),
    latitud: lat,
    longitud: lon,
    barri: String(row.barri || row.barri_m || ""),
    districte: String(row.districte || row.districte_m || ""),
    imatge: String(row.imatge || ""),
    autoria: String(row.autoria_imatge || row.autoria || ""),
    imatgeGaleria: String(row.imatge_galeria || ""),
    autoriaGaleria: String(row.autoria_imatge_galeria || ""),
    importar: normalizeBool(row.importar),
  };
}

function normalizeSpaceKey(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function findMatchingSpace(name, apiSpaces = []) {
  const key = normalizeSpaceKey(name);

  if (!key) return null;

  const exact = apiSpaces.find((space) => normalizeSpaceKey(space.title_ca || space.title) === key);
  if (exact) return exact;

  return apiSpaces.find((space) => {
    const spaceKey = normalizeSpaceKey(space.title_ca || space.title);
    return spaceKey && (spaceKey.includes(key) || key.includes(spaceKey));
  }) || null;
}

function buildDerivedSpaces(rows, apiSpaces = []) {
  const byName = groupBy(rows.filter((row) => row.espai), (row) => row.espai);
  const used = new Set();

  const activitySpaces = Object.entries(byName).map(([name, items]) => {
    const api = findMatchingSpace(name, apiSpaces) || {};
    const apiKey = api.title_ca || api.title || "";
    if (apiKey) used.add(normalizeSpaceKey(apiKey));

    return {
      id: api.id || name,
      title: api.title_ca || api.title || name,
      title_ca: api.title_ca || api.title || name,
      title_es: api.title_es || "",
      title_en: api.title_en || "",
      body_ca: api.body_ca || "",
      body_es: api.body_es || "",
      body_en: api.body_en || "",
      adreca: api.adreca || "",
      barri: api.barri || mostCommon(items.map((i) => i.districte)),
      districte: api.districte || mostCommon(items.map((i) => i.districte)),
      coordenades: api.coordenades_m || "",
      latitud: api.latitud || "",
      longitud: api.longitud || "",
      imatge: api.imatge || "",
      imatgeGaleria: api.imatgeGaleria || "",
      autoria: api.autoria || "",
      autoriaGaleria: api.autoriaGaleria || "",
      importar: api.importar || false,
      items,
      count: items.length,
      matched: Boolean(api.title_ca || api.title),
      sourceName: name,
    };
  });

  const onlyApiSpaces = apiSpaces
    .filter((space) => !used.has(normalizeSpaceKey(space.title_ca || space.title)))
    .map((space) => ({
      ...space,
      title: space.title_ca || space.title || "Sense títol",
      items: [],
      count: 0,
      matched: true,
      sourceName: space.title_ca || space.title || "",
    }));

  return [...activitySpaces, ...onlyApiSpaces].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title, "ca"));
}

function isValidDateString(value) {
  if (!value) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const date = new Date(`${value}T12:00:00`);
  return !Number.isNaN(date.getTime());
}

function formatDate(dateString) {
  if (!dateString) return "Sense data";
  const date = new Date(`${dateString}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString("ca-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatMonth(monthKey) {
  if (!monthKey) return "Sense mes";
  const date = new Date(`${monthKey}-01T12:00:00`);
  return date.toLocaleDateString("ca-ES", { month: "long", year: "numeric" });
}

function groupBy(rows, keyFn) {
  return rows.reduce((acc, row) => {
    const key = keyFn(row) || "Sense dades";
    if (!acc[key]) acc[key] = [];
    acc[key].push(row);
    return acc;
  }, {});
}

function countBy(rows, key) {
  return rows.reduce((acc, row) => {
    const value = row[key] || "Sense dades";
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
}

function uniqueCount(rows, key) {
  return new Set(rows.map((row) => row[key]).filter(Boolean)).size;
}

function getDateRange(rows) {
  const dates = rows.map((r) => r.dataInici).filter(Boolean).sort();
  return {
    start: dates[0] || "—",
    end: dates[dates.length - 1] || "—",
  };
}

function getWeekKey(dateString) {
  if (!dateString) return "Sense setmana";
  const date = new Date(`${dateString}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "Sense setmana";
  const monday = new Date(date);
  const day = monday.getDay() || 7;
  monday.setDate(monday.getDate() - day + 1);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return `${monday.toISOString().slice(0, 10)} → ${sunday.toISOString().slice(0, 10)}`;
}

function getMonthKey(dateString) {
  return dateString ? dateString.slice(0, 7) : "Sense mes";
}

function hasErrors(row) {
  return !row.titolWeb || !row.dataInici || !row.espai;
}

function getErrors(row) {
  if (!row) return [];
  const errors = [];
  if (!row.titolWeb) errors.push("Falta títol web");
  if (!row.dataInici) errors.push("Falta data inici");
  if (!row.espai) errors.push("Falta espai");
  if (!row.idWeb) errors.push("Falta ID WEB");
  return errors;
}

function StatCard({ label, value, hint }) {
  return (
    <div className="stat">
      <div className="statValue">{value}</div>
      <div className="statLabel">{label}</div>
      {hint && <div className="statHint">{hint}</div>}
    </div>
  );
}

function formatCount(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value.toLocaleString("ca-ES");
  if (typeof value === "string" && /^\d{4,}$/.test(value.trim())) return Number(value).toLocaleString("ca-ES");
  return value;
}

function formatAxisNumber(value) {
  const number = Number(value) || 0;
  const abs = Math.abs(number);
  if (abs >= 1000000) return `${(number / 1000000).toLocaleString("ca-ES", { maximumFractionDigits: 1 })} M`;
  if (abs >= 10000) return `${(number / 1000).toLocaleString("ca-ES", { maximumFractionDigits: 0 })}k`;
  return number.toLocaleString("ca-ES");
}

function formatCategoryTick(value) {
  const text = String(value ?? "");
  return text.length > 20 ? `${text.slice(0, 19)}…` : text;
}

function formatTooltipNumber(value, name) {
  return [Number(value || 0).toLocaleString("ca-ES"), name];
}

const CHART_LEGEND_PROPS = {
  iconType: "circle",
  iconSize: 9,
  wrapperStyle: { fontSize: 12, fontWeight: 700, paddingTop: 6 },
};

function Badge({ children, tone = "neutral" }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}


function BrandMark({ className = "" }) {
  return (
    <div className={`brand ${className}`}>
      <img
        className="brandLogo"
        src="/logo.png"
        alt="Barcelona Capital Mundial de l'Arquitectura"
      />
      <div className="brandText">
        <div>BARCELONA</div>
        <div>CAPITAL MUNDIAL</div>
        <div>DE L'ARQUITECTURA</div>
      </div>
    </div>
  );
}


function getNavInitial(label) {
  const clean = String(label || "").trim();
  const special = {
    Dashboard: "D",
    "Temps de Capitalitat": "T",
    Direcció: "Di",
    Activitats: "A",
    Propostes: "P",
    Calendari: "C",
    Espais: "E",
    "Dades inscripcions": "I",
    "Clipping / Premsa": "Cl",
    "Informe final": "IF",
    Pressupost: "€",
    Participació: "Pa",
    "Resum BOSS": "RB",
    "Programa": "Pr",
    "Assistència": "As",
    "Públic inscrit": "Pi",
    "Territori": "Te",
    "Comunicació": "Co",
    "Web + campanyes": "W",
    "Xarxes socials": "Xs",
    "Voluntariat": "Vo",
    "Qualitat dades": "Q",
    "Traçabilitat": "Tr",
  };

  return special[clean] || clean.slice(0, 2).toUpperCase();
}


function getVisibleNavItems(role) {
  const normalizedRole = String(role || "").toLowerCase();

  const allItems = [
    ["dashboard", "Dashboard"],
    ["temps", "Temps de Capitalitat"],
    ["activitats", "Activitats"],
    ["propostes", "Propostes"],
    ["calendari", "Calendari"],
    ["espais", "Espais"],
    ["inscripcions", "Inscripcions"],
    ["participacio", "Participació"],
    ["direccio", "Direcció"],
    ["pressupost", "Pressupost"],
    ["clipping", "Clipping / Premsa"],
    ["informe", "Informe final"],
  ];

  if (normalizedRole === "admin") return allItems;

  if (normalizedRole === "direccio") {
    return allItems;
  }

  if (normalizedRole === "data_informe_boss") {
    return [
      ["boss_resum", "Resum auditat"],
      ["boss_programa", "Programa"],
      ["boss_assistencia", "Participació"],
      ["boss_territori", "Territori"],
      ["boss_inscripcions", "Públic inscrit"],
      ["boss_comunicacio", "Comunicació"],
      ["boss_web", "Web + campanyes"],
      ["boss_xarxes", "Xarxes socials"],
      ["boss_voluntariat", "Voluntariat"],
      ["boss_pressupost", "Pressupost"],
      ["boss_qualitat", "Qualitat dades"],
      ["boss_tracabilitat", "Traçabilitat"],
    ];
  }

  if (normalizedRole === "clipping") {
    return allItems.filter(([id]) => ["clipping"].includes(id));
  }

  if (normalizedRole === "editor") {
    return allItems.filter(([id]) => ["activitats", "propostes", "calendari", "espais", "temps"].includes(id));
  }


  return allItems.filter(([id]) => ["activitats", "calendari", "espais", "temps"].includes(id));
}

function getDefaultViewForRole(role) {
  const items = getVisibleNavItems(role);
  return items[0]?.[0] || "activitats";
}

function canSeeView(role, view) {
  return getVisibleNavItems(role).some(([id]) => id === view);
}

const NAV_GROUPS = {
  dashboard: "Inici",
  temps: "Inici",
  activitats: "Programa",
  propostes: "Programa",
  calendari: "Programa",
  espais: "Programa",
  inscripcions: "Públic",
  participacio: "Públic",
  direccio: "Gestió",
  pressupost: "Gestió",
  clipping: "Gestió",
  informe: "Informe",
};

function getNavGroup(id) {
  if (String(id).startsWith("boss_")) return "Informe BOSS";
  return NAV_GROUPS[id] || "Altres";
}

function groupNavItems(items) {
  const groups = [];
  items.forEach(([id, label]) => {
    const name = getNavGroup(id);
    let group = groups.find((entry) => entry.name === name);
    if (!group) {
      group = { name, items: [] };
      groups.push(group);
    }
    group.items.push([id, label]);
  });
  return groups;
}

function formatRoleLabel(role) {
  const labels = {
    direccio: "Direcció",
    editor: "Editor/a",
    data_informe_boss: "Data informe BOSS",
    admin: "Admin",
    clipping: "Clipping / Premsa",
  };

  return labels[role] || role || "Usuari";
}


function getViewExportLabel(view) {
  const labels = {
    dashboard: "Dashboard",
    temps: "Temps de Capitalitat",
    direccio: "Direccio",
    pressupost: "Pressupost",
    activitats: "Activitats",
    propostes: "Propostes",
    calendari: "Calendari",
    espais: "Espais",
    inscripcions: "Dades inscripcions",
    participacio: "Participació",
    boss_resum: "Resum auditat BOSS",
    boss_programa: "Programa BOSS",
    boss_assistencia: "Participacio BOSS",
    boss_inscripcions: "Public inscrit BOSS",
    boss_territori: "Territori BOSS",
    boss_comunicacio: "Comunicacio BOSS",
    boss_web: "Web campanyes BOSS",
    boss_xarxes: "Xarxes socials BOSS",
    boss_voluntariat: "Voluntariat BOSS",
    boss_pressupost: "Pressupost BOSS",
    boss_qualitat: "Qualitat dades BOSS",
    boss_tracabilitat: "Tracabilitat BOSS",
  };

  return labels[view] || view || "vista";
}

function makeExportFileName(view) {
  const label = getViewExportLabel(view)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const date = new Date().toISOString().slice(0, 10);

  return `gestor-cma-${label}-${date}`;
}

function Shell({ children, view, setView, rows, status, userName, role, onLogout, toolbar = null }) {
  const contentRef = useRef(null);
  const exportMenuRef = useRef(null);
  const [exportingView, setExportingView] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  useEffect(() => {
    if (!exportMenuOpen) return undefined;
    function handleClick(event) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target)) setExportMenuOpen(false);
    }
    function handleKey(event) {
      if (event.key === "Escape") setExportMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [exportMenuOpen]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("cmaSidebarCollapsed") === "true";
    } catch (error) {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("cmaSidebarCollapsed", sidebarCollapsed ? "true" : "false");
    } catch (error) {
      // localStorage pot no estar disponible en algun navegador; no bloquegem la web.
    }
  }, [sidebarCollapsed]);

  async function exportCurrentView(type) {
    const node = contentRef.current;

    if (!node || exportingView) return;

    setExportMenuOpen(false);
    setExportingView(true);

    const fileBase = makeExportFileName(view);
    const exportFilter = (element) => {
      if (!element || !element.classList) return true;
      if (element.classList.contains("noExport")) return false;
      if (element.closest && element.closest(".noExport")) return false;
      return true;
    };

    const options = {
      backgroundColor: "#f7f7f5",
      pixelRatio: 2,
      cacheBust: true,
      filter: exportFilter,
      width: node.scrollWidth,
      height: node.scrollHeight,
      style: {
        overflow: "visible",
      },
    };

    try {
      if (type === "jpg") {
        const dataUrl = await toJpeg(node, {
          ...options,
          quality: 0.95,
        });

        downloadDataUrl(dataUrl, `${fileBase}.jpg`);
      }

      if (type === "png") {
        const dataUrl = await toPng(node, options);
        downloadDataUrl(dataUrl, `${fileBase}.png`);
      }

      if (type === "pdf") {
        const dataUrl = await toPng(node, options);
        const width = node.scrollWidth;
        const height = node.scrollHeight;

        const pdf = new jsPDF({
          orientation: width >= height ? "landscape" : "portrait",
          unit: "px",
          format: [width, height],
        });

        pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
        pdf.save(`${fileBase}.pdf`);
      }
    } catch (err) {
      alert(`No s'ha pogut exportar aquesta vista: ${err.message}`);
    } finally {
      setExportingView(false);
    }
  }

  const navItems = getVisibleNavItems(role);
  const navGroups = groupNavItems(navItems);
  const currentItem = navItems.find(([id]) => id === view);
  const currentLabel = currentItem ? currentItem[1] : getViewExportLabel(view);
  const currentGroup = getNavGroup(view);
  const initials = String(userName || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "?";

  return (
    <main className={`app ${sidebarCollapsed ? "sidebarCollapsed" : ""}`}>
      <aside className="sidebar" aria-label="Menú principal">
        <div className="sidebarTop">
          <BrandMark />
          <button
            type="button"
            className="sidebarToggle"
            onClick={() => setSidebarCollapsed((value) => !value)}
            aria-label={sidebarCollapsed ? "Obrir menú" : "Amagar menú"}
            title={sidebarCollapsed ? "Obrir menú" : "Amagar menú"}
          >
            {sidebarCollapsed ? "→" : "←"}
          </button>
        </div>

        <nav className="sidebarNav" aria-label="Navegació principal">
          {navGroups.map((group) => (
            <div className="navGroup" key={group.name}>
              <p className="navGroupTitle">{group.name}</p>
              {group.items.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={view === id ? "active" : ""}
                  aria-current={view === id ? "page" : undefined}
                  title={label}
                  aria-label={label}
                >
                  <span className="navIcon" aria-hidden="true">{getNavInitial(label)}</span>
                  <span className="navLabel">{label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sideFooter">
          <div className="sideStatus" title={status}>
            <span className="sideStatusDot" aria-hidden="true" />
            <span className="sideStatusText">{rows.length.toLocaleString("ca-ES")} registres</span>
          </div>
          <div className="sideUser">
            <span className="sideAvatar" aria-hidden="true">{initials}</span>
            <span className="sideUserText">
              <b>{userName}</b>
              <small>{formatRoleLabel(role)}</small>
            </span>
            <button type="button" className="sideLogout" onClick={onLogout} title="Canviar usuari" aria-label="Canviar usuari">
              ⇄
            </button>
          </div>
        </div>
      </aside>

      <section ref={contentRef} className="content contentExportArea">
        <div className="appBar noExport">
          <div className="appBarCrumb">
            <span>{currentGroup}</span>
            <span aria-hidden="true">›</span>
            <strong>{currentLabel}</strong>
          </div>
          <div className="appBarActions">
            {toolbar}
            <div className="exportMenu" ref={exportMenuRef}>
              <button
                type="button"
                className="exportMenuButton"
                disabled={exportingView}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={() => setExportMenuOpen((open) => !open)}
              >
                {exportingView ? "Exportant…" : "Exportar"}
                <span aria-hidden="true">▾</span>
              </button>
              {exportMenuOpen && (
                <div className="exportMenuList" role="menu">
                  <button type="button" role="menuitem" onClick={() => exportCurrentView("png")}>Imatge PNG</button>
                  <button type="button" role="menuitem" onClick={() => exportCurrentView("jpg")}>Imatge JPG</button>
                  <button type="button" role="menuitem" onClick={() => exportCurrentView("pdf")}>Document PDF</button>
                </div>
              )}
            </div>
          </div>
        </div>
        {children}
      </section>
    </main>
  );
}

function Top({ title, subtitle, children }) {
  return (
    <header className="top">
      <div>
        <p className="eyebrow">Gestor de programació</p>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="topActions">{children}</div>
    </header>
  );
}

function SearchFilters({ query, setQuery, filters, activeFilter, setActiveFilter, placeholder }) {
  return (
    <div className="toolbar">
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder || "Buscar..."}
      />
      <div className="chips">
        {filters.map((filter) => (
          <button
            key={filter.id}
            onClick={() => setActiveFilter(filter.id)}
            className={activeFilter === filter.id ? "selected" : ""}
          >
            {filter.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ActivityCard({ row, selected, onClick }) {
  const errors = getErrors(row);
  return (
    <button className={`activityCard ${selected ? "selected" : ""}`} onClick={onClick}>
      <div className="cardTop">
        <div>
          <div className="badges">
            <Badge>{row.idIntern}</Badge>
            <Badge>{row.encarregada || "Sense encarregada"}</Badge>
            <Badge tone={row.importar ? "success" : "neutral"}>{row.importar ? "Importar" : "No importar"}</Badge>
          </div>
          <h3>{row.titolWeb || row.titol || "Sense títol"}</h3>
          <p>{row.categoria || "Sense categoria"}</p>
        </div>
        <span className={errors.length ? "warn" : "ok"}>{errors.length ? "⚠" : "✓"}</span>
      </div>
      <div className="metaGrid">
        <span>📅 {row.dataInici || "Sense data"} {row.horaInici || ""}</span>
        <span>📍 {row.espai || "Sense espai"}</span>
        <span>🌐 {row.idWeb || "Sense ID WEB"}</span>
      </div>
    </button>
  );
}

function Detail({ row, onSearchRelated, onChangeView }) {
  const [tab, setTab] = useState("general");
  const [exporting, setExporting] = useState(false);
  const [imageFallbackIndex, setImageFallbackIndex] = useState(0);
  const [showDrivePreview, setShowDrivePreview] = useState(false);
  const detailRef = useRef(null);

  useEffect(() => {
    setImageFallbackIndex(0);
    setShowDrivePreview(false);
  }, [row?._row, row?.idIntern, row?.imatge]);

  if (!row) return <div className="panel">Selecciona una activitat.</div>;

  const errors = getErrors(row);
  const imageUrls = getImageUrls(row.imatge);
  const imageUrl = imageUrls[imageFallbackIndex] || "";
  const drivePreviewUrl = getDrivePreviewUrl(row.imatge);
  const fileBase = `activitat-${getSafeFileName(row.idIntern || row.idWeb || row.titolWeb || row.titol)}`;

  async function exportActivity(type) {
    if (!detailRef.current || exporting) return;

    setExporting(true);

    try {
      const node = detailRef.current;

      if (type === "jpg") {
        const dataUrl = await toJpeg(node, {
          quality: 0.96,
          backgroundColor: "#ffffff",
          pixelRatio: 2,
          cacheBust: true,
        });

        downloadDataUrl(dataUrl, `${fileBase}.jpg`);
      }

      if (type === "png") {
        const dataUrl = await toPng(node, {
          backgroundColor: "#ffffff",
          pixelRatio: 2,
          cacheBust: true,
        });

        downloadDataUrl(dataUrl, `${fileBase}.png`);
      }

      if (type === "pdf") {
        const dataUrl = await toPng(node, {
          backgroundColor: "#ffffff",
          pixelRatio: 2,
          cacheBust: true,
        });

        const width = node.offsetWidth;
        const height = node.offsetHeight;
        const pdf = new jsPDF({
          orientation: width >= height ? "landscape" : "portrait",
          unit: "px",
          format: [width, height],
        });

        pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
        pdf.save(`${fileBase}.pdf`);
      }
    } catch (err) {
      alert(`No s'ha pogut exportar la fitxa: ${err.message}`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div ref={detailRef} className="panel detail activityExportArea">
      <div className="detailTopBar">
        <div className="detailStatus">
          <Badge>{row.idIntern}</Badge>
          <Badge>{row.idWeb || "Sense ID WEB"}</Badge>
          <Badge>{row.encarregada || "Sense encarregada"}</Badge>
          <Badge tone={row.importar ? "success" : "neutral"}>{row.importar ? "Importar" : "No importar"}</Badge>
          {errors.length > 0 && <Badge tone="warning">{errors.length} avisos</Badge>}
        </div>

        <div className="activityExportControls">
          <span>Exportar</span>
          <button type="button" disabled={exporting} onClick={() => exportActivity("png")}>
            PNG
          </button>
          <button type="button" disabled={exporting} onClick={() => exportActivity("jpg")}>
            JPG
          </button>
          <button type="button" disabled={exporting} onClick={() => exportActivity("pdf")}>
            PDF
          </button>
        </div>
      </div>

      <div className="hero">
        {imageUrl || drivePreviewUrl ? (
          <div className="heroImageReal">
            {showDrivePreview && drivePreviewUrl ? (
              <iframe
                className="driveImagePreview"
                src={drivePreviewUrl}
                title={row.titolWeb || row.titol || "Imatge de l'activitat"}
                allow="autoplay"
              />
            ) : (
              <img
                src={imageUrl}
                alt={row.titolWeb || row.titol || "Imatge de l'activitat"}
                referrerPolicy="no-referrer"
                onError={() => {
                  if (imageFallbackIndex < imageUrls.length - 1) {
                    setImageFallbackIndex((current) => current + 1);
                  } else {
                    setShowDrivePreview(Boolean(drivePreviewUrl));
                  }
                }}
              />
            )}

            <a href={row.imatge || imageUrl} target="_blank" rel="noreferrer">
              Obrir imatge
            </a>
          </div>
        ) : (
          <span>Sense imatge principal</span>
        )}
      </div>

      <h2>{row.titolWeb || row.titol || "Sense títol"}</h2>
      <p>{row.categoria || "Sense categoria"}</p>

      <div className="quickActions">
        <button onClick={() => onSearchRelated?.(row.id)}>Veure proposta {row.id}</button>
        <button onClick={() => onSearchRelated?.(row.idWeb)}>Veure ID WEB {row.idWeb || "—"}</button>
        <button onClick={() => onSearchRelated?.(row.espai)}>Veure espai</button>
        <button onClick={() => onSearchRelated?.(row.categoria)}>Veure categoria</button>
        <button onClick={() => onChangeView?.("propostes")}>Anar a Propostes</button>
        <button onClick={() => onChangeView?.("espais")}>Anar a Espais</button>
      </div>

      <div className="tabs">
        {[
          ["general", "General"],
          ["web", "Web"],
          ["produccio", "Producció"],
          ["errors", "Errors"],
        ].map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <div className="tabBody">
          <div className="infoGrid">
            <Info label="ID proposta" value={row.id || "—"} />
            <Info label="ID intern" value={row.idIntern || "—"} />
            <Info label="ID web" value={row.idWeb || "—"} />
            <Info label="Encarregada" value={row.encarregada || "—"} />
            <Info label="Categoria" value={row.categoria || "—"} />
            <Info label="Modalitat" value={row.modalitat || "—"} />
            <Info label="Agrupador" value={row.agrupador || "—"} />
            <Info label="Fila origen" value={row._row || "—"} />
          </div>

          <div className="sectionTitle">Calendari i ubicació</div>
          <div className="infoGrid">
            <Info label="Data inici" value={`${row.dataInici || "—"} ${row.horaInici || ""}`} />
            <Info label="Data final" value={`${row.dataFinal || "—"} ${row.horaFinal || ""}`} />
            <Info label="Espai" value={row.espai || "Sense espai"} />
            <Info label="Districte" value={row.districte || "Sense districte"} />
          </div>
        </div>
      )}

      {tab === "web" && (
        <div className="tabBody">
          <div className="infoGrid">
            <Info label="Títol web" value={row.titolWeb || "—"} />
            <Info label="Títol activitat CAT" value={row.titol || "—"} />
            <Info label="ID WEB" value={row.idWeb || "—"} />
            <Info label="Importar" value={row.importar ? "Sí" : "No"} />
            <Info label="Imatge principal" value={row.imatge ? "Assignada" : "Falta imatge"} />
            <Info label="Categoria" value={row.categoria || "—"} />
          </div>

          {imageUrl && (
            <a className="externalLink" href={imageUrl} target="_blank" rel="noreferrer">
              Obrir imatge principal
            </a>
          )}
        </div>
      )}

      {tab === "produccio" && (
        <div className="tabBody">
          <div className="infoGrid">
            <Info label="Aforament" value={row.aforament || "—"} />
            <Info label="Import amb IVA" value={row.importAmbIva ? `${row.importAmbIva} €` : "—"} />
            <Info label="Entrada" value={row.entrada || "—"} />
            <Info label="Modalitat" value={row.modalitat || "—"} />
            <Info label="Espai" value={row.espai || "—"} />
            <Info label="Districte" value={row.districte || "—"} />
          </div>

          <div className="notice">
            Més endavant aquí podem afegir persones inscrites, assistents i percentatge d’ocupació.
          </div>
        </div>
      )}

      {tab === "errors" && (
        <div className="tabBody">
          {errors.length === 0 ? (
            <div className="notice success">Aquesta fitxa no té errors bàsics.</div>
          ) : (
            <div className="errorList">
              {errors.map((e) => (
                <div className="notice" key={e}>⚠ {e}</div>
              ))}
            </div>
          )}

          <div className="sectionTitle">Criteris revisats</div>
          <div className="checkList">
            <span className={row.titolWeb ? "good" : "bad"}>{row.titolWeb ? "✓" : "×"} Títol web</span>
            <span className={row.dataInici ? "good" : "bad"}>{row.dataInici ? "✓" : "×"} Data inici</span>
            <span className={row.espai ? "good" : "bad"}>{row.espai ? "✓" : "×"} Espai</span>
            <span className={row.idWeb ? "good" : "bad"}>{row.idWeb ? "✓" : "×"} ID WEB</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Info({ label, value }) {
  return (
    <div className="info">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}


function ActivitiesCatalogView({ rows, selected, setSelected, setSelectedActivityId }) {
  return (
    <div className="catalogGrid">
      {rows.map((row) => {
        const imageUrl = normalizeImageUrl(row.imatge);
        const isSelected = String(selected?._row || selected?.idIntern) === String(row._row || row.idIntern);

        return (
          <button
            key={`${row.idIntern}-${row._row}`}
            type="button"
            className={`catalogCard ${isSelected ? "selected" : ""}`}
            onClick={() => {
              setSelected(row);
              setSelectedActivityId(row._row || row.idIntern);
            }}
          >
            <div className="catalogImage">
              {imageUrl ? (
                <img src={imageUrl} alt={row.titolWeb || row.titol || "Activitat"} referrerPolicy="no-referrer" />
              ) : (
                <span>Sense imatge</span>
              )}
            </div>

            <div className="catalogBody">
              <div className="badges">
                <Badge>{row.categoria || "Sense categoria"}</Badge>
                <Badge>{row.districte || "Sense districte"}</Badge>
              </div>

              <h3>{row.titolWeb || row.titol || "Sense títol"}</h3>
              <p>{row.entradetaCat || row.espai || "Sense entradeta disponible."}</p>

              <div className="catalogMeta">
                <span>📅 {formatCompactDate(row.dataInici)} · {row.horaInici || "—"}</span>
                <span>📍 {row.espai || "Sense espai"}</span>
              </div>

              <div className="catalogFooter">
                <span>{row.idIntern || row.idWeb || "Sense ID"}</span>
                <strong>Obrir fitxa →</strong>
              </div>
            </div>
          </button>
        );
      })}

      {!rows.length && (
        <div className="emptyList">No hi ha activitats amb aquests filtres.</div>
      )}
    </div>
  );
}


function ActivitiesView({ rows, setView, selectedActivityId, setSelectedActivityId }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [displayMode, setDisplayMode] = useState("gestor");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selected, setSelected] = useState(
    rows.find((row) => String(row._row || row.idIntern) === String(selectedActivityId)) || rows[0] || null
  );

  const districtOptions = useMemo(() => {
    return Array.from(new Set(rows.map((row) => row.districte).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, "ca")
    );
  }, [rows]);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(rows.map((row) => row.categoria).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, "ca")
    );
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      const text = [
        row.id,
        row.idIntern,
        row.idWeb,
        row.titol,
        row.titolWeb,
        row.encarregada,
        row.categoria,
        row.espai,
        row.districte,
      ].join(" ").toLowerCase();

      const matchesQuery = text.includes(query.toLowerCase());
      const matchesFilter =
        filter === "all" ||
        (filter === "errors" && hasErrors(row)) ||
        (filter === "senseEspai" && !row.espai);

      const matchesDistrict = districtFilter === "all" || row.districte === districtFilter;
      const matchesCategory = categoryFilter === "all" || row.categoria === categoryFilter;

      return matchesQuery && matchesFilter && matchesDistrict && matchesCategory;
    });
  }, [rows, query, filter, districtFilter, categoryFilter]);

  useEffect(() => {
    const found = rows.find((row) => String(row._row || row.idIntern) === String(selectedActivityId));
    if (found) setSelected(found);
  }, [selectedActivityId, rows]);

  useEffect(() => {
    if (!filtered.length) {
      setSelected(null);
      return;
    }

    const selectedInFiltered = selected
      ? filtered.some((row) => String(row._row || row.idIntern) === String(selected._row || selected.idIntern))
      : false;

    if (!selectedInFiltered) {
      setSelected(filtered[0]);
      setSelectedActivityId(filtered[0]._row || filtered[0].idIntern);
    }
  }, [filtered, selected, setSelectedActivityId]);

  return (
    <>
      <Top title="Activitats" subtitle="Llistat operatiu de passis llegits directament del Google Sheets." />

      <div className="toolbar activitiesToolbar">
        <div className="activitySearchRow">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar per ID, títol, espai, categoria..."
          />
          <div className="resultsCounter">
            <strong>{formatCount(filtered.length)}</strong>
            <span>{filtered.length === 1 ? "activitat" : "activitats"}</span>
          </div>
        </div>

        <div className="activityFiltersRow">
          <div className="chips">
            {[
              { id: "all", label: "Tot" },
              { id: "errors", label: "Errors" },
              { id: "senseEspai", label: "Sense espai" },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setFilter(item.id)}
                className={filter === item.id ? "selected" : ""}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="selectFilters">
            <label>
              <span>Districte</span>
              <select value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
                <option value="all">Tots els districtes</option>
                {districtOptions.map((district) => (
                  <option key={district} value={district}>
                    {district}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Categoria</span>
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">Totes les categories</option>
                {categoryOptions.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Vista</span>
              <select value={displayMode} onChange={(e) => setDisplayMode(e.target.value)}>
                <option value="gestor">Gestor</option>
                <option value="cataleg">Catàleg</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      {displayMode === "cataleg" ? (
        <div className="catalogLayout">
          <ActivitiesCatalogView
            rows={filtered}
            selected={selected}
            setSelected={setSelected}
            setSelectedActivityId={setSelectedActivityId}
          />
          <Detail
            row={selected}
            onSearchRelated={(value) => {
              if (value) setQuery(String(value));
            }}
            onChangeView={setView}
          />
        </div>
      ) : (
        <div className="split">
          <div className="list">
            {filtered.map((row) => (
              <ActivityCard
                key={`${row.idIntern}-${row._row}`}
                row={row}
                selected={selected?._row === row._row}
                onClick={() => {
                  setSelected(row);
                  setSelectedActivityId(row._row || row.idIntern);
                }}
              />
            ))}

            {!filtered.length && (
              <div className="emptyList">
                No hi ha activitats amb aquests filtres.
              </div>
            )}
          </div>
          <Detail
            row={selected}
            onSearchRelated={(value) => {
              if (value) setQuery(String(value));
            }}
            onChangeView={setView}
          />
        </div>
      )}
    </>
  );
}

function ProposalsView({ rows }) {
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");

  const proposals = useMemo(() => {
    const groups = groupBy(rows, (row) => row.id);
    return Object.entries(groups)
      .map(([id, passis]) => {
        const range = getDateRange(passis);
        const first = passis[0] || {};
        return {
          id,
          title: first.titolWeb || first.titol || "Sense títol",
          encarregada: first.encarregada,
          categoria: mostCommon(passis.map((p) => p.categoria)),
          agrupador: first.agrupador,
          dateStart: range.start,
          dateEnd: range.end,
          passis,
          webCount: uniqueCount(passis, "idWeb"),
          spaceCount: uniqueCount(passis, "espai"),
          districtCount: uniqueCount(passis, "districte"),
          errors: passis.filter(hasErrors).length,
        };
      })
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  }, [rows]);

  const filtered = proposals.filter((p) =>
    [p.id, p.title, p.encarregada, p.categoria, p.agrupador].join(" ").toLowerCase().includes(query.toLowerCase())
  );

  const selected = proposals.find((p) => p.id === selectedId) || filtered[0] || null;
  const webGroups = selected ? groupBy(selected.passis, (row) => row.idWeb) : {};

  return (
    <>
      <Top title="Propostes" subtitle="Vista agrupada per ID de proposta, construïda a partir dels passis." />
      <SearchFilters
        query={query}
        setQuery={setQuery}
        activeFilter="all"
        setActiveFilter={() => {}}
        placeholder="Buscar proposta, encarregada, categoria..."
        filters={[{ id: "all", label: "Totes" }]}
      />

      <div className="split">
        <div className="list">
          {filtered.map((p) => (
            <button
              key={p.id}
              className={`activityCard ${selected?.id === p.id ? "selected" : ""}`}
              onClick={() => setSelectedId(p.id)}
            >
              <div className="cardTop">
                <div>
                  <div className="badges">
                    <Badge>{p.id}</Badge>
                    <Badge>{p.encarregada}</Badge>
                    <Badge>{p.categoria}</Badge>
                  </div>
                  <h3>{p.title}</h3>
                  <p>{p.agrupador || "Sense agrupador"}</p>
                </div>
                <span className={p.errors ? "warn" : "ok"}>{p.errors ? "⚠" : "✓"}</span>
              </div>
              <div className="metaGrid">
                <span>📅 {p.dateStart} → {p.dateEnd}</span>
                <span>🎫 {p.passis.length} passis</span>
                <span>🌐 {p.webCount} activitats web</span>
                <span>🏛 {p.spaceCount} espais</span>
              </div>
            </button>
          ))}
        </div>

        <div className="panel">
          {selected ? (
            <>
              <div className="badges">
                <Badge>Proposta {selected.id}</Badge>
                <Badge>{selected.encarregada}</Badge>
                <Badge>{selected.categoria}</Badge>
              </div>
              <h2>{selected.title}</h2>
              <p>{selected.agrupador}</p>

              <div className="stats four">
                <StatCard label="Passis" value={selected.passis.length} />
                <StatCard label="Activitats web" value={selected.webCount} />
                <StatCard label="Espais" value={selected.spaceCount} />
                <StatCard label="Districtes" value={selected.districtCount} />
              </div>

              <h3>Activitats agrupades per ID WEB</h3>
              <div className="webGroups">
                {Object.entries(webGroups).map(([idWeb, items]) => (
                  <div className="webGroup" key={idWeb}>
                    <div>
                      <strong>{idWeb}</strong>
                      <p>{items[0]?.titolWeb || items[0]?.titol}</p>
                    </div>
                    <Badge>{items.length} passis</Badge>
                    <div className="miniRows">
                      {items.map((item) => (
                        <span key={`${item.idIntern}-${item._row}`}>
                          {item.idIntern} · {item.dataInici} · {item.horaInici || "—"} · {item.espai || "Sense espai"}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            "Selecciona una proposta."
          )}
        </div>
      </div>
    </>
  );
}

function mostCommon(values) {
  const counts = values.filter(Boolean).reduce((acc, v) => {
    acc[v] = (acc[v] || 0) + 1;
    return acc;
  }, {});
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "Sense categoria";
}


function toLocalISODate(date) {
  const copy = new Date(date);
  copy.setHours(12, 0, 0, 0);
  return copy.toISOString().slice(0, 10);
}

function addDaysISO(dateString, days) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return toLocalISODate(date);
}

function isDateBetween(value, start, end) {
  return isValidDateString(value) && value >= start && value <= end;
}

function buildInscriptionCountByIdWeb(inscripcions = []) {
  return inscripcions.reduce((acc, row) => {
    if (!row.idWeb) return acc;
    acc[row.idWeb] = (acc[row.idWeb] || 0) + 1;
    return acc;
  }, {});
}

function getAgendaStatus(row, inscriptionCountByIdWeb = {}) {
  const critical = [];
  const review = [];

  if (!row.dataInici) critical.push("Sense data");
  if (!row.espai) critical.push("Sense espai");
  if (!row.imatge) critical.push("Sense imatge");

  if (!row.idWeb || !inscriptionCountByIdWeb[row.idWeb]) review.push("Sense inscripcions");
  if (!row.idiomaAngles) review.push("Sense anglès");

  const hasAccessibility =
    row.accessRadioGuia ||
    row.accessSubtitulacio ||
    row.accessLlenguaSignes ||
    row.accessBraille ||
    row.accessLecturaFacil ||
    row.accessMobilitatReduida ||
    Boolean(row.accessDetalls);

  if (!hasAccessibility) review.push("Sense accessibilitat");

  if (critical.length) {
    return {
      tone: "critical",
      label: "Crítica",
      icon: "🔴",
      issues: [...critical, ...review],
    };
  }

  if (review.length) {
    return {
      tone: "review",
      label: "Revisar",
      icon: "🟡",
      issues: review,
    };
  }

  return {
    tone: "ok",
    label: "Completa",
    icon: "🟢",
    issues: [],
  };
}

function AgendaView({ rows, inscripcions = [], query, onOpen }) {
  const today = toLocalISODate(new Date());
  const tomorrow = addDaysISO(today, 1);
  const weekEnd = addDaysISO(today, 7);
  const monthEnd = addDaysISO(today, 30);
  const inscriptionCountByIdWeb = useMemo(() => buildInscriptionCountByIdWeb(inscripcions), [inscripcions]);

  const agendaRows = useMemo(() => {
    return rows
      .filter((row) => isValidDateString(row.dataInici))
      .filter((row) =>
        [row.idIntern, row.idWeb, row.titolWeb, row.titol, row.espai, row.categoria, row.districte, row.encarregada]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())
      )
      .sort((a, b) =>
        `${a.dataInici || "9999-99-99"} ${a.horaInici || "99:99"}`.localeCompare(
          `${b.dataInici || "9999-99-99"} ${b.horaInici || "99:99"}`
        )
      );
  }, [rows, query]);

  const todayRows = agendaRows.filter((row) => row.dataInici === today);
  const tomorrowRows = agendaRows.filter((row) => row.dataInici === tomorrow);
  const weekRows = agendaRows.filter((row) => isDateBetween(row.dataInici, today, weekEnd));
  const monthRows = agendaRows.filter((row) => isDateBetween(row.dataInici, today, monthEnd));

  const next7Critical = weekRows.filter((row) => getAgendaStatus(row, inscriptionCountByIdWeb).tone === "critical");
  const next7Review = weekRows.filter((row) => getAgendaStatus(row, inscriptionCountByIdWeb).tone === "review");

  const imageAlerts = weekRows.filter((row) => !row.imatge).length;
  const spaceAlerts = weekRows.filter((row) => !row.espai).length;
  const englishAlerts = weekRows.filter((row) => !row.idiomaAngles).length;
  const inscriptionAlerts = weekRows.filter((row) => row.idWeb && !inscriptionCountByIdWeb[row.idWeb]).length;

  return (
    <div className="agendaView">
      <div className="agendaHero">
        <div>
          <p className="eyebrow">Agenda operativa</p>
          <h2>{formatDate(today)}</h2>
          <p>Seguiment de les activitats imminents i dels avisos que cal revisar abans que passin.</p>
        </div>

        <div className="agendaHeroStats">
          <div>
            <strong>{todayRows.length}</strong>
            <span>avui</span>
          </div>
          <div>
            <strong>{weekRows.length}</strong>
            <span>7 dies</span>
          </div>
          <div>
            <strong>{next7Critical.length}</strong>
            <span>crítiques</span>
          </div>
        </div>
      </div>

      <div className="agendaAlerts">
        <div className={next7Critical.length ? "agendaAlert critical" : "agendaAlert ok"}>
          <strong>{next7Critical.length}</strong>
          <span>activitats crítiques els pròxims 7 dies</span>
        </div>
        <div className={next7Review.length ? "agendaAlert review" : "agendaAlert ok"}>
          <strong>{next7Review.length}</strong>
          <span>activitats a revisar els pròxims 7 dies</span>
        </div>
        <div className={imageAlerts ? "agendaAlert review" : "agendaAlert ok"}>
          <strong>{imageAlerts}</strong>
          <span>sense imatge</span>
        </div>
        <div className={spaceAlerts ? "agendaAlert critical" : "agendaAlert ok"}>
          <strong>{spaceAlerts}</strong>
          <span>sense espai</span>
        </div>
        <div className={englishAlerts ? "agendaAlert review" : "agendaAlert ok"}>
          <strong>{englishAlerts}</strong>
          <span>sense anglès</span>
        </div>
        <div className={inscriptionAlerts ? "agendaAlert review" : "agendaAlert ok"}>
          <strong>{inscriptionAlerts}</strong>
          <span>sense inscripcions</span>
        </div>
      </div>

      <div className="agendaGrid">
        <AgendaSection
          title="Avui"
          icon="🔴"
          items={todayRows}
          inscriptionCountByIdWeb={inscriptionCountByIdWeb}
          onOpen={onOpen}
          empty="No hi ha activitats programades avui."
        />

        <AgendaSection
          title="Demà"
          icon="🟡"
          items={tomorrowRows}
          inscriptionCountByIdWeb={inscriptionCountByIdWeb}
          onOpen={onOpen}
          empty="No hi ha activitats programades demà."
        />

        <AgendaSection
          title="Aquesta setmana"
          icon="📅"
          items={weekRows.slice(0, 18)}
          inscriptionCountByIdWeb={inscriptionCountByIdWeb}
          onOpen={onOpen}
          empty="No hi ha activitats els pròxims 7 dies."
        />

        <AgendaSection
          title="Pròxims 30 dies"
          icon="⏳"
          items={monthRows.slice(0, 24)}
          inscriptionCountByIdWeb={inscriptionCountByIdWeb}
          onOpen={onOpen}
          empty="No hi ha activitats els pròxims 30 dies."
        />
      </div>
    </div>
  );
}

function AgendaSection({ title, icon, items, inscriptionCountByIdWeb, onOpen, empty }) {
  return (
    <section className="agendaSection">
      <div className="agendaSectionHeader">
        <div>
          <span>{icon}</span>
          <h2>{title}</h2>
        </div>
        <Badge>{items.length} activitats</Badge>
      </div>

      <div className="agendaItems">
        {items.map((row) => (
          <AgendaItem
            key={`${row.idIntern}-${row._row}`}
            row={row}
            status={getAgendaStatus(row, inscriptionCountByIdWeb)}
            inscriptions={row.idWeb ? inscriptionCountByIdWeb[row.idWeb] || 0 : 0}
            onOpen={onOpen}
          />
        ))}

        {items.length === 0 && <div className="notice success">{empty}</div>}
      </div>
    </section>
  );
}

function AgendaItem({ row, status, inscriptions, onOpen }) {
  return (
    <button className={`agendaItem ${status.tone}`} type="button" onClick={() => onOpen(row)}>
      <time>{row.horaInici || "—"}</time>

      <div className="agendaItemMain">
        <div className="badges">
          <Badge>{row.idIntern || row.idWeb || "Sense ID"}</Badge>
          <Badge>{row.encarregada || "Sense encarregada"}</Badge>
          <span className={`agendaStatus ${status.tone}`}>{status.icon} {status.label}</span>
        </div>

        <h3>{row.titolWeb || row.titol || "Sense títol"}</h3>
        <p>{formatCompactDate(row.dataInici)} · {row.espai || "Sense espai"} · {row.districte || "Sense districte"}</p>

        <div className="agendaMeta">
          <span>🏷 {row.categoria || "Sense categoria"}</span>
          <span>🎟 {inscriptions} inscripcions</span>
        </div>

        {status.issues.length > 0 && (
          <div className="agendaIssueTags">
            {status.issues.slice(0, 4).map((issue) => (
              <span key={issue}>{issue}</span>
            ))}
            {status.issues.length > 4 && <span>+{status.issues.length - 4}</span>}
          </div>
        )}
      </div>
    </button>
  );
}



function getMondayISO(date = new Date()) {
  const copy = new Date(date);
  copy.setHours(12, 0, 0, 0);
  const day = copy.getDay() || 7;
  copy.setDate(copy.getDate() - day + 1);
  return toLocalISODate(copy);
}

function WeeklyProgramExportView({ rows, inscripcions = [], query, onOpen }) {
  const exportRef = useRef(null);
  const [exporting, setExporting] = useState(false);
  const [weekStart, setWeekStart] = useState(getMondayISO(new Date()));

  const weekEnd = addDaysISO(weekStart, 6);
  const inscriptionCountByIdWeb = useMemo(() => buildInscriptionCountByIdWeb(inscripcions), [inscripcions]);

  const weekRows = useMemo(() => {
    return rows
      .filter((row) => isDateBetween(row.dataInici, weekStart, weekEnd))
      .filter((row) =>
        [row.idIntern, row.idWeb, row.titolWeb, row.titol, row.espai, row.categoria, row.districte, row.encarregada]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())
      )
      .sort((a, b) =>
        `${a.dataInici || "9999-99-99"} ${a.horaInici || "99:99"}`.localeCompare(
          `${b.dataInici || "9999-99-99"} ${b.horaInici || "99:99"}`
        )
      );
  }, [rows, query, weekStart, weekEnd]);

  const dayKeys = Array.from({ length: 7 }, (_, index) => addDaysISO(weekStart, index));
  const weekGroups = groupBy(weekRows, (row) => row.dataInici);
  const categories = countBy(weekRows, "categoria");
  const districts = countBy(weekRows, "districte");

  function moveWeek(days) {
    setWeekStart((current) => addDaysISO(current, days));
  }

  async function exportProgram(type) {
    if (!exportRef.current || exporting) return;

    setExporting(true);

    try {
      const node = exportRef.current;
      const fileBase = `programa-setmanal-cma-${weekStart}_${weekEnd}`;

      if (type === "jpg") {
        const dataUrl = await toJpeg(node, {
          quality: 0.96,
          backgroundColor: "#f7f7f5",
          pixelRatio: 2,
          cacheBust: true,
        });

        downloadDataUrl(dataUrl, `${fileBase}.jpg`);
      }

      if (type === "png") {
        const dataUrl = await toPng(node, {
          backgroundColor: "#f7f7f5",
          pixelRatio: 2,
          cacheBust: true,
        });

        downloadDataUrl(dataUrl, `${fileBase}.png`);
      }

      if (type === "pdf") {
        const dataUrl = await toPng(node, {
          backgroundColor: "#f7f7f5",
          pixelRatio: 2,
          cacheBust: true,
        });

        const width = node.offsetWidth;
        const height = node.offsetHeight;
        const pdf = new jsPDF({
          orientation: "landscape",
          unit: "px",
          format: [width, height],
        });

        pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
        pdf.save(`${fileBase}.pdf`);
      }
    } catch (err) {
      alert(`No s'ha pogut exportar el programa setmanal: ${err.message}`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="weeklyProgramView">
      <div className="weeklyProgramControls">
        <div>
          <p className="eyebrow">Programa setmanal</p>
          <h2>{formatCompactDate(weekStart)} – {formatCompactDate(weekEnd)}</h2>
          <p>Vista exportable del programa de la setmana seleccionada.</p>
        </div>

        <div className="weeklyProgramActions">
          <button type="button" onClick={() => moveWeek(-7)}>← Setmana anterior</button>
          <label>
            <span>Inici setmana</span>
            <input type="date" value={weekStart} onChange={(e) => setWeekStart(e.target.value)} />
          </label>
          <button type="button" onClick={() => moveWeek(7)}>Setmana següent →</button>
          <button type="button" onClick={() => setWeekStart(getMondayISO(new Date()))}>Avui</button>
        </div>

        <div className="weeklyExportButtons">
          <button type="button" disabled={exporting} onClick={() => exportProgram("png")}>
            {exporting ? "Exportant..." : "PNG"}
          </button>
          <button type="button" disabled={exporting} onClick={() => exportProgram("jpg")}>JPG</button>
          <button type="button" disabled={exporting} onClick={() => exportProgram("pdf")}>PDF</button>
        </div>
      </div>

      <div ref={exportRef} className="weeklyProgramExportArea">
        <div className="weeklyProgramHeader">
          <BrandMark />
          <div>
            <p className="eyebrow">Capital Mundial de l'Arquitectura · Gestor CMA</p>
            <h1>Programa setmanal</h1>
            <p>{formatCompactDate(weekStart)} – {formatCompactDate(weekEnd)}</p>
          </div>
          <div className="weeklyProgramKpis">
            <div>
              <strong>{weekRows.length}</strong>
              <span>activitats</span>
            </div>
            <div>
              <strong>{uniqueCount(weekRows, "espai")}</strong>
              <span>espais</span>
            </div>
            <div>
              <strong>{uniqueCount(weekRows, "districte")}</strong>
              <span>districtes</span>
            </div>
          </div>
        </div>

        <div className="weeklyProgramSummary">
          <CompactPills title="Categories" data={categories} />
          <CompactPills title="Districtes" data={districts} />
        </div>

        <div className="weeklyDaysGrid">
          {dayKeys.map((day) => {
            const items = weekGroups[day] || [];

            return (
              <section className="weeklyDayCard" key={day}>
                <div className="weeklyDayHeader">
                  <strong>{formatDate(day)}</strong>
                  <span>{items.length} activitats</span>
                </div>

                <div className="weeklyDayItems">
                  {items.map((row) => (
                    <button
                      key={`${row.idIntern}-${row._row}`}
                      type="button"
                      className="weeklyProgramItem"
                      onClick={() => onOpen(row)}
                    >
                      <time>{row.horaInici || "—"}</time>
                      <div>
                        <h3>{row.titolWeb || row.titol || "Sense títol"}</h3>
                        <p>{row.idIntern || row.idWeb || "Sense ID"} · {row.espai || "Sense espai"}</p>
                        <small>{row.categoria || "Sense categoria"} · {row.districte || "Sense districte"} · 🎟 {row.idWeb ? inscriptionCountByIdWeb[row.idWeb] || 0 : 0}</small>
                      </div>
                    </button>
                  ))}

                  {items.length === 0 && <div className="weeklyEmpty">Sense activitats</div>}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CompactPills({ title, data }) {
  const entries = toChartEntries(data, 8);

  return (
    <div className="compactPills">
      <strong>{title}</strong>
      <div>
        {entries.length ? (
          entries.map((item) => (
            <span key={item.name}>{item.name || "Sense dades"} · {item.value}</span>
          ))
        ) : (
          <span>Sense dades</span>
        )}
      </div>
    </div>
  );
}


function CalendarView({ rows, inscripcions = [], setView, setSelectedActivityId }) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("agenda");

  const filtered = rows
    .filter((row) =>
      [row.idIntern, row.idWeb, row.titolWeb, row.titol, row.espai, row.categoria, row.districte]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase())
    )
    .sort((a, b) => `${a.dataInici || "9999-99-99"} ${a.horaInici}`.localeCompare(`${b.dataInici || "9999-99-99"} ${b.horaInici}`));

  const datedRows = filtered.filter((row) => isValidDateString(row.dataInici));
  const undatedRows = filtered.filter((row) => !isValidDateString(row.dataInici));

  const dayGroups = groupBy(datedRows, (row) => row.dataInici);
  const weekGroups = groupBy(datedRows, (row) => getWeekKey(row.dataInici));
  const monthGroups = groupBy(datedRows, (row) => getMonthKey(row.dataInici));

  function openActivity(row) {
    setSelectedActivityId(row._row || row.idIntern);
    setView("activitats");
  }

  return (
    <>
      <Top title="Calendari" subtitle="Agenda operativa i lectura temporal del programa." />
      <SearchFilters
        query={query}
        setQuery={setQuery}
        activeFilter={mode}
        setActiveFilter={setMode}
        placeholder="Buscar calendari..."
        filters={[
          { id: "agenda", label: "Agenda operativa" },
          { id: "programa", label: "Programa setmanal" },
          { id: "cronologic", label: "Cronològic" },
          { id: "setmanal", label: "Setmanal" },
          { id: "mensual", label: "Mensual" },
        ]}
      />

      {mode === "agenda" ? (
        <AgendaView
          rows={rows}
          inscripcions={inscripcions}
          query={query}
          onOpen={openActivity}
        />
      ) : mode === "programa" ? (
        <WeeklyProgramExportView
          rows={rows}
          inscripcions={inscripcions}
          query={query}
          onOpen={openActivity}
        />
      ) : (
        <div className="calendarList">
          {mode === "cronologic" &&
            Object.entries(dayGroups).map(([date, items]) => <CalendarBlock key={date} title={formatDate(date)} items={items} onOpen={openActivity} />)}
          {mode === "setmanal" &&
            Object.entries(weekGroups).map(([week, items]) => <CalendarBlock key={week} title={`Setmana ${week}`} items={items} onOpen={openActivity} />)}
          {mode === "mensual" &&
            Object.entries(monthGroups).map(([month, items]) => <MonthBlock key={month} month={month} items={items} onOpen={openActivity} />)}

          {undatedRows.length > 0 && (
            <CalendarBlock
              title="Sense data assignada"
              items={undatedRows}
              onOpen={openActivity}
            />
          )}
        </div>
      )}
    </>
  );
}



function CalendarBlock({ title, items, onOpen }) {
  return (
    <div className="calendarBlock">
      <div className="calendarHeader">
        <h2>{title}</h2>
        <Badge>{items.length} passis</Badge>
      </div>
      {items.map((item) => (
        <button className="calendarItem clickable" key={`${item.idIntern}-${item._row}`} onClick={() => onOpen?.(item)}>
          <strong>{item.horaInici || "--:--"}</strong>
          <div>
            <h3>{item.idIntern || item.idWeb || "Sense ID"} · {item.titolWeb || item.titol || "Sense títol"}</h3>
            <p>{item.espai || "Sense espai"} · {item.districte || "Sense districte"} · {item.categoria || "Sense categoria"}</p>
          </div>
        </button>
      ))}
    </div>
  );
}

function MonthBlock({ month, items, onOpen }) {
  const byDay = groupBy(items.filter((row) => isValidDateString(row.dataInici)), (row) => row.dataInici);
  return (
    <div className="calendarBlock">
      <div className="calendarHeader">
        <h2>{formatMonth(month)}</h2>
        <Badge>{items.length} passis</Badge>
      </div>
      <div className="monthGrid">
        {Object.entries(byDay).map(([date, dayItems]) => (
          <div className="monthCell" key={date}>
            <strong>{date.slice(-2)}</strong>
            <span>{dayItems.length} passis</span>
            {dayItems.slice(0, 4).map((item) => (
              <button className="monthMini" key={`${item.idIntern}-${item._row}`} onClick={() => onOpen?.(item)}>
                {item.horaInici || "—"} · {item.idIntern || item.idWeb || "Sense ID"} · {item.titolWeb || item.titol || "Sense títol"}
              </button>
            ))}
            {dayItems.length > 4 && <small>+{dayItems.length - 4} més</small>}
          </div>
        ))}
      </div>
    </div>
  );
}


function loadExternalCss(href) {
  return new Promise((resolve) => {
    if (document.querySelector(`link[href="${href}"]`)) {
      resolve();
      return;
    }

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = resolve;
    document.head.appendChild(link);
  });
}

function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.body.appendChild(script);
  });
}

async function loadLeafletAssets() {
  await loadExternalCss("https://unpkg.com/leaflet@1.9.4/dist/leaflet.css");
  await loadExternalScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");

  return window.L;
}

function getMapBaseLayer(baseId) {
  const bases = {
    positron: {
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      attribution: '&copy; Esri, HERE, Garmin, &copy; OpenStreetMap',
      maxNativeZoom: 16,
    },
    voyager: {
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      attribution: '&copy; Esri, HERE, Garmin, &copy; OpenStreetMap',
    },
    osm: {
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      attribution: '&copy; OpenStreetMap',
    },
    toner: {
      url: "https://tiles.stadiamaps.com/tiles/stamen_toner_lite/{z}/{x}/{y}{r}.png",
      attribution: '&copy; Stadia Maps &copy; Stamen Design &copy; OpenStreetMap',
    },
  };

  return bases[baseId] || bases.positron;
}

function parseCoordinate(value) {
  const number = Number(String(value || "").replace(",", "."));
  return Number.isFinite(number) ? number : null;
}


function lonToTileX(lon, zoom) {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
}

function latToTileY(lat, zoom) {
  const latRad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
      Math.pow(2, zoom)
  );
}

function lonToWorldX(lon, zoom) {
  return ((lon + 180) / 360) * Math.pow(2, zoom) * 256;
}

function latToWorldY(lat, zoom) {
  const latRad = (lat * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    Math.pow(2, zoom) *
    256
  );
}

function TileSpacesMap({ spaces, selected, setSelectedName }) {
  const [zoom, setZoom] = useState(12);
  const [center, setCenter] = useState({ lat: 41.3874, lon: 2.1686 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef(null);

  useEffect(() => {
    if (!selected?.latitud || !selected?.longitud) return;

    const lat = parseCoordinate(selected.latitud);
    const lon = parseCoordinate(selected.longitud);

    if (lat === null || lon === null) return;

    setCenter({ lat, lon });
  }, [selected?.title]);

  const pointData = useMemo(() => {
    return spaces
      .map((space) => {
        const lat = parseCoordinate(space.latitud);
        const lon = parseCoordinate(space.longitud);

        if (lat === null || lon === null) return null;

        // Rang ampli de Barcelona / AMB per evitar punts estranys molt lluny.
        if (lat < 41.20 || lat > 41.60 || lon < 1.85 || lon > 2.45) return null;

        return {
          title: space.title,
          lat,
          lon,
          count: space.count || 0,
          districte: space.districte || "",
        };
      })
      .filter(Boolean);
  }, [spaces]);

  const viewport = useMemo(() => ({
    centerLat: center.lat,
    centerLon: center.lon,
    width: 920,
    height: 600,
  }), [center]);

  const mapData = useMemo(() => {
    const centerX = lonToWorldX(viewport.centerLon, zoom);
    const centerY = latToWorldY(viewport.centerLat, zoom);

    const leftWorld = centerX - viewport.width / 2;
    const topWorld = centerY - viewport.height / 2;

    const minTileX = Math.floor(leftWorld / 256) - 1;
    const maxTileX = Math.floor((leftWorld + viewport.width) / 256) + 1;
    const minTileY = Math.floor(topWorld / 256) - 1;
    const maxTileY = Math.floor((topWorld + viewport.height) / 256) + 1;

    const tiles = [];
    for (let x = minTileX; x <= maxTileX; x++) {
      for (let y = minTileY; y <= maxTileY; y++) {
        tiles.push({
          x,
          y,
          left: x * 256 - leftWorld,
          top: y * 256 - topWorld,
        });
      }
    }

    const rawPoints = pointData
      .map((point) => {
        const x = lonToWorldX(point.lon, zoom) - leftWorld;
        const y = latToWorldY(point.lat, zoom) - topWorld;

        return {
          ...point,
          x,
          y,
          visible: x > -80 && x < viewport.width + 80 && y > -80 && y < viewport.height + 80,
        };
      })
      .filter((point) => point.visible);

    const clusterDistance = zoom <= 11 ? 58 : zoom === 12 ? 42 : zoom === 13 ? 28 : 0;
    const clustered = [];

    rawPoints.forEach((point) => {
      if (!clusterDistance) {
        clustered.push({
          type: "point",
          ...point,
          points: [point],
        });
        return;
      }

      const cluster = clustered.find((item) => {
        const dx = item.x - point.x;
        const dy = item.y - point.y;
        return Math.sqrt(dx * dx + dy * dy) < clusterDistance;
      });

      if (cluster) {
        cluster.points.push(point);
        cluster.x = cluster.points.reduce((sum, p) => sum + p.x, 0) / cluster.points.length;
        cluster.y = cluster.points.reduce((sum, p) => sum + p.y, 0) / cluster.points.length;
        cluster.count = cluster.points.reduce((sum, p) => sum + (p.count || 0), 0);
        cluster.type = cluster.points.length > 1 ? "cluster" : "point";
      } else {
        clustered.push({
          type: "point",
          x: point.x,
          y: point.y,
          count: point.count || 0,
          points: [point],
          ...point,
        });
      }
    });

    return { tiles, points: clustered };
  }, [pointData, viewport, zoom]);

  function worldToLatLon(worldX, worldY, zoomValue) {
    const scale = Math.pow(2, zoomValue);
    const lon = (worldX / (256 * scale)) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * worldY) / (256 * scale);
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lon };
  }

  function handlePointerDown(event) {
    if (!event.ctrlKey) return;

    const centerX = lonToWorldX(center.lon, zoom);
    const centerY = latToWorldY(center.lat, zoom);

    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      centerX,
      centerY,
    };

    setIsDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event) {
    if (!dragRef.current) return;

    const dx = event.clientX - dragRef.current.startX;
    const dy = event.clientY - dragRef.current.startY;

    const newCenterX = dragRef.current.centerX - dx;
    const newCenterY = dragRef.current.centerY - dy;
    const nextCenter = worldToLatLon(newCenterX, newCenterY, zoom);

    setCenter(nextCenter);
  }

  function handlePointerUp(event) {
    dragRef.current = null;
    setIsDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  }

  function handleWheel(event) {
    event.preventDefault();

    const direction = event.deltaY < 0 ? 1 : -1;
    setZoom((z) => Math.max(10, Math.min(16, z + direction)));
  }

  function openCluster(cluster) {
    const first = cluster.points[0];
    if (!first) return;

    if (cluster.points.length === 1 || zoom >= 14) {
      setSelectedName(first.title);
      return;
    }

    setCenter({ lat: first.lat, lon: first.lon });
    setZoom((z) => Math.min(16, z + 1));
  }

  return (
    <div className="tileMapShell">
      <div className="tileMapCtrlHint">
        Roda per fer zoom · <b>Ctrl</b> + arrossegar per moure
      </div>

      <div
        className={`tileMapCanvas ${isDragging ? "dragging" : ""}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      >
        <div className="tileMapInner">
          {mapData.tiles.map((tile) => (
            <img
              key={`${zoom}-${tile.x}-${tile.y}`}
              src={`https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/${zoom}/${tile.y}/${tile.x}`}
              alt=""
              loading="lazy"
              className="tileMapTile"
              style={{ left: `${tile.left}px`, top: `${tile.top}px` }}
              draggable="false"
            />
          ))}

          {mapData.points.map((cluster, index) => {
            const isCluster = cluster.points.length > 1;
            const first = cluster.points[0];
            const isSelected = !isCluster && selected?.title === first?.title;
            const size = isCluster
              ? Math.max(34, Math.min(56, 30 + Math.sqrt(cluster.points.length) * 7))
              : Math.max(22, Math.min(38, 22 + Math.sqrt(first?.count || 1) * 3));

            return (
              <button
                key={`${cluster.type}-${index}-${cluster.x}-${cluster.y}`}
                type="button"
                className={`tileMapPoint ${isCluster ? "cluster" : ""} ${isSelected ? "selected" : ""}`}
                style={{
                  left: `${cluster.x}px`,
                  top: `${cluster.y}px`,
                  width: `${size}px`,
                  height: `${size}px`,
                  marginLeft: `${-size / 2}px`,
                  marginTop: `${-size / 2}px`,
                }}
                title={
                  isCluster
                    ? `${cluster.points.length} espais agrupats`
                    : `${first?.title} · ${first?.count} passis`
                }
                onClick={() => openCluster(cluster)}
              >
                <span>{isCluster ? cluster.points.length : first?.count || ""}</span>
              </button>
            );
          })}
        </div>

        {!pointData.length && (
          <div className="mapNoPoints">No hi ha espais amb coordenades per mostrar amb aquests filtres.</div>
        )}
      </div>
    </div>
  );
}



function SpacesView({ rows, apiSpaces = [], setView, setSelectedActivityId }) {
  const [query, setQuery] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [filter, setFilter] = useState("all");
  const [displayMode, setDisplayMode] = useState("gestor");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [mode, setMode] = useState("list");

  const espaisLoaded = apiSpaces.length > 0;
  const allSpaces = useMemo(() => buildDerivedSpaces(rows, apiSpaces), [rows, apiSpaces]);

  const districtOptions = useMemo(() => {
    return Array.from(new Set(allSpaces.map((space) => space.districte).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, "ca")
    );
  }, [allSpaces]);

  const spaces = useMemo(() => {
    return allSpaces.filter((space) => {
      const text = [
        space.title,
        space.title_es,
        space.title_en,
        space.adreca,
        space.barri,
        space.districte,
        space.coordenades,
      ]
        .join(" ")
        .toLowerCase();

      const matchesQuery = text.includes(query.toLowerCase());
      const matchesFilter =
        filter === "all" ||
        (filter === "ambActivitats" && space.count > 0) ||
        (filter === "senseActivitats" && space.count === 0) ||
        (filter === "ambMapa" && space.latitud && space.longitud) ||
        (filter === "senseVincle" && espaisLoaded && !space.matched);

      const matchesDistrict = districtFilter === "all" || space.districte === districtFilter;

      return matchesQuery && matchesFilter && matchesDistrict;
    });
  }, [allSpaces, query, filter, districtFilter, espaisLoaded]);

  const selected = spaces.find((space) => space.title === selectedName) || (mode === "list" ? spaces[0] : null);
  const unlinkedCount = espaisLoaded ? allSpaces.filter((space) => !space.matched).length : 0;
  const spacesWithMap = spaces.filter((space) => space.latitud && space.longitud);

  function openActivity(row) {
    setSelectedActivityId(row._row || row.idIntern);
    setView("activitats");
  }

  return (
    <>
      <Top
        title="Espais"
        subtitle="Espais del programa amb coordenades, imatges, mapa i activitats vinculades."
      />

      <div className="stats dashboardStats">
        <KpiCard icon="🏛️" tone="blue" label="Espais" value={spaces.length} />
        <KpiCard icon="🎟️" tone="green" label="Passis vinculats" value={rows.filter((row) => row.espai).length} />
        <KpiCard icon="📍" tone="purple" label="Amb coordenades" value={spacesWithMap.length} />
        <KpiCard icon="🖼️" tone="yellow" label="Amb imatge" value={spaces.filter((space) => space.imatge).length} />
        <KpiCard icon="⚠️" tone="peach" label="Sense vincle exacte" value={unlinkedCount} />
      </div>

      <div className="toolbar activitiesToolbar">
        <div className="activitySearchRow">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar espai, barri, districte o adreça..."
          />
          <div className="resultsCounter">
            <strong>{formatCount(spaces.length)}</strong>
            <span>{spaces.length === 1 ? "espai" : "espais"}</span>
          </div>
        </div>

        <div className="activityFiltersRow">
          <div className="chips">
            {[
              { id: "all", label: "Tots" },
              { id: "ambActivitats", label: "Amb activitats" },
              { id: "senseActivitats", label: "Sense activitats" },
              { id: "ambMapa", label: "Amb coordenades" },
              { id: "senseVincle", label: "Sense vincle exacte" },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setFilter(item.id)}
                className={filter === item.id ? "selected" : ""}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="selectFilters spacesSelectFilters">
            <label>
              <span>Districte</span>
              <select value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
                <option value="all">Tots els districtes</option>
                {districtOptions.map((district) => (
                  <option key={district} value={district}>
                    {district}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Vista</span>
              <select value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="list">Llista</option>
                <option value="map">Mapa</option>
              </select>
            </label>
          </div>
        </div>
      </div>

      {mode === "list" ? (
        <div className="spacesLayout">
          <div className="spacesList">
            {spaces.map((space) => (
              <button
                key={`${space.title}-${space.id}`}
                className={`spaceCard ${selected?.title === space.title ? "selected" : ""}`}
                onClick={() => setSelectedName(space.title)}
              >
                <div className="spaceThumb">
                  {space.imatge ? (
                    <img src={normalizeImageUrl(space.imatge)} alt={space.title} referrerPolicy="no-referrer" />
                  ) : (
                    <span>Sense imatge</span>
                  )}
                </div>

                <div>
                  <div className="badges">
                    <Badge>{space.districte || "Sense districte"}</Badge>
                    {space.latitud && space.longitud && <Badge tone="success">Coordenades</Badge>}
                    {espaisLoaded && !space.matched && <Badge tone="warning">Revisar vincle</Badge>}
                  </div>
                  <h3>{space.title}</h3>
                  <p>{space.adreca || "Adreça pendent"}</p>
                  <small>{space.count} passis vinculats</small>
                </div>
              </button>
            ))}
          </div>

          <SpaceDetail space={selected} onOpenActivity={openActivity} espaisLoaded={espaisLoaded} />
        </div>
      ) : (
        <div className="spacesMapLayout">
          <div className="spacesMapPanel">
            <TileSpacesMap
              spaces={spacesWithMap}
              selected={selected}
              setSelectedName={setSelectedName}
            />
            <div className="mapHint">
              <strong>{spacesWithMap.length}</strong> espais amb coordenades · clic al punt per obrir fitxa
            </div>
          </div>

          {selected ? (
            <SpaceDetail space={selected} onOpenActivity={openActivity} espaisLoaded={espaisLoaded} />
          ) : (
            <div className="panel mapEmptyPanel">
              <h2>Selecciona un punt al mapa</h2>
              <p>La fitxa completa de l’espai només es mostra quan cliques un marcador.</p>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function SpaceDetail({ space, onOpenActivity, espaisLoaded = true }) {
  const [tab, setTab] = useState("general");
  const [imageFallbackIndex, setImageFallbackIndex] = useState(0);

  useEffect(() => {
    setImageFallbackIndex(0);
  }, [space?.id, space?.title, space?.imatge]);

  if (!space) return <div className="panel">Selecciona un espai.</div>;

  const imageUrls = getImageUrls(space.imatge);
  const imageUrl = imageUrls[imageFallbackIndex] || "";
  const galleryUrl = normalizeImageUrl(space.imatgeGaleria);
  const categories = countBy(space.items || [], "categoria");
  const calendarItems = [...(space.items || [])]
    .filter((item) => isValidDateString(item.dataInici))
    .sort((a, b) => `${a.dataInici} ${a.horaInici}`.localeCompare(`${b.dataInici} ${b.horaInici}`))
    .slice(0, 12);

  const hasMap = space.latitud && space.longitud;
  const lat = Number(String(space.latitud).replace(",", "."));
  const lon = Number(String(space.longitud).replace(",", "."));
  const mapSrc =
    hasMap && Number.isFinite(lat) && Number.isFinite(lon)
      ? `https://www.openstreetmap.org/export/embed.html?bbox=${lon - 0.01}%2C${lat - 0.006}%2C${lon + 0.01}%2C${lat + 0.006}&layer=mapnik&marker=${lat}%2C${lon}`
      : "";

  return (
    <div className="panel detail spaceDetailPanel">
      <div className="hero spaceHero">
        {imageUrl ? (
          <div className="heroImageReal">
            <img
              src={imageUrl}
              alt={space.title || "Imatge de l'espai"}
              referrerPolicy="no-referrer"
              onError={() => {
                if (imageFallbackIndex < imageUrls.length - 1) {
                  setImageFallbackIndex((current) => current + 1);
                }
              }}
            />
            <a href={space.imatge || imageUrl} target="_blank" rel="noreferrer">
              Obrir imatge
            </a>
          </div>
        ) : (
          <span>Sense imatge de l’espai</span>
        )}
      </div>

      <div className="badges">
        <Badge>{space.districte || "Sense districte"}</Badge>
        {space.barri && <Badge>{space.barri}</Badge>}
        <Badge>{space.count} passis</Badge>
        {hasMap && <Badge tone="success">Coordenades</Badge>}
        {espaisLoaded && !space.matched && <Badge tone="warning">Nom no vinculat exactament</Badge>}
      </div>

      <h2>{space.title}</h2>
      <p>{space.adreca || "Adreça pendent"}</p>

      <div className="tabs">
        {[
          ["general", "General"],
          ["mapa", "Mapa"],
          ["activitats", "Activitats"],
          ["calendari", "Calendari"],
          ["web", "Web"],
        ].map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <div className="tabBody">
          <div className="infoGrid">
            <Info label="Nom CAT" value={space.title_ca || space.title} />
            <Info label="Nom CAST" value={space.title_es || "—"} />
            <Info label="Nom ANG" value={space.title_en || "—"} />
            <Info label="Passis vinculats" value={space.count} />
            <Info label="Barri" value={space.barri || "—"} />
            <Info label="Districte" value={space.districte || "—"} />
            <Info label="Adreça" value={space.adreca || "—"} />
            <Info label="Coordenades" value={space.coordenades || `${space.latitud || "—"}, ${space.longitud || "—"}`} />
          </div>

          <div className="sectionTitle">Descripció</div>
          <div className="notice spaceDescription">{space.body_ca || "Descripció pendent o no disponible."}</div>

          <div className="sectionTitle">Categories vinculades</div>
          <div className="compactRankList">
            {toChartEntries(categories, 8).map((item) => (
              <div className="compactRankRow" key={item.name}>
                <div className="compactRankTop">
                  <span>{item.name}</span>
                  <b>{item.value}</b>
                </div>
                <div className="compactRankTrack">
                  <i style={{ width: `${(item.value / Math.max(...toChartEntries(categories, 8).map((entry) => entry.value), 1)) * 100}%`, background: item.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "mapa" && (
        <div className="tabBody">
          <div className="infoGrid">
            <Info label="Latitud" value={space.latitud || "—"} />
            <Info label="Longitud" value={space.longitud || "—"} />
            <Info label="Adreça search" value={space.adrecaSearch || "—"} />
            <Info label="Districte" value={space.districte || "—"} />
          </div>

          {mapSrc ? (
            <iframe
              className="osmMap"
              src={mapSrc}
              title={`Mapa de ${space.title}`}
              loading="lazy"
            />
          ) : (
            <div className="mapPlaceholder">
              <span>Mapa pendent: falta latitud i longitud.</span>
            </div>
          )}

          {hasMap && (
            <a
              className="externalLink"
              href={`https://www.openstreetmap.org/?mlat=${space.latitud}&mlon=${space.longitud}#map=16/${space.latitud}/${space.longitud}`}
              target="_blank"
              rel="noreferrer"
            >
              Obrir a OpenStreetMap
            </a>
          )}
        </div>
      )}

      {tab === "activitats" && (
        <div className="tabBody">
          <div className="spaceActivityHeader">
            <h3>{space.count} passis vinculats</h3>
            <p>Relació directa entre l’espai i les activitats del full API PASSIS.</p>
          </div>

          <div className="miniRows clickableRows">
            {(space.items || []).map((item) => (
              <button key={`${item.idIntern}-${item._row}`} onClick={() => onOpenActivity?.(item)}>
                <strong>{item.idIntern || item.idWeb || "Sense ID"}</strong>
                <span>{item.dataInici || "Sense data"} · {item.horaInici || "—"} · {item.titolWeb || item.titol || "Sense títol"}</span>
              </button>
            ))}

            {space.count === 0 && (
              <div className="notice">Aquest espai existeix al full d’espais però encara no té activitats vinculades.</div>
            )}
          </div>
        </div>
      )}

      {tab === "calendari" && (
        <div className="tabBody">
          {calendarItems.length > 0 ? (
            <div className="spaceTimeline">
              {calendarItems.map((item) => (
                <button key={`${item.idIntern}-${item._row}`} onClick={() => onOpenActivity?.(item)}>
                  <time>{formatCompactDate(item.dataInici)}</time>
                  <div>
                    <strong>{item.horaInici || "—"} · {item.idIntern}</strong>
                    <span>{item.titolWeb || item.titol || "Sense títol"}</span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="notice">No hi ha passis amb data vàlida per aquest espai.</div>
          )}
        </div>
      )}

      {tab === "web" && (
        <div className="tabBody">
          <div className="infoGrid">
            <Info label="Imatge" value={space.imatge ? "Assignada" : "Falta imatge"} />
            <Info label="Autoria" value={space.autoria || "—"} />
            <Info label="Galeria" value={space.imatgeGaleria ? "Assignada" : "—"} />
            <Info label="Autoria galeria" value={space.autoriaGaleria || "—"} />
            <Info label="Importar" value={space.importar ? "Sí" : "No / pendent"} />
            <Info label="ID espai" value={space.id || "—"} />
          </div>

          <div className="spaceWebLinks">
            {space.imatge && (
              <a className="externalLink" href={space.imatge} target="_blank" rel="noreferrer">
                Obrir imatge principal
              </a>
            )}
            {space.imatgeGaleria && (
              <a className="externalLink" href={space.imatgeGaleria} target="_blank" rel="noreferrer">
                Obrir imatge de galeria
              </a>
            )}
          </div>

          {galleryUrl && (
            <div className="spaceGalleryPreview">
              <img src={galleryUrl} alt={`Galeria ${space.title}`} referrerPolicy="no-referrer" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}





function getQualityIssues(row, inscriptionCountByIdWeb = {}) {
  const issues = [];

  if (!row.dataInici) issues.push("Sense data");
  if (!row.idWeb) issues.push("Sense ID WEB");
  if (!row.espai) issues.push("Sense espai");
  if (!row.imatge) issues.push("Sense imatge");
  if (!row.titolWeb && !row.titol) issues.push("Sense títol");
  if (!row.entradetaCat) issues.push("Sense entradeta CAT");

  if (row.idWeb && !inscriptionCountByIdWeb[row.idWeb]) {
    issues.push("Sense inscripcions");
  }

  if (!row.idiomaAngles) {
    issues.push("Sense anglès");
  }

  const hasAccessibility =
    row.accessRadioGuia ||
    row.accessSubtitulacio ||
    row.accessLlenguaSignes ||
    row.accessBraille ||
    row.accessLecturaFacil ||
    row.accessMobilitatReduida ||
    Boolean(row.accessDetalls);

  if (!hasAccessibility) {
    issues.push("Sense accessibilitat");
  }

  return issues;
}

function DireccioView({ rows, allRows = rows, dataScope = "published", inscripcions, setView, setSelectedActivityId }) {
  const [selectedIssue, setSelectedIssue] = useState("all");
  const [query, setQuery] = useState("");

  const inscriptionCountByIdWeb = useMemo(() => {
    return inscripcions.reduce((acc, row) => {
      if (!row.idWeb) return acc;
      acc[row.idWeb] = (acc[row.idWeb] || 0) + 1;
      return acc;
    }, {});
  }, [inscripcions]);

  const qualityRows = useMemo(() => {
    return rows
      .map((row) => {
        const issues = getQualityIssues(row, inscriptionCountByIdWeb);
        const totalChecks = 9;
        const score = Math.max(0, Math.round(((totalChecks - issues.length) / totalChecks) * 100));

        return {
          row,
          issues,
          score,
        };
      })
      .filter((item) => item.issues.length > 0);
  }, [rows, inscriptionCountByIdWeb]);

  const issueTypes = useMemo(() => {
    const counts = qualityRows.reduce((acc, item) => {
      item.issues.forEach((issue) => {
        acc[issue] = (acc[issue] || 0) + 1;
      });
      return acc;
    }, {});

    return Object.entries(counts)
      .map(([label, count]) => ({ id: label, label, count }))
      .sort((a, b) => b.count - a.count);
  }, [qualityRows]);

  const filteredIssues = useMemo(() => {
    return qualityRows.filter((item) => {
      const row = item.row;
      const text = [
        row.id,
        row.idIntern,
        row.idWeb,
        row.titolWeb,
        row.titol,
        row.espai,
        row.categoria,
        row.districte,
        row.encarregada,
        item.issues.join(" "),
      ]
        .join(" ")
        .toLowerCase();

      const matchesQuery = text.includes(query.toLowerCase());
      const matchesIssue = selectedIssue === "all" || item.issues.includes(selectedIssue);

      return matchesQuery && matchesIssue;
    });
  }, [qualityRows, query, selectedIssue]);

  const averageScore = qualityRows.length
    ? Math.round(qualityRows.reduce((sum, item) => sum + item.score, 0) / qualityRows.length)
    : 100;

  const publishedCount = allRows.filter((row) => row.importar).length;
  const unpublishedCount = allRows.length - publishedCount;
  const publicationPercent = allRows.length ? Math.round((publishedCount / allRows.length) * 100) : 0;

  function openActivity(row) {
    setSelectedActivityId(row._row || row.idIntern);
    setView("activitats");
  }

  return (
    <>
      <Top
        title="Direcció"
        subtitle={`Control executiu de qualitat de dades · Mode actual: ${getScopeLabel(dataScope)}`}
      />

      <div className="stats dashboardStats">
        <KpiCard icon="🌐" tone="blue" label="Publicades" value={publishedCount} />
        <KpiCard icon="📝" tone="yellow" label="No publicades" value={unpublishedCount} />
        <KpiCard icon="%" tone="green" label="Índex publicació" value={`${publicationPercent}%`} />
        <KpiCard icon="✓" tone="green" label="Completitud mitjana" value={`${averageScore}%`} />
        <KpiCard icon="⚠️" tone="peach" label="Avisos en mode actual" value={qualityRows.length} />
      </div>

      <div className="stats dashboardStats directionSecondaryStats">
        <KpiCard icon="🖼️" tone="yellow" label="Sense imatge" value={issueTypes.find((i) => i.id === "Sense imatge")?.count || 0} />
        <KpiCard icon="📍" tone="purple" label="Sense espai" value={issueTypes.find((i) => i.id === "Sense espai")?.count || 0} />
        <KpiCard icon="👥" tone="blue" label="Sense inscripcions" value={issueTypes.find((i) => i.id === "Sense inscripcions")?.count || 0} />
        <KpiCard icon="EN" tone="peach" label="Sense anglès" value={issueTypes.find((i) => i.id === "Sense anglès")?.count || 0} />
        <KpiCard icon="♿" tone="green" label="Sense accessibilitat" value={issueTypes.find((i) => i.id === "Sense accessibilitat")?.count || 0} />
      </div>

      <div className="toolbar activitiesToolbar directionToolbar">
        <div className="activitySearchRow">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar per ID, títol, espai, categoria, encarregada o avís..."
          />
          <div className="resultsCounter">
            <strong>{formatCount(filteredIssues.length)}</strong>
            <span>{filteredIssues.length === 1 ? "fitxa" : "fitxes"}</span>
          </div>
        </div>

        <div className="chips directionIssueChips">
          <button
            onClick={() => setSelectedIssue("all")}
            className={selectedIssue === "all" ? "selected" : ""}
          >
            Tots els avisos
          </button>

          {issueTypes.map((issue) => (
            <button
              key={issue.id}
              onClick={() => setSelectedIssue(issue.id)}
              className={selectedIssue === issue.id ? "selected" : ""}
            >
              {issue.label} · {issue.count}
            </button>
          ))}
        </div>
      </div>

      <div className="directionGrid">
        <section className="chartCard directionSummary">
          <div className="chartCardHeader">
            <div className="chartTitle">
              <span>⚠</span>
              <h2>Resum d’avisos</h2>
            </div>
            <span className="chartTotal">{issueTypes.length} tipus</span>
          </div>

          <div className="compactRankList">
            {issueTypes.map((issue) => {
              const max = Math.max(...issueTypes.map((item) => item.count), 1);

              return (
                <div className="compactRankRow" key={issue.id}>
                  <div className="compactRankTop">
                    <span>{issue.label}</span>
                    <b>{issue.count}</b>
                  </div>
                  <div className="compactRankTrack">
                    <i style={{ width: `${(issue.count / max) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="chartCard directionListCard">
          <div className="chartCardHeader">
            <div className="chartTitle">
              <span>▤</span>
              <h2>Fitxes a revisar</h2>
            </div>
            <span className="chartTotal">{filteredIssues.length} resultats</span>
          </div>

          <div className="directionIssueList">
            {filteredIssues.slice(0, 80).map(({ row, issues, score }) => (
              <button
                key={`${row.idIntern}-${row._row}`}
                type="button"
                className="directionIssueItem"
                onClick={() => openActivity(row)}
              >
                <div className="directionIssueMain">
                  <div className="badges">
                    <Badge>{row.idIntern || row.idWeb || "Sense ID"}</Badge>
                    <Badge>{row.encarregada || "Sense encarregada"}</Badge>
                    <Badge>{score}% complet</Badge>
                  </div>
                  <h3>{row.titolWeb || row.titol || "Sense títol"}</h3>
                  <p>{row.espai || "Sense espai"} · {row.districte || "Sense districte"} · {row.categoria || "Sense categoria"}</p>
                </div>

                <div className="directionIssueTags">
                  {issues.slice(0, 5).map((issue) => (
                    <span key={issue}>{issue}</span>
                  ))}
                  {issues.length > 5 && <span>+{issues.length - 5}</span>}
                </div>
              </button>
            ))}

            {filteredIssues.length === 0 && (
              <div className="notice success">No hi ha fitxes amb aquests criteris. Tot net.</div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}



function parseTimeToMinutes(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{1,2})[:.](\d{2})/);

  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;

  return hours * 60 + minutes;
}

function getNowMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}


function Barcelona2026Welcome({ rows, compact = false }) {
  const today = toLocalISODate(new Date());
  const nowMinutes = getNowMinutes();

  const todayRows = useMemo(() => {
    return rows.filter((row) => row.dataInici === today);
  }, [rows, today]);

  const nextActivity = useMemo(() => {
    return rows
      .filter((row) => isValidDateString(row.dataInici))
      .filter((row) => {
        if (row.dataInici > today) return true;
        if (row.dataInici < today) return false;

        const start = parseTimeToMinutes(row.horaInici);
        return start === null || start >= nowMinutes;
      })
      .sort((a, b) =>
        `${a.dataInici || "9999-99-99"} ${a.horaInici || "99:99"}`.localeCompare(
          `${b.dataInici || "9999-99-99"} ${b.horaInici || "99:99"}`
        )
      )[0];
  }, [rows, today, nowMinutes]);

  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour < 13) return "Bon dia";
    if (hour < 20) return "Bona tarda";
    return "Bona nit";
  })();

  const nextText = nextActivity
    ? `${nextActivity.horaInici || "—"} · ${nextActivity.titolWeb || nextActivity.titol || "Pròxima activitat"}`
    : "No hi ha pròximes activitats amb data.";

  if (compact) {
    return (
      <section className="dashboardGreeting" aria-label="Resum d'avui">
        <div className="dashboardGreetingMain">
          <strong>{greeting}!</strong>
          <span>
            Avui hi ha <b>{todayRows.length}</b> activitats en <b>{uniqueCount(todayRows, "districte")}</b> districtes
            i <b>{uniqueCount(todayRows, "espai")}</b> espais.
          </span>
        </div>
        <div className="dashboardGreetingNext">
          <span>Pròxima</span>
          <b>{nextText}</b>
          {nextActivity && <small>{nextActivity.espai || "Sense espai"}</small>}
        </div>
      </section>
    );
  }

  return (
    <section className="barcelona2026Welcome">
      <div>
        <p className="eyebrow">Mode Barcelona 2026</p>
        <h2>{greeting}, benvingut/da al Gestor CMA</h2>
        <p>
          Avui Barcelona té <strong>{todayRows.length}</strong> activitats en{" "}
          <strong>{uniqueCount(todayRows, "districte")}</strong> districtes i{" "}
          <strong>{uniqueCount(todayRows, "espai")}</strong> espais.
        </p>
      </div>

      <div className="welcomeNext">
        <span>Pròxima activitat</span>
        <strong>{nextText}</strong>
        {nextActivity && <small>{nextActivity.espai || "Sense espai"} · {nextActivity.districte || "Sense districte"}</small>}
      </div>
    </section>
  );
}


function BarcelonaLivePanel({ rows, inscripcions = [] }) {
  const today = toLocalISODate(new Date());
  const nowMinutes = getNowMinutes();
  const inscriptionCountByIdWeb = useMemo(() => buildInscriptionCountByIdWeb(inscripcions), [inscripcions]);

  const todayRows = useMemo(() => {
    return rows
      .filter((row) => row.dataInici === today)
      .sort((a, b) => (parseTimeToMinutes(a.horaInici) ?? 9999) - (parseTimeToMinutes(b.horaInici) ?? 9999));
  }, [rows, today]);

  const liveRows = useMemo(() => {
    return todayRows.filter((row) => {
      const start = parseTimeToMinutes(row.horaInici);
      const end = parseTimeToMinutes(row.horaFinal);

      if (start === null) return false;
      if (end !== null) return start <= nowMinutes && nowMinutes <= end;

      return start <= nowMinutes && nowMinutes <= start + 120;
    });
  }, [todayRows, nowMinutes]);

  const nextRows = useMemo(() => {
    return rows
      .filter((row) => isValidDateString(row.dataInici))
      .filter((row) => {
        if (row.dataInici > today) return true;
        if (row.dataInici < today) return false;

        const start = parseTimeToMinutes(row.horaInici);
        return start === null || start >= nowMinutes;
      })
      .sort((a, b) =>
        `${a.dataInici || "9999-99-99"} ${a.horaInici || "99:99"}`.localeCompare(
          `${b.dataInici || "9999-99-99"} ${b.horaInici || "99:99"}`
        )
      )
      .slice(0, 5);
  }, [rows, today, nowMinutes]);

  const mainNext = nextRows[0] || null;

  return (
    <section className="barcelonaLivePanel">
      <div className="barcelonaLiveHeader">
        <div>
          <p className="eyebrow">Barcelona en directe</p>
          <h2>{formatDate(today)}</h2>
          <p>Lectura viva del programa publicat: què passa avui, què està en marxa i què ve a continuació.</p>
        </div>

        <div className="liveNowBadge">
          <span>Ara</span>
          <strong>{new Date().toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit" })}</strong>
        </div>
      </div>

      <div className="liveKpis">
        <div>
          <strong>{todayRows.length}</strong>
          <span>activitats avui</span>
        </div>
        <div>
          <strong>{uniqueCount(todayRows, "espai")}</strong>
          <span>espais avui</span>
        </div>
        <div>
          <strong>{uniqueCount(todayRows, "districte")}</strong>
          <span>districtes avui</span>
        </div>
        <div>
          <strong>{liveRows.length}</strong>
          <span>ara mateix</span>
        </div>
      </div>

      <div className="liveContentGrid">
        <div className="liveBlock">
          <div className="liveBlockHeader">
            <h3>Ara mateix</h3>
            <Badge>{liveRows.length} actives</Badge>
          </div>

          <div className="liveList">
            {liveRows.length ? (
              liveRows.slice(0, 5).map((row) => (
                <LiveMiniCard key={`${row.idIntern}-${row._row}`} row={row} inscriptions={row.idWeb ? inscriptionCountByIdWeb[row.idWeb] || 0 : 0} />
              ))
            ) : (
              <div className="liveEmpty">No hi ha cap activitat en marxa segons l’hora indicada.</div>
            )}
          </div>
        </div>

        <div className="liveBlock featured">
          <div className="liveBlockHeader">
            <h3>Pròxima activitat</h3>
            {mainNext && <Badge>{formatCompactDate(mainNext.dataInici)}</Badge>}
          </div>

          {mainNext ? (
            <div className="nextActivityCard">
              <time>{mainNext.horaInici || "—"}</time>
              <h3>{mainNext.titolWeb || mainNext.titol || "Sense títol"}</h3>
              <p>{mainNext.espai || "Sense espai"} · {mainNext.districte || "Sense districte"}</p>
              <div className="agendaMeta">
                <span>🏷 {mainNext.categoria || "Sense categoria"}</span>
                <span>👤 {mainNext.encarregada || "Sense encarregada"}</span>
                <span>🎟 {mainNext.idWeb ? inscriptionCountByIdWeb[mainNext.idWeb] || 0 : 0} inscripcions</span>
              </div>
            </div>
          ) : (
            <div className="liveEmpty">No hi ha pròximes activitats amb data.</div>
          )}
        </div>

        <div className="liveBlock">
          <div className="liveBlockHeader">
            <h3>Properes</h3>
            <Badge>{nextRows.length} activitats</Badge>
          </div>

          <div className="liveList">
            {nextRows.slice(0, 5).map((row) => (
              <LiveMiniCard key={`${row.idIntern}-${row._row}`} row={row} inscriptions={row.idWeb ? inscriptionCountByIdWeb[row.idWeb] || 0 : 0} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function LiveMiniCard({ row, inscriptions }) {
  return (
    <div className="liveMiniCard">
      <time>{row.horaInici || "—"}</time>
      <div>
        <h4>{row.titolWeb || row.titol || "Sense títol"}</h4>
        <p>{formatCompactDate(row.dataInici)} · {row.espai || "Sense espai"}</p>
        <small>{row.idIntern || row.idWeb || "Sense ID"} · {row.categoria || "Sense categoria"} · 🎟 {inscriptions}</small>
      </div>
    </div>
  );
}


function DashboardView({ rows, inscripcions = [] }) {
  const dashboardRef = useRef(null);
  const [exporting, setExporting] = useState(false);

  const initialRange = getDateRange(rows);
  const [startDate, setStartDate] = useState(initialRange.start && initialRange.start !== "—" ? initialRange.start : "");
  const [endDate, setEndDate] = useState(initialRange.end && initialRange.end !== "—" ? initialRange.end : "");
  const [monthFilter, setMonthFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [managerFilter, setManagerFilter] = useState("all");
  const [modalitatFilter, setModalitatFilter] = useState("all");
  const [dashboardTab, setDashboardTab] = useState("resum");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = [monthFilter, categoryFilter, districtFilter, managerFilter, modalitatFilter].filter(
    (value) => value !== "all"
  ).length;

  const todayLabel = new Date().toLocaleDateString("ca-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const filterOptions = useMemo(() => {
    const months = Array.from(
      new Set(rows.map((row) => getMonthKey(row.dataInici)).filter((value) => value && value !== "Sense mes"))
    ).sort();

    return {
      months,
      categories: Array.from(new Set(rows.map((row) => row.categoria).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
      districts: Array.from(new Set(rows.map((row) => row.districte).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
      managers: Array.from(
        new Map(
          rows
            .map((row) => [getManagerKey(row.encarregada), getManagerLabel(row.encarregada)])
            .filter(([key]) => Boolean(key))
        ).entries()
      )
        .map(([key, label]) => ({ key, label }))
        .sort((a, b) => a.label.localeCompare(b.label, "ca")),
      modalitats: Array.from(new Set(rows.map((row) => getModalitatKey(row.modalitat)).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      const activityStart = isValidDateString(row.dataInici) ? row.dataInici : "";
      const activityEnd = isValidDateString(row.dataFinal) ? row.dataFinal : activityStart;

      const inDateRange =
        (!activityStart && !activityEnd) ||
        ((!startDate || activityEnd >= startDate) && (!endDate || activityStart <= endDate));

      const matchesMonth = monthFilter === "all" || getMonthKey(row.dataInici) === monthFilter;
      const matchesCategory = categoryFilter === "all" || row.categoria === categoryFilter;
      const matchesDistrict = districtFilter === "all" || row.districte === districtFilter;
      const matchesManager = managerFilter === "all" || getManagerKey(row.encarregada) === managerFilter;
      const matchesModalitat = modalitatFilter === "all" || getModalitatKey(row.modalitat) === modalitatFilter;

      return inDateRange && matchesMonth && matchesCategory && matchesDistrict && matchesManager && matchesModalitat;
    });
  }, [rows, startDate, endDate, monthFilter, categoryFilter, districtFilter, managerFilter, modalitatFilter]);

  const idWebToActivity = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      if (row.idWeb && !map.has(row.idWeb)) {
        map.set(row.idWeb, row);
      }
    });
    return map;
  }, [rows]);

  const filteredIdWeb = useMemo(() => new Set(filteredRows.map((row) => row.idWeb).filter(Boolean)), [filteredRows]);

  const filteredInscripcions = useMemo(() => {
    return inscripcions.filter((row) => {
      if (!row.idWeb || !filteredIdWeb.has(row.idWeb)) return false;

      const activity = idWebToActivity.get(row.idWeb);
      if (!activity) return true;

      const matchesCategory = categoryFilter === "all" || activity.categoria === categoryFilter;
      const matchesDistrict = districtFilter === "all" || activity.districte === districtFilter;
      const matchesManager = managerFilter === "all" || getManagerKey(activity.encarregada) === managerFilter;
      const matchesModalitat = modalitatFilter === "all" || getModalitatKey(activity.modalitat) === modalitatFilter;

      return matchesCategory && matchesDistrict && matchesManager && matchesModalitat;
    });
  }, [inscripcions, filteredIdWeb, idWebToActivity, categoryFilter, districtFilter, managerFilter, modalitatFilter]);

  const categoryData = countBy(filteredRows, "categoria");
  const districtData = countBy(filteredRows, "districte");
  const managerData = countBy(filteredRows, "encarregada");
  const monthData = countBy(
    filteredRows
      .filter((row) => isValidDateString(row.dataInici))
      .map((row) => ({ mes: getMonthKey(row.dataInici) })),
    "mes"
  );

  const rowsWithoutMonth2026 = filteredRows.filter((row) => {
    const month = isValidDateString(row.dataInici) ? getMonthKey(row.dataInici) : "";
    return !month || !month.startsWith("2026-");
  });

  const inscriptionsByMonth = getInscriptionsByMonth(filteredInscripcions, idWebToActivity);
  const districtComparison = getDistrictActivityInscriptionComparison(filteredRows, filteredInscripcions, idWebToActivity);
  const topActivityInscriptions = getTopActivityInscriptions(filteredInscripcions, idWebToActivity);

  const dateLabel = `${startDate ? formatCompactDate(startDate) : "Inici"} – ${endDate ? formatCompactDate(endDate) : "Final"}`;

  function resetFilters() {
    setStartDate(initialRange.start && initialRange.start !== "—" ? initialRange.start : "");
    setEndDate(initialRange.end && initialRange.end !== "—" ? initialRange.end : "");
    setMonthFilter("all");
    setCategoryFilter("all");
    setDistrictFilter("all");
    setManagerFilter("all");
    setModalitatFilter("all");
  }

  async function exportDashboard(type) {
    if (!dashboardRef.current || exporting) return;

    setExporting(true);

    try {
      const node = dashboardRef.current;
      const fileBase = `dashboard-cma-${new Date().toISOString().slice(0, 10)}`;

      if (type === "jpg") {
        const dataUrl = await toJpeg(node, {
          quality: 0.96,
          backgroundColor: "#f7f7f5",
          pixelRatio: 2,
          cacheBust: true,
        });

        downloadDataUrl(dataUrl, `${fileBase}.jpg`);
      }

      if (type === "png") {
        const dataUrl = await toPng(node, {
          backgroundColor: "#f7f7f5",
          pixelRatio: 2,
          cacheBust: true,
        });

        downloadDataUrl(dataUrl, `${fileBase}.png`);
      }

      if (type === "pdf") {
        const dataUrl = await toPng(node, {
          backgroundColor: "#f7f7f5",
          pixelRatio: 2,
          cacheBust: true,
        });

        const width = node.offsetWidth;
        const height = node.offsetHeight;
        const pdf = new jsPDF({
          orientation: "landscape",
          unit: "px",
          format: [width, height],
        });

        pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
        pdf.save(`${fileBase}.pdf`);
      }
    } catch (err) {
      alert(`No s'ha pogut exportar el dashboard: ${err.message}`);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div ref={dashboardRef} className="dashboardExportArea">
      <Top
        title="Dashboard direcció"
        subtitle="Visió general de la gestió del programa: tipologies, territori, equips, calendari i inscripcions."
      >
        <div className="dashboardTopControls">
          <div className="todayPill">Avui · {todayLabel}</div>
          <div className="dateRangePill">📅 {dateLabel}</div>
        </div>
      </Top>

      <Barcelona2026Welcome rows={filteredRows} compact />

      <div className="dashboardFilterPanel">
        <div className="dashboardDateInputs">
          <label>
            <span>Data inici</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            <span>Data final</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>

        {filtersOpen && (
        <div className="dashboardSelectFilters">
          <label>
            <span>Mes</span>
            <select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
              <option value="all">Tots els mesos</option>
              {filterOptions.months.map((month) => (
                <option key={month} value={month}>
                  {formatMonth(month)}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Categoria</span>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="all">Totes les categories</option>
              {filterOptions.categories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </label>

          <label>
            <span>Districte</span>
            <select value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
              <option value="all">Tots els districtes</option>
              {filterOptions.districts.map((district) => (
                <option key={district} value={district}>{district}</option>
              ))}
            </select>
          </label>

          <label>
            <span>Encarregada</span>
            <select value={managerFilter} onChange={(e) => setManagerFilter(e.target.value)}>
              <option value="all">Totes</option>
              {filterOptions.managers.map((manager) => (
                <option key={manager.key} value={manager.key}>{manager.label}</option>
              ))}
            </select>
          </label>

          <label>
            <span>Modalitat</span>
            <select value={modalitatFilter} onChange={(e) => setModalitatFilter(e.target.value)}>
              <option value="all">Totes</option>
              {filterOptions.modalitats.map((modalitat) => (
                <option key={modalitat} value={modalitat}>Modalitat {modalitat}</option>
              ))}
            </select>
          </label>

        </div>
        )}

        <div className="dashboardFilterActions">
          <button
            type="button"
            className={`dashboardFilterToggle ${filtersOpen ? "open" : ""}`}
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
          >
            {filtersOpen ? "Amagar filtres" : "Més filtres"}
            {activeFilterCount > 0 && <span>{activeFilterCount}</span>}
          </button>
          <button className="resetDashboardFilters" type="button" onClick={resetFilters}>
            Reiniciar
          </button>
        </div>
      </div>

      <div className="stats dashboardStats">
        <KpiCard icon="🎟️" tone="blue" label="Passis" value={filteredRows.length} />
        <KpiCard icon="📄" tone="green" label="Propostes" value={uniqueCount(filteredRows, "id")} />
        <KpiCard icon="🌐" tone="purple" label="Activitats web" value={uniqueCount(filteredRows, "idWeb")} />
        <KpiCard icon="🏛️" tone="yellow" label="Espais" value={uniqueCount(filteredRows, "espai")} />
        <KpiCard icon="👥" tone="peach" label="Inscripcions" value={filteredInscripcions.length} />
      </div>

      <div className="dashboardTabs noExport" role="tablist" aria-label="Seccions del dashboard">
        {[
          ["resum", "Resum"],
          ["avui", "Avui"],
          ["territori", "Territori i espais"],
          ["public", "Públic"],
          ["control", "Control de dades", rowsWithoutMonth2026.length],
        ].map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={dashboardTab === id}
            className={dashboardTab === id ? "active" : ""}
            onClick={() => setDashboardTab(id)}
          >
            {label}
            {count > 0 && <span>{count}</span>}
          </button>
        ))}
      </div>

      {dashboardTab === "resum" && (
        <div className="dashboardChartsGrid">
          <TypeDonut title="Activitats per tipologia" data={categoryData} />
          <DistrictBars title="Activitats per districte" data={districtData} />
          <ManagerBars title="Activitats per encarregada" data={managerData} />
          <MonthBarChart title="Activitats per mes · 2026" data={monthData} />
        </div>
      )}

      {dashboardTab === "avui" && (
        <BarcelonaLivePanel rows={filteredRows} inscripcions={filteredInscripcions} />
      )}

      {dashboardTab === "territori" && (
        <div className="dashboardChartsGrid dashboardExtraGrid">
          <DistrictActivityGap title="Districtes amb més activitat i menys inscripció" data={districtComparison} />
          <CompactRankList title="Top 10 espais amb més passis" data={countBy(filteredRows, "espai")} icon="🏛️" totalLabel="Top 10 espais" />
          <CompactRankList title="Top 10 categories amb més pes" data={categoryData} icon="◔" totalLabel="Top 10 categories" />
        </div>
      )}

      {dashboardTab === "public" && (
        <div className="dashboardChartsGrid dashboardExtraGrid">
          <MonthActivityInscriptionChart
            title="Activitats vs inscripcions per mes"
            activitiesData={monthData}
            inscriptionsData={inscriptionsByMonth}
          />
          <CompactRankList title="Top 10 activitats amb més inscripcions" data={topActivityInscriptions} icon="👥" totalLabel="Top 10 activitats" />
        </div>
      )}

      {dashboardTab === "control" && rowsWithoutMonth2026.length === 0 && (
        <div className="dashboardEmptyTab">Totes les activitats tenen una data vàlida dins de 2026. No hi ha res a revisar.</div>
      )}

      {dashboardTab === "control" && rowsWithoutMonth2026.length > 0 && (
        <section className="dashboardAuditPanel">
          <div className="dashboardAuditHead">
            <div>
              <span>Control de dades</span>
              <h2>Activitats que no entren a “Activitats per mes · 2026”</h2>
            </div>
            <b>{rowsWithoutMonth2026.length} activitats</b>
          </div>
          <p>
            Aquestes activitats sí que entren al recompte general per tipologia, però no es poden col·locar
            dins el gràfic mensual de 2026 perquè no tenen data d’inici vàlida o no cauen dins de 2026.
          </p>
          <div className="dashboardAuditTableWrap">
            <table className="dashboardAuditTable">
              <thead>
                <tr>
                  <th>ID intern</th>
                  <th>Títol</th>
                  <th>Categoria</th>
                  <th>Encarregada</th>
                  <th>Districte</th>
                  <th>Data inici</th>
                </tr>
              </thead>
              <tbody>
                {rowsWithoutMonth2026.map((row, index) => (
                  <tr key={`${row.idIntern || row.idWeb || row.id || "sense-id"}-${index}`}>
                    <td>{row.idIntern || row.idWeb || row.id || "—"}</td>
                    <td>{row.titol || "Sense títol"}</td>
                    <td>{row.categoria || "—"}</td>
                    <td>{getManagerLabel(row.encarregada) || "—"}</td>
                    <td>{row.districte || "—"}</td>
                    <td>{row.dataInici || "Sense data"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}



function getInscriptionsByMonth(inscripcions, idWebToActivity) {
  const data = {};

  inscripcions.forEach((inscripcio) => {
    const activity = idWebToActivity.get(inscripcio.idWeb);
    const month = activity && isValidDateString(activity.dataInici) ? getMonthKey(activity.dataInici) : "Sense mes";
    data[month] = (data[month] || 0) + 1;
  });

  return data;
}

function getTopActivityInscriptions(inscripcions, idWebToActivity) {
  const data = {};

  inscripcions.forEach((inscripcio) => {
    const activity = idWebToActivity.get(inscripcio.idWeb);
    const label = activity?.titolWeb || activity?.titol || inscripcio.titolWeb || inscripcio.idWeb || "Sense activitat";
    data[label] = (data[label] || 0) + 1;
  });

  return data;
}

function getDistrictActivityInscriptionComparison(rows, inscripcions, idWebToActivity) {
  const activities = countBy(rows, "districte");
  const inscriptions = {};

  inscripcions.forEach((inscripcio) => {
    const activity = idWebToActivity.get(inscripcio.idWeb);
    const district = activity?.districte || "Sense dades";
    inscriptions[district] = (inscriptions[district] || 0) + 1;
  });

  return Object.keys(activities)
    .map((district) => {
      const activityCount = activities[district] || 0;
      const inscriptionCount = inscriptions[district] || 0;
      return {
        district,
        activityCount,
        inscriptionCount,
        gap: activityCount - inscriptionCount,
        ratio: inscriptionCount ? activityCount / inscriptionCount : activityCount,
      };
    })
    .sort((a, b) => b.activityCount - a.activityCount || b.gap - a.gap)
    .slice(0, 10);
}

function MonthActivityInscriptionChart({ title, activitiesData, inscriptionsData }) {
  const months = [
    ["2026-01", "Gen"],
    ["2026-02", "Feb"],
    ["2026-03", "Mar"],
    ["2026-04", "Abr"],
    ["2026-05", "Mai"],
    ["2026-06", "Jun"],
    ["2026-07", "Jul"],
    ["2026-08", "Ago"],
    ["2026-09", "Set"],
    ["2026-10", "Oct"],
    ["2026-11", "Nov"],
    ["2026-12", "Des"],
  ];

  const entries = months.map(([key, name]) => ({
    name,
    activitats: activitiesData[key] || 0,
    inscripcions: inscriptionsData[key] || 0,
  }));

  const totalActivities = entries.reduce((sum, item) => sum + item.activitats, 0);
  const totalInscriptions = entries.reduce((sum, item) => sum + item.inscripcions, 0);

  return (
    <ChartCard title={title} icon="↔" totalLabel={`${formatCount(totalActivities)} activitats · ${formatCount(totalInscriptions)} inscripcions`}>
      <div className="chartBody">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={entries} margin={{ top: 22, right: 16, bottom: 18, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
            <YAxis tickLine={false} axisLine={false} tickFormatter={formatAxisNumber} />
            <Tooltip formatter={formatTooltipNumber} />
            <Legend {...CHART_LEGEND_PROPS} />
            <Bar dataKey="activitats" name="Activitats" fill="#2f6fdd" radius={[8, 8, 0, 0]} />
            <Bar dataKey="inscripcions" name="Inscripcions" fill="#4aa79c" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function DistrictActivityGap({ title, data }) {
  const maxActivity = Math.max(...data.map((item) => item.activityCount), 1);
  const maxInscription = Math.max(...data.map((item) => item.inscriptionCount), 1);

  return (
    <ChartCard title={title} icon="⇣" totalLabel="Top districtes">
      <div className="districtGapList">
        {data.map((item) => (
          <div className="districtGapRow" key={item.district}>
            <div className="districtGapHeader">
              <strong>{formatDistrictName(item.district)}</strong>
              <span>{item.activityCount} activitats · {item.inscriptionCount} inscripcions</span>
            </div>
            <div className="districtGapBars">
              <i style={{ width: `${(item.activityCount / maxActivity) * 100}%` }} />
              <b style={{ width: `${(item.inscriptionCount / maxInscription) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

function KpiCard({ icon, tone, label, value }) {
  return (
    <div className="kpiCard">
      <div className={`kpiIcon ${tone}`}>{icon}</div>
      <div>
        <div className="kpiValue">{formatCount(value)}</div>
        <div className="kpiLabel">{label}</div>
      </div>
    </div>
  );
}

function ChartCard({ title, totalLabel, icon, children }) {
  return (
    <section className="chartCard">
      <div className="chartCardHeader">
        <div className="chartTitle">
          <span>{icon}</span>
          <h2>{title}</h2>
        </div>
        <span className="chartTotal">{totalLabel}</span>
      </div>

      {children}

      <button className="detailLink" type="button">
        Veure detall →
      </button>
    </section>
  );
}

function TypeDonut({ title, data, centerLabel = "activitats", totalLabel }) {
  const entries = toChartEntries(data, 8);
  const total = entries.reduce((sum, item) => sum + item.value, 0) || 1;
  const chartData = entries.map((item) => ({
    ...item,
    percent: Math.round((item.value / total) * 100),
  }));
  const displayNumber = (value) => Number(value) > 999 ? formatParticipationNumber(value) : value;

  const radius = 72;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <ChartCard title={title} icon="◔" totalLabel={totalLabel || `Total: ${displayNumber(total)} activitats`}>
      <div className="donutCardBody inscriptionsDonutBody">
        <div className="inscriptionsSvgDonutWrap">
          <svg
            className="inscriptionsSvgDonut"
            viewBox="0 0 220 220"
            aria-hidden="true"
            style={{
              width: 230,
              height: 230,
              display: "block",
              overflow: "visible",
              transform: "rotate(-90deg)",
            }}
          >
            <circle
              className="inscriptionsSvgDonutBase"
              cx="110"
              cy="110"
              r={radius}
              fill="none"
              stroke="#edf0f3"
              strokeWidth="34"
            />
            {chartData.map((item) => {
              const length = (item.value / total) * circumference;
              const dash = `${length} ${circumference - length}`;
              const strokeDashoffset = -offset;
              offset += length;

              return (
                <circle
                  key={item.name}
                  className="inscriptionsSvgDonutSegment"
                  cx="110"
                  cy="110"
                  r={radius}
                  fill="none"
                  stroke={item.color}
                  strokeWidth="34"
                  strokeLinecap="butt"
                  strokeDasharray={dash}
                  strokeDashoffset={strokeDashoffset}
                />
              );
            })}
          </svg>

          <div className="donutCenter inscriptionsSvgDonutCenter">
            <strong>{displayNumber(total)}</strong>
            <span>{centerLabel}</span>
          </div>
        </div>

        <div className="inscriptionsDonutLegend">
          {chartData.map((item) => (
            <div className="donutLegendRow" key={item.name}>
              <i style={{ background: item.color }} />
              <div className="donutLegendContent">
                <span>{item.name}</span>
                <div className="donutLegendStats">
                  <b>{displayNumber(item.value)}</b>
                  <em>{item.percent}%</em>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </ChartCard>
  );
}

function formatDistrictName(value) {
  return String(value || "")
    .replace(/^\d+\s*/, "")
    .replace(/([a-zàèéíïòóúüç])([A-ZÀÈÉÍÏÒÓÚÜÇ])/g, "$1 $2")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function DistrictYAxisTick({ x, y, payload }) {
  return (
    <text
      x={x}
      y={y}
      dy={4}
      textAnchor="end"
      fill="#555"
      fontSize={11}
      style={{
        whiteSpace: "nowrap",
      }}
    >
      {payload.value}
    </text>
  );
}

function DistrictBars({ title, data }) {
  const entries = toChartEntries(data, 12).map((item) => ({
    ...item,
    label: formatDistrictName(item.name),
  }));
  const total = entries.reduce((sum, item) => sum + item.value, 0);

  return (
    <ChartCard title={title} icon="▰" totalLabel={`Total: ${formatCount(total)} activitats`}>
      <div className="chartBody districtChartBody bossDistrictChartBody">
        <ResponsiveContainer width="100%" height={340}>
          <BarChart
            data={entries}
            layout="vertical"
            margin={{ top: 8, right: 18, bottom: 8, left: 0 }}
            barCategoryGap={8}
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" tickLine={false} axisLine={false} />
            <YAxis
              type="category"
              dataKey="label"
              width={170}
              tickLine={false}
              axisLine={false}
              interval={0}
              tick={<DistrictYAxisTick />}
            />
            <Tooltip />
            <Bar dataKey="value" fill="#2f6fdd" radius={[0, 7, 7, 0]} barSize={18} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function ManagerBars({ title, data }) {
  const entries = toChartEntries(data, 8);
  const total = entries.length;

  return (
    <ChartCard title={title} icon="♙" totalLabel={`Total: ${formatCount(total)} encarregades`}>
      <div className="chartBody">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={entries} margin={{ top: 22, right: 16, bottom: 18, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
            <YAxis tickLine={false} axisLine={false} />
            <Tooltip />
            <Bar dataKey="value" fill="#4aa79c" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function MonthBarChart({ title, data }) {
  const months = [
    ["2026-01", "Gen"],
    ["2026-02", "Feb"],
    ["2026-03", "Mar"],
    ["2026-04", "Abr"],
    ["2026-05", "Mai"],
    ["2026-06", "Jun"],
    ["2026-07", "Jul"],
    ["2026-08", "Ago"],
    ["2026-09", "Set"],
    ["2026-10", "Oct"],
    ["2026-11", "Nov"],
    ["2026-12", "Des"],
  ];

  const entries = months.map(([key, name]) => ({
    name,
    value: data[key] || 0,
  }));

  const total = entries.reduce((sum, item) => sum + item.value, 0);

  return (
    <ChartCard title={title} icon="▣" totalLabel={`Total: ${formatCount(total)} activitats`}>
      <div className="chartBody">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={entries} margin={{ top: 22, right: 16, bottom: 18, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
            <YAxis tickLine={false} axisLine={false} />
            <Tooltip />
            <Bar dataKey="value" fill="#2f6fdd" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

function Chart({ title, data }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const max = Math.max(...entries.map(([, v]) => v), 1);

  return (
    <div className="chart">
      <h2>{title}</h2>
      {entries.map(([name, value]) => (
        <div className="bar" key={name}>
          <span>{name}</span>
          <div><i style={{ width: `${(value / max) * 100}%` }} /></div>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}



function KpiCardClean({ label, value }) {
  return (
    <div className="kpiCard clean">
      <div>
        <div className="kpiValue">{formatCount(value)}</div>
        <div className="kpiLabel">{label}</div>
      </div>
    </div>
  );
}

function CompactRankList({ title, data, icon = "≡", totalLabel = "" }) {
  const entries = toChartEntries(data, 12);
  const max = Math.max(...entries.map((item) => item.value), 1);
  const total = entries.reduce((sum, item) => sum + item.value, 0);

  return (
    <ChartCard title={title} icon={icon} totalLabel={totalLabel || `Total: ${formatCount(total)}`}>
      <div className="compactRankList">
        {entries.map((item) => (
          <div className="compactRankRow" key={item.name}>
            <div className="compactRankTop">
              <span>{item.name || "Sense dades"}</span>
              <b>{formatCount(item.value)}</b>
            </div>
            <div className="compactRankTrack">
              <i style={{ width: `${(item.value / max) * 100}%`, background: item.color }} />
            </div>
          </div>
        ))}
      </div>
    </ChartCard>
  );
}

function ProcedenciaDistrictMap({ title, data }) {
  const districtData = Object.fromEntries(
    Object.entries(data).map(([key, value]) => [String(key).replace(/^\d+\s*/, ""), value])
  );

  return <DistrictOriginMap title={title} data={districtData} />;
}

function DistrictOriginMap({ title, data }) {
  const districts = [
    ["Ciutat Vella", "CV"],
    ["Eixample", "EX"],
    ["Sants-Montjuïc", "SM"],
    ["Les Corts", "LC"],
    ["Sarrià-Sant Gervasi", "SSG"],
    ["Gràcia", "GR"],
    ["Horta-Guinardó", "HG"],
    ["Nou Barris", "NB"],
    ["Sant Andreu", "SA"],
    ["Sant Martí", "ST"],
  ];

  function getValue(name) {
    const normalizedName = name.toLowerCase();
    const found = Object.entries(data).find(([key]) =>
      String(key).toLowerCase().includes(normalizedName) ||
      normalizedName.includes(String(key).toLowerCase())
    );

    return found ? found[1] : 0;
  }

  const total = districts.reduce((sum, [name]) => sum + getValue(name), 0);
  const max = Math.max(...districts.map(([name]) => getValue(name)), 1);

  return (
    <ChartCard title={title} icon="⌖" totalLabel={`Total: ${formatCount(total)} inscripcions`}>
      <div className="districtOriginMap">
        {districts.map(([name, short], index) => {
          const value = getValue(name);
          const intensity = value / max;

          return (
            <div
              key={name}
              className={`originDistrictCell od${index + 1}`}
              style={{ opacity: 0.28 + intensity * 0.72 }}
              title={`${name}: ${value}`}
            >
              <strong>{short}</strong>
              <span>{value}</span>
              <small>{name}</small>
            </div>
          );
        })}
      </div>
    </ChartCard>
  );
}


function SameDistrictDonut({ rows }) {
  const [selectedDistrict, setSelectedDistrict] = useState("global");

  const districtOptions = useMemo(() => {
    return Array.from(
      new Set(
        rows
          .map((row) => row.procedenciaDistricte)
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b, "ca"))
      )
    );
  }, [rows]);

  const scopedRows = useMemo(() => {
    if (selectedDistrict === "global") return rows;

    const selected = normalizeDistrictForCompare(selectedDistrict);

    return rows.filter((row) => {
      const origen = normalizeDistrictForCompare(row.procedenciaDistricte);
      return origen === selected || origen.includes(selected) || selected.includes(origen);
    });
  }, [rows, selectedDistrict]);

  const data = sameDistrictData(scopedRows);
  const same = data["Mateix districte"] || 0;
  const different = data["Districte diferent"] || 0;
  const noData = data["Sense dades"] || 0;
  const withData = same + different;
  const percent = withData ? Math.round((same / withData) * 100) : 0;

  const title =
    selectedDistrict === "global"
      ? "Visió global"
      : `Procedència: ${selectedDistrict}`;

  return (
    <ChartCard
      title="Mateix districte vs districte diferent"
      icon="⇄"
      totalLabel={`${scopedRows.length} inscripcions`}
    >
      <div className="sameDistrictControls">
        <label>
          <span>Analitzar procedència</span>
          <select value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)}>
            <option value="global">Global · tots els districtes</option>
            {districtOptions.map((district) => (
              <option key={district} value={district}>
                {district}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="sameDistrictSummary">
        <div>
          <strong>{percent}%</strong>
          <span>{title}</span>
        </div>
        <p>
          {selectedDistrict === "global"
            ? "Compara el districte de procedència de totes les persones inscrites amb el districte on es fa cada activitat."
            : `De les ${scopedRows.length} inscripcions procedents de ${selectedDistrict}, ${same} van a activitats del mateix districte i ${different} a altres districtes.`}
          {noData > 0 ? ` Hi ha ${noData} registres sense dades completes.` : ""}
        </p>
      </div>

      <div className="sameDistrictMiniStats">
        <div>
          <strong>{same}</strong>
          <span>mateix districte</span>
        </div>
        <div>
          <strong>{different}</strong>
          <span>districte diferent</span>
        </div>
        <div>
          <strong>{noData}</strong>
          <span>sense dades</span>
        </div>
      </div>

      <TypeDonut title="" data={data} />
    </ChartCard>
  );
}


function InscripcionsView({ inscripcions }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const filtered = useMemo(() => {
    return inscripcions.filter((row) => {
      const text = [
        row.id,
        row.idIntern,
        row.idWeb,
        row.titolWeb,
        row.categoria,
        row.districteActivitat,
        row.nom,
        row.cognom,
        row.codiPostal,
        row.procedenciaDistricte,
        row.ciutat,
        row.genere,
        row.esArquitecte,
        row.comEnsConeix,
      ].join(" ").toLowerCase();

      const architectText = row.esArquitecte.toLowerCase();

      const matchesQuery = text.includes(query.toLowerCase());
      const matchesFilter =
        filter === "all" ||
        (filter === "arquitectes" && (architectText.includes("yes") || architectText.includes("sí") || architectText.includes("si"))) ||
        (filter === "bcn" && row.ciutat.toLowerCase().includes("barcelona")) ||
        (filter === "senseProcedencia" && !row.procedenciaDistricte);

      return matchesQuery && matchesFilter;
    });
  }, [inscripcions, query, filter]);

  const totalEntrades = filtered.reduce((sum, row) => sum + (row.entrades || 0), 0);
  const architectData = {
    "Arquitectes": filtered.filter((row) => {
      const text = row.esArquitecte.toLowerCase();
      return text.includes("yes") || text.includes("sí") || text.includes("si");
    }).length,
    "No arquitectes / sense resposta": filtered.filter((row) => {
      const text = row.esArquitecte.toLowerCase();
      return !(text.includes("yes") || text.includes("sí") || text.includes("si"));
    }).length,
  };

  return (
    <>
      <Top
        title="Dades inscripcions"
        subtitle="Visió de les persones inscrites: entrades, perfils, origen del públic i canals d’arribada."
      />

      <div className="stats dashboardStats">
        <KpiCard icon="👥" tone="blue" label="Inscripcions" value={filtered.length} />
        <KpiCardClean label="Entrades" value={totalEntrades} />
        <KpiCard icon="🌐" tone="purple" label="Activitats web" value={uniqueCount(filtered, "idWeb")} />
        <KpiCard icon="📍" tone="yellow" label="Districtes activitat" value={uniqueCount(filtered, "districteActivitat")} />
        <KpiCard icon="⌖" tone="peach" label="Districtes origen" value={uniqueCount(filtered, "procedenciaDistricte")} />
      </div>

      <div className="toolbar activitiesToolbar">
        <div className="activitySearchRow">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar per activitat, nom, procedència, ciutat, districte..."
          />
          <div className="resultsCounter">
            <strong>{formatCount(filtered.length)}</strong>
            <span>{filtered.length === 1 ? "inscripció" : "inscripcions"}</span>
          </div>
        </div>

        <div className="activityFiltersRow">
          <div className="chips">
            {[
              { id: "all", label: "Tot" },
              { id: "arquitectes", label: "Arquitectes" },
              { id: "bcn", label: "Barcelona" },
              { id: "senseProcedencia", label: "Sense procedència" },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setFilter(item.id)}
                className={filter === item.id ? "selected" : ""}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="dashboardChartsGrid inscriptionsChartsGrid">
        <TypeDonut title="Inscripcions per categoria" data={countBy(filtered, "categoria")} />
        <TypeDonut title="Perfil arquitecte" data={architectData} />
        <TypeDonut title="Gènere" data={countBy(filtered, "genere")} />
        <DistrictBars title="Inscripcions per districte de l’activitat" data={countBy(filtered, "districteActivitat")} />
        <CompactRankList title="Com ens han conegut?" data={countBy(filtered, "comEnsConeix")} icon="↗" totalLabel={`${filtered.length} respostes`} />
        <CompactRankList title="Inscripcions per ciutat" data={countBy(filtered, "ciutat")} icon="⌂" totalLabel={`${filtered.length} inscripcions`} />
        <ManagerBars title="Procedència per districte dels participants" data={countBy(filtered, "procedenciaDistricte")} />
        <SameDistrictDonut rows={filtered} />
      </div>
    </>
  );
}


async function loadClippingTable(table, select) {
  if (!CLIPPING_SUPABASE_URL || !CLIPPING_SUPABASE_KEY) {
    throw new Error("Falten les variables VITE_CLIPPING_SUPABASE_URL i VITE_CLIPPING_SUPABASE_KEY.");
  }

  const rows = [];
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    const url = `${CLIPPING_SUPABASE_URL.replace(/\/$/, "")}/rest/v1/${table}?select=${encodeURIComponent(select)}&order=created_at.desc&limit=${pageSize}&offset=${offset}`;
    const response = await fetch(url, {
      headers: {
        apikey: CLIPPING_SUPABASE_KEY,
        Authorization: `Bearer ${CLIPPING_SUPABASE_KEY}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Error carregant ${table}: ${response.status}`);
    }

    const data = await response.json();
    rows.push(...(Array.isArray(data) ? data : []));

    if (!Array.isArray(data) || data.length < pageSize) break;
  }

  return rows;
}

// ===== Clipping · mateixes dades i criteris que l'app clipping-capitalitat =====

const CLIPPING_ESTATS = {
  pendent: "Per revisar",
  revisat: "Automàtica",
  validat: "Revisada",
  arxivat: "Descartada",
};
const CLIPPING_COMPTEN = "__compten";
const CLIPPING_TIPUS = { PREMSA: "Premsa", ONLINE: "Online", TV: "TV", RADIO: "Ràdio", REVISTA: "Revista", PENDENT: "Sense tipus" };
const CLIPPING_IMPORTANCIA = { alta: "Alta", mitjana: "Mitjana", baixa: "Baixa" };
const CLIPPING_MESOS = ["gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre"];
const CLIPPING_PREFIX_MES = { gen: 0, ene: 0, jan: 0, feb: 1, mar: 2, abr: 3, apr: 3, mai: 4, may: 4, jun: 5, jul: 6, ago: 7, aug: 7, set: 8, sep: 8, oct: 9, nov: 10, des: 11, dic: 11, dec: 11 };

/** Compten als informes les notícies classificades (automàticament o per una persona), com a l'app. */
function clippingCompta(impact) {
  return impact.status === "revisat" || impact.status === "validat";
}

function clippingEstatLabel(status) {
  return CLIPPING_ESTATS[status] || "Per revisar";
}

function netejaTitolRecull(title) {
  return String(title ?? "")
    .replace(/\b([ld])_(?=\w)/gi, "$1'")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function periodeDeTitolRecull(titol, referencia = new Date()) {
  const text = netejaTitolRecull(titol)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’‘´`]/g, "'")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  const match = text.match(
    /(?:l')?(\d{1,2})(?:\s+(?:de |d')?([a-z]{3,}))?\s+(?:al|a|fins al|fins a)\s+(?:l')?(\d{1,2})\s+(?:de |d')?([a-z]{3,})(?:\s+(?:de |del )?(\d{4}))?/,
  );
  if (!match) return null;
  const mesDe = (paraula) => (paraula ? CLIPPING_PREFIX_MES[paraula.slice(0, 3)] : undefined);
  const dia1 = Number(match[1]);
  const dia2 = Number(match[3]);
  const mes2 = mesDe(match[4]);
  if (mes2 === undefined) return null;
  let mes1 = mesDe(match[2]) ?? mes2;
  if (match[2] === undefined && dia1 > dia2) mes1 = (mes2 + 11) % 12;
  let any = match[5] ? Number(match[5]) : referencia.getFullYear();
  if (!match[5]) {
    const limit = new Date(referencia.getTime() + 45 * 24 * 3600 * 1000);
    if (new Date(any, mes2, dia2) > limit) any -= 1;
  }
  const fi = new Date(any, mes2, dia2);
  const inici = new Date(mes1 > mes2 ? any - 1 : any, mes1, dia1);
  if (Number.isNaN(inici.getTime()) || Number.isNaN(fi.getTime()) || dia1 > 31 || dia2 > 31) return null;
  return { inici, fi };
}

function periodeRecull(recull) {
  const dataDb = (value) => {
    const match = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
  };
  const inici = dataDb(recull.period_start);
  const fi = dataDb(recull.period_end);
  if (inici && fi) return { inici, fi };
  return periodeDeTitolRecull(recull.title, recull.created_at ? new Date(recull.created_at) : new Date());
}

function etiquetaPeriodeRecull({ inici, fi }) {
  const deMes = (mes) => (/^[aeiou]/.test(CLIPPING_MESOS[mes]) ? `d’${CLIPPING_MESOS[mes]}` : `de ${CLIPPING_MESOS[mes]}`);
  const del = (dia) => (dia === 1 || dia === 11 ? `De l’${dia}` : `Del ${dia}`);
  const al = (dia) => (dia === 1 || dia === 11 ? `a l’${dia}` : `al ${dia}`);
  if (inici.getMonth() === fi.getMonth() && inici.getFullYear() === fi.getFullYear()) {
    return `${del(inici.getDate())} ${al(fi.getDate())} ${deMes(fi.getMonth())}`;
  }
  return `${del(inici.getDate())} ${deMes(inici.getMonth())} ${al(fi.getDate())} ${deMes(fi.getMonth())}`;
}

/** Prepara els reculls com a l'app: nom pel període, mes i ordre del més recent al més antic. */
function prepareClippingReculls(rows) {
  const reculls = rows.map((recull) => {
    const periode = periodeRecull(recull);
    const mes = periode ? `${periode.inici.getFullYear()}-${String(periode.inici.getMonth() + 1).padStart(2, "0")}` : "";
    return {
      ...recull,
      periode,
      nom: periode ? etiquetaPeriodeRecull(periode) : netejaTitolRecull(recull.title) || "Recull sense títol",
      mes,
      ordre: periode ? periode.inici.getTime() : null,
    };
  });
  reculls.sort((a, b) => {
    if (a.ordre !== b.ordre) {
      if (a.ordre === null) return 1;
      if (b.ordre === null) return -1;
      return b.ordre - a.ordre;
    }
    return String(b.created_at || "").localeCompare(String(a.created_at || ""));
  });
  const vegades = reculls.reduce((acc, recull) => ({ ...acc, [recull.nom]: (acc[recull.nom] || 0) + 1 }), {});
  reculls.forEach((recull) => {
    if (vegades[recull.nom] > 1 && recull.created_at) {
      recull.nom = `${recull.nom} · importat el ${new Date(recull.created_at).toLocaleDateString("ca-ES")}`;
    }
  });
  return reculls;
}

function decodeClippingText(value) {
  return String(value ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function clippingNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/** Valor econòmic: AVE (premsa, ràdio, TV) + valor online mensual. Abast: lectors, oients i audiència online mensual. */
function prepareClippingImpacts(rows, reculls) {
  const recullById = new Map(reculls.map((recull) => [recull.id, recull]));
  return rows
    .filter((impact) => impact.campaign !== "Sistema")
    .map((impact) => {
      const recull = recullById.get(impact.recull_id);
      return {
        ...impact,
        title: decodeClippingText(impact.title),
        estatLabel: clippingEstatLabel(impact.status),
        compta: clippingCompta(impact),
        tipusLabel: CLIPPING_TIPUS[impact.media_type] || "Sense tipus",
        importanciaLabel: CLIPPING_IMPORTANCIA[impact.importance] || "Mitjana",
        campanya: impact.campaign || "Sense campanya",
        mitja: impact.media_name || "Pendent de revisar",
        territori: impact.territory || "—",
        idioma: impact.language || "—",
        recullNom: recull?.nom || "Recull importat",
        mes: recull?.mes || "",
        valor: clippingNumber(impact.ave) + clippingNumber(impact.economic_monthly),
        abast: clippingNumber(impact.ots) + clippingNumber(impact.amd) + clippingNumber(impact.audience_monthly),
      };
    });
}

const CLIPPING_FILTER_DIMENSIONS = [
  { key: "estat", label: "Estat", get: (row) => row.estatLabel },
  { key: "recull", label: "Recull", get: (row) => row.recullNom },
  { key: "mes", label: "Mes", get: (row) => row.mes || "Sense data", display: (value) => (value === "Sense data" ? value : formatMonth(value)) },
  { key: "campanya", label: "Campanya", get: (row) => row.campanya },
  { key: "tipus", label: "Tipus de mitjà", get: (row) => row.tipusLabel },
  { key: "mitja", label: "Mitjà", get: (row) => row.mitja },
  { key: "importancia", label: "Importància", get: (row) => row.importanciaLabel },
  { key: "territori", label: "Territori", get: (row) => row.territori },
  { key: "idioma", label: "Idioma", get: (row) => row.idioma },
];
const CLIPPING_DIMENSION_BY_KEY = Object.fromEntries(CLIPPING_FILTER_DIMENSIONS.map((dimension) => [dimension.key, dimension]));

function matchesClippingFilters(row, filters, skipKey) {
  return CLIPPING_FILTER_DIMENSIONS.every(({ key, get }) => {
    if (key === skipKey) return true;
    const value = filters[key];
    if (!value) return true;
    if (key === "estat" && value === CLIPPING_COMPTEN) return row.compta;
    return get(row) === value;
  });
}

function measureClipping(rows, metric) {
  if (metric === "valor") return rows.reduce((sum, row) => sum + row.valor, 0);
  if (metric === "abast") return rows.reduce((sum, row) => sum + row.abast, 0);
  return rows.length;
}

function groupClipping(rows, dimensionKey, metric) {
  const dimension = CLIPPING_DIMENSION_BY_KEY[dimensionKey];
  const groups = new Map();
  rows.forEach((row) => {
    const key = dimension.get(row) || "—";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  return Array.from(groups.entries())
    .map(([key, groupRows]) => ({ key, value: measureClipping(groupRows, metric) }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
}

function formatClippingValue(value, metric) {
  if (metric === "valor") return value.toLocaleString("ca-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  if (metric === "abast") {
    if (value >= 1_000_000) return `${(Math.round(value / 100_000) / 10).toLocaleString("ca-ES")} M`;
    if (value >= 10_000) return `${Math.round(value / 1000).toLocaleString("ca-ES")} mil`;
  }
  return value.toLocaleString("ca-ES");
}

// ===== Inscripcions · procedència i perfil amb filtres creuats =====

const INSCRIPCIONS_FILTER_DIMENSIONS = [
  { key: "estat", label: "Estat", get: (row) => row.estatLabel },
  { key: "categoria", label: "Tipologia", get: (row) => row.categoria },
  { key: "ambit", label: "Procedència", get: (row) => row.ambit },
  { key: "zona", label: "Zona", get: (row) => row.zona, display: (value, rows) => rows.find((row) => row.zona === value)?.zonaNom || value },
  { key: "genere", label: "Gènere", get: (row) => row.genereText },
  { key: "arquitecte", label: "Arquitecte/a", get: (row) => row.esArquitecte },
  { key: "canal", label: "Com ens ha conegut", get: (row) => row.comEnsConeix },
  { key: "idioma", label: "Idioma", get: (row) => row.idioma },
  { key: "mes", label: "Mes de la sessió", get: (row) => row.mesSessio || "Sense data", display: (value) => (value === "Sense data" ? value : formatMonth(value)) },
  { key: "activitat", label: "Activitat", get: (row) => row.titolWeb },
];

const INSCRIPCIONS_DIMENSION_BY_KEY = Object.fromEntries(INSCRIPCIONS_FILTER_DIMENSIONS.map((dimension) => [dimension.key, dimension]));

const ESTAT_CONFIRMADES = "__confirmades";

function matchesInscripcioFilters(row, filters, skipKey = "") {
  return Object.entries(filters).every(([key, value]) => {
    if (!value || key === skipKey) return true;
    if (key === "estat" && value === ESTAT_CONFIRMADES) return isInscripcioConfirmada(row);
    const dimension = INSCRIPCIONS_DIMENSION_BY_KEY[key];
    return dimension ? dimension.get(row) === value : true;
  });
}

function measureInscripcions(rows, metric) {
  if (metric === "entrades") return rows.reduce((sum, row) => sum + (row.entrades || 0), 0);
  if (metric === "persones") return new Set(rows.map((row) => row.persona).filter(Boolean)).size;
  return rows.length;
}

function groupInscripcions(rows, getKey, metric) {
  const groups = new Map();
  rows.forEach((row) => {
    const key = getKey(row) || "Sense dada";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });
  return Array.from(groups.entries())
    .map(([key, items]) => ({ key, value: measureInscripcions(items, metric) }))
    .sort((a, b) => b.value - a.value);
}

function formatShare(value, total, mode, formatValue = (number) => number.toLocaleString("ca-ES")) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  const pctText = `${pct.toLocaleString("ca-ES", { maximumFractionDigits: pct < 10 ? 1 : 0 })}%`;
  if (mode === "pct") return pctText;
  if (mode === "n") return formatValue(value);
  return `${pctText} · ${formatValue(value)}`;
}

function InscripcionsBarsCard({ title, dimensionKey, items: rawItems, total, selected, onSelect, mode, limit = 10, labelFor = (key) => key, tone = "blue", formatValue, sortItems }) {
  const [expanded, setExpanded] = useState(false);
  const items = sortItems ? sortItems(rawItems) : rawItems;
  const visible = expanded ? items : items.slice(0, limit);
  const max = Math.max(...items.map((item) => item.value), 1);

  return (
    <section className={`inscBarsCard ${selected ? "hasSelection" : ""}`}>
      <header>
        <h3>{title}</h3>
        {selected ? (
          <button type="button" className="inscClear" onClick={() => onSelect(dimensionKey, "")}>Treure filtre ×</button>
        ) : (
          <span>{items.length} opcions</span>
        )}
      </header>
      <div className="inscBars">
        {visible.map((item) => {
          const isSelected = selected === item.key;
          return (
            <button
              type="button"
              key={item.key}
              className={`inscBar ${isSelected ? "selected" : ""} ${selected && !isSelected ? "dimmed" : ""}`}
              onClick={() => onSelect(dimensionKey, isSelected ? "" : item.key)}
              title={`${labelFor(item.key)} · ${formatShare(item.value, total, "both", formatValue)}`}
            >
              <span className="inscBarLabel">{labelFor(item.key)}</span>
              <span className="inscBarValue">{formatShare(item.value, total, mode, formatValue)}</span>
              <span className={`inscBarTrack ${tone}`}><i style={{ width: `${(item.value / max) * 100}%` }} /></span>
            </button>
          );
        })}
        {items.length === 0 && <p className="inscEmpty">Cap dada amb aquests filtres.</p>}
      </div>
      {items.length > limit && (
        <button type="button" className="inscMore" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Mostrar menys" : `Veure totes (${items.length})`}
        </button>
      )}
    </section>
  );
}

function ProcedenciaLeafletMap({ values, zones, selectedZone, onSelectZone, metricLabel }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const [geo, setGeo] = useState(null);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [extent, setExtent] = useState("bcn");

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadLeafletAssets(), fetch("/data/geo/districtes-bcn.json").then((response) => response.json())])
      .then(([L, geojson]) => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        const map = L.map(containerRef.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true });
        const base = getMapBaseLayer("positron");
        L.tileLayer(base.url, { attribution: base.attribution, maxZoom: 18, maxNativeZoom: base.maxNativeZoom || 18 }).addTo(map);
        map.setView([41.395, 2.165], 12);
        mapRef.current = map;
        setGeo(geojson);
        setReady(true);
      })
      .catch((error) => setMapError(error.message || String(error)));
    return () => {
      cancelled = true;
      if (mapRef.current) {
        try {
          mapRef.current.stop();
          mapRef.current.remove();
        } catch (error) {
          console.warn(error);
        }
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const L = window.L;
    if (!ready || !map || !L || !geo) return;

    if (layerRef.current) layerRef.current.remove();
    const group = L.layerGroup().addTo(map);
    layerRef.current = group;

    const districtValues = geo.features.map((feature) => values[`bcn:${feature.properties.nom}`] || 0);
    const maxDistrict = Math.max(...districtValues, 1);
    const pointKeys = Object.keys(zones).filter((key) => zones[key].lat && (values[key] || 0) > 0);
    const maxPoint = Math.max(...pointKeys.map((key) => values[key] || 0), 1);
    const colorFor = (ratio) => {
      const stops = [[232, 243, 252], [127, 200, 248], [90, 169, 230], [31, 120, 183], [17, 62, 110]];
      const position = Math.min(0.999, Math.max(0, ratio)) * (stops.length - 1);
      const index = Math.floor(position);
      const t = position - index;
      const a = stops[index];
      const b = stops[index + 1];
      return `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * t)).join(",")})`;
    };

    geo.features.forEach((feature) => {
      const key = `bcn:${feature.properties.nom}`;
      const value = values[key] || 0;
      const isSelected = selectedZone === key;
      const layer = L.geoJSON(feature, {
        style: {
          color: isSelected ? "#111" : "#ffffff",
          weight: isSelected ? 3 : 1.5,
          fillColor: colorFor(Math.sqrt(value / maxDistrict)),
          fillOpacity: selectedZone && !isSelected ? 0.35 : 0.85,
        },
      });
      layer.bindTooltip(`<strong>${feature.properties.nom}</strong><br>${value.toLocaleString("ca-ES")} ${metricLabel}`, { sticky: true });
      layer.on("click", () => onSelectZone(isSelected ? "" : key));
      layer.on("mouseover", (event) => event.target.setStyle({ weight: 3, color: "#111" }));
      layer.on("mouseout", (event) => event.target.setStyle({ weight: isSelected ? 3 : 1.5, color: isSelected ? "#111" : "#ffffff" }));
      layer.addTo(group);
    });

    pointKeys.forEach((key) => {
      const zone = zones[key];
      const value = values[key] || 0;
      const isSelected = selectedZone === key;
      const radius = 4 + Math.sqrt(value / maxPoint) * 22;
      const circle = L.circleMarker([zone.lat, zone.lon], {
        radius,
        color: isSelected ? "#111" : "#ffffff",
        weight: isSelected ? 3 : 1.5,
        fillColor: zone.ambit === "Resta d'Espanya" ? "#cdb4db" : "#ff6392",
        fillOpacity: selectedZone && !isSelected ? 0.3 : 0.75,
      });
      circle.bindTooltip(`<strong>${zone.nom}</strong><br>${zone.ambit}<br>${value.toLocaleString("ca-ES")} ${metricLabel}`);
      circle.on("click", () => onSelectZone(isSelected ? "" : key));
      circle.addTo(group);
    });
  }, [ready, geo, values, zones, selectedZone, onSelectZone, metricLabel]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (extent === "bcn") map.setView([41.395, 2.165], 12);
    if (extent === "cat") map.setView([41.75, 1.75], 8);
    if (extent === "esp") map.setView([40.2, -3.5], 6);
  }, [extent, ready]);

  return (
    <div className="inscMapWrap">
      <div className="inscMapControls">
        {[
          ["bcn", "Barcelona"],
          ["cat", "Catalunya"],
          ["esp", "Espanya"],
        ].map(([id, label]) => (
          <button key={id} type="button" className={extent === id ? "active" : ""} onClick={() => setExtent(id)}>
            {label}
          </button>
        ))}
      </div>
      <div ref={containerRef} className="inscMap" />
      {mapError && <div className="inscMapError">No s'ha pogut carregar el mapa: {mapError}</div>}
      <div className="inscMapLegend">
        <span><i className="legendDistrict" /> Districtes de Barcelona</span>
        <span><i className="legendCat" /> Municipis de Catalunya</span>
        <span><i className="legendEsp" /> Províncies de la resta d'Espanya</span>
      </div>
    </div>
  );
}

function InscripcionsMapView({ rows, meta }) {
  const [filters, setFilters] = useState({ estat: ESTAT_CONFIRMADES });
  const [mode, setMode] = useState("both");
  const [metric, setMetric] = useState("inscripcions");

  const setFilter = useCallback((key, value) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === "ambit" && value && current.zona && !rows.some((row) => row.zona === current.zona && row.ambit === value)) next.zona = "";
      return next;
    });
  }, [rows]);

  const selectZone = useCallback((zone) => setFilter("zona", zone), [setFilter]);

  const filtered = useMemo(() => rows.filter((row) => matchesInscripcioFilters(row, filters)), [rows, filters]);
  const total = measureInscripcions(filtered, metric);
  const metricLabel = metric === "entrades" ? "entrades" : metric === "persones" ? "persones" : "inscripcions";

  const groupsFor = useCallback(
    (key) => {
      const dimension = INSCRIPCIONS_DIMENSION_BY_KEY[key];
      const scoped = rows.filter((row) => matchesInscripcioFilters(row, filters, key));
      return { items: groupInscripcions(scoped, dimension.get, metric), total: measureInscripcions(scoped, metric) };
    },
    [rows, filters, metric]
  );

  const zoneValues = useMemo(() => {
    const scoped = rows.filter((row) => matchesInscripcioFilters(row, filters, "zona"));
    return Object.fromEntries(groupInscripcions(scoped, (row) => row.zona, metric).map((item) => [item.key, item.value]));
  }, [rows, filters, metric]);

  const zoneLabel = (key) => meta.zones?.[key]?.nom || key;

  const kpis = useMemo(() => {
    const people = new Set(filtered.map((row) => row.persona).filter(Boolean));
    const bcn = filtered.filter((row) => row.ambit === "Barcelona").length;
    const withArch = filtered.filter((row) => row.esArquitecte === "Sí" || row.esArquitecte === "No");
    const arch = withArch.filter((row) => row.esArquitecte === "Sí").length;
    return {
      inscripcions: filtered.length,
      entrades: filtered.reduce((sum, row) => sum + (row.entrades || 0), 0),
      persones: people.size,
      activitats: new Set(filtered.map((row) => row.idWeb || row.titolWeb)).size,
      bcnPct: filtered.length ? (bcn / filtered.length) * 100 : 0,
      archPct: withArch.length ? (arch / withArch.length) * 100 : 0,
      repeticio: people.size ? filtered.length / people.size : 0,
    };
  }, [filtered]);

  const activeFilters = Object.entries(filters).filter(([, value]) => value);
  const exportat = meta.exportat ? new Date(meta.exportat).toLocaleString("ca-ES", { dateStyle: "long", timeStyle: "short" }) : "";
  const dimensionCard = (key, title, extra = {}) => {
    const { items, total: cardTotal } = groupsFor(key);
    return (
      <InscripcionsBarsCard
        key={key}
        title={title}
        dimensionKey={key}
        items={items}
        total={cardTotal}
        selected={filters[key] && filters[key] !== ESTAT_CONFIRMADES ? filters[key] : ""}
        onSelect={setFilter}
        mode={mode}
        {...extra}
      />
    );
  };

  return (
    <div className="inscView">
      <Top
        title="Inscripcions"
        subtitle={`Procedència i perfil de les persones inscrites a l'eina web${exportat ? ` · exportació del ${exportat}` : ""}. Dades anonimitzades.`}
      />

      <div className="inscFilterPanel">
        <div className="inscFilterSelects">
          <label>
            <span>Estat</span>
            <select value={filters.estat || ""} onChange={(event) => setFilter("estat", event.target.value)}>
              <option value={ESTAT_CONFIRMADES}>Confirmades (confirmada o promocionada)</option>
              <option value="">Totes</option>
              {Object.values(INSCRIPCIO_ESTATS).filter((label) => label !== "Altres").map((label) => (
                <option key={label} value={label}>{label}</option>
              ))}
            </select>
          </label>
          {["categoria", "ambit", "genere", "arquitecte", "canal", "idioma", "mes"].map((key) => {
            const dimension = INSCRIPCIONS_DIMENSION_BY_KEY[key];
            const { items } = groupsFor(key);
            return (
              <label key={key}>
                <span>{dimension.label}</span>
                <select value={filters[key] || ""} onChange={(event) => setFilter(key, event.target.value)}>
                  <option value="">Tots</option>
                  {items
                    .slice()
                    .sort((a, b) => (key === "mes" ? a.key.localeCompare(b.key) : 0))
                    .map((item) => (
                      <option key={item.key} value={item.key}>
                        {dimension.display ? dimension.display(item.key, rows) : item.key} ({item.value.toLocaleString("ca-ES")})
                      </option>
                    ))}
                </select>
              </label>
            );
          })}
        </div>

        <div className="inscFilterRow">
          <div className="inscSegment" role="group" aria-label="Què es compta">
            <span>Comptar</span>
            {[
              ["inscripcions", "Inscripcions"],
              ["entrades", "Entrades"],
              ["persones", "Persones úniques"],
            ].map(([id, label]) => (
              <button key={id} type="button" className={metric === id ? "active" : ""} onClick={() => setMetric(id)}>{label}</button>
            ))}
          </div>
          <div className="inscSegment" role="group" aria-label="Vista">
            <span>Vista</span>
            {[
              ["both", "% i nº"],
              ["pct", "%"],
              ["n", "Nº"],
            ].map(([id, label]) => (
              <button key={id} type="button" className={mode === id ? "active" : ""} onClick={() => setMode(id)}>{label}</button>
            ))}
          </div>
        </div>

        <div className="inscActive">
          <span>
            Mostrant <b>{filtered.length.toLocaleString("ca-ES")}</b> de {rows.length.toLocaleString("ca-ES")} inscripcions · Clica una barra o una zona del mapa per filtrar
          </span>
          {activeFilters.map(([key, value]) => {
            const dimension = INSCRIPCIONS_DIMENSION_BY_KEY[key];
            const label = value === ESTAT_CONFIRMADES ? "Confirmades" : key === "zona" ? zoneLabel(value) : dimension?.display ? dimension.display(value, rows) : value;
            return (
              <button key={key} type="button" className="inscChip" onClick={() => setFilter(key, "")}>
                {dimension?.label}: {label} <b>×</b>
              </button>
            );
          })}
          {activeFilters.length > 1 && (
            <button type="button" className="inscChip clear" onClick={() => setFilters({})}>Netejar tot</button>
          )}
        </div>
      </div>

      <div className="inscKpis">
        <div className="inscKpi main"><span>Inscripcions</span><strong>{kpis.inscripcions.toLocaleString("ca-ES")}</strong><small>{kpis.entrades.toLocaleString("ca-ES")} entrades</small></div>
        <div className="inscKpi"><span>Persones úniques</span><strong>{kpis.persones.toLocaleString("ca-ES")}</strong><small>{kpis.repeticio.toLocaleString("ca-ES", { maximumFractionDigits: 2 })} inscripcions per persona</small></div>
        <div className="inscKpi"><span>Activitats</span><strong>{kpis.activitats.toLocaleString("ca-ES")}</strong><small>amb inscripcions</small></div>
        <div className="inscKpi"><span>Des de Barcelona</span><strong>{kpis.bcnPct.toLocaleString("ca-ES", { maximumFractionDigits: 0 })}%</strong><small>segons el codi postal</small></div>
        <div className="inscKpi"><span>Arquitectes</span><strong>{kpis.archPct.toLocaleString("ca-ES", { maximumFractionDigits: 0 })}%</strong><small>de qui ho ha respost</small></div>
      </div>

      <div className="inscMapGrid">
        <section className="inscMapCard">
          <header>
            <h3>Mapa de procedència</h3>
            <span>{filters.zona ? `Filtrant per ${zoneLabel(filters.zona)} · torna a clicar per treure-ho` : "Clica un districte o un punt per filtrar"}</span>
          </header>
          <ProcedenciaLeafletMap values={zoneValues} zones={meta.zones || {}} selectedZone={filters.zona || ""} onSelectZone={selectZone} metricLabel={metricLabel} />
        </section>
        <div className="inscMapSide">
          {dimensionCard("ambit", "Procedència", { tone: "pink" })}
          {dimensionCard("zona", "Districtes i municipis", { labelFor: zoneLabel, limit: 8 })}
        </div>
      </div>

      <div className="inscCardsGrid">
        {dimensionCard("categoria", "Tipologia d'activitat")}
        {dimensionCard("genere", "Gènere", { tone: "pink" })}
        {dimensionCard("arquitecte", "Arquitecte/a", { tone: "purple" })}
        {dimensionCard("canal", "Com ens ha conegut", { tone: "green" })}
        {dimensionCard("idioma", "Idioma de la inscripció", { tone: "yellow" })}
        {dimensionCard("mes", "Mes de la sessió", { labelFor: (key) => (key === "Sense data" ? key : formatMonth(key)), limit: 12 })}
      </div>

      <div className="inscCardsGrid two">
        {dimensionCard("activitat", "Activitats amb més inscripcions", { limit: 12 })}
        {(() => {
          const { items, total: estatTotal } = groupsFor("estat");
          return (
            <InscripcionsBarsCard
              title="Estat de les inscripcions"
              dimensionKey="estat"
              items={items}
              total={estatTotal}
              selected={filters.estat && filters.estat !== ESTAT_CONFIRMADES ? filters.estat : ""}
              onSelect={setFilter}
              mode={mode}
              tone="purple"
            />
          );
        })()}
      </div>

      <p className="inscFootnote">
        Font: exportació de l'eina d'inscripcions{exportat ? ` (${exportat})` : ""}. No hi compten les inscripcions anonimitzades per l'eina
        ({(meta.resum?.anonimitzades_excloses || 0).toLocaleString("ca-ES")}) ni les d'activitats cancel·lades. La procedència es calcula pel codi postal
        (aproximat quan un codi postal toca dos districtes). Cada inscripció s'ha lligat amb el seu passi pel títol i la data
        ({(meta.resum?.sense_lligar || 0).toLocaleString("ca-ES")} sense lligar surten com a «Sense lligar»).
      </p>
    </div>
  );
}

function ClippingView() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reculls, setReculls] = useState([]);
  const [impacts, setImpacts] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [filters, setFilters] = useState({ estat: CLIPPING_COMPTEN });
  const [metric, setMetric] = useState("noticies");
  const [mode, setMode] = useState("both");

  const loadClipping = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [recullRows, impactRows] = await Promise.all([
        loadClippingTable("press_reculls", "id,title,period_start,period_end,total_pages,status,created_at,pdf_file_url"),
        loadClippingTable(
          "press_impacts",
          "id,recull_id,title,media_type,media_name,status,published_at,campaign,territory,language,importance,ave,economic_monthly,ots,amd,audience_monthly,url,created_at",
        ),
      ]);
      const preparedReculls = prepareClippingReculls(recullRows);
      setReculls(preparedReculls);
      setImpacts(prepareClippingImpacts(impactRows, preparedReculls));
      setUpdatedAt(new Date());
    } catch (err) {
      console.error(err);
      setError(err.message || "No s'han pogut carregar les dades del clipping.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadClipping();
  }, [loadClipping]);

  const setFilter = useCallback((key, value) => {
    setFilters((current) => {
      const next = { ...current };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
  }, []);

  const filtered = useMemo(() => impacts.filter((row) => matchesClippingFilters(row, filters)), [impacts, filters]);
  const pendentsSeleccio = useMemo(
    () => impacts.filter((row) => row.status === "pendent" && matchesClippingFilters(row, filters, "estat")).length,
    [impacts, filters],
  );

  const kpis = useMemo(() => {
    const valor = measureClipping(filtered, "valor");
    const abast = measureClipping(filtered, "abast");
    const altes = filtered.filter((row) => row.importance === "alta").length;
    const mitjans = new Set(filtered.map((row) => row.mitja)).size;
    return { noticies: filtered.length, valor, abast, altes, mitjans };
  }, [filtered]);

  const groupsFor = (key) => {
    const rowsForCard = impacts.filter((row) => matchesClippingFilters(row, filters, key));
    return { items: groupClipping(rowsForCard, key, metric), total: measureClipping(rowsForCard, metric) };
  };

  const metricLabel = { noticies: "notícies", valor: "valor publicitari", abast: "audiència" }[metric];
  const formatValue = (value) => formatClippingValue(value, metric);

  const dimensionCard = (key, title, extra = {}) => {
    const { items, total } = groupsFor(key);
    return (
      <InscripcionsBarsCard
        key={key}
        title={title}
        dimensionKey={key}
        items={items}
        total={total}
        selected={filters[key] && filters[key] !== CLIPPING_COMPTEN ? filters[key] : ""}
        onSelect={setFilter}
        mode={mode}
        formatValue={formatValue}
        labelFor={CLIPPING_DIMENSION_BY_KEY[key].display || ((value) => value)}
        {...extra}
      />
    );
  };

  const activeFilters = Object.entries(filters).filter(([, value]) => value);
  const destacades = useMemo(() => [...filtered].sort((a, b) => b.valor - a.valor).slice(0, 10), [filtered]);
  const recullsAmbNoticies = useMemo(() => {
    const perRecull = new Map();
    impacts.forEach((row) => {
      if (!row.compta) return;
      const entry = perRecull.get(row.recull_id) || { noticies: 0, valor: 0 };
      entry.noticies += 1;
      entry.valor += row.valor;
      perRecull.set(row.recull_id, entry);
    });
    return reculls.map((recull) => ({ ...recull, ...(perRecull.get(recull.id) || { noticies: 0, valor: 0 }) }));
  }, [reculls, impacts]);

  return (
    <div className="inscView clippingView">
      <Top
        title="Clipping / Premsa"
        subtitle={`Notícies dels reculls de premsa, llegides directament de l'app de clipping amb els seus criteris${updatedAt ? ` · actualitzat a les ${updatedAt.toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit" })}` : ""}.`}
      >
        <div className="dashboardTopControls">
          {CLIPPING_APP_URL && (
            <a className="externalLink" href={CLIPPING_APP_URL} target="_blank" rel="noreferrer">
              Obrir l'app de clipping →
            </a>
          )}
          <button type="button" onClick={loadClipping} disabled={loading}>{loading ? "Carregant..." : "Actualitzar"}</button>
        </div>
      </Top>

      {error && <div className="notice">⚠ {error}</div>}
      {loading && !impacts.length ? (
        <div className="notice">Carregant dades del clipping...</div>
      ) : (
        <>
          <div className="inscFilterPanel">
            <div className="inscFilterSelects">
              <label>
                <span>Estat</span>
                <select value={filters.estat || ""} onChange={(event) => setFilter("estat", event.target.value)}>
                  <option value={CLIPPING_COMPTEN}>Classificades (compten a l'informe)</option>
                  <option value="">Totes</option>
                  {Object.values(CLIPPING_ESTATS).map((label) => (
                    <option key={label} value={label}>{label}</option>
                  ))}
                </select>
              </label>
              {["recull", "campanya", "tipus", "mitja", "importancia", "territori", "idioma"].map((key) => {
                const dimension = CLIPPING_DIMENSION_BY_KEY[key];
                const options = key === "recull"
                  ? reculls.map((recull) => recull.nom)
                  : groupClipping(impacts.filter((row) => matchesClippingFilters(row, filters, key)), key, "noticies").map((item) => item.key);
                return (
                  <label key={key}>
                    <span>{dimension.label}</span>
                    <select value={filters[key] || ""} onChange={(event) => setFilter(key, event.target.value)}>
                      <option value="">Tots</option>
                      {options.map((option) => (
                        <option key={option} value={option}>{option}</option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>

            <div className="inscFilterRow">
              <div className="inscSegment" role="group" aria-label="Què es compta">
                <span>Comptar</span>
                {[
                  ["noticies", "Notícies"],
                  ["valor", "Valor publicitari"],
                  ["abast", "Audiència"],
                ].map(([id, label]) => (
                  <button key={id} type="button" className={metric === id ? "active" : ""} onClick={() => setMetric(id)}>{label}</button>
                ))}
              </div>
              <div className="inscSegment" role="group" aria-label="Vista">
                <span>Vista</span>
                {[
                  ["both", "% i nº"],
                  ["pct", "%"],
                  ["n", "Nº"],
                ].map(([id, label]) => (
                  <button key={id} type="button" className={mode === id ? "active" : ""} onClick={() => setMode(id)}>{label}</button>
                ))}
              </div>
            </div>

            <div className="inscActive">
              <span>
                Mostrant <b>{filtered.length.toLocaleString("ca-ES")}</b> de {impacts.length.toLocaleString("ca-ES")} notícies · Clica una barra per filtrar
              </span>
              {activeFilters.map(([key, value]) => {
                const dimension = CLIPPING_DIMENSION_BY_KEY[key];
                const label = value === CLIPPING_COMPTEN ? "Classificades" : dimension?.display ? dimension.display(value) : value;
                return (
                  <button key={key} type="button" className="inscChip" onClick={() => setFilter(key, "")}>
                    {dimension?.label}: {label} <b>×</b>
                  </button>
                );
              })}
              {activeFilters.length > 1 && (
                <button type="button" className="inscChip clear" onClick={() => setFilters({})}>Netejar tot</button>
              )}
            </div>
          </div>

          {pendentsSeleccio > 0 && filters.estat === CLIPPING_COMPTEN && (
            <div className="notice clippingPending">
              <b>{pendentsSeleccio.toLocaleString("ca-ES")}</b> {pendentsSeleccio === 1 ? "notícia està" : "notícies estan"} per revisar a l'app de clipping i encara no {pendentsSeleccio === 1 ? "compta" : "compten"}.
              {CLIPPING_APP_URL && <> <a href={CLIPPING_APP_URL} target="_blank" rel="noreferrer">Revisar-les →</a></>}
            </div>
          )}

          <div className="inscKpis">
            <div className="inscKpi main"><span>Notícies</span><strong>{kpis.noticies.toLocaleString("ca-ES")}</strong><small>{kpis.mitjans.toLocaleString("ca-ES")} mitjans diferents</small></div>
            <div className="inscKpi"><span>Valor publicitari</span><strong>{formatClippingValue(kpis.valor, "valor")}</strong><small>AVE premsa, ràdio i TV + online mensual</small></div>
            <div className="inscKpi"><span>Audiència acumulada</span><strong>{formatClippingValue(kpis.abast, "abast")}</strong><small>lectors, oients i audiència online</small></div>
            <div className="inscKpi"><span>Importància alta</span><strong>{kpis.noticies ? Math.round((kpis.altes / kpis.noticies) * 100) : 0}%</strong><small>{kpis.altes.toLocaleString("ca-ES")} notícies</small></div>
            <div className="inscKpi"><span>Reculls</span><strong>{reculls.length.toLocaleString("ca-ES")}</strong><small>importats a l'app</small></div>
          </div>

          <div className="inscCardsGrid">
            {dimensionCard("tipus", "Per tipus de mitjà")}
            {dimensionCard("campanya", "Per campanya", { tone: "pink" })}
            {dimensionCard("mitja", "Mitjans amb més notícies", { tone: "purple" })}
            {dimensionCard("importancia", "Per importància", { tone: "yellow" })}
            {dimensionCard("territori", "Per territori", { tone: "green" })}
            {dimensionCard("idioma", "Per idioma")}
          </div>

          <div className="inscCardsGrid two">
            {dimensionCard("mes", `Evolució per mes (${metricLabel})`, {
              limit: 24,
              sortItems: (items) => [...items].sort((a, b) => a.key.localeCompare(b.key)),
            })}
            {(() => {
              const { items, total } = groupsFor("estat");
              return (
                <InscripcionsBarsCard
                  title="Estat a l'app de clipping"
                  dimensionKey="estat"
                  items={items}
                  total={total}
                  selected={filters.estat && filters.estat !== CLIPPING_COMPTEN ? filters.estat : ""}
                  onSelect={setFilter}
                  mode={mode}
                  formatValue={formatValue}
                  tone="pink"
                />
              );
            })()}
          </div>

          <div className="inscCardsGrid two">
            <section className="inscBarsCard">
              <header><h3>Notícies amb més valor</h3><span>{destacades.length} notícies</span></header>
              <ol className="clippingTopList">
                {destacades.map((row) => (
                  <li key={row.id}>
                    <div>
                      {row.url ? <a href={row.url} target="_blank" rel="noreferrer"><b>{row.title || "Notícia sense titular"}</b></a> : <b>{row.title || "Notícia sense titular"}</b>}
                      <span>{row.mitja} · {row.published_at || "sense data"} · {row.tipusLabel} · {row.campanya}</span>
                    </div>
                    <strong>{formatClippingValue(row.valor, "valor")}</strong>
                  </li>
                ))}
                {!destacades.length && <p className="inscEmpty">Cap notícia amb aquests filtres.</p>}
              </ol>
            </section>
            <section className="inscBarsCard">
              <header><h3>Reculls importats</h3><span>{reculls.length} reculls</span></header>
              <div className="clippingRecullList">
                {recullsAmbNoticies.map((recull) => (
                  <button
                    type="button"
                    key={recull.id}
                    className={filters.recull === recull.nom ? "selected" : ""}
                    onClick={() => setFilter("recull", filters.recull === recull.nom ? "" : recull.nom)}
                  >
                    <b>{recull.nom}</b>
                    <span>{recull.noticies.toLocaleString("ca-ES")} notícies · {formatClippingValue(recull.valor, "valor")} · {recull.total_pages || "—"} pàgines</span>
                  </button>
                ))}
                {!reculls.length && <p className="inscEmpty">Encara no hi ha reculls importats.</p>}
              </div>
            </section>
          </div>

          <p className="inscFootnote">
            Dades llegides en directe de la base de dades de l'app de clipping. Igual que a l'informe de l'app, compten les notícies classificades
            (automàtiques o revisades); les descartades, les que estan per revisar i les de campanya «Sistema» no hi compten.
          </p>
        </>
      )}
    </div>
  );
}


// ===== Mode presentació · resultats de la Capitalitat =====

const PRES_TONES = ["#5AA9E6", "#FF6392", "#CDB4DB", "#7FD1AE", "#FFD45E", "#A2D2FF", "#F9A8C9", "#B9FBC0"];

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return undefined;
    const update = () => setReduced(query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

/** Xifra que compta des de 0 fins al valor quan apareix la diapositiva. */
function PresCount({ value, format = (number) => Math.round(number).toLocaleString("ca-ES"), duration = 1600, delay = 0 }) {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(reduced ? value : 0);
  useEffect(() => {
    if (reduced || !Number.isFinite(value)) {
      setShown(value);
      return undefined;
    }
    let frame = 0;
    let start = 0;
    const timer = setTimeout(() => {
      const step = (now) => {
        if (!start) start = now;
        const progress = Math.min(1, (now - start) / duration);
        setShown(value * (1 - Math.pow(1 - progress, 4)));
        if (progress < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [value, duration, delay, reduced]);
  return <>{format(shown)}</>;
}

function presEuros(value) {
  if (value >= 1_000_000) return `${(Math.round(value / 100_000) / 10).toLocaleString("ca-ES")} M€`;
  return `${Math.round(value).toLocaleString("ca-ES")} €`;
}

function presCompact(value) {
  if (value >= 1_000_000_000) return `${Math.round(value / 1_000_000).toLocaleString("ca-ES")} M`;
  if (value >= 1_000_000) return `${(Math.round(value / 100_000) / 10).toLocaleString("ca-ES")} M`;
  if (value >= 100_000) return `${Math.round(value / 1000).toLocaleString("ca-ES")} mil`;
  return Math.round(value).toLocaleString("ca-ES");
}

/** Barres horitzontals que creixen una darrere l'altra; clicables si hi ha onSelect. */
function PresBars({ items, limit = 8, tone, selected = "", onSelect, format = (value) => value.toLocaleString("ca-ES"), showShare = true }) {
  const visible = items.slice(0, limit);
  const max = Math.max(...visible.map((item) => item.value), 1);
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  return (
    <div className="presBars">
      {visible.map((item, index) => {
        const isSelected = selected && selected === item.key;
        const color = tone || PRES_TONES[index % PRES_TONES.length];
        const Tag = onSelect ? "button" : "div";
        return (
          <Tag
            key={item.key}
            type={onSelect ? "button" : undefined}
            className={`presBar ${isSelected ? "selected" : ""} ${selected && !isSelected ? "dimmed" : ""}`}
            style={{ "--d": `${180 + index * 90}ms`, "--c": color }}
            onClick={onSelect ? () => onSelect(isSelected ? "" : item.key) : undefined}
          >
            <span className="presBarLabel">{item.label || item.key}</span>
            <span className="presBarValue">
              {format(item.value)}
              {showShare && <small>{Math.round((item.value / total) * 100)}%</small>}
            </span>
            <span className="presBarTrack"><i style={{ "--w": `${Math.max(1.5, (item.value / max) * 100)}%` }} /></span>
          </Tag>
        );
      })}
    </div>
  );
}

/** Columnes verticals (evolució temporal) amb el valor en passar-hi per sobre. */
function PresColumns({ items, format = (value) => value.toLocaleString("ca-ES"), tone = "#5AA9E6" }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...items.map((item) => item.value), 1);
  const peak = items.reduce((best, item) => (item.value > (best?.value ?? -1) ? item : best), null);
  return (
    <div className="presColumns" onMouseLeave={() => setHover(null)}>
      {items.map((item, index) => (
        <button
          type="button"
          key={item.key}
          className={`presColumn ${hover === item.key ? "hover" : ""} ${peak?.key === item.key ? "peak" : ""}`}
          style={{ "--d": `${200 + index * 70}ms`, "--h": `${Math.max(2, (item.value / max) * 100)}%`, "--c": tone }}
          onMouseEnter={() => setHover(item.key)}
          onFocus={() => setHover(item.key)}
        >
          <span className="presColumnValue">{format(item.value)}</span>
          <span className="presColumnBar"><i /></span>
          <span className="presColumnLabel">{item.label}</span>
        </button>
      ))}
    </div>
  );
}

function presColorScale(ratio) {
  const stops = [[236, 245, 252], [162, 210, 255], [90, 169, 230], [31, 120, 183], [17, 52, 96]];
  const position = Math.min(0.999, Math.max(0, ratio)) * (stops.length - 1);
  const index = Math.floor(position);
  const t = position - index;
  const a = stops[index];
  const b = stops[index + 1];
  return `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * t)).join(",")})`;
}

/** Mapa de districtes: s'acoloreix districte a districte; clicar-ne un l'escull. */
function PresDistrictMap({ values, selected, onSelect, label = "activitats" }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({});
  const selectedRef = useRef(selected);
  const [geo, setGeo] = useState(null);
  const [mapError, setMapError] = useState("");

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadLeafletAssets(), fetch("/data/geo/districtes-bcn.json").then((response) => response.json())])
      .then(([L, geojson]) => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        const map = L.map(containerRef.current, { zoomControl: false, scrollWheelZoom: false, attributionControl: true, zoomSnap: 0.25 });
        const base = getMapBaseLayer("positron");
        L.tileLayer(base.url, { attribution: base.attribution, maxZoom: 18, maxNativeZoom: base.maxNativeZoom || 18 }).addTo(map);
        L.control.zoom({ position: "bottomright" }).addTo(map);
        const bounds = L.geoJSON(geojson).getBounds();
        map.fitBounds(bounds, { padding: [20, 20] });
        mapRef.current = map;
        setTimeout(() => { if (mapRef.current === map) map.invalidateSize(); }, 400);
        setGeo(geojson);
      })
      .catch((error) => setMapError(error.message || String(error)));
    return () => {
      cancelled = true;
      if (mapRef.current) {
        try {
          mapRef.current.stop();
          mapRef.current.remove();
        } catch (error) {
          console.warn(error);
        }
        mapRef.current = null;
      }
    };
  }, []);

  // Dibuixa els districtes un per un (efecte d'entrada).
  useEffect(() => {
    const map = mapRef.current;
    const L = window.L;
    if (!geo || !map || !L) return undefined;
    const max = Math.max(...Object.values(values), 1);
    const timers = [];
    Object.values(layersRef.current).forEach((layer) => layer.remove());
    layersRef.current = {};
    geo.features
      .slice()
      .sort((a, b) => (values[b.properties.codi] || 0) - (values[a.properties.codi] || 0))
      .forEach((feature, index) => {
        const codi = feature.properties.codi;
        const value = values[codi] || 0;
        const layer = L.geoJSON(feature, {
          style: { color: "#fff", weight: 2, fillColor: presColorScale(Math.sqrt(value / max)), fillOpacity: 0 },
        });
        layer.bindTooltip(`<strong>${feature.properties.nom}</strong><br>${value.toLocaleString("ca-ES")} ${label}`, { sticky: true, className: "presTooltip" });
        layer.on("click", () => onSelect((current) => (current === codi ? "" : codi)));
        layer.on("mouseover", (event) => event.target.setStyle({ weight: 4, color: "#111" }));
        layer.on("mouseout", (event) => event.target.setStyle({ weight: selectedRef.current === codi ? 4 : 2, color: selectedRef.current === codi ? "#111" : "#fff" }));
        layer.addTo(map);
        layersRef.current[codi] = layer;
        timers.push(setTimeout(() => {
          let opacity = 0;
          const fade = () => {
            opacity = Math.min(0.88, opacity + 0.08);
            layer.setStyle({ fillOpacity: opacity });
            if (opacity < 0.88) timers.push(setTimeout(fade, 24));
          };
          fade();
        }, 250 + index * 140));
      });
    return () => timers.forEach(clearTimeout);
  }, [geo, values, label, onSelect]);

  useEffect(() => {
    const map = mapRef.current;
    if (!geo || !map) return;
    selectedRef.current = selected;
    geo.features.forEach((feature) => {
      const codi = feature.properties.codi;
      const layer = layersRef.current[codi];
      if (!layer) return;
      const isSelected = selected === codi;
      layer.setStyle({ weight: isSelected ? 4 : 2, color: isSelected ? "#111" : "#fff" });
      if (isSelected) {
        layer.bringToFront();
        map.flyToBounds(layer.getBounds(), { padding: [90, 90], duration: 0.8, maxZoom: 13.5 });
      }
    });
    if (!selected) {
      const all = window.L?.geoJSON(geo);
      if (all) map.flyToBounds(all.getBounds(), { padding: [20, 20], duration: 0.8 });
    }
  }, [selected, geo]);

  return (
    <div className="presMap">
      <div ref={containerRef} className="presMapCanvas" />
      {mapError && <div className="presMapError">No s'ha pogut carregar el mapa: {mapError}</div>}
    </div>
  );
}

/** Mapa d'espais: els punts cauen un darrere l'altre; mida segons les activitats. */
function PresSpacesMap({ spaces, focus, onFocus }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef({});
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState("");

  useEffect(() => {
    let cancelled = false;
    loadLeafletAssets()
      .then((L) => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        const map = L.map(containerRef.current, { zoomControl: false, scrollWheelZoom: false, zoomSnap: 0.25 });
        const base = getMapBaseLayer("positron");
        L.tileLayer(base.url, { attribution: base.attribution, maxZoom: 18, maxNativeZoom: base.maxNativeZoom || 18 }).addTo(map);
        L.control.zoom({ position: "bottomright" }).addTo(map);
        map.setView([41.395, 2.165], 12.5);
        mapRef.current = map;
        setTimeout(() => { if (mapRef.current === map) map.invalidateSize(); }, 400);
        setReady(true);
      })
      .catch((error) => setMapError(error.message || String(error)));
    return () => {
      cancelled = true;
      if (mapRef.current) {
        try {
          mapRef.current.stop();
          mapRef.current.remove();
        } catch (error) {
          console.warn(error);
        }
        mapRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const L = window.L;
    if (!ready || !map || !L) return undefined;
    const timers = [];
    Object.values(markersRef.current).forEach((marker) => marker.remove());
    markersRef.current = {};
    const max = Math.max(...spaces.map((space) => space.value), 1);
    const sorted = spaces.slice().sort((a, b) => a.value - b.value);
    sorted.forEach((space, index) => {
      const radius = 4 + Math.sqrt(space.value / max) * 24;
      const marker = L.circleMarker([space.lat, space.lon], {
        radius: 0,
        color: "#fff",
        weight: 1.5,
        fillColor: space.value >= max * 0.3 ? "#FF6392" : "#5AA9E6",
        fillOpacity: 0.78,
      });
      marker.bindTooltip(`<strong>${space.name}</strong><br>${space.value.toLocaleString("ca-ES")} activitats${space.districte ? `<br>${space.districte}` : ""}`, { className: "presTooltip" });
      marker.on("click", () => onFocus(space.key));
      marker.addTo(map);
      markersRef.current[space.key] = marker;
      timers.push(setTimeout(() => {
        let r = 0;
        const grow = () => {
          r = Math.min(radius, r + radius / 6);
          marker.setRadius(r);
          if (r < radius) timers.push(setTimeout(grow, 22));
        };
        grow();
      }, 200 + Math.min(index * 12, 1800)));
    });
    return () => timers.forEach(clearTimeout);
  }, [ready, spaces, onFocus]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    Object.entries(markersRef.current).forEach(([key, marker]) => {
      marker.setStyle({ color: key === focus ? "#111" : "#fff", weight: key === focus ? 3.5 : 1.5 });
    });
    const marker = markersRef.current[focus];
    if (marker) {
      map.flyTo(marker.getLatLng(), 15, { duration: 0.9 });
      marker.openTooltip();
    } else {
      map.flyTo([41.395, 2.165], 12.5, { duration: 0.9 });
    }
  }, [focus, ready]);

  return (
    <div className="presMap">
      <div ref={containerRef} className="presMapCanvas" />
      {mapError && <div className="presMapError">No s'ha pogut carregar el mapa: {mapError}</div>}
    </div>
  );
}

const PRES_DISTRICTES = {
  "01": "Ciutat Vella",
  "02": "Eixample",
  "03": "Sants-Montjuïc",
  "04": "Les Corts",
  "05": "Sarrià-Sant Gervasi",
  "06": "Gràcia",
  "07": "Horta-Guinardó",
  "08": "Nou Barris",
  "09": "Sant Andreu",
  "10": "Sant Martí",
};
const PRES_DISTRICT_BY_NAME = Object.fromEntries(Object.entries(PRES_DISTRICTES).map(([codi, nom]) => [normalizeSpaceKey(nom), codi]));

/** Codi oficial del districte (el del mapa) a partir del text del full. */
function presDistrictCode(value) {
  const name = normalizeSpaceKey(String(value || "").replace(/^\s*\d+\s*/, ""));
  return PRES_DISTRICT_BY_NAME[name] || "";
}

function presTopItems(counts, { exclude = [], labelFor } = {}) {
  return Object.entries(counts)
    .filter(([key]) => key && !exclude.includes(key))
    .map(([key, value]) => ({ key, value, label: labelFor ? labelFor(key) : key }))
    .sort((a, b) => b.value - a.value);
}

function presCountBy(rows, getKey) {
  return rows.reduce((acc, row) => {
    const key = getKey(row);
    if (key) acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
}

function usePresentationData({ rows, inscripcions, inscripcionsMeta, participacioOficial, apiSpaces }) {
  return useMemo(() => {
    const passis = rows || [];
    const propostes = new Set(passis.map((row) => row.id || String(row.idIntern || "").split("_")[0] || row.titol).filter(Boolean));
    const espaisSet = new Set(passis.map((row) => normalizeSpaceKey(row.espai)).filter(Boolean));

    const categories = presTopItems(presCountBy(passis, (row) => row.categoria || "Sense categoria"));
    const monthCounts = presCountBy(passis.filter((row) => isValidDateString(row.dataInici)), (row) => getMonthKey(row.dataInici));
    const months = Object.keys(monthCounts)
      .filter((key) => key.startsWith("2026"))
      .sort()
      .map((key) => ({
        key,
        value: monthCounts[key],
        label: new Date(`${key}-01T12:00:00`).toLocaleDateString("ca-ES", { month: "short" }).replace(".", ""),
        long: formatMonth(key),
      }));

    // Els districtes del full fan servir una numeració pròpia ("11 Ciutat Vella", "01 Eixample"):
    // es casen amb el mapa pel nom.
    const districtValues = {};
    const districtNames = {};
    let foraBcn = 0;
    passis.forEach((row) => {
      const codi = presDistrictCode(row.districte);
      if (codi) {
        districtValues[codi] = (districtValues[codi] || 0) + 1;
        districtNames[codi] = PRES_DISTRICTES[codi];
      } else {
        foraBcn += 1;
      }
    });

    const spacesByKey = new Map();
    passis.forEach((row) => {
      const key = normalizeSpaceKey(row.espai);
      if (!key) return;
      if (!spacesByKey.has(key)) spacesByKey.set(key, { key, name: row.espai, value: 0, districte: row.districte, categories: {} });
      const entry = spacesByKey.get(key);
      entry.value += 1;
      entry.categories[row.categoria || "Sense categoria"] = (entry.categories[row.categoria || "Sense categoria"] || 0) + 1;
    });
    const spaces = Array.from(spacesByKey.values()).sort((a, b) => b.value - a.value);
    const mappedSpaces = spaces
      .map((space) => {
        const match = findMatchingSpace(space.name, apiSpaces || []);
        const lat = Number(match?.latitud);
        const lon = Number(match?.longitud);
        return Number.isFinite(lat) && Number.isFinite(lon) && lat && lon ? { ...space, lat, lon } : null;
      })
      .filter(Boolean);

    const resum = participacioOficial?.data?.resum || null;
    const participacioStatus = participacioOficial?.status || "loading";

    const confirmades = (inscripcions || []).filter(isInscripcioConfirmada);
    const persones = new Set(confirmades.map((row) => row.persona).filter((value) => value !== undefined && value !== null && value !== "")).size;
    const entrades = confirmades.reduce((sum, row) => sum + (Number(row.entrades) || 0), 0);
    const bcn = confirmades.filter((row) => row.ambit === "Barcelona").length;

    return {
      passis,
      propostes: propostes.size,
      espais: espaisSet.size,
      categories,
      months,
      districtValues,
      districtNames,
      foraBcn,
      spaces,
      mappedSpaces,
      spacesLoaded: (apiSpaces || []).length > 0,
      resum,
      participacioStatus,
      inscripcions: confirmades,
      inscripcionsMeta,
      persones,
      entrades,
      bcnPct: confirmades.length ? (bcn / confirmades.length) * 100 : 0,
    };
  }, [rows, inscripcions, inscripcionsMeta, participacioOficial, apiSpaces]);
}

function useClippingForPresentation() {
  const [state, setState] = useState({ status: "loading", impacts: [], reculls: [] });
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadClippingTable("press_reculls", "id,title,period_start,period_end,total_pages,status,created_at"),
      loadClippingTable("press_impacts", "id,recull_id,title,media_type,media_name,status,published_at,campaign,territory,language,importance,ave,economic_monthly,ots,amd,audience_monthly,url,created_at"),
    ])
      .then(([recullRows, impactRows]) => {
        if (cancelled) return;
        const reculls = prepareClippingReculls(recullRows);
        const impacts = prepareClippingImpacts(impactRows, reculls).filter((row) => row.compta);
        setState({ status: "ready", impacts, reculls });
      })
      .catch((error) => !cancelled && setState({ status: "error", impacts: [], reculls: [], error: error.message || String(error) }));
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

/* ---------- Diapositives ---------- */

function PresSlideHead({ index, kicker, title, children }) {
  return (
    <header className="presHead presAnim" style={{ "--d": "60ms" }}>
      <div>
        <p className="presKicker"><span>{String(index).padStart(2, "0")}</span>{kicker}</p>
        <h2>{title}</h2>
      </div>
      {children}
    </header>
  );
}

function PresCoverSlide({ data, clipping }) {
  const total = data.resum?.total || 0;
  const today = new Date().toLocaleDateString("ca-ES", { day: "numeric", month: "long", year: "numeric" });
  const tiles = [
    { label: "Participació", value: total, hint: "persones segons el full de Capitalitat", main: true, loading: !data.resum && data.participacioStatus === "loading" },
    { label: "Activitats", value: data.passis.length, hint: `${data.propostes.toLocaleString("ca-ES")} propostes` },
    { label: "Espais", value: data.espais, hint: "on ha passat la Capitalitat" },
    { label: "Notícies", value: clipping.impacts.length, hint: "impactes de premsa classificats", loading: clipping.status === "loading" },
  ];
  return (
    <div className="presCover">
      <div className="presCoverTop presAnim" style={{ "--d": "80ms" }}>
        <p className="presKicker">Resultats · {today}</p>
        <img src="/logo.png" alt="" className="presCoverLogo" />
      </div>
      <h1 className="presCoverTitle presAnim" style={{ "--d": "180ms" }}>
        Barcelona<br />Capital Mundial<br /><em>de l'Arquitectura</em>
      </h1>
      <div className="presCoverTiles">
        {tiles.map((tile, index) => (
          <div key={tile.label} className={`presTile presAnim ${tile.main ? "main" : ""}`} style={{ "--d": `${420 + index * 140}ms` }}>
            <span>{tile.label}</span>
            <strong>{tile.loading ? "…" : <PresCount value={tile.value} delay={500 + index * 140} />}</strong>
            <small>{tile.hint}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

function PresParticipacioSlide({ data, index }) {
  const resum = data.resum;
  const [selected, setSelected] = useState("");
  if (!resum) {
    return (
      <div className="presSlideInner">
        <PresSlideHead index={index} kicker="Participació" title="Quanta gent hi ha participat" />
        <div className="presEmpty">
          {data.participacioStatus === "loading"
            ? "Carregant les xifres oficials del full de Capitalitat… (el full pot trigar una mica a respondre)"
            : "Ara mateix no s'han pogut llegir les xifres oficials del full de Capitalitat."}
        </div>
      </div>
    );
  }
  const origen = resum.origen.filter((item) => item.value > 0).map((item) => ({ key: item.name, value: item.value, note: item.note }));
  const formats = resum.formats.filter((item) => item.value > 0).map((item) => ({ key: item.name, value: item.value, note: item.note }));
  const selectedItem = [...origen, ...formats].find((item) => item.key === selected);
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Participació" title="Quanta gent hi ha participat" />
      <div className="presGrid presGridHero">
        <div className="presCard presBig presAnim" style={{ "--d": "160ms" }}>
          <span>Participació total</span>
          <strong className="presHuge"><PresCount value={resum.total} duration={2200} /></strong>
          <small>
            {resum.propostesAmbDades ? `${resum.propostesAmbDades.toLocaleString("ca-ES")} propostes amb dades` : ""}
            {resum.propostesTotal ? ` de ${resum.propostesTotal.toLocaleString("ca-ES")}` : ""}
          </small>
          {selectedItem && (
            <div className="presDetail">
              <b>{selectedItem.key}</b>
              <span>{selectedItem.value.toLocaleString("ca-ES")} persones · {Math.round((selectedItem.value / (resum.total || 1)) * 100)}% del total</span>
              {selectedItem.note && <em>{selectedItem.note}</em>}
            </div>
          )}
        </div>
        <div className="presCard presAnim" style={{ "--d": "260ms" }}>
          <h3>Segons l'origen de la dada</h3>
          <PresBars items={origen} selected={selected} onSelect={setSelected} />
        </div>
        <div className="presCard presAnim" style={{ "--d": "360ms" }}>
          <h3>Per format</h3>
          <PresBars items={formats} selected={selected} onSelect={setSelected} tone="#FF6392" />
        </div>
      </div>
    </div>
  );
}

function PresProgramaSlide({ data, index }) {
  const [category, setCategory] = useState("");
  const months = useMemo(() => {
    if (!category) return data.months;
    const counts = presCountBy(data.passis.filter((row) => (row.categoria || "Sense categoria") === category && isValidDateString(row.dataInici)), (row) => getMonthKey(row.dataInici));
    return data.months.map((month) => ({ ...month, value: counts[month.key] || 0 }));
  }, [category, data]);
  const total = months.reduce((sum, month) => sum + month.value, 0);
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Programa" title="Un any d'activitats">
        <div className="presHeadStat presAnim" style={{ "--d": "140ms" }}>
          <strong><PresCount value={total} key={category} duration={900} /></strong>
          <span>{category ? category.toLowerCase() : "activitats"} al 2026</span>
        </div>
      </PresSlideHead>
      <div className="presGrid presGridProgram">
        <div className="presCard presAnim" style={{ "--d": "220ms" }}>
          <h3>Activitats per mes{category ? ` · ${category}` : ""}</h3>
          <PresColumns items={months} key={category} tone={category ? "#FF6392" : "#5AA9E6"} />
        </div>
        <div className="presCard presAnim" style={{ "--d": "320ms" }}>
          <h3>Per tipologia <small>clica per filtrar el calendari</small></h3>
          <PresBars items={data.categories} limit={9} selected={category} onSelect={setCategory} />
        </div>
      </div>
    </div>
  );
}

function PresTerritoriSlide({ data, index }) {
  const [selected, setSelected] = useState("");
  const ranking = presTopItems(data.districtValues, { labelFor: (codi) => data.districtNames[codi] || codi });
  const selectedRows = selected ? data.passis.filter((row) => presDistrictCode(row.districte) === selected) : [];
  const topSpaces = selected
    ? presTopItems(presCountBy(selectedRows, (row) => row.espai)).slice(0, 5)
    : [];
  const topCategories = selected ? presTopItems(presCountBy(selectedRows, (row) => row.categoria || "Sense categoria")).slice(0, 4) : [];
  const totalBcn = ranking.reduce((sum, item) => sum + item.value, 0);
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Territori" title="Tots els districtes, tota la ciutat">
        <div className="presHeadStat presAnim" style={{ "--d": "140ms" }}>
          <strong><PresCount value={ranking.length} duration={800} />/10</strong>
          <span>districtes amb activitat</span>
        </div>
      </PresSlideHead>
      <div className="presGrid presGridMap">
        <div className="presCard presMapCard presAnim" style={{ "--d": "200ms" }}>
          <PresDistrictMap values={data.districtValues} selected={selected} onSelect={setSelected} />
          <p className="presMapHint">Clica un districte per veure'l de prop</p>
        </div>
        <div className="presCard presAnim presSide" style={{ "--d": "300ms" }}>
          {selected ? (
            <div className="presDistrictDetail" key={selected}>
              <button type="button" className="presBack" onClick={() => setSelected("")}>← Tots els districtes</button>
              <h3>{data.districtNames[selected]}</h3>
              <strong className="presMid"><PresCount value={data.districtValues[selected] || 0} duration={700} /></strong>
              <small>activitats · {Math.round(((data.districtValues[selected] || 0) / (totalBcn || 1)) * 100)}% de les de Barcelona</small>
              <h4>Espais amb més activitats</h4>
              <PresBars items={topSpaces} limit={5} tone="#FF6392" showShare={false} />
              <h4>Tipologies</h4>
              <PresBars items={topCategories} limit={4} tone="#CDB4DB" showShare={false} />
            </div>
          ) : (
            <>
              <h3>Activitats per districte</h3>
              <PresBars items={ranking} limit={10} selected={selected} onSelect={setSelected} tone="#5AA9E6" />
              {data.foraBcn > 0 && <p className="presNote">+ {data.foraBcn.toLocaleString("ca-ES")} activitats fora de Barcelona o sense districte</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PresEspaisSlide({ data, index }) {
  const [focus, setFocus] = useState("");
  const top = data.spaces.slice(0, 8).map((space) => ({ key: space.key, value: space.value, label: space.name }));
  const focused = data.spaces.find((space) => space.key === focus);
  const mappedKeys = new Set(data.mappedSpaces.map((space) => space.key));
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Espais" title="La ciutat com a escenari">
        <div className="presHeadStat presAnim" style={{ "--d": "140ms" }}>
          <strong><PresCount value={data.espais} duration={1200} /></strong>
          <span>espais diferents</span>
        </div>
      </PresSlideHead>
      <div className="presGrid presGridMap">
        <div className="presCard presMapCard presAnim" style={{ "--d": "200ms" }}>
          <PresSpacesMap spaces={data.mappedSpaces} focus={focus} onFocus={setFocus} />
          <p className="presMapHint">
            {data.mappedSpaces.length
              ? `${data.mappedSpaces.length.toLocaleString("ca-ES")} espais al mapa · clica un punt`
              : data.spacesLoaded ? "Cap espai amb coordenades" : "Carregant les coordenades dels espais…"}
          </p>
        </div>
        <div className="presCard presAnim presSide" style={{ "--d": "300ms" }}>
          <h3>Espais amb més activitats</h3>
          <PresBars
            items={top}
            limit={8}
            selected={focus}
            onSelect={(key) => setFocus(key && mappedKeys.has(key) ? key : "")}
            tone="#FF6392"
            showShare={false}
          />
          {focused && (
            <div className="presDetail" key={focused.key}>
              <b>{focused.name}</b>
              <span>{focused.value.toLocaleString("ca-ES")} activitats{focused.districte ? ` · ${focused.districte}` : ""}</span>
              <em>{presTopItems(focused.categories).slice(0, 3).map((item) => `${item.key} (${item.value})`).join(" · ")}</em>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PresPublicSlide({ data, index }) {
  const [zone, setZone] = useState("");
  const meta = data.inscripcionsMeta;
  const rows = data.inscripcions;
  const zoneValues = useMemo(() => presCountBy(rows, (row) => row.zona), [rows]);
  const scoped = zone ? rows.filter((row) => row.zona === zone) : rows;
  const ambits = presTopItems(presCountBy(rows, (row) => row.ambit));
  const zoneLabel = zone ? meta?.zones?.[zone]?.nom || zone : "";
  if (!meta || !rows.length) {
    return (
      <div className="presSlideInner">
        <PresSlideHead index={index} kicker="Públic" title="D'on ve el públic" />
        <div className="presEmpty">No hi ha dades d'inscripcions disponibles.</div>
      </div>
    );
  }
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Públic" title="D'on ve el públic">
        <div className="presHeadStats presAnim" style={{ "--d": "140ms" }}>
          <div><strong><PresCount value={rows.length} /></strong><span>inscripcions</span></div>
          <div><strong><PresCount value={data.persones} /></strong><span>persones</span></div>
          <div><strong><PresCount value={data.bcnPct} format={(value) => `${Math.round(value)}%`} /></strong><span>de Barcelona</span></div>
        </div>
      </PresSlideHead>
      <div className="presGrid presGridMap">
        <div className="presCard presMapCard presInscMap presAnim" style={{ "--d": "200ms" }}>
          <ProcedenciaLeafletMap values={zoneValues} zones={meta.zones || {}} selectedZone={zone} onSelectZone={setZone} metricLabel="inscripcions" />
        </div>
        <div className="presCard presAnim presSide" style={{ "--d": "300ms" }}>
          {zone ? (
            <div className="presDistrictDetail" key={zone}>
              <button type="button" className="presBack" onClick={() => setZone("")}>← Tot el públic</button>
              <h3>{zoneLabel}</h3>
              <strong className="presMid"><PresCount value={scoped.length} duration={700} /></strong>
              <small>inscripcions · {Math.round((scoped.length / rows.length) * 100)}% del total</small>
              <h4>Tipologies que han triat</h4>
              <PresBars items={presTopItems(presCountBy(scoped, (row) => row.categoria || "Sense lligar")).slice(0, 5)} tone="#FF6392" />
              <h4>Arquitectes</h4>
              <PresBars items={presTopItems(presCountBy(scoped, (row) => row.esArquitecte))} limit={3} tone="#CDB4DB" />
            </div>
          ) : (
            <>
              <h3>Procedència</h3>
              <PresBars items={ambits} limit={5} tone="#FF6392" />
              <h3 className="presSubhead">Districtes i municipis</h3>
              <PresBars
                items={presTopItems(zoneValues, { exclude: ["sense", "estranger"], labelFor: (key) => meta.zones?.[key]?.nom || key })}
                limit={6}
                selected={zone}
                onSelect={setZone}
                tone="#5AA9E6"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const PRES_PERFIL_LABELS = { genereText: "Gènere", esArquitecte: "Arquitectes", comEnsConeix: "Canal", idioma: "Idioma" };

function PresPerfilSlide({ data, index }) {
  const [filter, setFilter] = useState({ key: "", value: "" });
  const rows = data.inscripcions;
  const scoped = filter.value ? rows.filter((row) => row[filter.key] === filter.value) : rows;
  const card = (key, title, tone, d) => (
    <div className="presCard presAnim" style={{ "--d": d }}>
      <h3>{title}</h3>
      <PresBars
        items={presTopItems(presCountBy(filter.key === key ? rows : scoped, (row) => row[key]))}
        limit={6}
        tone={tone}
        selected={filter.key === key ? filter.value : ""}
        onSelect={(value) => setFilter(value ? { key, value } : { key: "", value: "" })}
      />
    </div>
  );
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Públic" title="Qui hi ha vingut">
        <div className="presHeadStat presAnim" style={{ "--d": "140ms" }}>
          {filter.value ? (
            <button type="button" className="presChip" onClick={() => setFilter({ key: "", value: "" })}>{PRES_PERFIL_LABELS[filter.key]}: {filter.value} ×</button>
          ) : (
            <span className="presHint">Clica una barra per creuar els perfils</span>
          )}
        </div>
      </PresSlideHead>
      <div className="presGrid presGridFour">
        {card("genereText", "Gènere", "#FF6392", "200ms")}
        {card("esArquitecte", "Arquitectes", "#CDB4DB", "280ms")}
        {card("comEnsConeix", "Com ens han conegut", "#7FD1AE", "360ms")}
        {card("idioma", "Idioma de la inscripció", "#FFD45E", "440ms")}
        <div className="presCard presWide presAnim" style={{ "--d": "520ms" }}>
          <h3>Tipologies amb més inscripcions{filter.value ? <small>{PRES_PERFIL_LABELS[filter.key]}: {filter.value}</small> : null}</h3>
          <PresBars items={presTopItems(presCountBy(scoped, (row) => row.categoria || "Sense lligar"))} limit={6} tone="#5AA9E6" />
        </div>
        <div className="presCard presWide presAnim" style={{ "--d": "600ms" }}>
          <h3>Activitats amb més inscripcions{filter.value ? <small>{PRES_PERFIL_LABELS[filter.key]}: {filter.value}</small> : null}</h3>
          <PresBars items={presTopItems(presCountBy(scoped, (row) => row.titolWeb))} limit={6} tone="#FF6392" showShare={false} />
        </div>
      </div>
    </div>
  );
}

function PresPremsaSlide({ clipping, index }) {
  const [tipus, setTipus] = useState("");
  const impacts = tipus ? clipping.impacts.filter((row) => row.tipusLabel === tipus) : clipping.impacts;
  const valor = impacts.reduce((sum, row) => sum + row.valor, 0);
  const abast = impacts.reduce((sum, row) => sum + row.abast, 0);
  const monthCounts = presCountBy(impacts, (row) => row.mes);
  const months = Object.keys(monthCounts)
    .filter(Boolean)
    .sort()
    .map((key) => ({ key, value: monthCounts[key], label: new Date(`${key}-01T12:00:00`).toLocaleDateString("ca-ES", { month: "short" }).replace(".", "") }));
  const top = [...impacts].sort((a, b) => b.valor - a.valor).slice(0, 3);
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Premsa" title="La Capitalitat als mitjans">
        {tipus && <button type="button" className="presChip presAnim" onClick={() => setTipus("")}>{tipus} ×</button>}
      </PresSlideHead>
      {clipping.status === "loading" && <div className="presEmpty">Carregant les notícies de l'app de clipping…</div>}
      {clipping.status === "error" && <div className="presEmpty">No s'han pogut carregar les notícies: {clipping.error}</div>}
      {clipping.status === "ready" && (
        <div className="presGrid presGridPress">
          <div className="presStatRow">
            {[
              ["Notícies", impacts.length, (value) => Math.round(value).toLocaleString("ca-ES")],
              ["Valor publicitari", valor, presEuros],
              ["Audiència acumulada", abast, presCompact],
              ["Mitjans", new Set(impacts.map((row) => row.mitja)).size, (value) => Math.round(value).toLocaleString("ca-ES")],
            ].map(([label, value, format], i) => (
              <div key={label} className={`presTile presAnim ${i === 0 ? "main" : ""}`} style={{ "--d": `${160 + i * 90}ms` }}>
                <span>{label}</span>
                <strong><PresCount value={value} format={format} key={`${label}-${tipus}`} /></strong>
              </div>
            ))}
          </div>
          <div className="presCard presAnim" style={{ "--d": "420ms" }}>
            <h3>Notícies per mes</h3>
            <PresColumns items={months} key={tipus} tone="#FF6392" />
          </div>
          <div className="presCard presAnim" style={{ "--d": "500ms" }}>
            <h3>Per tipus de mitjà</h3>
            <PresBars items={presTopItems(presCountBy(clipping.impacts, (row) => row.tipusLabel))} selected={tipus} onSelect={setTipus} limit={5} />
            <h3 className="presSubhead">Mitjans amb més notícies</h3>
            <PresBars items={presTopItems(presCountBy(impacts, (row) => row.mitja))} limit={5} tone="#CDB4DB" showShare={false} />
          </div>
          <div className="presCard presAnim presQuotes" style={{ "--d": "580ms" }}>
            <h3>Les notícies amb més valor</h3>
            {top.map((row, i) => (
              <figure key={row.id} style={{ "--d": `${700 + i * 120}ms` }} className="presAnim">
                <blockquote>{row.title}</blockquote>
                <figcaption>{row.mitja} · {row.published_at || "sense data"} · <b>{presEuros(row.valor)}</b></figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PresEndSlide({ data, clipping }) {
  return (
    <div className="presCover presEnd">
      <img src="/logo.png" alt="" className="presEndLogo presAnim" style={{ "--d": "80ms" }} />
      <h1 className="presCoverTitle presAnim" style={{ "--d": "200ms" }}>Gràcies</h1>
      <p className="presEndLine presAnim" style={{ "--d": "340ms" }}>
        <b><PresCount value={data.resum?.total || 0} delay={400} /></b> persones ·{" "}
        <b><PresCount value={data.passis.length} delay={500} /></b> activitats ·{" "}
        <b><PresCount value={data.espais} delay={600} /></b> espais ·{" "}
        <b><PresCount value={clipping.impacts.length} delay={700} /></b> notícies
      </p>
    </div>
  );
}

/* ---------- Diapositives addicionals ---------- */

const PRES_WEEKDAYS = ["Dl", "Dt", "Dc", "Dj", "Dv", "Ds", "Dg"];
const PRES_WEEKDAYS_LONG = ["dilluns", "dimarts", "dimecres", "dijous", "divendres", "dissabte", "diumenge"];

function presParseDay(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12) : null;
}

function presDayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function presLongDate(key) {
  const date = presParseDay(key);
  return date ? date.toLocaleDateString("ca-ES", { weekday: "long", day: "numeric", month: "long" }) : key;
}

/** Calendari de tot l'any: cada quadret és un dia, més fosc com més activitats. */
function PresCalendariSlide({ data, index }) {
  const [selected, setSelected] = useState("");
  const { weeks, byDay, max, months, activeDays, best, weekdayTotals } = useMemo(() => {
    const perDay = {};
    data.passis.forEach((row) => {
      const date = presParseDay(row.dataInici);
      if (!date || date.getFullYear() !== 2026) return;
      const key = presDayKey(date);
      if (!perDay[key]) perDay[key] = [];
      perDay[key].push(row);
    });
    const start = new Date(2026, 0, 1, 12);
    const offset = (start.getDay() + 6) % 7;
    const list = [];
    const monthStarts = [];
    for (let day = 0; day < 365; day += 1) {
      const date = new Date(2026, 0, 1 + day, 12);
      const position = day + offset;
      const week = Math.floor(position / 7);
      if (date.getDate() === 1) monthStarts.push({ week, label: date.toLocaleDateString("ca-ES", { month: "short" }).replace(".", "") });
      if (!list[week]) list[week] = Array(7).fill(null);
      list[week][position % 7] = presDayKey(date);
    }
    const counts = Object.entries(perDay).map(([key, rowsOfDay]) => [key, rowsOfDay.length]);
    const bestDay = counts.sort((a, b) => b[1] - a[1])[0] || ["", 0];
    const weekday = Array(7).fill(0);
    Object.entries(perDay).forEach(([key, rowsOfDay]) => {
      weekday[(presParseDay(key).getDay() + 6) % 7] += rowsOfDay.length;
    });
    return {
      weeks: list,
      byDay: perDay,
      max: Math.max(1, ...Object.values(perDay).map((rowsOfDay) => rowsOfDay.length)),
      months: monthStarts,
      activeDays: Object.keys(perDay).length,
      best: bestDay,
      weekdayTotals: weekday.map((value, i) => ({ key: PRES_WEEKDAYS_LONG[i], label: PRES_WEEKDAYS[i], value })),
    };
  }, [data.passis]);

  const levels = ["#eef0f3", "#cfe6fb", "#a2d2ff", "#5aa9e6", "#2f7fc1", "#16406f"];
  const levelFor = (count) => (!count ? levels[0] : levels[Math.min(5, 1 + Math.floor((Math.sqrt(count) / Math.sqrt(max)) * 4.999))]);
  const dayRows = selected ? byDay[selected] || [] : [];

  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Calendari" title="365 dies de Capitalitat">
        <div className="presHeadStats presAnim" style={{ "--d": "140ms" }}>
          <div><strong><PresCount value={activeDays} /></strong><span>dies amb activitat</span></div>
          <div><strong><PresCount value={activeDays / 3.65} format={(value) => `${Math.round(value)}%`} /></strong><span>de l'any</span></div>
        </div>
      </PresSlideHead>
      <div className="presGrid presGridCalendar">
        <div className="presCard presAnim" style={{ "--d": "200ms" }}>
          <div className="presHeatmap">
            <div className="presHeatDayNums">
              {Array.from({ length: 31 }, (_, i) => <span key={i}>{i + 1 === 1 || (i + 1) % 5 === 0 ? i + 1 : ""}</span>)}
            </div>
            {Array.from({ length: 12 }, (_, m) => (
              <div className="presHeatRow" key={m}>
                <span className="presHeatMonth">{new Date(2026, m, 1).toLocaleDateString("ca-ES", { month: "short" }).replace(".", "")}</span>
                <div className="presHeatCells">
                  {Array.from({ length: new Date(2026, m + 1, 0).getDate() }, (_, d) => {
                    const key = presDayKey(new Date(2026, m, d + 1, 12));
                    const count = byDay[key]?.length || 0;
                    const weekend = [0, 6].includes(new Date(2026, m, d + 1).getDay());
                    return (
                      <button
                        type="button"
                        key={key}
                        className={`${selected === key ? "selected" : ""} ${key === best[0] ? "best" : ""} ${weekend ? "weekend" : ""}`}
                        style={{ "--c": levelFor(count), "--d": `${250 + m * 70 + d * 14}ms` }}
                        title={`${presLongDate(key)} · ${count} activitats`}
                        onClick={() => setSelected(selected === key ? "" : key)}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="presHeatLegend">
              <span>Menys</span>
              {levels.map((color) => <i key={color} style={{ background: color }} />)}
              <span>Més activitats</span>
            </div>
          </div>
        </div>
        <div className="presCard presAnim presSide" style={{ "--d": "300ms" }}>
          {selected ? (
            <div className="presDistrictDetail" key={selected}>
              <button type="button" className="presBack" onClick={() => setSelected("")}>← Tot l'any</button>
              <h3 className="presCapital">{presLongDate(selected)}</h3>
              <strong className="presMid"><PresCount value={dayRows.length} duration={600} /></strong>
              <small>activitats aquest dia</small>
              <ul className="presDayList">
                {dayRows
                  .slice()
                  .sort((a, b) => String(a.horaInici).localeCompare(String(b.horaInici)))
                  .slice(0, 8)
                  .map((row, i) => (
                    <li key={`${row._row}-${i}`} style={{ "--d": `${120 + i * 60}ms` }} className="presAnim">
                      <b>{row.horaInici ? row.horaInici.slice(0, 5) : "—"}</b>
                      <span>{row.titol || row.titolWeb}<em>{row.espai}</em></span>
                    </li>
                  ))}
              </ul>
              {dayRows.length > 8 && <p className="presNote">i {dayRows.length - 8} activitats més</p>}
            </div>
          ) : (
            <>
              <h3>El dia més intens</h3>
              <button type="button" className="presRecordLine" onClick={() => best[0] && setSelected(best[0])}>
                <strong>{best[1]}</strong>
                <span className="presCapital">activitats el {presLongDate(best[0])}</span>
              </button>
              <h3 className="presSubhead">Per dia de la setmana</h3>
              <PresBars items={weekdayTotals.map((item) => ({ ...item, label: item.key.charAt(0).toUpperCase() + item.key.slice(1) }))} limit={7} tone="#5AA9E6" />
              <p className="presNote">Clica qualsevol dia del calendari per veure què hi havia.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Rellotge de 24 hores amb les hores d'inici. */
function PresHorariSlide({ data, index }) {
  const [hour, setHour] = useState(null);
  const hours = useMemo(() => {
    const list = Array(24).fill(0);
    data.passis.forEach((row) => {
      const match = String(row.horaInici || "").match(/^(\d{1,2})/);
      if (match && Number(match[1]) < 24) list[Number(match[1])] += 1;
    });
    return list;
  }, [data.passis]);
  const totalHours = hours.reduce((sum, value) => sum + value, 0) || 1;
  const max = Math.max(...hours, 1);
  const peak = hours.indexOf(max);
  const franja = presTopItems(presCountBy(data.passis, (row) => (row.franjaHoraria && !row.franjaHoraria.startsWith("#") ? row.franjaHoraria : "")));
  const entrada = presTopItems(presCountBy(data.passis, (row) => (row.entrada && !row.entrada.startsWith("#") ? row.entrada : "")));
  const size = 420;
  const center = size / 2;
  const inner = 70;
  const outer = 190;
  const shown = hour === null ? peak : hour;

  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Horaris" title="De sol a sol" />
      <div className="presGrid presGridClock">
        <div className="presCard presAnim presClockCard" style={{ "--d": "200ms" }}>
          <svg viewBox={`0 0 ${size} ${size}`} className="presClock" role="img" aria-label="Activitats per hora d'inici">
            <circle cx={center} cy={center} r={inner - 8} className="presClockFace" />
            {[6, 12, 18, 0].map((h) => {
              const angle = (h / 24) * Math.PI * 2 - Math.PI / 2;
              return (
                <text key={h} x={center + Math.cos(angle) * (outer + 14)} y={center + Math.sin(angle) * (outer + 14) + 4} className="presClockTick">{h}h</text>
              );
            })}
            {hours.map((value, h) => {
              const angle = ((h + 0.5) / 24) * Math.PI * 2 - Math.PI / 2;
              const length = Math.max(3, (value / max) * (outer - inner));
              const x1 = center + Math.cos(angle) * inner;
              const y1 = center + Math.sin(angle) * inner;
              const x2 = center + Math.cos(angle) * (inner + length);
              const y2 = center + Math.sin(angle) * (inner + length);
              const active = shown === h;
              return (
                <g key={h} onMouseEnter={() => setHour(h)} onClick={() => setHour(h)} className="presClockHour">
                  <line x1={center + Math.cos(angle) * inner} y1={center + Math.sin(angle) * inner} x2={center + Math.cos(angle) * outer} y2={center + Math.sin(angle) * outer} className="presClockHit" />
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    className={`presClockBar ${active ? "active" : ""}`}
                    style={{ "--len": length, "--d": `${300 + h * 45}ms` }}
                  />
                </g>
              );
            })}
            <text x={center} y={center - 6} className="presClockValue">{shown}h</text>
            <text x={center} y={center + 18} className="presClockLabel">{hours[shown].toLocaleString("ca-ES")} activitats</text>
          </svg>
          <p className="presNote">
            L'hora punta és a les <b>{peak}h</b>: hi comencen el {Math.round((max / totalHours) * 100)}% de les activitats. Passa per sobre del rellotge per veure cada hora.
          </p>
        </div>
        <div className="presCard presAnim presSide" style={{ "--d": "300ms" }}>
          <h3>Franja horària</h3>
          <PresBars items={franja} limit={5} tone="#FFD45E" />
          <h3 className="presSubhead">Entrada</h3>
          <PresBars items={entrada} limit={4} tone="#7FD1AE" />
        </div>
      </div>
    </div>
  );
}

function PresRing({ value, label, hint, color = "#5AA9E6", delay = 0, size = 132 }) {
  const radius = size / 2 - 10;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="presRing presAnim" style={{ "--d": `${delay}ms` }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={radius} className="presRingTrack" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          className="presRingValue"
          style={{ "--c": color, "--circ": circumference, "--off": circumference * (1 - Math.min(1, value / 100)), "--d": `${delay + 200}ms` }}
        />
      </svg>
      <strong><PresCount value={value} delay={delay + 200} format={(number) => `${Math.round(number)}%`} /></strong>
      <span>{label}</span>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function PresAccessibilitatSlide({ data, index }) {
  const total = data.passis.length || 1;
  const pct = (key) => (data.passis.filter((row) => row[key]).length / total) * 100;
  const count = (key) => data.passis.filter((row) => row[key]).length;
  const access = [
    ["accessMobilitatReduida", "Mobilitat reduïda", "#5AA9E6"],
    ["accessRadioGuia", "Ràdio guia", "#FF6392"],
    ["accessSubtitulacio", "Subtitulació", "#CDB4DB"],
    ["accessLecturaFacil", "Lectura fàcil", "#7FD1AE"],
    ["accessLlenguaSignes", "Llengua de signes", "#FFD45E"],
    ["accessBraille", "Braille", "#A2D2FF"],
  ];
  const idiomes = [
    ["idiomaCatala", "Català", "#111"],
    ["idiomaCastella", "Castellà", "#FF6392"],
    ["idiomaAngles", "Anglès", "#5AA9E6"],
    ["idiomaFrances", "Francès", "#CDB4DB"],
  ];
  const free = data.passis.filter((row) => /gratu/i.test(row.entrada || "")).length;
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Accessibilitat" title="Per a tothom, en molts idiomes">
        <div className="presHeadStat presAnim" style={{ "--d": "140ms" }}>
          <strong><PresCount value={(free / total) * 100} format={(value) => `${Math.round(value)}%`} /></strong>
          <span>d'activitats gratuïtes</span>
        </div>
      </PresSlideHead>
      <div className="presGrid presGridRings">
        <div className="presCard presAnim" style={{ "--d": "200ms" }}>
          <h3>Mesures d'accessibilitat <small>% d'activitats</small></h3>
          <div className="presRings">
            {access.map(([key, label, color], i) => (
              <PresRing key={key} value={pct(key)} label={label} hint={`${count(key).toLocaleString("ca-ES")} activitats`} color={color} delay={260 + i * 120} />
            ))}
          </div>
        </div>
        <div className="presCard presAnim" style={{ "--d": "300ms" }}>
          <h3>Idiomes <small>% d'activitats</small></h3>
          <div className="presRings two">
            {idiomes.map(([key, label, color], i) => (
              <PresRing key={key} value={pct(key)} label={label} hint={`${count(key).toLocaleString("ca-ES")} activitats`} color={color} delay={400 + i * 120} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Corba acumulada de les inscripcions que es dibuixa sola. */
function PresInscripcionsTempsSlide({ data, index }) {
  const [hover, setHover] = useState(null);
  const series = useMemo(() => {
    const perDay = presCountBy(data.inscripcions.filter((row) => /^\d{4}-\d{2}-\d{2}/.test(row.dataAlta || "")), (row) => row.dataAlta.slice(0, 10));
    const days = Object.keys(perDay).sort();
    if (!days.length) return { points: [], total: 0, peak: null };
    const first = presParseDay(days[0]);
    const last = presParseDay(days[days.length - 1]);
    const points = [];
    let cumulative = 0;
    for (let date = new Date(first); date <= last; date.setDate(date.getDate() + 1)) {
      const key = presDayKey(date);
      cumulative += perDay[key] || 0;
      points.push({ key, day: perDay[key] || 0, cumulative });
    }
    const peak = points.reduce((best, point) => (point.day > (best?.day || 0) ? point : best), null);
    return { points, total: cumulative, peak };
  }, [data.inscripcions]);

  const width = 1000;
  const height = 420;
  const pad = { l: 56, r: 24, t: 20, b: 36 };
  const n = series.points.length;
  const x = (i) => pad.l + (i / Math.max(1, n - 1)) * (width - pad.l - pad.r);
  const y = (value) => height - pad.b - (value / Math.max(1, series.total)) * (height - pad.t - pad.b);
  const maxDay = Math.max(1, ...series.points.map((point) => point.day));
  const line = series.points.map((point, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(point.cumulative).toFixed(1)}`).join(" ");
  const area = n ? `${line} L${x(n - 1)},${height - pad.b} L${x(0)},${height - pad.b} Z` : "";
  const months = series.points.filter((point) => point.key.endsWith("-01"));
  const current = hover !== null ? series.points[hover] : null;

  const onMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = ((event.clientX - rect.left) / rect.width) * width;
    const i = Math.round(((ratio - pad.l) / (width - pad.l - pad.r)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Inscripcions" title="El ritme de les inscripcions">
        <div className="presHeadStats presAnim" style={{ "--d": "140ms" }}>
          <div><strong><PresCount value={series.total} /></strong><span>inscripcions confirmades</span></div>
          {series.peak && <div><strong><PresCount value={series.peak.day} /></strong><span>el dia amb més altes</span></div>}
        </div>
      </PresSlideHead>
      <div className="presCard presAnim presLineCard" style={{ "--d": "200ms" }}>
        {n ? (
          <svg viewBox={`0 0 ${width} ${height}`} className="presLine" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Inscripcions acumulades">
            <defs>
              <linearGradient id="presAreaGradient" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#FF6392" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#FF6392" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75, 1].map((ratio) => (
              <g key={ratio}>
                <line x1={pad.l} x2={width - pad.r} y1={y(series.total * ratio)} y2={y(series.total * ratio)} className="presGridLine" />
                <text x={pad.l - 8} y={y(series.total * ratio) + 4} className="presAxis" textAnchor="end">{Math.round(series.total * ratio).toLocaleString("ca-ES")}</text>
              </g>
            ))}
            {series.points.map((point, i) => (
              <rect
                key={point.key}
                x={x(i) - 1.5}
                width={3}
                y={height - pad.b - (point.day / maxDay) * 90}
                height={(point.day / maxDay) * 90}
                className="presDayBar"
                style={{ "--d": `${600 + i * 3}ms` }}
              />
            ))}
            {months.map((point) => (
              <text key={point.key} x={x(series.points.indexOf(point))} y={height - 12} className="presAxis" textAnchor="middle">
                {presParseDay(point.key).toLocaleDateString("ca-ES", { month: "short" }).replace(".", "")}
              </text>
            ))}
            <path d={area} fill="url(#presAreaGradient)" className="presAreaFill" />
            <path d={line} className="presLinePath" pathLength="1" />
            {series.peak && (
              <g className="presPeak">
                <circle cx={x(series.points.indexOf(series.peak))} cy={y(series.peak.cumulative)} r="7" />
                <text x={x(series.points.indexOf(series.peak)) - 14} y={y(series.peak.cumulative) - 4} textAnchor="end">
                  Rècord: {series.peak.day} el {presParseDay(series.peak.key).toLocaleDateString("ca-ES", { day: "numeric", month: "short" })}
                </text>
              </g>
            )}
            {current && (
              <g className="presCursor">
                <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} />
                <circle cx={x(hover)} cy={y(current.cumulative)} r="6" />
              </g>
            )}
          </svg>
        ) : (
          <div className="presEmpty">No hi ha dates d'alta a les inscripcions.</div>
        )}
        <div className="presLineInfo">
          {current ? (
            <>
              <b className="presCapital">{presLongDate(current.key)}</b>
              <span>{current.day.toLocaleString("ca-ES")} inscripcions aquest dia · {current.cumulative.toLocaleString("ca-ES")} acumulades</span>
            </>
          ) : (
            <span>Passa per sobre de la corba per veure cada dia. Les barres de sota són les inscripcions de cada dia.</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Bombolles de campanyes: mida segons les notícies, clicables. */
function presPackCircles(items, width, height) {
  const placed = [];
  const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
  const k = Math.sqrt((0.42 * width * height) / (Math.PI * total));
  items.forEach((item) => {
    const r = Math.max(20, Math.sqrt(item.value) * k);
    if (!placed.length) {
      placed.push({ ...item, r, x: width / 2, y: height / 2 });
      return;
    }
    for (let step = 0; step < 4000; step += 1) {
      const angle = step * 0.35;
      const distance = 4 + step * 0.9;
      const px = width / 2 + Math.cos(angle) * distance;
      const py = height / 2 + Math.sin(angle) * distance * 0.72;
      if (px - r < 4 || px + r > width - 4 || py - r < 4 || py + r > height - 4) continue;
      if (placed.every((circle) => Math.hypot(circle.x - px, circle.y - py) > circle.r + r + 6)) {
        placed.push({ ...item, r, x: px, y: py });
        return;
      }
    }
  });
  return placed;
}

function PresCampanyesSlide({ clipping, index }) {
  const [selected, setSelected] = useState("");
  const width = 900;
  const height = 520;
  const bubbles = useMemo(() => {
    const groups = {};
    clipping.impacts.forEach((row) => {
      const key = row.campanya;
      if (!groups[key]) groups[key] = { key, value: 0, valor: 0, rows: [] };
      groups[key].value += 1;
      groups[key].valor += row.valor;
      groups[key].rows.push(row);
    });
    return presPackCircles(Object.values(groups).sort((a, b) => b.value - a.value).slice(0, 14), width, height);
  }, [clipping.impacts]);
  const current = bubbles.find((bubble) => bubble.key === selected);
  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Premsa" title="De què ha parlat la premsa" />
      {clipping.status !== "ready" ? (
        <div className="presEmpty">{clipping.status === "loading" ? "Carregant les notícies…" : "No s'han pogut carregar les notícies."}</div>
      ) : (
        <div className="presGrid presGridMap">
          <div className="presCard presAnim presBubbleCard" style={{ "--d": "200ms" }}>
            <svg viewBox={`0 0 ${width} ${height}`} className="presBubbles" role="img" aria-label="Notícies per campanya">
              {bubbles.map((bubble, i) => (
                <g
                  key={bubble.key}
                  className={`presBubble ${selected === bubble.key ? "selected" : ""} ${selected && selected !== bubble.key ? "dimmed" : ""}`}
                  style={{ "--d": `${250 + i * 110}ms`, "--float": `${5 + (i % 4)}s`, "--c": PRES_TONES[i % PRES_TONES.length] }}
                  onClick={() => setSelected(selected === bubble.key ? "" : bubble.key)}
                >
                  <g style={{ transform: `translate(${bubble.x}px, ${bubble.y}px)` }}>
                    <g className="presBubbleInner">
                      <circle r={bubble.r} />
                      {bubble.r > 34 && (
                        <>
                          <text y={-4} className="presBubbleValue" style={{ fontSize: Math.max(14, bubble.r * 0.34) }}>{bubble.value.toLocaleString("ca-ES")}</text>
                          <text y={Math.max(12, bubble.r * 0.3)} className="presBubbleLabel" style={{ fontSize: Math.max(10, Math.min(15, bubble.r * 0.17)) }}>
                            {bubble.key.length > 22 ? `${bubble.key.slice(0, 20)}…` : bubble.key}
                          </text>
                        </>
                      )}
                      <title>{`${bubble.key}: ${bubble.value} notícies`}</title>
                    </g>
                  </g>
                </g>
              ))}
            </svg>
            <p className="presMapHint">Clica una bombolla</p>
          </div>
          <div className="presCard presAnim presSide" style={{ "--d": "300ms" }}>
            {current ? (
              <div className="presDistrictDetail" key={current.key}>
                <button type="button" className="presBack" onClick={() => setSelected("")}>← Totes les campanyes</button>
                <h3>{current.key}</h3>
                <strong className="presMid"><PresCount value={current.value} duration={700} /></strong>
                <small>notícies · {presEuros(current.valor)} de valor publicitari</small>
                <h4>Mitjans</h4>
                <PresBars items={presTopItems(presCountBy(current.rows, (row) => row.mitja))} limit={5} tone="#CDB4DB" showShare={false} />
                <h4>La notícia amb més valor</h4>
                {(() => {
                  const top = current.rows.slice().sort((a, b) => b.valor - a.valor)[0];
                  return top ? <p className="presQuoteMini"><b>{top.title}</b><span>{top.mitja} · {presEuros(top.valor)}</span></p> : null;
                })()}
              </div>
            ) : (
              <>
                <h3>Notícies per campanya</h3>
                <PresBars items={bubbles.map((bubble) => ({ key: bubble.key, value: bubble.value }))} limit={9} selected={selected} onSelect={setSelected} />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Targetes que giren una darrere l'altra amb els rècords. */
function PresRecordsSlide({ data, clipping, index }) {
  const records = useMemo(() => {
    const list = [];
    const perDay = presCountBy(data.passis.filter((row) => presParseDay(row.dataInici)), (row) => row.dataInici);
    const bestDay = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0];
    if (bestDay) list.push({ q: "El dia amb més activitats", value: bestDay[1], unit: "activitats", detail: presLongDate(bestDay[0]) });
    const topSpace = data.spaces[0];
    if (topSpace) list.push({ q: "L'espai que més ha acollit", value: topSpace.value, unit: "activitats", detail: topSpace.name });
    const perActivity = presTopItems(presCountBy(data.inscripcions, (row) => row.titolWeb))[0];
    if (perActivity) list.push({ q: "L'activitat amb més inscripcions", value: perActivity.value, unit: "inscripcions", detail: perActivity.key });
    const perPerson = presTopItems(presCountBy(data.inscripcions, (row) => (row.persona === undefined || row.persona === null ? "" : String(row.persona))))[0];
    if (perPerson) list.push({ q: "La persona més fidel", value: perPerson.value, unit: "activitats", detail: "una sola persona s'hi ha inscrit (dada anònima)" });
    const month = data.months.slice().sort((a, b) => b.value - a.value)[0];
    if (month) list.push({ q: "El mes més intens", value: month.value, unit: "activitats", detail: month.long });
    if (clipping.status === "ready") {
      const media = presTopItems(presCountBy(clipping.impacts, (row) => row.mitja))[0];
      if (media) list.push({ q: "El mitjà que més n'ha parlat", value: media.value, unit: "notícies", detail: media.key });
    }
    return list;
  }, [data, clipping]);

  const [flipped, setFlipped] = useState({});
  useEffect(() => {
    const timers = records.map((_, i) => setTimeout(() => setFlipped((current) => ({ ...current, [i]: true })), 900 + i * 550));
    return () => timers.forEach(clearTimeout);
  }, [records]);

  return (
    <div className="presSlideInner">
      <PresSlideHead index={index} kicker="Rècords" title="Els rècords de la Capitalitat">
        <span className="presHint presAnim" style={{ "--d": "140ms" }}>Clica una targeta per girar-la</span>
      </PresSlideHead>
      <div className="presRecords">
        {records.map((record, i) => (
          <button
            type="button"
            key={record.q}
            className={`presFlip presAnim ${flipped[i] ? "flipped" : ""}`}
            style={{ "--d": `${200 + i * 100}ms`, "--c": PRES_TONES[i % PRES_TONES.length] }}
            onClick={() => setFlipped((current) => ({ ...current, [i]: !current[i] }))}
          >
            <span className="presFlipInner">
              <span className="presFlipFront">
                <em>{String(i + 1).padStart(2, "0")}</em>
                <b>{record.q}</b>
                <small>?</small>
              </span>
              <span className="presFlipBack">
                <i>{record.q}</i>
                <strong>{flipped[i] ? <PresCount value={record.value} duration={900} /> : record.value.toLocaleString("ca-ES")}</strong>
                <small>{record.unit}</small>
                <b>{record.detail}</b>
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ===== Informe final: dades del gestor per a l'informe =====

function informeFamily(categoria) {
  const text = String(categoria || "").toLowerCase();
  if (text.includes("exposic")) return "Exposicions";
  if (text.includes("debat") || text.includes("confer")) return "Debats i conferències";
  if (/rut|visit/.test(text)) return "Rutes i visites";
  if (text.includes("taller") || text.includes("educa")) return "Tallers i educació";
  return "Cultura contemporània";
}
const INFORME_FAMILIES = ["Exposicions", "Debats i conferències", "Rutes i visites", "Cultura contemporània", "Tallers i educació"];
const INFORME_MESOS = ["Gener", "Febrer", "Març", "Abril", "Maig", "Juny", "Juliol", "Agost", "Setembre", "Octubre", "Novembre", "Desembre"];

function informeDistrictLabel(row) {
  const codi = presDistrictCode(row.districte);
  if (codi) return PRES_DISTRICTES[codi];
  const text = String(row.districte || "");
  if (/fora/i.test(text)) return "Fora de Barcelona (Territori)";
  if (/online|l[ií]nia/i.test(text)) return "En línia";
  return "Sense districte";
}

function informeItems(counts, { exclude = [], labelFor } = {}) {
  return Object.entries(counts)
    .filter(([key]) => key && !exclude.includes(key))
    .map(([key, value]) => ({ key, label: labelFor ? labelFor(key) : key, value }))
    .sort((a, b) => b.value - a.value);
}

function buildInformeFacts({ rows, inscripcions, inscripcionsMeta, participacio, clipping, budget }) {
  const passis = rows || [];
  const count = (list, getKey) => presCountBy(list, getKey);
  const n = (value) => Math.round(value || 0).toLocaleString("ca-ES");

  // Programa
  const propostes = new Set(passis.map((row) => row.id || String(row.idIntern || "").split("_")[0] || row.titol).filter(Boolean));
  const espaisCounts = count(passis, (row) => row.espai);
  const dies = new Set(passis.filter((row) => /^2026-/.test(row.dataInici || "")).map((row) => row.dataInici)).size;
  const perDistricteCounts = count(passis, informeDistrictLabel);
  const perDistricte = informeItems(perDistricteCounts, { exclude: ["Sense districte"] });
  const districtesAmbActivitat = Object.values(PRES_DISTRICTES).filter((nom) => perDistricteCounts[nom]).length;
  const foraRows = passis.filter((row) => !presDistrictCode(row.districte));
  const municipisFora = new Set(foraRows.map((row) => String(row.municipi || "").trim()).filter(Boolean)).size;

  const familyMonth = {};
  passis.forEach((row) => {
    if (!/^2026-/.test(row.dataInici || "")) return;
    const month = Number(row.dataInici.slice(5, 7)) - 1;
    const family = informeFamily(row.categoria);
    familyMonth[month] = familyMonth[month] || {};
    familyMonth[month][family] = (familyMonth[month][family] || 0) + 1;
  });
  const perFamiliaMes = [];
  const totals = INFORME_FAMILIES.map(() => 0);
  INFORME_MESOS.forEach((mes, m) => {
    if (!familyMonth[m]) return;
    const values = INFORME_FAMILIES.map((family) => familyMonth[m][family] || 0);
    values.forEach((value, i) => { totals[i] += value; });
    perFamiliaMes.push([mes, ...values.map(n), n(values.reduce((s, v) => s + v, 0))]);
  });
  perFamiliaMes.push(["Total", ...totals.map(n), n(totals.reduce((s, v) => s + v, 0))]);

  const spaceDistrict = {};
  passis.forEach((row) => {
    if (!row.espai) return;
    spaceDistrict[row.espai] = spaceDistrict[row.espai] || {};
    const label = informeDistrictLabel(row);
    spaceDistrict[row.espai][label] = (spaceDistrict[row.espai][label] || 0) + 1;
  });
  const topEspais = informeItems(espaisCounts).map((item) => ({
    ...item,
    districte: Object.entries(spaceDistrict[item.key] || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || "",
  }));

  const casaMap = new Map();
  passis.filter((row) => /des de casa/i.test(row.categoria || "")).forEach((row) => {
    const key = row.titol || row.titolWeb;
    if (!key || casaMap.has(key)) return;
    casaMap.set(key, {
      titol: key,
      categoria: row.categoria,
      data: row.dataInici ? row.dataInici.split("-").reverse().join("/") : "—",
      enllac: row.enllacInscripcions || "",
    });
  });

  const ACCESS = [
    ["accessMobilitatReduida", "Mobilitat reduïda"],
    ["accessRadioGuia", "Ràdio guia"],
    ["accessSubtitulacio", "Subtitulació"],
    ["accessLecturaFacil", "Lectura fàcil"],
    ["accessLlenguaSignes", "Llengua de signes"],
    ["accessBraille", "Braille"],
  ];
  const isAccessible = (row) => ACCESS.some(([key]) => row[key]);
  const accRows = passis.filter(isAccessible);
  const perTipologia = [];
  const accTotals = Array(9).fill(0);
  INFORME_FAMILIES.forEach((family) => {
    const familyRows = passis.filter((row) => informeFamily(row.categoria) === family);
    if (!familyRows.length) return;
    const accessible = familyRows.filter(isAccessible).length;
    const measures = ACCESS.map(([key]) => familyRows.filter((row) => row[key]).length);
    [familyRows.length, accessible, 0, ...measures].forEach((value, i) => { accTotals[i] += value; });
    perTipologia.push([family, n(familyRows.length), n(accessible), `${Math.round((accessible / familyRows.length) * 100)}%`, ...measures.map(n)]);
  });
  perTipologia.push(["Total", n(accTotals[0]), n(accTotals[1]), `${accTotals[0] ? Math.round((accTotals[1] / accTotals[0]) * 100) : 0}%`, ...accTotals.slice(3).map(n)]);

  const confirmades = (inscripcions || []).filter(isInscripcioConfirmada);
  const perIdWeb = count(confirmades, (row) => row.idWeb);
  const accIds = new Set(accRows.map((row) => row.idWeb).filter(Boolean));
  const inscrAcc = Object.entries(perIdWeb).reduce((sum, [id, value]) => sum + (accIds.has(id) ? value : 0), 0);
  const inscrLinked = Object.entries(perIdWeb).reduce((sum, [id, value]) => sum + (passis.some((row) => row.idWeb === id) ? value : 0), 0);

  // Participació oficial
  const resum = participacio?.data?.resum || null;
  const origen = (resum?.origen || []).filter((item) => item.value > 0).map((item) => ({ label: item.name, value: item.value, note: item.note }));
  const formats = (resum?.formats || []).filter((item) => item.value > 0).map((item) => ({ label: item.name, value: item.value }));

  // Inscripcions
  const totes = inscripcions || [];
  const persones = new Set(confirmades.map((row) => row.persona).filter((value) => value !== undefined && value !== null && value !== "")).size;
  const titleCategory = {};
  confirmades.forEach((row) => { if (row.titolWeb && !titleCategory[row.titolWeb]) titleCategory[row.titolWeb] = row.categoria; });
  const zones = informeItems(count(confirmades, (row) => row.zona), { exclude: ["sense", "estranger"], labelFor: (key) => inscripcionsMeta?.zones?.[key]?.nom || key });

  // Premsa
  const impacts = clipping?.impacts || [];
  const compten = impacts.filter((row) => row.compta);

  // Pressupost
  let finances = { status: budget?.status || "loading", error: budget?.error || "" };
  if (budget?.status === "ok") {
    const proposals = buildBudgetModel(budget.rows, passis);
    const group = (keyFn) => {
      const items = groupBudgetBy(proposals, keyFn).map((item) => ({ label: item.key, proposals: item.proposals, activities: item.activities, amount: item.amountVat }));
      items.sort((a, b) => b.amount - a.amount);
      items.push({ label: "Total", proposals: items.reduce((s, i) => s + i.proposals, 0), activities: items.reduce((s, i) => s + i.activities, 0), amount: items.reduce((s, i) => s + i.amount, 0) });
      return items;
    };
    const modalityLabel = { A: "A — sense cost per a la Capitalitat", B: "B — cofinançada", C: "C — finançada 100%" };
    finances = {
      status: "ok",
      perModalitat: group((item) => item.modality || "Sense modalitat").map((item) => ({ ...item, label: modalityLabel[item.label] || item.label })).sort((a, b) => (a.label === "Total") - (b.label === "Total") || a.label.localeCompare(b.label)),
      perCategoria: group((item) => item.category || "Sense categoria"),
    };
  }

  return {
    dataLabel: new Date().toLocaleDateString("ca-ES", { day: "numeric", month: "long", year: "numeric" }),
    passis: {
      total: passis.length,
      propostes: propostes.size,
      espais: Object.keys(espaisCounts).length,
      dies,
      districtesAmbActivitat,
      municipisFora,
      perDistricte,
      foraBcn: foraRows.length,
      perFamiliaMes,
      topEspais,
      desDeCasa: Array.from(casaMap.values()),
      idiomes: [
        { label: "Català", value: passis.filter((row) => row.idiomaCatala).length },
        { label: "Castellà", value: passis.filter((row) => row.idiomaCastella).length },
        { label: "Anglès", value: passis.filter((row) => row.idiomaAngles).length },
        { label: "Francès", value: passis.filter((row) => row.idiomaFrances).length },
      ],
      access: {
        anyCount: accRows.length,
        measures: ACCESS.map(([key, label]) => ({ label, value: passis.filter((row) => row[key]).length })).sort((a, b) => b.value - a.value),
        perTipologia,
        comparativa: {
          acc: { activitats: accRows.length, inscripcions: inscrAcc },
          noacc: { activitats: passis.length - accRows.length, inscripcions: Math.max(0, inscrLinked - inscrAcc) },
        },
      },
    },
    participacio: {
      status: participacio?.status || "loading",
      total: resum?.total || 0,
      origen,
      formats,
      propostesAmbDades: resum?.propostesAmbDades || 0,
      propostesTotal: resum?.propostesTotal || 0,
      mediacio: origen.find((item) => /media/i.test(item.label))?.value || 0,
      desDeCasa: origen.find((item) => /casa/i.test(item.label))?.value || 0,
    },
    inscripcions: {
      confirmades: confirmades.length,
      totals: totes.length,
      persones,
      bcnPct: confirmades.length ? (confirmades.filter((row) => row.ambit === "Barcelona").length / confirmades.length) * 100 : 0,
      estats: informeItems(count(totes, (row) => row.estatLabel)),
      ambit: informeItems(count(confirmades, (row) => row.ambit)),
      zones,
      genere: informeItems(count(confirmades, (row) => row.genereText)),
      arquitecte: informeItems(count(confirmades, (row) => row.esArquitecte)),
      canal: informeItems(count(confirmades, (row) => row.comEnsConeix)),
      idioma: informeItems(count(confirmades, (row) => row.idioma)),
      topActivitats: informeItems(count(confirmades, (row) => row.titolWeb)).map((item) => ({ ...item, categoria: titleCategory[item.key] })),
      exportat: inscripcionsMeta?.exportat ? `exportació del ${new Date(inscripcionsMeta.exportat).toLocaleDateString("ca-ES")}` : "",
    },
    premsa: {
      status: clipping?.status || "loading",
      error: clipping?.error || "",
      noticies: compten.length,
      valor: compten.reduce((sum, row) => sum + row.valor, 0),
      abast: compten.reduce((sum, row) => sum + row.abast, 0),
      mitjans: new Set(compten.map((row) => row.mitja)).size,
      perTipus: informeItems(count(compten, (row) => row.tipusLabel)),
      perCampanya: informeItems(count(compten, (row) => row.campanya)),
      topMitjans: informeItems(count(compten, (row) => row.mitja)),
      topNoticies: [...compten].sort((a, b) => b.valor - a.valor).slice(0, 10).map((row) => ({ title: row.title, mitja: row.mitja, data: row.published_at || "—", valor: row.valor })),
      pendents: impacts.filter((row) => row.status === "pendent").length,
    },
    finances,
  };
}

function InformeFinalView({ rows, inscripcions, inscripcionsMeta, participacioOficial }) {
  const [clipping, setClipping] = useState({ status: "loading", impacts: [] });
  const [budget, setBudget] = useState({ status: "loading", rows: [] });
  const [participacio, setParticipacio] = useState(participacioOficial);
  const [recalculating, setRecalculating] = useState(false);
  const [loadedAt, setLoadedAt] = useState(new Date());

  useEffect(() => {
    if (participacioOficial?.status === "ready") setParticipacio(participacioOficial);
  }, [participacioOficial]);

  const loadExtras = useCallback(async ({ withParticipacio = false } = {}) => {
    setRecalculating(true);
    const tasks = [
      Promise.all([
        loadClippingTable("press_reculls", "id,title,period_start,period_end,total_pages,status,created_at"),
        loadClippingTable("press_impacts", "id,recull_id,title,media_type,media_name,status,published_at,campaign,territory,language,importance,ave,economic_monthly,ots,amd,audience_monthly,url,created_at"),
      ])
        .then(([recullRows, impactRows]) => {
          const reculls = prepareClippingReculls(recullRows);
          setClipping({ status: "ready", impacts: prepareClippingImpacts(impactRows, reculls) });
        })
        .catch((error) => setClipping({ status: "error", impacts: [], error: error.message || String(error) })),
      fetch("/api/budget")
        .then(async (response) => {
          if (response.status === 401) return setBudget({ status: "noauth", rows: [] });
          const data = await response.json();
          if (!response.ok || !data.ok) throw new Error(data.error || `Error ${response.status}`);
          setBudget({ status: "ok", rows: data.rows || [] });
        })
        .catch((error) => setBudget({ status: "error", rows: [], error: error.message || String(error) })),
    ];
    if (withParticipacio) {
      tasks.push(
        loadParticipacioOficial()
          .then((data) => setParticipacio({ status: "ready", data, error: "" }))
          .catch((error) => setParticipacio((current) => (current?.data ? current : { status: "error", data: null, error: error.message || String(error) }))),
      );
    }
    await Promise.all(tasks);
    setLoadedAt(new Date());
    setRecalculating(false);
  }, []);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  const publishedRows = useMemo(() => getScopedRows(rows, "published"), [rows]);
  const facts = useMemo(
    () => buildInformeFacts({ rows: publishedRows, inscripcions, inscripcionsMeta, participacio, clipping, budget }),
    [publishedRows, inscripcions, inscripcionsMeta, participacio, clipping, budget]
  );

  const time = loadedAt.toLocaleTimeString("ca-ES", { hour: "2-digit", minute: "2-digit" });
  const statusLines = [
    { text: `Activitats publicades: ${publishedRows.length.toLocaleString("ca-ES")}`, tone: "ok" },
    { text: participacio?.status === "ready" ? "Participació oficial: llegida" : participacio?.status === "error" ? "Participació oficial: no disponible" : "Participació oficial: carregant…", tone: participacio?.status === "ready" ? "ok" : "warn" },
    { text: clipping.status === "ready" ? "Premsa: llegida" : clipping.status === "error" ? "Premsa: error" : "Premsa: carregant…", tone: clipping.status === "ready" ? "ok" : "warn" },
    { text: budget.status === "ok" ? "Pressupost: llegit" : budget.status === "noauth" ? "Pressupost: cal iniciar sessió a Pressupost" : budget.status === "error" ? "Pressupost: error" : "Pressupost: carregant…", tone: budget.status === "ok" ? "ok" : "warn" },
    { text: `Darrer càlcul: ${time}` },
  ];

  return (
    <>
      <Top title="Informe final" subtitle="Informe de tancament de la Capitalitat amb dades en directe, xifres editables i exportació a PDF, Word i imatges." />
      <InformeFinal
        facts={facts}
        buildChapters={buildInformeChapters}
        statusLines={statusLines}
        onRecalculate={() => loadExtras({ withParticipacio: true })}
        recalculating={recalculating}
        reportDate={new Date().toLocaleDateString("ca-ES", { day: "numeric", month: "long", year: "numeric" })}
      />
    </>
  );
}

const PRES_VIEW_TO_SLIDE = {
  dashboard: "portada",
  temps: "programa",
  activitats: "programa",
  propostes: "programa",
  calendari: "programa",
  direccio: "programa",
  espais: "espais",
  participacio: "participacio",
  inscripcions: "public",
  clipping: "premsa",
};

function PresentacioCapitalitat({ rows, inscripcions, inscripcionsMeta, participacioOficial, apiSpaces, startView, onClose }) {
  const data = usePresentationData({ rows, inscripcions, inscripcionsMeta, participacioOficial, apiSpaces });
  const clipping = useClippingForPresentation();
  const rootRef = useRef(null);

  const slides = useMemo(
    () => [
      { id: "portada", section: "Inici", title: "Portada", mark: "★", render: () => <PresCoverSlide data={data} clipping={clipping} />, cover: true },
      { id: "participacio", section: "Participació", title: "Quanta gent hi ha participat", render: (n) => <PresParticipacioSlide data={data} index={n} /> },
      { id: "programa", section: "Programa", title: "Un any d'activitats", render: (n) => <PresProgramaSlide data={data} index={n} /> },
      { id: "calendari", section: "Programa", title: "365 dies de Capitalitat", render: (n) => <PresCalendariSlide data={data} index={n} /> },
      { id: "horaris", section: "Programa", title: "De sol a sol", render: (n) => <PresHorariSlide data={data} index={n} /> },
      { id: "territori", section: "Territori", title: "Tots els districtes", render: (n) => <PresTerritoriSlide data={data} index={n} /> },
      { id: "espais", section: "Territori", title: "La ciutat com a escenari", render: (n) => <PresEspaisSlide data={data} index={n} /> },
      { id: "accessibilitat", section: "Accessibilitat", title: "Per a tothom, en molts idiomes", render: (n) => <PresAccessibilitatSlide data={data} index={n} /> },
      { id: "public", section: "Públic", title: "D'on ve el públic", render: (n) => <PresPublicSlide data={data} index={n} /> },
      { id: "perfil", section: "Públic", title: "Qui hi ha vingut", render: (n) => <PresPerfilSlide data={data} index={n} /> },
      { id: "inscripcionsTemps", section: "Públic", title: "El ritme de les inscripcions", render: (n) => <PresInscripcionsTempsSlide data={data} index={n} /> },
      { id: "premsa", section: "Premsa", title: "La Capitalitat als mitjans", render: (n) => <PresPremsaSlide clipping={clipping} index={n} /> },
      { id: "campanyes", section: "Premsa", title: "De què ha parlat la premsa", render: (n) => <PresCampanyesSlide clipping={clipping} index={n} /> },
      { id: "records", section: "Rècords", title: "Els rècords de la Capitalitat", render: (n) => <PresRecordsSlide data={data} clipping={clipping} index={n} /> },
      { id: "gracies", section: "Final", title: "Gràcies", mark: "✓", render: () => <PresEndSlide data={data} clipping={clipping} />, cover: true },
    ],
    [data, clipping]
  );

  const [index, setIndex] = useState(() => Math.max(0, slides.findIndex((slide) => slide.id === PRES_VIEW_TO_SLIDE[startView])));
  const [direction, setDirection] = useState(1);
  const [overview, setOverview] = useState(false);
  const [help, setHelp] = useState(false);
  const [laser, setLaser] = useState(false);
  const [navOpen, setNavOpen] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const laserRef = useRef(null);

  const go = useCallback((next) => {
    setIndex((current) => {
      const target = Math.max(0, Math.min(slides.length - 1, typeof next === "function" ? next(current) : next));
      setDirection(target >= current ? 1 : -1);
      return target;
    });
  }, [slides.length]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else rootRef.current?.requestFullscreen?.().catch(() => {});
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    document.body.classList.add("presenting");
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.body.classList.remove("presenting");
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.target.closest?.("input, textarea, select")) return;
      const key = event.key;
      if (key === "Escape") {
        event.preventDefault();
        if (help) setHelp(false);
        else if (overview) setOverview(false);
        else if (!document.fullscreenElement) onClose();
        return;
      }
      if (key === "g" || key === "G") { setOverview((value) => !value); return; }
      if (key === "?") { setHelp((value) => !value); return; }
      if (key === "l" || key === "L") { setLaser((value) => !value); return; }
      if (key === "f" || key === "F") { toggleFullscreen(); return; }
      if (key === "m" || key === "M") { setNavOpen((value) => !value); return; }
      if (overview) return;
      if (["ArrowRight", "PageDown", " "].includes(key)) { event.preventDefault(); go((i) => i + 1); }
      else if (["ArrowLeft", "PageUp"].includes(key)) { event.preventDefault(); go((i) => i - 1); }
      else if (key === "Home") { event.preventDefault(); go(0); }
      else if (key === "End") { event.preventDefault(); go(slides.length - 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, help, overview, onClose, slides.length, toggleFullscreen]);

  useEffect(() => {
    if (!laser) return undefined;
    const move = (event) => {
      if (laserRef.current) laserRef.current.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [laser]);

  const sections = useMemo(() => {
    const list = [];
    slides.forEach((slide, i) => {
      const last = list[list.length - 1];
      if (last && last.section === slide.section) last.slides.push({ ...slide, i });
      else list.push({ section: slide.section, mark: slide.mark, i, slides: [{ ...slide, i }] });
    });
    return list;
  }, [slides]);

  const slide = slides[index];
  let sectionNumber = 0;

  return (
    <div ref={rootRef} className={`presRoot ${navOpen ? "" : "navClosed"} ${laser ? "laserOn" : ""}`} role="dialog" aria-label="Mode presentació">
      <div className="presBackdrop" aria-hidden="true"><i /><i /><i /></div>

      <aside className="presNav" aria-label="Apartats de la presentació">
        <BrandMark className="presBrand" />
        <p className="presNavKicker">Resultats</p>
        <p className="presNavTitle">Capitalitat 2026</p>
        <ol className="presNavList">
          {sections.map((section) => {
            const active = slide.section === section.section;
            const done = !active && section.slides[section.slides.length - 1].i < index;
            const number = section.mark ? section.mark : String(++sectionNumber).padStart(2, "0");
            return (
              <li key={section.section + section.i} className={`${active ? "on" : ""} ${done ? "done" : ""}`}>
                <i className="presDot" />
                <button type="button" onClick={() => go(section.i)}>
                  <span className="presNavNum">{number}</span>
                  <span className="presNavLabel">
                    {section.section}
                    {section.slides.length > 1 && <small>{section.slides.length} diapositives</small>}
                  </span>
                </button>
                {active && section.slides.length > 1 && (
                  <ol>
                    {section.slides.map((item) => (
                      <li key={item.id} className={item.i === index ? "here" : ""}>
                        <button type="button" onClick={() => go(item.i)}>{item.title}</button>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
        <p className="presNavFoot">Diapositiva {index + 1} de {slides.length}</p>
      </aside>

      <section className="presMain">
        <header className="presTopbar">
          <button type="button" className="presIconBtn" onClick={() => setNavOpen((value) => !value)} title="Mostra o amaga l'índex (M)" aria-label="Índex">☰</button>
          <span className="presWhere">{slide.section}</span>
          <span className="presCounter">{index + 1} / {slides.length}</span>
          <button type="button" className={`presIconBtn ${overview ? "active" : ""}`} onClick={() => setOverview((value) => !value)} title="Vista general (G)" aria-label="Vista general">▦</button>
          <button type="button" className={`presIconBtn ${laser ? "active" : ""}`} onClick={() => setLaser((value) => !value)} title="Punter làser (L)" aria-label="Punter làser">◉</button>
          <button type="button" className={`presIconBtn ${help ? "active" : ""}`} onClick={() => setHelp((value) => !value)} title="Dreceres (?)" aria-label="Ajuda">?</button>
          <button type="button" className="presIconBtn" onClick={toggleFullscreen} title="Pantalla completa (F)" aria-label="Pantalla completa">{isFullscreen ? "⤡" : "⤢"}</button>
          <button type="button" className="presIconBtn" onClick={onClose} title="Surt (Esc)" aria-label="Surt de la presentació">×</button>
        </header>

        <div className="presViewport">
          <div key={slide.id} className={`presSlide ${direction < 0 ? "back" : ""} ${slide.cover ? "isCover" : ""}`}>
            {slide.render(slides.slice(0, index).filter((item) => !item.cover).length + 1)}
          </div>
        </div>

        <footer className="presFooter">
          <div className="presProgress"><i style={{ width: `${((index + 1) / slides.length) * 100}%` }} /></div>
          <button type="button" className="presIconBtn" onClick={() => go((i) => i - 1)} disabled={index === 0} aria-label="Anterior">‹</button>
          <button type="button" className="presIconBtn" onClick={() => go((i) => i + 1)} disabled={index === slides.length - 1} aria-label="Següent">›</button>
        </footer>
      </section>

      {overview && (
        <div className="presOverview" role="dialog" aria-label="Vista general">
          <header>
            <h2>Vista general</h2>
            <span>{slides.length} diapositives · clica'n una per anar-hi</span>
            <button type="button" className="presIconBtn" onClick={() => setOverview(false)} aria-label="Tanca">×</button>
          </header>
          <div className="presOverviewGrid">
            {slides.map((item, i) => (
              <button
                type="button"
                key={item.id}
                className={`presThumb ${i === index ? "current" : ""}`}
                style={{ "--d": `${i * 50}ms` }}
                onClick={() => { go(i); setOverview(false); }}
              >
                <span className="presThumbNum">{i + 1}</span>
                <span className="presThumbSection">{item.section}</span>
                <strong>{item.title}</strong>
              </button>
            ))}
          </div>
        </div>
      )}

      {help && (
        <div className="presHelp" role="dialog" aria-label="Dreceres de teclat" onClick={() => setHelp(false)}>
          <div onClick={(event) => event.stopPropagation()}>
            <h3>Dreceres</h3>
            <dl>
              <dt>→ · Espai</dt><dd>Diapositiva següent</dd>
              <dt>←</dt><dd>Diapositiva anterior</dd>
              <dt>G</dt><dd>Vista general</dd>
              <dt>F</dt><dd>Pantalla completa</dd>
              <dt>L</dt><dd>Punter làser</dd>
              <dt>M</dt><dd>Mostra o amaga l'índex</dd>
              <dt>Esc</dt><dd>Surt</dd>
            </dl>
            <p>Les barres i els mapes són clicables: filtren la diapositiva.</p>
          </div>
        </div>
      )}

      {laser && <div ref={laserRef} className="presLaser" aria-hidden="true" />}
    </div>
  );
}


const BOSS_COSMICA_KPIS = [
  { label: "Notes de premsa", value: 20, hint: "1 gener – 30 juny" },
  { label: "Rodes i presentacions", value: 9, hint: "gestionades" },
  { label: "Butlletins", value: 20, hint: "setmanals" },
  { label: "Subscriptors finals", value: 5644, hint: "+376,3%" },
  { label: "Obertura mitjana", value: 65.85, suffix: "%", hint: "newsletter" },
  { label: "Clics totals", value: 13953, hint: "butlletins" },
];

const BOSS_COSMICA_ACTIONS = [
  { date: "2026-01-13", type: "Nota de premsa", label: "Presentació programació" },
  { date: "2026-01-30", type: "Nota de premsa", label: "Llum BCN" },
  { date: "2026-02-06", type: "Newsletter", label: "Butlletí #1" },
  { date: "2026-02-14", type: "Nota de premsa", label: "Gran Maqueta Barcelona" },
  { date: "2026-03-04", type: "Nota de premsa", label: "Març · Les Corts" },
  { date: "2026-04-01", type: "Nota de premsa", label: "Abril · Sants-Montjuïc" },
  { date: "2026-04-13", type: "Nota de premsa", label: "Acte institucional" },
  { date: "2026-05-07", type: "Nota de premsa", label: "Barcelona 2035" },
  { date: "2026-05-27", type: "Nota de premsa", label: "La construcció de la metròpoli" },
  { date: "2026-06-01", type: "Nota de premsa", label: "Juny · Horta-Guinardó" },
  { date: "2026-06-07", type: "Nota de premsa", label: "La ciutat que volem" },
  { date: "2026-06-11", type: "Nota de premsa", label: "Cupó ONCE" },
  { date: "2026-06-25", type: "Nota de premsa", label: "Internalities + Arquitectura premiada" },
  { date: "2026-06-29", type: "Newsletter", label: "Butlletí #20" },
];

const BOSS_BRANDED_IMPACTS = [
  "La Positiva",
  "Le Cool",
  "Diario Design",
  "Lightecture",
  "On Diseño",
  "Diseño Interior",
  "Architectural Digest",
  "Time Out",
  "ElDiario.es",
  "Tot Barcelona",
  "Mammaproof",
  "Sortir amb nens",
];


const BOSS_SOCIAL_KPIS = [
  { label: "Seguidors", value: "24.230", delta: "+74,52%", hint: "Comunitat final a Instagram" },
  { label: "Balanç net de seguidors", value: "+10.350", delta: "57/dia", hint: "Mitjana aproximada de captació" },
  { label: "Visualitzacions", value: "7,38 M", delta: "+1.078%", hint: "Totes les vegades que s'ha vist contingut" },
  { label: "Abast mitjà diari", value: "10.260", delta: "+1.070%", hint: "Comptes únics/dia" },
  { label: "Interaccions", value: "29.120", delta: "+412%", hint: "Likes, comentaris, guardats i compartits" },
  { label: "Contingut total", value: "1.541", delta: "+1.593%", hint: "67 posts + 8 reels + 1.466 stories" },
];

const BOSS_SOCIAL_PUBLICATION_KPIS = [
  { label: "Publicacions", value: 67, delta: "+109,38%" },
  { label: "Engagement posts", value: 6.79, suffix: "", delta: "+38,55%" },
  { label: "Abast mitjà per post", value: 6401, delta: "+76,40%" },
  { label: "M’agrada", value: 17580, delta: "+299,52%" },
  { label: "Comentaris", value: 326, delta: "+365,71%" },
  { label: "Guardats", value: 2618, delta: "+335,61%" },
  { label: "Comparticions", value: 8602, delta: "+1.285,19%" },
];

const BOSS_SOCIAL_REEL_KPIS = [
  { label: "Reels", value: 8, delta: "+100%" },
  { label: "Engagement reels", value: 6.53, delta: "+23,08%" },
  { label: "Abast mitjà per reel", value: 24950, delta: "+950,47%" },
  { label: "Interaccions reels", value: 13030, delta: "+2.485,91%" },
  { label: "M’agrada reels", value: 9581, delta: "+2.208,67%" },
  { label: "Guardats reels", value: 1154, delta: "+3.746,67%" },
  { label: "Comparticions reels", value: 2130, delta: "+3.844,44%" },
];

const BOSS_SOCIAL_STORY_KPIS = [
  { label: "Històries", value: 1466, delta: "+2.565,45%" },
  { label: "Visualitzacions stories", value: 533970, delta: "+1.671,03%" },
  { label: "Abast mitjà story", value: 359.05, delta: "-33,24%" },
];

const BOSS_SOCIAL_GENDER = {
  "Dona": 43.31,
  "Home": 28.62,
  "No identificat": 28.07,
};

const BOSS_SOCIAL_AGE = {
  "13–17": 0.2,
  "18–24": 4.9,
  "25–34": 27.3,
  "35–44": 27.4,
  "45–54": 21.5,
  "55–64": 12.0,
  "65+": 6.7,
};

const BOSS_SOCIAL_TOP_COUNTRIES = [
  { name: "Spain", value: 73.52 },
  { name: "Argentina", value: 2.87 },
  { name: "Mexico", value: 2.54 },
  { name: "Italy", value: 2.22 },
  { name: "Brazil", value: 2.16 },
  { name: "United States", value: 1.31 },
  { name: "Chile", value: 1.27 },
  { name: "Colombia", value: 1.22 },
  { name: "Portugal", value: 1.22 },
  { name: "France", value: 1.19 },
];

const BOSS_SOCIAL_TOP_CITIES = [
  { name: "Barcelona", value: 42.21 },
  { name: "Madrid", value: 2.06 },
  { name: "L'Hospitalet de Llobregat", value: 1.59 },
  { name: "Badalona", value: 1.27 },
  { name: "Sant Cugat del Vallès", value: 1.17 },
  { name: "Mexico City", value: 0.90 },
  { name: "Santiago", value: 0.88 },
  { name: "Sabadell", value: 0.78 },
  { name: "Lima", value: 0.78 },
  { name: "Buenos Aires", value: 0.76 },
];

const BOSS_SOCIAL_TOP_POSTS = [
  { date: "2026-01-13", label: "Presentació de la programació", visualitzacions: 186250, abast: 125080, likes: 7534, comentaris: 79, guardats: 901, seguidors: 1538, engagement: 11.48 },
  { date: "2026-02-14", label: "Inauguració Maqueta Pla de Barcelona", visualitzacions: 92940, abast: 43760, likes: 1350, comentaris: 18, guardats: 260, seguidors: 44, engagement: 4.78 },
  { date: "2026-05-07", label: "Barcelona del 2035", visualitzacions: 70420, abast: 30450, likes: 942, comentaris: 100, guardats: 172, seguidors: 42, engagement: 4.84 },
  { date: "2026-04-13", label: "Acte institucional de Barcelona 2026", visualitzacions: 69730, abast: 29310, likes: 1063, comentaris: 30, guardats: 36, seguidors: 34, engagement: 4.24 },
  { date: "2026-02-08", label: "Patrimoni arquitectònic de Barcelona", visualitzacions: 31100, abast: 18260, likes: 668, comentaris: 8, guardats: 69, seguidors: 33, engagement: 4.63 },
  { date: "2026-01-27", label: "Crida de voluntariat", visualitzacions: 32880, abast: 13850, likes: 633, comentaris: 18, guardats: 254, seguidors: 55, engagement: 10.18 },
];

const BOSS_SOCIAL_TOP_REELS = [
  { date: "2026-05-15", label: "Antic hospital mental transformat", visualitzacions: 47300, abast: 34230, likes: 2220, guardats: 224, comentaris: 30, compartits: 502, engagement: 8.69 },
  { date: "2026-03-20", label: "Antiga editorial racionalista", visualitzacions: 45620, abast: 31930, likes: 1021, guardats: 172, comentaris: 12, compartits: 196, engagement: 4.39 },
  { date: "2026-02-17", label: "21.000 hores d’impressió 3D", visualitzacions: 47130, abast: 30780, likes: 1544, guardats: 201, comentaris: 34, compartits: 667, engagement: 7.95 },
  { date: "2026-06-15", label: "Aigua de Barcelona", visualitzacions: 36010, abast: 26320, likes: 1664, guardats: 292, comentaris: 26, compartits: 285, engagement: 8.61 },
  { date: "2026-03-30", label: "Afegir una planta a un edifici", visualitzacions: 35570, abast: 23600, likes: 684, guardats: 75, comentaris: 7, compartits: 116, engagement: 3.74 },
  { date: "2026-04-15", label: "Antiga cooperativa obrera", visualitzacions: 29340, abast: 20590, likes: 1056, guardats: 93, comentaris: 14, compartits: 170, engagement: 6.47 },
];

const BOSS_SOCIAL_TOP_HASHTAGS = [
  { hashtag: "#uia2026bcn", publicacions: 1, visualitzacions: 18560, likes: 357, comentaris: 0 },
  { hashtag: "#becoming", publicacions: 1, visualitzacions: 18560, likes: 357, comentaris: 0 },
  { hashtag: "#barcelona2026", publicacions: 65, visualitzacions: 12830, likes: 268, comentaris: 5 },
  { hashtag: "#barcelonaarquitectura", publicacions: 65, visualitzacions: 12830, likes: 268, comentaris: 5 },
  { hashtag: "#arquitecturabcn", publicacions: 65, visualitzacions: 12830, likes: 268, comentaris: 5 },
  { hashtag: "#santjordibcn", publicacions: 3, visualitzacions: 7744, likes: 99, comentaris: 2 },
  { hashtag: "#8m", publicacions: 1, visualitzacions: 5944, likes: 121, comentaris: 1 },
  { hashtag: "#novíssims", publicacions: 1, visualitzacions: 5649, likes: 92, comentaris: 0 },
];

const BOSS_SOCIAL_TOP_STORIES = [
  { date: "2026-02-14", label: "Inauguració Maqueta Pla de Barcelona", impressions: 3300, abast: 3164, respostes: 1, darrere: 98, endavant: 728, sortides: 113 },
  { date: "2026-02-14", label: "Maqueta · representació del territori", impressions: 2514, abast: 2467, respostes: 0, darrere: 107, endavant: 811, sortides: 40 },
  { date: "2026-01-14", label: "Cobertura postpresentació", impressions: 2181, abast: 2152, respostes: 2, darrere: 39, endavant: 1328, sortides: 371 },
  { date: "2026-01-13", label: "Programació sense precedents", impressions: 2089, abast: 2011, respostes: 1, darrere: 103, endavant: 750, sortides: 68 },
  { date: "2026-06-28", label: "Cobertura UIA / ciutat", impressions: 1832, abast: 1768, respostes: 2, darrere: 42, endavant: 1080, sortides: 135 },
  { date: "2026-06-28", label: "Cobertura UIA / skyline", impressions: 1587, abast: 1560, respostes: 3, darrere: 111, endavant: 1304, sortides: 62 },
];

const BOSS_SOCIAL_INSIGHTS = [
  "Semestre rècord: la comunitat gairebé es duplica i el contingut es multiplica per més de deu sense perdre engagement.",
  "Els pics principals s’expliquen per fites institucionals: presentació de la programació, Maqueta Pla de Barcelona, acte institucional i Llum BCN.",
  "Els Reels són la palanca més eficient: 8 peces amb 24.950 comptes d’abast mitjà, gairebé quatre vegades un post de mur.",
  "Les stories funcionen com a cobertura diària i republicació de comunitat; la caiguda d’abast mitjà és efecte del volum molt alt.",
  "El segon semestre ha de connectar continguts socials amb pàgines concretes del programa i mesurar visites, inscripcions i assistència.",
];

const BOSS_PLAUSIBLE_SHARE_URL =
  "https://plausible.io/share/bcn1015?auth=5aQ1n4ZoDy095uraz96yC&period=custom&keybindHint=C&from=2026-01-01&to=2026-06-30";

const BOSS_PLAUSIBLE_STATIC_EXPORT_URL = "/data/plausible/bcn1015-2026-01-01-2026-06-30.json";
const BOSS_PLAUSIBLE_FROM = "2026-01-01";
const BOSS_PLAUSIBLE_TO = "2026-06-30";

const BOSS_DIGITAL_CAMPAIGNS = [
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "La Vanguardia",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "El Periódico",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "El País Bcn",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "20 Minutos Bcn",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "El Nacional",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "Diari Ara",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "Punt Avui",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "Nació Digital",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "3Cat",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista",
    "support": "3Cat",
    "section": "ROS",
    "format": "Pre-roll 20''",
    "start": "2026-02-27",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista Estatal",
    "support": "Diario.es",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista Estatal",
    "support": "Diario ABC",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista Estatal",
    "support": "La Razon",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista Estatal",
    "support": "El Confidencial",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Generalista Estatal",
    "support": "Público",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Local",
    "support": "Crónica Global",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Local",
    "support": "Metropoli Abierta",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Local",
    "support": "Tot Barcelona",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "Ràdio Online",
    "support": "Spotify",
    "section": "ROS",
    "format": "Falca + cover",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "Barcelona Secreta",
    "section": "ROS",
    "format": "Artículo BC + Amplificació en XXSS (IG)",
    "start": "2026-03-09",
    "end": "2026-03-26",
    "impressions": 300000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "Cultura",
    "support": "TimeOut",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-02-23",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "Nuvol",
    "section": "ROS",
    "format": "Campanya de difusió de l’Any de l’Arquitectura amb publicitat display a Núvol, continguts editorials periòdics, notes d’agenda, presència a la newsletter i amplificació a xarxes socials.",
    "start": "2026-03-10",
    "end": "2026-03-24",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "Cultura",
    "support": "Le Cool",
    "section": "ROS",
    "format": "Branded Content + Post patrocinat en web i newsletter + banner en web",
    "start": "2026-02-26",
    "end": "2026-03-15",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "El Mueble",
    "section": "ROS",
    "format": "Branded content (article homne i subhome, display + Ig Story + Post FB)",
    "start": "2026-03-09",
    "end": "2026-03-15",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "Afinitat",
    "support": "Arquitectura y diseño",
    "section": "ROS",
    "format": "Brand Week",
    "start": "2026-03-12",
    "end": "2026-03-18",
    "impressions": 125000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "Afinitat",
    "support": "Diario Design",
    "section": "ROS",
    "format": "Branded Content + Publicacions a XXSS + Newsletter",
    "start": "2026-03-05",
    "end": "2026-03-05",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "Afinitat",
    "support": "Lightecture",
    "section": "ROS",
    "format": "Banner destacado en todas las páginas\n1 publicación editorial en la web (artículo o noticia sobre el programa / actividades)\nDifusión en nuestra newsletter semanal\nPublicaciones en redes sociales (LinkedIn + Instagram)\nInclusión en carrusel de destacados \nBanner en newsletter semanal",
    "start": "2026-03-01",
    "end": "2026-04-01",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "Atresplayer",
    "section": "",
    "format": "Pre-roll 20''",
    "start": "2026-02-27",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "Mediaset Infinity (Mitele)",
    "section": "",
    "format": "Pre-roll 20''",
    "start": "2026-02-27",
    "end": "2026-03-15",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "La Vanguardia",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "El Periódico",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "El País Bcn",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "20 Minutos Bcn",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "El Nacional",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "Diari Ara",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "Punt Avui",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "Nació Digital",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 100000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista",
    "support": "3Cat",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista Estatal",
    "support": "Diario.es",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 110000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista Estatal",
    "support": "Diario ABC",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista Estatal",
    "support": "La Razon",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista Estatal",
    "support": "El Confidencial",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Generalista Estatal",
    "support": "Público",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Local",
    "support": "Crónica Global",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Local",
    "support": "Metropoli Abierta",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Local",
    "support": "Tot Barcelona",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 110000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Ràdio Online",
    "support": "Spotify",
    "section": "ROS",
    "format": "Falca + cover",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 130000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Ràdio Online",
    "support": "Ivoox",
    "section": "ROS",
    "format": "Falca",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 110000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Ràdio Online",
    "support": "CATALUNYARADIO.CAT",
    "section": "ROS",
    "format": "Falca",
    "start": "2026-05-01",
    "end": "2026-05-31",
    "impressions": 80000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Ràdio Online",
    "support": "RAC1.CAT-IP BARCELONA",
    "section": "ROS",
    "format": "Falca",
    "start": "2026-05-01",
    "end": "2026-05-31",
    "impressions": 80000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Ràdio Online",
    "support": "Radio Primavera Sound",
    "section": "ROS",
    "format": "5 podcats",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 165000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "Cultura",
    "support": "TimeOut",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 90000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "Vilaweb",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 95000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "Cultura",
    "support": "Le Cool",
    "section": "ROS",
    "format": "Branded Content + Post patrocinat en web i newsletter + banner en web",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "Afinitat",
    "support": "Arquitectura y diseño",
    "section": "ROS",
    "format": "Brand Week",
    "start": "2026-05-11",
    "end": "2026-05-17",
    "impressions": 125000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "Afinitat",
    "support": "La Positiva",
    "section": "ROS",
    "format": "Branded + Banner 300x300 + XXSS",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "Afinitat",
    "support": "Diario Design",
    "section": "ROS",
    "format": "Secció patrocinada Newsletter",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "Afinitat",
    "support": "Lightecture",
    "section": "ROS",
    "format": "Banner destacado en todas las páginas\n1 publicación editorial en la web (artículo o noticia sobre el programa / actividades)\nDifusión en nuestra newsletter semanal\nPublicaciones en redes sociales (LinkedIn + Instagram)\nInclusión en carrusel de destacados \nBanner en newsletter semanal",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "On Diseño",
    "section": "ROS",
    "format": "Advertorial",
    "start": "2026-05-04",
    "end": "2026-05-10",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "Diseño Interior",
    "section": "ROS",
    "format": "Branded Content + Support Agenda Digital i Revista",
    "start": "2026-05-01",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Segunda Onada",
    "creative": "",
    "support": "Architectural Digest",
    "section": "ROS",
    "format": "Branded Contentq",
    "start": "2026-05-07",
    "end": "2026-05-07",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "La Vanguardia",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "El Periódico",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "El País Bcn",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "20 Minutos Bcn",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "El Nacional",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "Diari Ara",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "Punt Avui",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 190000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "Nació Digital",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 188000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista",
    "support": "3Cat",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 180000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista Estatal",
    "support": "Diario.es",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 180000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista Estatal",
    "support": "El Confidencial",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 180000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Generalista Estatal",
    "support": "Público",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 180000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Local",
    "support": "Crónica Global",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 130000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Local",
    "support": "Metropoli Abierta",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 130000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Local",
    "support": "Tot Barcelona",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 130000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Ràdio Online",
    "support": "Spotify",
    "section": "ROS",
    "format": "Falca + cover",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 150000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Ràdio Online",
    "support": "Ivoox",
    "section": "ROS",
    "format": "Falca",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 165000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Afinitat",
    "support": "Arquitectura y diseño",
    "section": "ROS",
    "format": "Robaplanes doble",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 170000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "Afinitat",
    "support": "Diario Design",
    "section": "ROS",
    "format": "Secció patrocinada Newsletter",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Tercera onada",
    "creative": "Afinitat",
    "support": "Lightecture",
    "section": "ROS",
    "format": "Banner destacado en todas las páginas\n1 publicación editorial en la web (artículo o noticia sobre el programa / actividades)\nDifusión en nuestra newsletter semanal\nPublicaciones en redes sociales (LinkedIn + Instagram)\nInclusión en carrusel de destacados \nBanner en newsletter semanal",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Anual",
    "creative": "",
    "support": "Agenda Pública",
    "section": "ROS",
    "format": "Banners",
    "start": "2026-02-01",
    "end": "2026-11-30",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "FIXA"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "Wemass Audio",
    "section": "ROS",
    "format": "Audio",
    "start": "2026-02-25",
    "end": "2026-03-15",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "014 ON Media - Afinitat Universitats",
    "section": "ROS",
    "format": "Varis Banners",
    "start": "2026-02-25",
    "end": "2026-03-15",
    "impressions": 140000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "DV360",
    "section": "ROS",
    "format": "Vídeo Programatic",
    "start": "2026-03-02",
    "end": "2026-04-30",
    "impressions": 0,
    "clicks": 0,
    "views": 70000,
    "emails": 0,
    "buy": "CPV"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "TV360",
    "section": "ROS",
    "format": "Pre-roll 20''",
    "start": "2026-03-06",
    "end": "2026-03-31",
    "impressions": 0,
    "clicks": 0,
    "views": 85000,
    "emails": 0,
    "buy": "CPV"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "Wemass Audio",
    "section": "ROS",
    "format": "Audio",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 130000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "014 ON Media - Afinitat Universitats",
    "section": "ROS",
    "format": "Varis Banners",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 130000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "DV360",
    "section": "ROS",
    "format": "Vídeo Programatic",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 60000,
    "emails": 0,
    "buy": "CPV"
  },
  {
    "wave": "Tercera onada",
    "creative": "",
    "support": "Wemass Audio",
    "section": "ROS",
    "format": "Audio",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 165000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "",
    "support": "014 ON Media - Afinitat Universitats",
    "section": "ROS",
    "format": "Varis Banners",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 165000,
    "clicks": 0,
    "views": 0,
    "emails": 0,
    "buy": "CPM"
  },
  {
    "wave": "Tercera onada",
    "creative": "",
    "support": "DV360",
    "section": "ROS",
    "format": "Vídeo Programatic",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 0,
    "clicks": 0,
    "views": 60000,
    "emails": 0,
    "buy": "CPV"
  },
  {
    "wave": "Primer onada",
    "creative": "",
    "support": "Google SEM",
    "section": "",
    "format": "Adwords",
    "start": "2026-03-06",
    "end": "2026-04-30",
    "impressions": 0,
    "clicks": 3000,
    "views": 0,
    "emails": 0,
    "buy": "CPC"
  },
  {
    "wave": "Segona onada",
    "creative": "",
    "support": "Google SEM",
    "section": "",
    "format": "Adwords",
    "start": "2026-04-27",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 3000,
    "views": 0,
    "emails": 0,
    "buy": "CPC"
  },
  {
    "wave": "Tercera onada",
    "creative": "",
    "support": "Google SEM",
    "section": "",
    "format": "Adwords",
    "start": "2026-09-14",
    "end": "2026-12-23",
    "impressions": 0,
    "clicks": 1095,
    "views": 0,
    "emails": 0,
    "buy": "CPC"
  },
  {
    "wave": "Sense onada",
    "creative": "",
    "support": "Arquitectura y Diseño",
    "section": "Toda la BBDD",
    "format": "Banner newsletter (600*410px)",
    "start": "2026-05-01",
    "end": "2026-05-31",
    "impressions": 0,
    "clicks": 0,
    "views": 0,
    "emails": 30800,
    "buy": "FIXA"
  }
];

function bossDateObject(dateString) {
  if (!isValidDateString(dateString)) return null;
  const date = new Date(`${dateString}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function bossAddDays(dateString, days) {
  const date = bossDateObject(dateString);
  if (!date) return "";
  date.setDate(date.getDate() + days);
  return toLocalISODate(date);
}

function bossDaysBetween(start, end) {
  const from = bossDateObject(start);
  const to = bossDateObject(end);
  if (!from || !to || to < from) return [];
  const days = [];
  const cursor = new Date(from);
  while (cursor <= to) {
    days.push(toLocalISODate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

function bossNumber(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number : 0;
}

function bossCampaignWeight(campaign) {
  return (
    bossNumber(campaign.impressions) / 1000 +
    bossNumber(campaign.clicks) * 25 +
    bossNumber(campaign.views) / 350 +
    bossNumber(campaign.emails) / 125 +
    (normalizeLooseText(campaign.buy).includes("fixa") ? 250 : 0)
  );
}

function bossCampaignsInRange(from, to) {
  return BOSS_DIGITAL_CAMPAIGNS.filter((campaign) => {
    const start = campaign.start || "";
    const end = campaign.end || start;
    return start && end && (!to || start <= to) && (!from || end >= from);
  });
}

function bossActiveCampaignsOn(date) {
  return BOSS_DIGITAL_CAMPAIGNS.filter((campaign) => {
    const start = campaign.start || "";
    const end = campaign.end || start;
    return start && end && start <= date && date <= end;
  });
}

function bossCommunicationEventsNear(date, windowDays = 2) {
  return BOSS_COSMICA_ACTIONS.filter((action) => {
    if (!isValidDateString(action.date)) return false;
    const diff = Math.abs(dateDiffDays(action.date, date));
    return diff <= windowDays;
  });
}

function bossBuildCampaignDailySeries(from, to) {
  const days = bossDaysBetween(from, to);
  const byDay = Object.fromEntries(days.map((date) => [date, { date, pressure: 0, campaigns: [], actions: [] }]));

  bossCampaignsInRange(from, to).forEach((campaign) => {
    const start = campaign.start < from ? from : campaign.start;
    const end = campaign.end > to ? to : campaign.end;
    const activeDays = bossDaysBetween(start, end);
    const dailyWeight = bossCampaignWeight(campaign) / Math.max(activeDays.length, 1);

    activeDays.forEach((date) => {
      if (!byDay[date]) return;
      byDay[date].pressure += dailyWeight;
      byDay[date].campaigns.push(campaign);
    });
  });

  BOSS_COSMICA_ACTIONS.forEach((action) => {
    if (byDay[action.date]) byDay[action.date].actions.push(action);
  });

  return days.map((date) => byDay[date]);
}

function bossNormalizePlausibleRows(results = []) {
  if (!Array.isArray(results)) return [];
  return results
    .map((row) => ({
      date: String(row.date || row.day || "").slice(0, 10),
      visitors: bossNumber(row.visitors),
      pageviews: bossNumber(row.pageviews),
      visits: bossNumber(row.visits),
      events: bossNumber(row.events),
    }))
    .filter((row) => isValidDateString(row.date));
}

async function loadBossPlausibleStaticExport(from, to) {
  const response = await fetch(BOSS_PLAUSIBLE_STATIC_EXPORT_URL, { cache: "no-store" });

  if (!response.ok) {
    throw new Error(`No s'ha trobat l'export de Plausible a ${BOSS_PLAUSIBLE_STATIC_EXPORT_URL}`);
  }

  const data = await response.json();
  const results = bossNormalizePlausibleRows(data.results || []).filter((row) => {
    return (!from || row.date >= from) && (!to || row.date <= to);
  });

  return {
    ...data,
    ok: true,
    source: "static_export",
    from,
    to,
    results,
  };
}

async function loadBossPlausibleTimeseries(from, to) {
  const params = new URLSearchParams({ from, to });

  try {
    const response = await fetch(`/api/plausible?${params.toString()}`, { cache: "no-store" });
    const data = await response.json().catch(() => ({}));

    if (response.ok && data.ok && Array.isArray(data.results) && data.results.length) {
      return { ...data, source: "api" };
    }

    const staticData = await loadBossPlausibleStaticExport(from, to);
    return {
      ...staticData,
      apiWarning: data.error || "Dades carregades des de l'export CSV de Plausible; API en directe pendent.",
    };
  } catch (error) {
    try {
      const staticData = await loadBossPlausibleStaticExport(from, to);
      return {
        ...staticData,
        apiWarning: "Dades carregades des de l'export CSV de Plausible; API en directe pendent.",
      };
    } catch (staticError) {
      throw new Error(error.message || staticError.message || "No s'ha pogut carregar Plausible.");
    }
  }
}

function bossMergeTrafficCampaignSeries(trafficRows, campaignRows) {
  const trafficByDate = new Map(bossNormalizePlausibleRows(trafficRows).map((row) => [row.date, row]));
  const maxPressure = Math.max(...campaignRows.map((row) => row.pressure || 0), 1);

  return campaignRows.map((campaignDay) => {
    const traffic = trafficByDate.get(campaignDay.date) || {};
    const activeCampaignNames = Array.from(new Set((campaignDay.campaigns || []).map((campaign) => campaign.support).filter(Boolean))).slice(0, 5);

    return {
      date: campaignDay.date,
      label: formatCompactDate(campaignDay.date),
      visitors: bossNumber(traffic.visitors),
      pageviews: bossNumber(traffic.pageviews),
      visits: bossNumber(traffic.visits),
      campaignPressure: Math.round(((campaignDay.pressure || 0) / maxPressure) * 100),
      campaignRaw: Math.round(campaignDay.pressure || 0),
      campaignCount: campaignDay.campaigns.length,
      activeCampaigns: activeCampaignNames.join(" · "),
      actions: (campaignDay.actions || []).map((action) => action.label).join(" · "),
    };
  });
}

function bossAverageVisitors(series, start, end) {
  const rows = series.filter((row) => row.date >= start && row.date <= end && row.visitors > 0);
  if (!rows.length) return 0;
  return rows.reduce((sum, row) => sum + row.visitors, 0) / rows.length;
}

function bossCampaignImpactRows(series) {
  return bossCampaignsInRange(BOSS_PLAUSIBLE_FROM, BOSS_PLAUSIBLE_TO)
    .map((campaign) => {
      const beforeStart = bossAddDays(campaign.start, -7);
      const beforeEnd = bossAddDays(campaign.start, -1);
      const avgDuring = bossAverageVisitors(series, campaign.start, campaign.end);
      const avgBefore = bossAverageVisitors(series, beforeStart, beforeEnd);
      const uplift = avgBefore ? ((avgDuring - avgBefore) / avgBefore) * 100 : 0;

      return {
        ...campaign,
        avgDuring,
        avgBefore,
        uplift,
        totalWeight: bossCampaignWeight(campaign),
      };
    })
    .sort((a, b) => Math.abs(b.uplift) - Math.abs(a.uplift))
    .slice(0, 20);
}

function BossComposedTrafficChart({ data }) {
  const visible = data.filter((row) => row.visitors > 0 || row.pageviews > 0 || row.campaignPressure > 0);
  return (
    <section className="bossPanel bossWebChartPanel">
      <div className="bossPanelHead">
        <h2>Web vs pressió de campanya</h2>
        <span>{visible.length} dies</span>
      </div>
      <div className="bossWebChart">
        <ResponsiveContainer width="100%" height={390}>
          <ComposedChart data={visible} margin={{ top: 18, right: 24, bottom: 48, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} angle={-38} textAnchor="end" height={72} tick={{ fontSize: 11 }} interval={Math.max(0, Math.floor(visible.length / 18))} />
            <YAxis yAxisId="left" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
            <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
            <Tooltip formatter={(value, name) => [Number(value).toLocaleString("ca-ES"), name]} />
            <Legend />
            <Bar yAxisId="right" dataKey="campaignPressure" name="Pressió campanya 0–100" fill="#FFE45E" radius={[6, 6, 0, 0]} />
            <Line yAxisId="left" type="monotone" dataKey="visitors" name="Visitants web" stroke="#2f6fdd" strokeWidth={3} dot={false} />
            <Line yAxisId="left" type="monotone" dataKey="pageviews" name="Pàgines vistes" stroke="#FF6392" strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function BossWebCampaignPanel({ cutoffDate }) {
  const from = BOSS_PLAUSIBLE_FROM;
  const to = cutoffDate && cutoffDate < BOSS_PLAUSIBLE_TO ? cutoffDate : BOSS_PLAUSIBLE_TO;
  const [traffic, setTraffic] = useState([]);
  const [loadingTraffic, setLoadingTraffic] = useState(false);
  const [trafficError, setTrafficError] = useState("");
  const [trafficMeta, setTrafficMeta] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadingTraffic(true);
      setTrafficError("");
      try {
        const data = await loadBossPlausibleTimeseries(from, to);
        if (cancelled) return;
        setTraffic(bossNormalizePlausibleRows(data.results || []));
        setTrafficMeta(data);
        if (data.apiWarning) {
          setTrafficError(data.apiWarning);
        }
      } catch (error) {
        if (cancelled) return;
        setTraffic([]);
        setTrafficMeta(null);
        setTrafficError(error.message || "No s'ha pogut carregar Plausible.");
      } finally {
        if (!cancelled) setLoadingTraffic(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [from, to]);

  const campaignDaily = useMemo(() => bossBuildCampaignDailySeries(from, to), [from, to]);
  const mergedSeries = useMemo(() => bossMergeTrafficCampaignSeries(traffic, campaignDaily), [traffic, campaignDaily]);
  const hasTraffic = mergedSeries.some((row) => row.visitors > 0 || row.pageviews > 0);
  const trafficTotals = mergedSeries.reduce((acc, row) => {
    acc.visitors += row.visitors || 0;
    acc.pageviews += row.pageviews || 0;
    acc.visits += row.visits || 0;
    return acc;
  }, { visitors: 0, pageviews: 0, visits: 0 });
  const plannedCampaigns = bossCampaignsInRange(from, to);
  const plannedImpressions = plannedCampaigns.reduce((sum, item) => sum + bossNumber(item.impressions), 0);
  const plannedClicks = plannedCampaigns.reduce((sum, item) => sum + bossNumber(item.clicks), 0);
  const plannedViews = plannedCampaigns.reduce((sum, item) => sum + bossNumber(item.views), 0);
  const plannedEmails = plannedCampaigns.reduce((sum, item) => sum + bossNumber(item.emails), 0);
  const peakRows = [...mergedSeries]
    .filter((row) => row.visitors > 0 || row.pageviews > 0)
    .sort((a, b) => (b.visitors || b.pageviews) - (a.visitors || a.pageviews))
    .slice(0, 12)
    .map((row) => ({
      ...row,
      nearbyActions: bossCommunicationEventsNear(row.date, 2).map((action) => `${action.type} · ${action.label}`).join(" · "),
      activeCampaigns: row.activeCampaigns || bossActiveCampaignsOn(row.date).map((campaign) => campaign.support).slice(0, 5).join(" · "),
    }));
  const impactRows = hasTraffic ? bossCampaignImpactRows(mergedSeries) : plannedCampaigns
    .sort((a, b) => bossCampaignWeight(b) - bossCampaignWeight(a))
    .slice(0, 20);

  return (
    <>
      <section className="bossKpiGrid">
        <BossBigNumber label="Visitants web" value={hasTraffic ? formatParticipationNumber(trafficTotals.visitors) : "pendent"} hint={loadingTraffic ? "carregant..." : "Plausible"} />
        <BossBigNumber label="Pàgines vistes" value={hasTraffic ? formatParticipationNumber(trafficTotals.pageviews) : "pendent"} hint="Plausible" />
        <BossBigNumber label="Campanyes digitals" value={plannedCampaigns.length} hint={`${formatCompactDate(from)} – ${formatCompactDate(to)}`} />
        <BossBigNumber label="Impressions planificades" value={formatParticipationNumber(plannedImpressions)} hint={`${formatParticipationNumber(plannedClicks)} clics · ${formatParticipationNumber(plannedViews)} views`} />
        <BossBigNumber label="Emailings garantits" value={formatParticipationNumber(plannedEmails)} hint="pla digital" />
      </section>

      {trafficError && <div className="notice bossWebNotice">⚠ {trafficError}</div>}

      <div className="bossWebToolbar noExport">
        <a className="externalLink" href={BOSS_PLAUSIBLE_SHARE_URL} target="_blank" rel="noreferrer">Obrir Plausible complet →</a>
        <button
          type="button"
          disabled={loadingTraffic}
          onClick={() => {
            setTraffic([]);
            setTrafficMeta(null);
            setTrafficError("");
            setLoadingTraffic(true);
            loadBossPlausibleTimeseries(from, to)
              .then((data) => {
                setTraffic(bossNormalizePlausibleRows(data.results || []));
                setTrafficMeta(data);
                if (data.apiWarning) setTrafficError(data.apiWarning);
              })
              .catch((error) => setTrafficError(error.message || "No s'ha pogut carregar Plausible."))
              .finally(() => setLoadingTraffic(false));
          }}
        >
          {loadingTraffic ? "Carregant..." : "Actualitzar Plausible"}
        </button>
      </div>

      <div className="bossGrid two">
        <BossComposedTrafficChart data={mergedSeries} />

        <section className="bossPanel bossPlausibleEmbedPanel">
          <div className="bossPanelHead">
            <h2>Plausible en directe</h2>
            <span>{trafficMeta?.siteId || "bcn1015"}</span>
          </div>
          <iframe
            className="bossPlausibleFrame"
            src={BOSS_PLAUSIBLE_SHARE_URL}
            title="Plausible · Barcelona Capital Mundial de l'Arquitectura"
            loading="lazy"
          />
        </section>

        <BossMiniTable
          title="Dies amb més trànsit i què passava"
          rows={peakRows}
          columns={[
            { key: "date", label: "Data", render: (r) => formatCompactDate(r.date) },
            { key: "visitors", label: "Visitants", render: (r) => formatParticipationNumber(r.visitors || r.pageviews) },
            { key: "campaignPressure", label: "Pressió", render: (r) => `${r.campaignPressure}/100` },
            { key: "activeCampaigns", label: "Campanyes actives", render: (r) => r.activeCampaigns || "Sense campanya activa" },
            { key: "nearbyActions", label: "Accions properes", render: (r) => r.nearbyActions || "—" },
          ]}
        />

        <BossMiniTable
          title={hasTraffic ? "Campanyes amb més variació web" : "Campanyes digitals planificades"}
          rows={impactRows}
          columns={[
            { key: "support", label: "Suport" },
            { key: "wave", label: "Onada" },
            { key: "dates", label: "Dates", render: (r) => `${formatCompactDate(r.start)} – ${formatCompactDate(r.end)}` },
            { key: "impressions", label: "Garantit", render: (r) => `${formatParticipationNumber(r.impressions || 0)} imp · ${formatParticipationNumber(r.clicks || 0)} clics · ${formatParticipationNumber(r.views || 0)} views` },
            { key: "uplift", label: hasTraffic ? "Variació" : "Pes", render: (r) => hasTraffic ? `${Math.round(r.uplift || 0)}%` : formatParticipationNumber(Math.round(bossCampaignWeight(r))) },
          ]}
        />

        <BossMiniTable
          title="Fonts de trànsit Plausible"
          rows={trafficMeta?.summary?.topSources || []}
          columns={[
            { key: "name", label: "Font" },
            { key: "visitors", label: "Visitants", render: (r) => formatParticipationNumber(r.visitors || 0) },
            { key: "bounce_rate", label: "Rebot", render: (r) => `${r.bounce_rate || 0}%` },
            { key: "visit_duration", label: "Durada", render: (r) => `${r.visit_duration || 0}s` },
          ]}
        />

        <BossMiniTable
          title="UTM campanyes detectades a la web"
          rows={trafficMeta?.summary?.topUtmCampaigns || []}
          columns={[
            { key: "name", label: "Campanya" },
            { key: "visitors", label: "Visitants", render: (r) => formatParticipationNumber(r.visitors || 0) },
            { key: "bounce_rate", label: "Rebot", render: (r) => `${r.bounce_rate || 0}%` },
            { key: "visit_duration", label: "Durada", render: (r) => `${r.visit_duration || 0}s` },
          ]}
        />

        <BossMiniTable
          title="Pàgines més vistes"
          rows={trafficMeta?.summary?.topPages || []}
          columns={[
            { key: "name", label: "Pàgina" },
            { key: "visitors", label: "Visitants", render: (r) => formatParticipationNumber(r.visitors || 0) },
            { key: "pageviews", label: "Vistes", render: (r) => formatParticipationNumber(r.pageviews || 0) },
            { key: "time_on_page", label: "Temps", render: (r) => `${r.time_on_page || 0}s` },
          ]}
        />

        <section className="bossPanel bossInsightPanel">
          <h2>Com llegir-ho</h2>
          <p>La barra groga és la pressió de campanya normalitzada 0–100. Les línies són visitants i pàgines vistes de Plausible. Quan una pujada de web coincideix amb notes de premsa, newsletters, branded content o planificació digital, el Boss té una evidència clara per explicar l’efecte comunicació.</p>
          <p>Aquesta versió ja pot funcionar sense compte de Plausible gràcies a l'export CSV guardat a <b>/data/plausible</b>. Si més endavant tenim <b>PLAUSIBLE_API_KEY</b>, la mateixa pestanya passarà a dades en directe sense canviar la interfície.</p>
        </section>
      </div>
    </>
  );
}

function bossInCutoff(row, cutoffDate) {
  const start = isValidDateString(row?.dataInici) ? row.dataInici : "";
  return Boolean(start) && (!cutoffDate || start <= cutoffDate);
}

function bossPublicationLabel(row) {
  return row?.importar ? "Publicades" : "No publicades";
}

function bossIsFinished(row, cutoffDate) {
  const end = isValidDateString(row?.dataFinal) ? row.dataFinal : row?.dataInici;
  return isValidDateString(end) && (!cutoffDate || end <= cutoffDate);
}

function bossIsPaid(row) {
  const entrada = normalizeLooseText(row?.entrada || "");
  return entrada === "de pagament" ? "De pagament" : "Gratuïta";
}

function bossInscriptionPreviousLabel(row) {
  const entrada = normalizeLooseText(row?.entrada || "");
  return entrada === "de pagament" || entrada === "gratuita amb inscripcio previa"
    ? "Amb inscripció prèvia"
    : "Sense inscripció prèvia";
}

function bossTimeBand(row) {
  const value = String(row?.franjaHoraria || "").trim();
  return value || "Sense franja";
}

function bossHasAccessibility(row) {
  return Boolean(
    row?.accessRadioGuia ||
    row?.accessSubtitulacio ||
    row?.accessLlenguaSignes ||
    row?.accessBraille ||
    row?.accessLecturaFacil ||
    row?.accessMobilitatReduida ||
    row?.accessDetalls
  );
}

function bossSustainabilityLabel(row) {
  const text = normalizeLooseText(`${row?.sostenible || ""} ${row?.sostenibilitat || ""} ${row?.entradetaCat || ""} ${row?.categoria || ""}`);
  if (text.includes("sosten")) return "Amb criteri sostenible";
  return "Sense dada explícita";
}

function bossLanguageData(rows) {
  return {
    "Català": rows.filter((row) => row.idiomaCatala).length,
    "Castellà": rows.filter((row) => row.idiomaCastella).length,
    "Anglès": rows.filter((row) => row.idiomaAngles).length,
    "Francès": rows.filter((row) => row.idiomaFrances).length,
    "No idioma": rows.filter((row) => !row.idiomaCatala && !row.idiomaCastella && !row.idiomaAngles && !row.idiomaFrances).length,
  };
}

function bossIsAudiovisual(row) {
  const categoria = normalizeLooseText(row?.categoria || "");
  const text = normalizeLooseText(`${row?.categoria || ""} ${row?.modalitat || ""} ${row?.assistencia || ""} ${row?.entrada || ""} ${row?.titol || ""}`);

  // Criteri BOSS: la categoria "Des de casa" correspon a activitats online, TV o audiovisuals.
  // No s'ha de barrejar amb assistència física, ocupació ni territori presencial.
  if (categoria === "des de casa" || categoria.includes("des de casa")) return true;

  return ["audiovisual", "stream", "streaming", "online", "digital", "video", "visualitz", "reproduccions", "youtube", "webinar", "televisio", "tv"].some((term) => text.includes(term));
}

function getBossAudiovisualValue(row) {
  // Camp nou del Google Sheets d'inscripcions: DES DE CASA.
  // És la dada prioritària per a les audiències online de les activitats de categoria “Des de casa”.
  const desDeCasa = Number(row?.desDeCasa) || parseParticipationNumber(row?.des_de_casa);
  if (desDeCasa > 0) return desDeCasa;

  const visitants = Number(row?.visitants) || 0;
  if (visitants > 0) return visitants;

  // Fallback antic: alguns registres podien tenir el número al camp ASSISTÈNCIA.
  const assistencia = parseParticipationNumber(row?.assistencia);
  if (assistencia > 0) return assistencia;

  return 0;
}

function bossParticipationScope(participacio, cutoffDate) {
  return participacio.filter((row) => bossInCutoff(row, cutoffDate));
}

function bossAbsenteeismByCategory(rows) {
  return aggregateParticipationBy(rows.filter((row) => row.teInscripcions && row.hasInscritsData && row.hasVisitantsData), (row) => row.categoria, 12)
    .map((item) => ({
      ...item,
      absents: Math.max((item.inscrits || 0) - (item.visitants || 0), 0),
      absentisme: item.inscrits > 0 ? (Math.max(item.inscrits - item.visitants, 0) / item.inscrits) * 100 : 0,
      ocupacio: item.aforament > 0 ? (item.visitants / item.aforament) * 100 : 0,
    }))
    .sort((a, b) => b.absentisme - a.absentisme);
}

function bossCountPercentData(rows, labelFn) {
  const counts = countBy(rows.map((row) => ({ label: labelFn(row) || "Sense dades" })), "label");
  return Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, value]));
}

function bossPercent(value, total) {
  if (!total) return "0%";
  return `${Math.round((value / total) * 100)}%`;
}

function BossBigNumber({ label, value, hint, tone = "blue" }) {
  return (
    <div className={`bossBigNumber ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <em>{hint}</em>}
    </div>
  );
}

function BossMiniTable({ title, rows, columns }) {
  return (
    <section className="bossPanel bossTablePanel">
      <div className="bossPanelHead">
        <h2>{title}</h2>
        <span>{rows.length} registres</span>
      </div>
      <div className="bossTableWrap">
        <table className="bossTable">
          <thead>
            <tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.id || row.name || row.label || index}-${index}`}>
                {columns.map((column) => <td key={column.key}>{column.render ? column.render(row, index) : row[column.key]}</td>)}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={columns.length}>Sense dades amb els filtres actuals.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function BossHorizontalMetric({ title, data, valueKey = "value", labelKey = "name", suffix = "" }) {
  const entries = Array.isArray(data) ? data.slice(0, 12) : toChartEntries(data, 12);
  const max = Math.max(...entries.map((item) => Number(item[valueKey]) || 0), 1);
  return (
    <section className="bossPanel">
      <div className="bossPanelHead">
        <h2>{title}</h2>
        <span>Top {entries.length}</span>
      </div>
      <div className="bossMetricList">
        {entries.map((item, index) => {
          const value = Number(item[valueKey]) || 0;
          return (
            <div className="bossMetricRow" key={`${item[labelKey]}-${index}`}>
              <div>
                <b>{String(item[labelKey] || "Sense dades")}</b>
                <span>{formatParticipationNumber ? formatParticipationNumber(value) : value}{suffix}</span>
              </div>
              <i><em style={{ width: `${(value / max) * 100}%` }} /></i>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function BossFilters({ cutoffDate, setCutoffDate, filters, setFilters, options }) {
  function update(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  return (
    <section className="bossFilters noExport">
      <div className="bossCutoffBox">
        <span>Data de tall</span>
        <input type="date" value={cutoffDate} onChange={(event) => setCutoffDate(event.target.value)} />
        <button type="button" onClick={() => setCutoffDate("2026-06-30")}>30/06</button>
      </div>
      <label><span>Publicació</span><select value={filters.status} onChange={(e) => update("status", e.target.value)}><option value="publicades">Publicades</option><option value="no_publicades">No publicades</option><option value="all">Totes</option></select></label>
      <label><span>ABC</span><select value={filters.modalitat} onChange={(e) => update("modalitat", e.target.value)}><option value="all">Totes</option>{options.modalitats.map((item) => <option key={item} value={item}>Modalitat {item}</option>)}</select></label>
      <label><span>Responsable</span><select value={filters.manager} onChange={(e) => update("manager", e.target.value)}><option value="all">Totes</option>{options.managers.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
      <label><span>Districte</span><select value={filters.district} onChange={(e) => update("district", e.target.value)}><option value="all">Tots</option>{options.districts.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label><span>Categoria</span><select value={filters.category} onChange={(e) => update("category", e.target.value)}><option value="all">Totes</option>{options.categories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      <label><span>Dades</span><select value={filters.data} onChange={(e) => update("data", e.target.value)}><option value="all">Totes</option><option value="inscripcio_previa">Amb inscripció prèvia</option><option value="aforament">Amb aforament</option><option value="pagament">De pagament</option><option value="gratis">Gratuïtes</option><option value="access">Amb accessibilitat</option></select></label>
      <button type="button" onClick={() => setFilters({ status: "publicades", modalitat: "all", manager: "all", district: "all", category: "all", data: "all" })}>Netejar</button>
    </section>
  );
}

function BossDataView({ section, rows, inscripcions = [], participacio = [], apiSpaces = [] }) {
  const [cutoffDate, setCutoffDate] = useState("2026-06-30");
  const [filters, setFilters] = useState({ status: "publicades", modalitat: "all", manager: "all", district: "all", category: "all", data: "all" });

  const cutoffRows = useMemo(() => rows.filter((row) => bossInCutoff(row, cutoffDate)), [rows, cutoffDate]);
  const statusCutoffRows = useMemo(() => cutoffRows.filter((row) => {
    if (filters.status === "publicades") return row.importar;
    if (filters.status === "no_publicades") return !row.importar;
    return true;
  }), [cutoffRows, filters.status]);
  const options = useMemo(() => ({
    modalitats: Array.from(new Set(statusCutoffRows.map((row) => getModalitatKey(row.modalitat)).filter(Boolean))).sort(),
    managers: Array.from(new Map(statusCutoffRows.map((row) => [getManagerKey(row.encarregada), getManagerLabel(row.encarregada)]).filter(([key]) => key)).entries()).map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label, "ca")),
    districts: Array.from(new Set(statusCutoffRows.map((row) => row.districte).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
    categories: Array.from(new Set(statusCutoffRows.map((row) => row.categoria).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
  }), [statusCutoffRows]);

  const filteredRows = useMemo(() => statusCutoffRows.filter((row) => {
    const matchesModalitat = filters.modalitat === "all" || getModalitatKey(row.modalitat) === filters.modalitat;
    const matchesManager = filters.manager === "all" || getManagerKey(row.encarregada) === filters.manager;
    const matchesDistrict = filters.district === "all" || row.districte === filters.district;
    const matchesCategory = filters.category === "all" || row.categoria === filters.category;
    const matchesData =
      filters.data === "all" ||
      (filters.data === "inscripcio_previa" && bossInscriptionPreviousLabel(row) === "Amb inscripció prèvia") ||
      (filters.data === "aforament" && row.aforament) ||
      (filters.data === "pagament" && bossIsPaid(row) === "De pagament") ||
      (filters.data === "gratis" && bossIsPaid(row) === "Gratuïta") ||
      (filters.data === "access" && bossHasAccessibility(row));
    return matchesModalitat && matchesManager && matchesDistrict && matchesCategory && matchesData;
  }), [statusCutoffRows, filters]);

  const idWebSet = useMemo(() => new Set(filteredRows.map((row) => row.idWeb).filter(Boolean)), [filteredRows]);
  const idWebToActivity = useMemo(() => {
    const map = new Map();
    filteredRows.forEach((row) => { if (row.idWeb && !map.has(row.idWeb)) map.set(row.idWeb, row); });
    return map;
  }, [filteredRows]);
  const filteredInscripcions = useMemo(() => inscripcions.filter((row) => row.idWeb && idWebSet.has(row.idWeb)), [inscripcions, idWebSet]);
  const filteredParticipacio = useMemo(() => bossParticipationScope(participacio, cutoffDate).filter((row) => {
    const matchesModalitat = filters.modalitat === "all" || getModalitatKey(row.modalitat) === filters.modalitat;
    const matchesManager = filters.manager === "all" || getManagerKey(row.encarregada) === filters.manager;
    const matchesDistrict = filters.district === "all" || row.districte === filters.district;
    const matchesCategory = filters.category === "all" || row.categoria === filters.category;
    return matchesModalitat && matchesManager && matchesDistrict && matchesCategory;
  }), [participacio, cutoffDate, filters]);

  const finishedRows = filteredRows.filter((row) => bossIsFinished(row, cutoffDate));
  const physicalRows = filteredParticipacio.filter((row) => !bossIsAudiovisual(row));
  const audiovisualRows = filteredParticipacio.filter(bossIsAudiovisual);
  const physicalVisitors = sumParticipation(physicalRows, "visitants");
  const audiovisualVisitors = audiovisualRows.reduce((sum, row) => sum + getBossAudiovisualValue(row), 0);
  const participationReachTotal = physicalVisitors + audiovisualVisitors;
  const inscrits = filteredInscripcions.reduce((sum, row) => sum + (row.entrades || 1), 0);
  const publicadesCount = filteredRows.filter((row) => row.importar).length;
  const noPublicadesCount = filteredRows.filter((row) => !row.importar).length;
  const passisAmbAforament = filteredRows.filter((row) => row.aforament).length;
  const passisAmbInscripcioPrevia = filteredRows.filter((row) => bossInscriptionPreviousLabel(row) === "Amb inscripció prèvia").length;
  const absentismeRows = filteredParticipacio.filter((row) => row.teInscripcions && row.hasInscritsData && row.hasVisitantsData);
  const inscritsAmbVisitants = sumParticipation(absentismeRows, "inscrits");
  const visitantsAmbInscrits = sumParticipation(absentismeRows, "visitants");
  const absentisme = inscritsAmbVisitants ? Math.max(inscritsAmbVisitants - visitantsAmbInscrits, 0) / inscritsAmbVisitants * 100 : 0;
  const occupancyRows = filteredParticipacio.filter((row) => row.hasAforamentData && row.hasVisitantsData && row.aforament > 0);
  const ocupacio = sumParticipation(occupancyRows, "aforament") ? sumParticipation(occupancyRows, "visitants") / sumParticipation(occupancyRows, "aforament") * 100 : 0;

  const abcData = countBy(filteredRows.map((row) => ({ modalitat: getModalitatKey(row.modalitat) || "Sense ABC" })), "modalitat");
  const managerData = countBy(filteredRows.map((row) => ({ manager: getManagerLabel(row.encarregada) })), "manager");
  const districtData = countBy(filteredRows.map((row) => ({ districte: row.districte || "Fora BCN" })), "districte");
  const categoryData = countBy(filteredRows, "categoria");
  const franjaData = bossCountPercentData(filteredRows, bossTimeBand);
  const paidData = bossCountPercentData(filteredRows, bossIsPaid);
  const inscriptionPreviousData = bossCountPercentData(filteredRows, bossInscriptionPreviousLabel);
  const accessData = { "Amb accessibilitat": filteredRows.filter(bossHasAccessibility).length, "Sense / no informada": filteredRows.filter((row) => !bossHasAccessibility(row)).length };
  const sustainabilityData = bossCountPercentData(filteredRows, bossSustainabilityLabel);
  const languageData = bossLanguageData(filteredRows);
  const topPhysical = [...physicalRows].sort((a, b) => b.visitants - a.visitants).slice(0, 10);
  const topAudiovisual = [...audiovisualRows].sort((a, b) => getBossAudiovisualValue(b) - getBossAudiovisualValue(a)).slice(0, 10);
  const absenteeismByCategory = bossAbsenteeismByCategory(filteredParticipacio);
  const topSpaces = countBy(filteredRows, "espai");
  const spaceCount = uniqueCount(filteredRows, "espai");

  const sectionTitles = {
    boss_resum: ["Resum auditat", "Quadre de comandament alineat amb l’informe semestral: denominacions, perímetres i separació metodològica de les magnituds."],
    boss_programa: ["Programa i passis", "Còmput ABC, responsable, districte, categoria, idioma, accessibilitat, pagament i franja horària."],
    boss_assistencia: ["Participació", "Demanda, assistència física i abast audiovisual separats: ocupació, absentisme, tops i denominadors comparables."],
    boss_inscripcions: ["Públic inscrit", "Perfil de les persones inscrites: districte, gènere, arquitecte/a o no i canal d’arribada."],
    boss_territori: ["Territori", "Distribució territorial del programa, espais, districtes i relació amb el públic inscrit. L’audiovisual queda fora del mapa."],
    boss_comunicacio: ["Comunicació", "Còsmica, premsa, newsletters, branded content i lectura temporal per vincular-ho amb web i programa."],
    boss_web: ["Web + campanyes", "Creuament de Plausible amb campanyes digitals, notes de premsa, newsletters i activitats per detectar pics i atribució."],
    boss_xarxes: ["Xarxes socials", "Indicadors auditats de comunitat, abast, interacció i lectura editorial per al segon semestre."],
    boss_voluntariat: ["Voluntariat", "Infraestructura humana: persones, assignacions, activitats cobertes, hores, elegibilitat i cauteles metodològiques."],
    boss_pressupost: ["Pressupost", "Rànquings econòmics i lectura d’import CAPi amb IVA per a informe."],
    boss_qualitat: ["Qualitat de dades", "Control de cobertura: què es pot reportar i què falta abans de tancar informe."],
    boss_tracabilitat: ["Traçabilitat", "Matriu de consistència: indicador, denominació única, font, fórmula i exclusions."],
  };
  const [title, subtitle] = sectionTitles[section] || sectionTitles.boss_resum;

  return (
    <div className="bossDataView">
      <Top title={title} subtitle={subtitle}>
        <div className="bossTopPill">Perfil · Data informe BOSS</div>
      </Top>

      <BossFilters cutoffDate={cutoffDate} setCutoffDate={setCutoffDate} filters={filters} setFilters={setFilters} options={options} />

      {section === "boss_resum" && (
        <>
          <section className="bossHero">
            <div>
              <p className="eyebrow">Informe semestral auditat · tall metodològic</p>
              <h2>{formatCompactDate(cutoffDate)}</h2>
              <p>
                Aquesta vista força les denominacions de l’informe: propostes iniciades, passis iniciats,
                inscripcions, ocupació comparable, absentisme comparable, abast audiovisual i passis territorialitzats.
                Les no publicades queden fora del còmput analític principal.
              </p>
            </div>
            <div className="bossHeroNumbers audited">
              <BossBigNumber label="Passis iniciats" value={filteredRows.length} tone="blue" hint="Publicats i iniciats fins al tall" />
              <BossBigNumber label="Propostes iniciades" value={uniqueCount(filteredRows, "id")} tone="green" hint="Amb almenys un passi iniciat" />
              <BossBigNumber label="Inscripcions" value={formatParticipationNumber(inscrits)} tone="pink" hint="Demanda gestionada" />
              <BossBigNumber label="Abast audiovisual" value={formatParticipationNumber(audiovisualVisitors)} tone="yellow" hint="No entra a ocupació ni territori" />
            </div>
          </section>

          <section className="bossKpiGrid audited">
            <BossBigNumber label="Publicades analitzades" value={filteredRows.length} hint="No publicades excloses" />
            <BossBigNumber label="Finalitzades al tall" value={finishedRows.length} hint={bossPercent(finishedRows.length, filteredRows.length)} />
            <BossBigNumber label="Assistència física" value={formatParticipationNumber(physicalVisitors)} hint="Visitants presencials o territorialitzables" />
            <BossBigNumber label="Ocupació comparable" value={formatParticipationPercent(ocupacio)} hint={`${occupancyRows.length} activitats comparables`} />
            <BossBigNumber label="Absentisme comparable" value={formatParticipationPercent(absentisme)} hint={`${absentismeRows.length} activitats comparables`} />
            <BossBigNumber label="Passis territorialitzats" value={filteredRows.filter((row) => row.districte).length} hint="Amb districte informat" />
          </section>

          <section className="bossPanel bossInsightPanel">
            <h2>Regla d’or de l’informe</h2>
            <p>
              No sumar magnituds que expliquen coses diferents: inscripcions = demanda, assistència física = participació,
              audiovisual = projecció, web/xarxes = abast digital. Separar-les fa l’informe més creïble i més defensable.
            </p>
          </section>

          <div className="bossGrid two">
            <TypeDonut title="Dues capes de participació" data={{ "Audiovisual · abast": audiovisualVisitors, "Física · participació": physicalVisitors }} centerLabel="persones" totalLabel={`Total: ${formatParticipationNumber(participationReachTotal)}`} />
            <MonthActivityInscriptionChart title="Passis vs inscripcions per mes" activitiesData={countBy(filteredRows.filter((row) => isValidDateString(row.dataInici)).map((row) => ({ mes: getMonthKey(row.dataInici) })), "mes")} inscriptionsData={getInscriptionsByMonth(filteredInscripcions, idWebToActivity)} />
            <BossHorizontalMetric title="Top 10 assistència física" data={topPhysical.map((row) => ({ name: row.titol || row.idIntern || row.idWeb, value: row.visitants || 0 }))} />
            <BossHorizontalMetric title="Top 10 audiovisual separat" data={topAudiovisual.map((row) => ({ name: row.titol || row.idIntern || row.idWeb, value: getBossAudiovisualValue(row) }))} />
          </div>
        </>
      )}

      {section === "boss_programa" && (
        <>
          <section className="bossKpiGrid bossProgramKpis">
            <BossBigNumber label="Passis iniciats" value={filteredRows.length} hint={filters.status === "publicades" ? "Publicades" : filters.status === "no_publicades" ? "No publicades" : `${publicadesCount} publicades · ${noPublicadesCount} no publicades`} />
            <BossBigNumber label="Propostes iniciades" value={uniqueCount(filteredRows, "id")} hint="ID únic amb passi al tall" />
            <BossBigNumber label="Gratuïtes" value={paidData["Gratuïta"] || 0} hint={bossPercent(paidData["Gratuïta"] || 0, filteredRows.length)} />
            <BossBigNumber label="Amb inscripció prèvia" value={passisAmbInscripcioPrevia} hint={bossPercent(passisAmbInscripcioPrevia, filteredRows.length)} />
            <BossBigNumber label="Amb aforament" value={passisAmbAforament} hint={bossPercent(passisAmbAforament, filteredRows.length)} />
            <BossBigNumber label="Amb accessibilitat" value={accessData["Amb accessibilitat"]} hint={bossPercent(accessData["Amb accessibilitat"], filteredRows.length)} />
          </section>
          <div className="bossGrid three">
            <TypeDonut title="ABC" data={abcData} />
            <DistrictBars title="Passis per districte" data={districtData} />
            <ManagerBars title="Passis per responsable" data={managerData} />
            <CompactRankList title="Categories" data={categoryData} icon="◩" />
            <TypeDonut title="Idiomes marcats" data={languageData} />
            <TypeDonut title="Accessibilitat" data={accessData} />
            <TypeDonut title="Inscripció prèvia" data={inscriptionPreviousData} />
            <CompactRankList title="Franja horària" data={franjaData} icon="◷" />
            <TypeDonut title="Sostenibilitat" data={sustainabilityData} />
          </div>
        </>
      )}

      {section === "boss_assistencia" && (
        <>
          <section className="bossKpiGrid">
            <BossBigNumber label="Assistència física" value={formatParticipationNumber(physicalVisitors)} />
            <BossBigNumber label="Abast audiovisual" value={formatParticipationNumber(audiovisualVisitors)} hint="No entra a ocupació ni territori" />
            <BossBigNumber label="Ocupació comparable" value={formatParticipationPercent(ocupacio)} hint={`${occupancyRows.length} activitats comparables`} />
            <BossBigNumber label="Absentisme comparable" value={formatParticipationPercent(absentisme)} hint={`${absentismeRows.length} activitats comparables`} />
          </section>
          <div className="bossGrid two">
            <BossMiniTable title="Top 10 assistència física" rows={topPhysical} columns={[{ key: "rank", label: "#", render: (_, i) => i + 1 }, { key: "titol", label: "Activitat", render: (r) => <><strong>{r.titol || "Sense títol"}</strong><span>{r.categoria} · {r.districte}</span></> }, { key: "visitants", label: "Visitants", render: (r) => formatParticipationNumber(r.visitants) }]} />
            <BossMiniTable title="Top 10 audiovisual" rows={topAudiovisual} columns={[{ key: "rank", label: "#", render: (_, i) => i + 1 }, { key: "titol", label: "Activitat", render: (r) => <><strong>{r.titol || "Sense títol"}</strong><span>{r.categoria} · {r.districte}</span></> }, { key: "visitants", label: "Visualitzacions", render: (r) => formatParticipationNumber(getBossAudiovisualValue(r)) }]} />
            <BossMiniTable title="Absentisme per categoria" rows={absenteeismByCategory} columns={[{ key: "name", label: "Categoria" }, { key: "inscrits", label: "Inscrits", render: (r) => formatParticipationNumber(r.inscrits) }, { key: "visitants", label: "Visitants", render: (r) => formatParticipationNumber(r.visitants) }, { key: "absentisme", label: "% absentisme", render: (r) => formatParticipationPercent(r.absentisme) }, { key: "ocupacio", label: "% ocupació", render: (r) => formatParticipationPercent(r.ocupacio) }]} />
            <TypeDonut title="Dues capes de participació" data={{ "Audiovisual · abast": audiovisualVisitors, "Física · participació": physicalVisitors }} centerLabel="persones" totalLabel={`Total: ${formatParticipationNumber(participationReachTotal)}`} />
          </div>
        </>
      )}

      {section === "boss_inscripcions" && (
        <div className="bossGrid three">
          <TypeDonut title="Gènere" data={countBy(filteredInscripcions, "genere")} />
          <TypeDonut title="Arquitecte/a o no" data={{ "Arquitectes": filteredInscripcions.filter((row) => normalizeLooseText(row.esArquitecte).includes("yes") || normalizeLooseText(row.esArquitecte).includes("si")).length, "No / sense resposta": filteredInscripcions.filter((row) => !(normalizeLooseText(row.esArquitecte).includes("yes") || normalizeLooseText(row.esArquitecte).includes("si"))).length }} />
          <DistrictBars title="Districte activitat" data={countBy(filteredInscripcions, "districteActivitat")} />
          <CompactRankList title="Districte / barri de procedència" data={countBy(filteredInscripcions, "procedenciaDistricte")} icon="⌖" />
          <CompactRankList title="Com ens han conegut?" data={countBy(filteredInscripcions, "comEnsConeix")} icon="↗" />
          <SameDistrictDonut rows={filteredInscripcions} />
        </div>
      )}

      {section === "boss_territori" && (
        <>
          <section className="bossKpiGrid">
            <BossBigNumber label="Passis territorialitzats" value={filteredRows.filter((row) => row.districte).length} hint="Denominador del mapa" />
            <BossBigNumber label="Sense districte" value={filteredRows.filter((row) => !row.districte).length} hint="A completar abans del tancament" />
            <BossBigNumber label="Espais" value={spaceCount} />
            <BossBigNumber label="Espais amb coordenades" value={buildDerivedSpaces(filteredRows, apiSpaces).filter((space) => space.latitud && space.longitud).length} />
            <BossBigNumber label="Districtes origen públic" value={uniqueCount(filteredInscripcions, "procedenciaDistricte")} />
          </section>
          <section className="bossPanel bossInsightPanel"><h2>Criteri territorial</h2><p>El mapa i els percentatges territorials només han de fer servir passis físics amb districte informat. L’audiovisual no es territorialitza i els registres sense districte queden fora del denominador.</p></section>
          <div className="bossGrid two">
            <DistrictBars title="Passis per districte" data={districtData} />
            <DistrictBars title="Inscripcions per districte activitat" data={countBy(filteredInscripcions, "districteActivitat")} />
            <CompactRankList title="Top espais per passis" data={topSpaces} icon="🏛" />
            <ProcedenciaDistrictMap title="Procedència del públic inscrit" data={countBy(filteredInscripcions, "procedenciaDistricte")} />
          </div>
        </>
      )}

      {section === "boss_comunicacio" && (
        <>
          <section className="bossKpiGrid cosmica">
            {BOSS_COSMICA_KPIS.map((item) => <BossBigNumber key={item.label} label={item.label} value={`${Number(item.value).toLocaleString("ca-ES")}${item.suffix || ""}`} hint={item.hint} />)}
          </section>
          <div className="bossGrid two">
            <BossMiniTable title="Fites comunicatives Còsmica" rows={BOSS_COSMICA_ACTIONS} columns={[{ key: "date", label: "Data", render: (r) => formatCompactDate(r.date) }, { key: "type", label: "Tipus" }, { key: "label", label: "Acció" }]} />
            <BossHorizontalMetric title="Branded content / comprovants" data={BOSS_BRANDED_IMPACTS.map((name) => ({ name, value: 1 }))} />
            <TypeDonut title="Mix d’accions comunicatives" data={{ "Notes de premsa": 20, "Rodes / presentacions": 9, "Butlletins": 20, "Branded content detectat": BOSS_BRANDED_IMPACTS.length }} />
            <section className="bossPanel bossInsightPanel"><h2>Lectura que ha de donar l’informe</h2><p>Creuar pics de Plausible amb notes de premsa, butlletins, impactes de clipping i activitats destacades. La pestanya Web + campanyes ja creua la planificació digital amb Plausible via /api/plausible quan hi ha token configurat.</p></section>
          </div>
        </>
      )}

      {section === "boss_web" && <BossWebCampaignPanel cutoffDate={cutoffDate} />}

      {section === "boss_xarxes" && (
        <>
          <section className="bossKpiGrid audited">
            {BOSS_SOCIAL_KPIS.map((item) => (
              <BossBigNumber
                key={item.label}
                label={item.label}
                value={item.value}
                hint={`${item.delta} · ${item.hint}`}
              />
            ))}
          </section>

          <div className="bossGrid two">
            <section className="bossPanel bossInsightPanel">
              <h2>Lectura executiva</h2>
              <div className="miniRows">
                {BOSS_SOCIAL_INSIGHTS.map((text, index) => <span key={index}>{text}</span>)}
              </div>
            </section>

            <TypeDonut title="Sexe / gènere de l'audiència" data={BOSS_SOCIAL_GENDER} />
            <BossHorizontalMetric title="Franges d'edat" data={Object.entries(BOSS_SOCIAL_AGE).map(([name, value]) => ({ name, value }))} suffix="%" />
            <BossHorizontalMetric title="Països principals" data={BOSS_SOCIAL_TOP_COUNTRIES} suffix="%" />
            <BossHorizontalMetric title="Ciutats principals" data={BOSS_SOCIAL_TOP_CITIES} suffix="%" />
            <TypeDonut title="Eficiència de format: abast mitjà" data={{ "Reels": 24950, "Posts de mur": 6401, "Stories": 359 }} />
          </div>

          <section className="bossKpiGrid audited">
            {BOSS_SOCIAL_PUBLICATION_KPIS.slice(0, 6).map((item) => (
              <BossBigNumber key={item.label} label={item.label} value={typeof item.value === "number" ? formatParticipationNumber(item.value) : item.value} hint={item.delta} />
            ))}
          </section>

          <div className="bossGrid two">
            <BossMiniTable
              title="Top publicacions per abast"
              rows={BOSS_SOCIAL_TOP_POSTS}
              columns={[
                { key: "date", label: "Data", render: (r) => formatCompactDate(r.date) },
                { key: "label", label: "Peça" },
                { key: "visualitzacions", label: "Visualitzacions", render: (r) => formatParticipationNumber(r.visualitzacions) },
                { key: "abast", label: "Abast", render: (r) => formatParticipationNumber(r.abast) },
                { key: "engagement", label: "Eng.", render: (r) => `${r.engagement}%` },
              ]}
            />
            <BossMiniTable
              title="Hashtags ordenats per visualitzacions"
              rows={BOSS_SOCIAL_TOP_HASHTAGS}
              columns={[
                { key: "hashtag", label: "Hashtag" },
                { key: "publicacions", label: "Posts" },
                { key: "visualitzacions", label: "Visualitzacions", render: (r) => formatParticipationNumber(r.visualitzacions) },
                { key: "likes", label: "M'agrada", render: (r) => formatParticipationNumber(r.likes) },
              ]}
            />
          </div>

          <section className="bossKpiGrid audited">
            {BOSS_SOCIAL_REEL_KPIS.slice(0, 6).map((item) => (
              <BossBigNumber key={item.label} label={item.label} value={typeof item.value === "number" ? formatParticipationNumber(item.value) : item.value} hint={item.delta} />
            ))}
          </section>

          <div className="bossGrid two">
            <BossMiniTable
              title="Top Reels per abast"
              rows={BOSS_SOCIAL_TOP_REELS}
              columns={[
                { key: "date", label: "Data", render: (r) => formatCompactDate(r.date) },
                { key: "label", label: "Reel" },
                { key: "visualitzacions", label: "Visualitzacions", render: (r) => formatParticipationNumber(r.visualitzacions) },
                { key: "abast", label: "Abast", render: (r) => formatParticipationNumber(r.abast) },
                { key: "compartits", label: "Compartit", render: (r) => formatParticipationNumber(r.compartits) },
                { key: "engagement", label: "Eng.", render: (r) => `${r.engagement}%` },
              ]}
            />
            <BossHorizontalMetric
              title="Comparativa d'interacció"
              data={[
                { name: "Interaccions totals", value: 29120 },
                { name: "Interaccions en Reels", value: 13030 },
                { name: "Comparticions posts", value: 8602 },
                { name: "Comparticions Reels", value: 2130 },
                { name: "Comentaris posts", value: 326 },
                { name: "Comentaris Reels", value: 168 },
              ]}
            />
          </div>

          <section className="bossKpiGrid audited">
            {BOSS_SOCIAL_STORY_KPIS.map((item) => (
              <BossBigNumber key={item.label} label={item.label} value={typeof item.value === "number" ? formatParticipationNumber(item.value) : item.value} hint={item.delta} />
            ))}
          </section>

          <div className="bossGrid two">
            <BossMiniTable
              title="Top històries per abast"
              rows={BOSS_SOCIAL_TOP_STORIES}
              columns={[
                { key: "date", label: "Data", render: (r) => formatCompactDate(r.date) },
                { key: "label", label: "Història" },
                { key: "impressions", label: "Impressions", render: (r) => formatParticipationNumber(r.impressions) },
                { key: "abast", label: "Abast", render: (r) => formatParticipationNumber(r.abast) },
                { key: "respostes", label: "Resp." },
              ]}
            />
            <section className="bossPanel bossInsightPanel">
              <h2>Decisions per al segon semestre</h2>
              <p><b>Reels:</b> incrementar producció i reforçar col·laboracions amb creadors. És el format amb més abast nou i encara té poc pes dins el total de continguts.</p>
              <p><b>Stories:</b> mantenir cobertura diària i republicació de comunitat, però aplicar criteri editorial més selectiu en moments estratègics.</p>
              <p><b>Conversió:</b> cada peça forta hauria d'enllaçar amb una pàgina de programa o inscripció per poder creuar xarxes, Plausible i assistència.</p>
            </section>
          </div>
        </>
      )}

      {section === "boss_voluntariat" && (
        <>
          <section className="bossKpiGrid audited">
            <BossBigNumber label="Persones inscrites" value="501" hint="Base de voluntariat" />
            <BossBigNumber label="Assignacions" value="312" hint="No equival a persones úniques" />
            <BossBigNumber label="Activitats cobertes" value="148" hint="Abast operatiu" />
            <BossBigNumber label="Hores registrades" value="981,75 h" hint="Dedicació documentada" />
            <BossBigNumber label="Persones activades" value="110" hint="Amb activitat registrada" />
            <BossBigNumber label="Elegibles ≥20 h" value="8" hint="No equival a certificats emesos" />
          </section>
          <div className="bossGrid two">
            <TypeDonut title="Perfil disponible" data={{ "Ciutadania": 203, "Estudiants / júnior": 157, "Professionals sènior": 141 }} />
            <BossHorizontalMetric title="Hores per districte destacades" data={[{ name: "Eixample", value: 547.5 }, { name: "Ciutat Vella", value: 97 }, { name: "Sant Martí", value: 67 }, { name: "Sants-Montjuïc", value: 61 }]} suffix=" h" />
            <section className="bossPanel bossInsightPanel"><h2>Cautela metodològica</h2><p>Assignacions no són persones úniques. Elegibilitat potencial de certificat no vol dir certificat expedit. El tancament anual hauria d’incorporar rol, idiomes, districte, disponibilitat, hores validades i certificat emès.</p></section>
          </div>
        </>
      )}

      {section === "boss_tracabilitat" && (
        <>
          <section className="bossKpiGrid audited">
            <BossBigNumber label="Indicadors crítics" value="12" hint="Denominació única" />
            <BossBigNumber label="Tall principal" value="30/06/2026" hint="Període 1S" />
            <BossBigNumber label="Regla" value="No sumar" hint="Magnituds no additives" />
            <BossBigNumber label="Fonts" value="9" hint="Gestor, Plausible, Metricool, Còsmica, social, pressupost, voluntariat..." />
          </section>
          <BossMiniTable
            title="Matriu de consistència de xifres"
            rows={[
              { indicador: "298", nom: "Propostes iniciades", font: "Excel oficial · dates", exclusio: "Propostes sense inici al semestre" },
              { indicador: "1.084", nom: "Passis iniciats", font: "TOTAL PASSIS · dates", exclusio: "Futurs, 2025 i dates anòmales" },
              { indicador: "6.020", nom: "Inscripcions", font: "INSCRIPCIONS · tall semestral", exclusio: "Audiència i visitants no inscrits" },
              { indicador: "74,2%", nom: "Ocupació comparable", font: "Aforament + assistència", exclusio: "Casos sense ambdós camps" },
              { indicador: "10,2%", nom: "Absentisme comparable", font: "Inscripció + assistència", exclusio: "Casos no comparables" },
              { indicador: "384.732", nom: "Abast audiovisual", font: "14 IDs validats", exclusio: "Assistència física" },
              { indicador: "901", nom: "Passis territorialitzats", font: "Districte informat", exclusio: "Audiovisual i sense districte" },
              { indicador: "9,16/10", nom: "Valoració global", font: "25 enquestes vàlides", exclusio: "No-respostes" },
              { indicador: "312", nom: "Assignacions de voluntariat", font: "Base de voluntariat", exclusio: "No interpretar com a persones" },
              { indicador: "8", nom: "Elegibles potencials ≥20 h", font: "Hores registrades", exclusio: "No equival a certificats emesos" },
            ]}
            columns={[{ key: "indicador", label: "Xifra" }, { key: "nom", label: "Denominació única" }, { key: "font", label: "Font" }, { key: "exclusio", label: "Exclusions" }]}
          />
          <section className="bossPanel bossInsightPanel"><h2>Control final</h2><p>Si es modifica una xifra en portada, resum o presentació, cal actualitzar simultàniament el capítol corresponent, les conclusions i aquesta matriu.</p></section>
        </>
      )}

      {section === "boss_pressupost" && <BossBudgetPanel activityRows={filteredRows} />}

      {section === "boss_qualitat" && (
        <>
          <section className="bossKpiGrid">
            <BossBigNumber label="Sense aforament" value={filteredRows.filter((row) => !row.aforament).length} />
            <BossBigNumber label="Sense inscripció prèvia" value={filteredRows.filter((row) => bossInscriptionPreviousLabel(row) !== "Amb inscripció prèvia").length} />
            <BossBigNumber label="Sense districte" value={filteredRows.filter((row) => !row.districte).length} />
            <BossBigNumber label="Sense categoria" value={filteredRows.filter((row) => !row.categoria).length} />
          </section>
          <div className="bossGrid two">
            <TypeDonut title="Cobertura aforament" data={{ "Amb aforament": passisAmbAforament, "Sense aforament": filteredRows.length - passisAmbAforament }} />
            <TypeDonut title="Cobertura inscripció prèvia" data={{ "Amb inscripció prèvia": passisAmbInscripcioPrevia, "Sense inscripció prèvia": filteredRows.length - passisAmbInscripcioPrevia }} />
            <CompactRankList title="Problemes de qualitat" data={{ "Sense aforament": filteredRows.filter((row) => !row.aforament).length, "Sense inscripció prèvia": filteredRows.filter((row) => bossInscriptionPreviousLabel(row) !== "Amb inscripció prèvia").length, "Sense districte": filteredRows.filter((row) => !row.districte).length, "Sense categoria": filteredRows.filter((row) => !row.categoria).length, "Sense accessibilitat": filteredRows.filter((row) => !bossHasAccessibility(row)).length, "Sense anglès": filteredRows.filter((row) => !row.idiomaAngles).length }} icon="⚠" />
            <BossMiniTable title="Fitxes crítiques per completar informe" rows={filteredRows.filter((row) => !row.aforament || !row.districte || !row.categoria).slice(0, 60)} columns={[{ key: "idIntern", label: "ID" }, { key: "titolWeb", label: "Activitat", render: (r) => <><strong>{r.titolWeb || r.titol}</strong><span>{r.categoria || "Sense categoria"} · {r.districte || "Sense districte"}</span></> }, { key: "issues", label: "Pendent", render: (r) => [!r.aforament && "aforament", !r.districte && "districte", !r.categoria && "categoria"].filter(Boolean).join(" · ") }]} />
          </div>
        </>
      )}
    </div>
  );
}

function BossBudgetPanel({ activityRows }) {
  const [budgetRows, setBudgetRows] = useState([]);
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadBudget() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/budget");
      const data = await response.json();
      if (response.status === 401) {
        setAuthorized(false);
        setBudgetRows([]);
        return;
      }
      if (!response.ok || !data.ok) throw new Error(data.error || "No s'ha pogut carregar pressupost");
      setBudgetRows(data.rows || []);
      setAuthorized(true);
    } catch (err) {
      setError(err.message || "Error carregant pressupost");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadBudget(); }, []);

  const proposals = useMemo(() => buildBudgetModel(budgetRows, activityRows), [budgetRows, activityRows]);
  const top20 = useMemo(() => [...proposals].sort((a, b) => b.amountVat - a.amountVat).slice(0, 20), [proposals]);
  const byCategory = useMemo(() => groupBudgetBy(proposals, (item) => item.category), [proposals]);
  const totalVat = sumBudget(proposals, "amountVat");
  const totalNoVat = sumBudget(proposals, "amountNoVat");

  if (loading) return <div className="budgetLoading">Carregant pressupost BOSS...</div>;
  if (!authorized) return <BudgetAccess onUnlocked={loadBudget} />;

  return (
    <>
      {error && <div className="budgetError">{error}</div>}
      <section className="bossKpiGrid">
        <BossBigNumber label="CAPi amb IVA" value={formatBudgetCurrency(totalVat, true)} />
        <BossBigNumber label="CAPi sense IVA" value={formatBudgetCurrency(totalNoVat, true)} />
        <BossBigNumber label="Propostes amb pressupost" value={proposals.filter((p) => p.hasBudget).length} />
        <BossBigNumber label="Cost mitjà" value={formatBudgetCurrency(proposals.length ? totalVat / proposals.length : 0, true)} />
      </section>
      <div className="bossGrid two">
        <BossMiniTable title="Top 20 import CAPi amb IVA" rows={top20} columns={[{ key: "rank", label: "#", render: (_, i) => i + 1 }, { key: "title", label: "Proposta", render: (r) => <><strong>{r.title}</strong><span>{r.id} · {r.manager} · {r.category}</span></> }, { key: "amountVat", label: "Amb IVA", render: (r) => formatBudgetCurrency(r.amountVat) }, { key: "amountNoVat", label: "Sense IVA", render: (r) => formatBudgetCurrency(r.amountNoVat) }]} />
        <BudgetHorizontalBars title="Pressupost per categoria" subtitle="Import CAPi amb IVA agrupat." data={byCategory} valueKey="amountVat" maxItems={12} />
      </div>
    </>
  );
}

function LoginScreen({ userName, setUserName, role, setRole, onEnter }) {
  return (
    <div className="loginScreen">
      <div className="loginCard">
        <BrandMark className="loginBrand" />
        <p className="eyebrow">Gestor de programació</p>
        <h1>Accés al visor</h1>
        <p>Identificació interna per adaptar la lectura de la plataforma.</p>

        <label>Nom</label>
        <input
          value={userName}
          onChange={(e) => setUserName(e.target.value)}
          placeholder="Nom i cognoms"
        />

        <label>Perfil</label>
        <div className="roleGrid">
          {[
            ["direccio", "Direcció"],
            ["data_informe_boss", "Data informe BOSS"],
            ["pressupost", "Pressupost"],
            ["clipping", "Clipping / Premsa"],
            ["editor", "Editor/a"],
            ["admin", "Admin"],
          ].map(([id, label]) => (
            <button
              key={id}
              className={role === id ? "active" : ""}
              onClick={() => setRole(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <button className="enterButton" disabled={!userName.trim()} onClick={onEnter}>
          Entrar a la plataforma
        </button>

        <div className="loginNote">
          De moment és una acreditació simple de visor. Més endavant es pot substituir per login real amb Google.
        </div>
      </div>
    </div>
  );
}


function getScopedRows(rows, dataScope) {
  if (dataScope === "published") return rows.filter((row) => row.importar);
  if (dataScope === "unpublished") return rows.filter((row) => !row.importar);
  return rows;
}

function getScopeLabel(dataScope) {
  const labels = {
    published: "Publicades",
    unpublished: "No publicades",
    all: "Totes",
  };

  return labels[dataScope] || "Publicades";
}

function DataScopeControl({ dataScope, setDataScope, rows }) {
  const published = rows.filter((row) => row.importar).length;
  const unpublished = rows.length - published;
  const options = [
    ["published", "Publicades", published],
    ["unpublished", "No publicades", unpublished],
    ["all", "Totes", rows.length],
  ];

  return (
    <div className="dataScopeCompact" role="group" aria-label="Mode de dades">
      {options.map(([id, label, count]) => (
        <button
          key={id}
          type="button"
          className={dataScope === id ? "active" : ""}
          aria-pressed={dataScope === id}
          onClick={() => setDataScope(id)}
        >
          {label}
          <span>{count.toLocaleString("ca-ES")}</span>
        </button>
      ))}
    </div>
  );
}


function dateDiffDays(start, end) {
  const a = new Date(`${start}T12:00:00`);
  const b = new Date(`${end}T12:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b - a) / 86400000);
}

function getCountdownParts(targetDate, now = new Date()) {
  const target = new Date(targetDate);
  const diff = Math.max(0, target.getTime() - now.getTime());

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return { totalSeconds, days, hours, minutes, seconds };
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function getMostActiveEntry(data) {
  return Object.entries(data || {})
    .filter(([name]) => name && name !== "Sense dades" && name !== "Sense districte" && name !== "Sense espai")
    .sort((a, b) => b[1] - a[1])[0] || ["Sense dades", 0];
}

function getDistrictSlug(value) {
  const text = normalizeLooseText(value)
    .replace(/^\d+\s*/, "")
    .replace(/\bde\b/g, "")
    .replace(/\bdel\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (text.includes("ciutat vella")) return "ciutat-vella";
  if (text.includes("eixample")) return "eixample";
  if (text.includes("sants") || text.includes("montjuic")) return "sants-montjuic";
  if (text.includes("les corts") || text.includes("corts")) return "les-corts";
  if (text.includes("sarria") || text.includes("gervasi")) return "sarria-sant-gervasi";
  if (text.includes("gracia")) return "gracia";
  if (text.includes("horta") || text.includes("guinardo")) return "horta-guinardo";
  if (text.includes("nou barris")) return "nou-barris";
  if (text.includes("sant andreu")) return "sant-andreu";
  if (text.includes("sant marti")) return "sant-marti";

  return "ciutat-vella";
}

function getDistrictImagePath(value) {
  return `/assets/temps-capitalitat/districtes/mapa-${getDistrictSlug(value)}.png`;
}

function getMonthShortFromKey(monthKey) {
  if (!monthKey || monthKey === "Sense mes") return "—";
  const month = Number(monthKey.slice(5, 7));
  const labels = ["GEN", "FEB", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OCT", "NOV", "DES"];
  return labels[Math.max(0, Math.min(11, month - 1))] || monthKey;
}

function getProgramMonthKeys() {
  return ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
}

function cumulativeCompletedSeries(rows) {
  const months = getProgramMonthKeys();
  let total = 0;
  return months.map((month) => {
    total += rows.filter((row) => getMonthKey(row.dataInici) === month).length;
    return { label: getMonthShortFromKey(month), value: total };
  });
}

function pendingSeries(rows) {
  const months = getProgramMonthKeys();
  return months.map((month, index) => {
    const remainingMonths = months.slice(index);
    const value = rows.filter((row) => remainingMonths.includes(getMonthKey(row.dataInici))).length;
    return { label: getMonthShortFromKey(month), value };
  });
}

function inscriptionsByActivityMonth(inscripcions, rows) {
  const byIdWeb = {};
  rows.forEach((row) => {
    if (row.idWeb && !byIdWeb[row.idWeb]) byIdWeb[row.idWeb] = row;
  });

  const months = getProgramMonthKeys().map((month) => ({ label: getMonthShortFromKey(month), value: 0, key: month }));

  inscripcions.forEach((inscripcio) => {
    const activity = byIdWeb[inscripcio.idWeb];
    const month = getMonthKey(activity?.dataInici);
    const item = months.find((entry) => entry.key === month);
    if (item) item.value += inscripcio.entrades || 1;
  });

  return months;
}

function todayHourlySeries(rows) {
  const buckets = [
    { label: "00h", start: 0, end: 6, value: 0 },
    { label: "06h", start: 6, end: 10, value: 0 },
    { label: "10h", start: 10, end: 14, value: 0 },
    { label: "14h", start: 14, end: 18, value: 0 },
    { label: "18h", start: 18, end: 22, value: 0 },
    { label: "24h", start: 22, end: 24, value: 0 },
  ];

  rows.forEach((row) => {
    const minutes = parseTimeToMinutes(row.horaInici);
    if (minutes === null) return;
    const hour = minutes / 60;
    const bucket = buckets.find((entry) => hour >= entry.start && hour < entry.end);
    if (bucket) bucket.value += 1;
  });

  return buckets;
}

function topEntries(data, limit = 5) {
  return Object.entries(data || {})
    .filter(([label]) => label && label !== "Sense dades")
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, value]) => ({ label, value }));
}

function smoothPath(points) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const cx = (previous.x + point.x) / 2;
    return `${path} C ${cx} ${previous.y}, ${cx} ${point.y}, ${point.x} ${point.y}`;
  }, "");
}

function LineChartMini({ data, tone = "blue", descending = false }) {
  const width = 260;
  const height = 110;
  const padX = 12;
  const padY = 16;
  const max = Math.max(1, ...data.map((item) => item.value));
  const min = Math.min(0, ...data.map((item) => item.value));
  const range = Math.max(1, max - min);
  const points = data.map((item, index) => {
    const x = padX + (index / Math.max(1, data.length - 1)) * (width - padX * 2);
    const y = height - padY - ((item.value - min) / range) * (height - padY * 2);
    return { x, y };
  });
  const path = smoothPath(points);
  const areaPath = `${path} L ${width - padX} ${height - padY} L ${padX} ${height - padY} Z`;

  return (
    <svg className={`realMiniChart line ${tone}`} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path className="area" d={areaPath} />
      <path className="linePath" d={path} />
      {points.map((point, index) => (
        <circle key={index} cx={point.x} cy={point.y} r={index === points.length - 1 ? 4 : 2.6} />
      ))}
      {data.filter((_, index) => index % 2 === 0 || index === data.length - 1).map((item, index) => (
        <text key={`${item.label}-${index}`} x={padX + ((data.findIndex((d) => d.label === item.label) || 0) / Math.max(1, data.length - 1)) * (width - padX * 2)} y={height - 2}>
          {item.label}
        </text>
      ))}
    </svg>
  );
}

function BarChartMini({ data, tone = "pink" }) {
  const max = Math.max(1, ...data.map((item) => item.value));
  return (
    <div className={`realBarChart ${tone}`} aria-hidden="true">
      {data.slice(1).map((item) => {
        const height = Math.max(8, Math.round((item.value / max) * 72));
        return (
          <span key={item.key || item.label}>
            <i style={{ height: `${height}px` }} />
            <b>{item.label}</b>
          </span>
        );
      })}
    </div>
  );
}

function HourlyPulseChart({ data }) {
  const max = Math.max(1, ...data.map((item) => item.value));
  const width = 260;
  const height = 110;
  const points = data.map((item, index) => {
    const x = 12 + (index / Math.max(1, data.length - 1)) * (width - 24);
    const y = height - 20 - (item.value / max) * 72;
    return { x, y };
  });
  const path = smoothPath(points);
  const areaPath = `${path} L ${width - 12} ${height - 20} L 12 ${height - 20} Z`;

  return (
    <svg className="realMiniChart pulse green" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path className="area" d={areaPath} />
      <path className="linePath" d={path} />
      {points.map((point, index) => (
        <circle key={index} cx={point.x} cy={point.y} r={data[index].value ? 5 : 2.5} />
      ))}
      {data.map((item, index) => (
        <text key={item.label} x={points[index].x} y={height - 2}>{item.label}</text>
      ))}
    </svg>
  );
}

function DonutChart({ data }) {
  const total = data.reduce((sum, item) => sum + item.value, 0) || 1;
  const colors = ["#8B5CF6", "#FF6392", "#FFE45E", "#5AA9E6", "#B9FBC0"];
  let offset = 0;

  return (
    <div className="tempsDonutWrap">
      <svg className="tempsDonutChart" viewBox="0 0 120 120" aria-hidden="true">
        <circle className="tempsDonutBase" cx="60" cy="60" r="42" />
        {data.map((item, index) => {
          const length = (item.value / total) * 264;
          const dash = `${length} ${264 - length}`;
          const strokeDashoffset = -offset;
          offset += length;
          return (
            <circle
              key={item.label}
              className="tempsDonutSegment"
              cx="60"
              cy="60"
              r="42"
              stroke={colors[index % colors.length]}
              strokeDasharray={dash}
              strokeDashoffset={strokeDashoffset}
            />
          );
        })}
        <circle className="tempsDonutHole" cx="60" cy="60" r="24" />
      </svg>
      <div className="tempsDonutLegend">
        {data.map((item, index) => (
          <span key={item.label}>
            <i style={{ background: colors[index % colors.length] }} />
            <b>{item.label}</b>
            <em>{Math.round((item.value / total) * 100)}%</em>
          </span>
        ))}
      </div>
    </div>
  );
}

function TempsConfetti({ particles }) {
  return (
    <div className="tempsConfettiLayer" aria-hidden="true">
      {particles.map((particle) => (
        <i
          key={particle.id}
          style={{
            left: `${particle.x}%`,
            top: `${particle.y}%`,
            transform: `rotate(${particle.r}deg)`,
            background: particle.color,
            animationDuration: `${particle.d}ms`,
          }}
        />
      ))}
    </div>
  );
}

function TempsCapitalitatView({ rows, inscripcions = [], apiSpaces = [] }) {
  const startDate = "2026-02-12";
  const endDate = "2026-12-13";
  const countdownTarget = "2026-12-13T23:59:59";

  const [particles, setParticles] = useState([]);
  const [funMessage, setFunMessage] = useState({
    title: "La ciutat és l’escenari.",
    text: "Mou el ratolí pel comptador o clica les targetes per activar el mode oficina tècnica.",
    tone: "blue",
  });
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const today = toLocalISODate(now);
  const totalDays = Math.max(1, dateDiffDays(startDate, endDate));
  const elapsedDays = Math.max(0, Math.min(totalDays, dateDiffDays(startDate, today)));
  const countdown = getCountdownParts(countdownTarget, now);
  const cycleClosed = countdown.totalSeconds === 0;
  const daysSinceClose = cycleClosed
    ? Math.max(0, Math.floor((now.getTime() - new Date(countdownTarget).getTime()) / 86400000))
    : 0;
  const progress = Math.max(0, Math.min(100, Math.round((elapsedDays / totalDays) * 100)));

  const completedRows = rows.filter((row) => isValidDateString(row.dataInici) && row.dataInici < today);
  const pendingRows = rows.filter((row) => !isValidDateString(row.dataInici) || row.dataInici >= today);
  const activeProgramPercent = rows.length ? Math.round((completedRows.length / rows.length) * 100) : 0;

  const inscriptionsTotal = inscripcions.reduce((sum, row) => sum + (row.entrades || 1), 0);
  const inscriptionsWithActivity = inscripcions.filter((row) => row.idWeb).length;

  const [topSpace, topSpaceValue] = getMostActiveEntry(countBy(rows, "espai"));
  const [topDistrict, topDistrictValue] = getMostActiveEntry(countBy(rows, "districte"));
  const [topCategory, topCategoryValue] = getMostActiveEntry(countBy(rows, "categoria"));

  const todayRows = rows.filter((row) => row.dataInici === today);
  const districtImage = getDistrictImagePath(topDistrict);

  const topDistrictPercent = rows.length ? Math.round((topDistrictValue / rows.length) * 100) : 0;
  const topCategoryPercent = rows.length ? Math.round((topCategoryValue / rows.length) * 100) : 0;

  const completedChart = cumulativeCompletedSeries(completedRows);
  const pendingChart = pendingSeries(pendingRows);
  const inscriptionsChart = inscriptionsByActivityMonth(inscripcions, rows);
  const todayChart = todayHourlySeries(todayRows);
  const categoryTop = topEntries(countBy(rows, "categoria"), 5);

  const derivedSpaces = useMemo(() => buildDerivedSpaces(rows, apiSpaces), [rows, apiSpaces]);
  const topSpaceData = derivedSpaces.find((space) => normalizeSpaceKey(space.title) === normalizeSpaceKey(topSpace)) || findMatchingSpace(topSpace, apiSpaces);
  const topSpaceImage = normalizeImageUrl(topSpaceData?.imatge || topSpaceData?.imatge_galeria || "");

  const colors = ["#5AA9E6", "#7FC8F8", "#FFE45E", "#FF6392", "#B9FBC0", "#CDB4DB"];

  function addConfetti(x = 50, y = 40, amount = 14) {
    const nowStamp = Date.now();
    const newParticles = Array.from({ length: amount }, (_, index) => ({
      id: `${nowStamp}-${index}-${Math.random()}`,
      x: Math.max(4, Math.min(96, x + (Math.random() - 0.5) * 16)),
      y: Math.max(4, Math.min(82, y + (Math.random() - 0.5) * 10)),
      r: Math.round(Math.random() * 360),
      d: 850 + Math.round(Math.random() * 650),
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    setParticles((current) => [...current.slice(-80), ...newParticles]);
    window.setTimeout(() => {
      setParticles((current) => current.filter((particle) => !newParticles.some((p) => p.id === particle.id)));
    }, 1800);
  }

  function handleHeroMove(event) {
    if (Math.random() > 0.08) return;
    const rect = event.currentTarget.getBoundingClientRect();
    addConfetti(((event.clientX - rect.left) / rect.width) * 100, ((event.clientY - rect.top) / rect.height) * 100, 2);
  }

  function activateMessage(message, x = 50, y = 50) {
    setFunMessage(message);
    addConfetti(x, y, 26);
  }

  const counters = [
    {
      className: "dark",
      label: "Activitats finalitzades",
      value: completedRows.length,
      text: `${activeProgramPercent}% del programa ja ha passat.`,
      chart: <LineChartMini data={completedChart} tone="blue" />,
      tone: "blue",
      message: {
        title: "Tram superat.",
        text: "La línia mostra l’acumulat real d’activitats finalitzades al llarg del cicle.",
        tone: "blue",
      },
    },
    {
      label: "Activitats pendents",
      value: pendingRows.length,
      text: "Encara queda Capitalitat per activar.",
      chart: <LineChartMini data={pendingChart} tone="yellow" descending />,
      tone: "yellow",
      message: {
        title: "Queda Capitalitat.",
        text: "El gràfic baixa mes a mes fins a Santa Llúcia: cada punt és programa pendent.",
        tone: "yellow",
      },
    },
    {
      label: "Inscripcions totals",
      value: inscriptionsTotal,
      text: `${inscriptionsWithActivity} registres vinculats amb ID WEB.`,
      chart: <BarChartMini data={inscriptionsChart} tone="pink" />,
      tone: "pink",
      message: {
        title: "La gent està entrant.",
        text: "Les barres agrupen les inscripcions segons el mes de l’activitat vinculada.",
        tone: "pink",
      },
    },
    {
      label: "Activitat avui",
      value: todayRows.length,
      text: `${uniqueCount(todayRows, "espai")} espais actius avui.`,
      chart: <HourlyPulseChart data={todayChart} />,
      tone: "green",
      message: {
        title: "La ciutat avui batega.",
        text: "La corba mostra les franges horàries amb més activitat durant el dia.",
        tone: "green",
      },
    },
  ];

  return (
    <>
      <Top
        title="Temps de Capitalitat"
        subtitle="Compte enrere, activació del programa i pols cultural entre Santa Eulàlia i Santa Llúcia."
      />

      <section
        className="tempsV2Hero tempsInteractiveHero tempsPreviewHero"
        onMouseMove={handleHeroMove}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          activateMessage(
            cycleClosed
              ? {
                  title: "Cicle completat.",
                  text: "De Santa Eulàlia a Santa Llúcia: la Capitalitat ha tancat el cicle el 13 de desembre.",
                  tone: "pink",
                }
              : {
                  title: "Mode compte enrere activat.",
                  text: `${countdown.days} dies, ${pad2(countdown.hours)} hores, ${pad2(countdown.minutes)} minuts i ${pad2(countdown.seconds)} segons fins a Santa Llúcia.`,
                  tone: "pink",
                },
            ((event.clientX - rect.left) / rect.width) * 100,
            ((event.clientY - rect.top) / rect.height) * 100
          );
        }}
      >
        <TempsConfetti particles={particles} />

        <img className="tempsSaintImage left" src="/assets/temps-capitalitat/santa-eulalia.png" alt="Santa Eulàlia" />

        <div className="tempsV2Center">
          <p className="eyebrow">De Santa Eulàlia a Santa Llúcia</p>
          <button
            type="button"
            className="tempsDaysButton tempsCountdownButton"
            onClick={(event) => {
              event.stopPropagation();
              activateMessage(
                cycleClosed
                  ? {
                      title: "Cicle tancat.",
                      text: `Santa Llúcia ja ha arribat. Fa ${daysSinceClose} ${daysSinceClose === 1 ? "dia" : "dies"} que es va completar el cicle.`,
                      tone: "pink",
                    }
                  : {
                      title: "Santa Llúcia s’acosta.",
                      text: `${progress}% del cicle recorregut. Queden ${countdown.days} dies, ${pad2(countdown.hours)} hores, ${pad2(countdown.minutes)} minuts i ${pad2(countdown.seconds)} segons.`,
                      tone: "pink",
                    }
              );
            }}
          >
            {cycleClosed ? (
              <>
                <span className="countDays tempsCycleClosed">Cicle tancat</span>
                <span className="countUnits tempsCycleClosedDate">
                  <span><b>13</b><em>desembre</em></span>
                  <span><b>2026</b><em>Santa Llúcia</em></span>
                </span>
              </>
            ) : (
              <>
                <span className="countDays">{countdown.days}</span>
                <span className="countUnits">
                  <span><b>{pad2(countdown.hours)}</b><em>hores</em></span>
                  <span><b>{pad2(countdown.minutes)}</b><em>min</em></span>
                  <span><b>{pad2(countdown.seconds)}</b><em>seg</em></span>
                </span>
              </>
            )}
          </button>
          <strong>
            {cycleClosed
              ? "Cicle completat el 13 de desembre de 2026"
              : "compte enrere fins al 13 de desembre"}
          </strong>

          <div className="tempsV2Progress"><i style={{ width: `${progress}%` }} /></div>
          <div className="tempsV2Dates">
            <span>Santa Eulàlia · febrer</span>
            <b>{progress}% del cicle</b>
            <span>Santa Llúcia · 13 desembre</span>
          </div>
        </div>

        <img className="tempsSaintImage right" src="/assets/temps-capitalitat/santa-llucia.png" alt="Santa Llúcia" />
      </section>

      <section className="tempsV2Counters tempsRealCounters">
        {counters.map((counter, index) => (
          <button
            key={counter.label}
            type="button"
            className={`tempsV2Counter ${counter.className || ""} interactive real ${counter.tone}`}
            onClick={() => activateMessage(counter.message, 22 + index * 18, 55)}
          >
            <div className="kpiTextZone">
              <span>{counter.label}</span>
              <strong>{counter.value}</strong>
              <p>{counter.text}</p>
            </div>
            <div className="kpiChartZone">
              {counter.chart}
            </div>
          </button>
        ))}
      </section>

      <section className="tempsDashboardGrid">
        <article
          className="tempsDistrictStory interactive"
          onMouseEnter={() =>
            setFunMessage({
              title: `${formatDistrictName(topDistrict)} lidera el mapa.`,
              text: `${topDistrictValue} passis i ${topDistrictPercent}% del programa publicat. El districte guanyador agafa color.`,
              tone: "pink",
            })
          }
        >
          <div className="districtHeadline">
            <p className="eyebrow">Districte més actiu</p>
            <h2>{formatDistrictName(topDistrict)}</h2>
            <p>{topDistrictValue} passis · {topDistrictPercent}% del programa publicat.</p>
          </div>

          <div className="districtMapFrame">
            <img
              src={districtImage}
              alt={`Mapa del districte més actiu: ${topDistrict}`}
              onError={(event) => {
                const fallback = "/assets/temps-capitalitat/districtes/mapa-ciutat-vella.png";
                if (event.currentTarget.src.includes("mapa-ciutat-vella.png")) return;
                event.currentTarget.src = fallback;
              }}
            />
            <div className="mapTooltip">
              <b>{formatDistrictName(topDistrict)}</b>
              <span>{topDistrictValue} passis</span>
              <small>{topDistrictPercent}% del programa</small>
            </div>
          </div>
        </article>

        <aside className="tempsSidePanel">
          <button
            type="button"
            className={`spaceHeroCard ${topSpaceImage ? "hasImage" : ""}`}
            onClick={() =>
              activateMessage({
                title: `${topSpace} és el motor.`,
                text: `${topSpaceValue} passis vinculats. Ara mateix és l’espai més actiu del programa.`,
                tone: "blue",
              }, 76, 62)
            }
          >
            {topSpaceImage && <img src={topSpaceImage} alt={topSpace} referrerPolicy="no-referrer" />}
            <div>
              <p className="eyebrow">Espai més actiu</p>
              <h2>{topSpace}</h2>
              <span>{topSpaceValue} passis vinculats.</span>
            </div>
          </button>

          <button
            type="button"
            className="categoryDonutCard"
            onClick={() =>
              activateMessage({
                title: `${topCategory} domina el programa.`,
                text: `${topCategoryValue} passis i ${topCategoryPercent}% del programa. Una pista clara del pols cultural.`,
                tone: "yellow",
              }, 78, 74)
            }
          >
            <div>
              <p className="eyebrow">Categoria dominant</p>
              <h2>{topCategory}</h2>
              <p>{topCategoryValue} passis · {topCategoryPercent}% del programa.</p>
            </div>
            <DonutChart data={categoryTop} />
          </button>
        </aside>
      </section>

      <section className={`tempsV2Quote ${funMessage.tone}`}>
        <div>
          <span>“</span>
          <h2>{funMessage.title}</h2>
        </div>
        <p>{funMessage.text}</p>
      </section>
    </>
  );
}



function parseBudgetMoney(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;

  const raw = String(value || "")
    .replace(/\s/g, "")
    .replace(/€/g, "")
    .replace(/[^\d,.-]/g, "");

  if (!raw) return 0;

  let normalized = raw;

  if (raw.includes(",") && raw.includes(".")) {
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else if (raw.includes(",")) {
    normalized = raw.replace(",", ".");
  }

  const number = Number(normalized);
  return Number.isFinite(number) ? number : 0;
}

function formatBudgetCurrency(value, compact = false) {
  const number = Number(value || 0);

  if (compact && Math.abs(number) >= 1000000) {
    return `${(number / 1000000).toLocaleString("ca-ES", { maximumFractionDigits: 2 })} M €`;
  }

  if (compact && Math.abs(number) >= 1000) {
    return `${(number / 1000).toLocaleString("ca-ES", { maximumFractionDigits: 0 })} k €`;
  }

  return `${number.toLocaleString("ca-ES", { maximumFractionDigits: 0 })} €`;
}

function getBudgetText(row, key, fallback = "") {
  return String(row?.[key] ?? fallback ?? "").trim();
}

function getBudgetModality(row) {
  return getModalitatKey(row?.modalitat || row?.MODALITAT || "");
}

function normalizeBudgetProposal(row) {
  return {
    id: getBudgetText(row, "id"),
    idIntern: getBudgetText(row, "id_intern"),
    idWeb: getBudgetText(row, "id_web"),
    manager: getManagerLabel(row?.encarregada),
    managerKey: getManagerKey(row?.encarregada),
    title: getBudgetText(row, "titol_activitat") || getBudgetText(row, "titol_activitat_web") || "Sense títol",
    authors: getBudgetText(row, "autores"),
    modality: getBudgetModality(row),
    category: getBudgetText(row, "categoria") || "Sense categoria",
    startDate: getBudgetText(row, "data_inici"),
    endDate: getBudgetText(row, "data_final"),
    space: getBudgetText(row, "espai_on_es_desenvolupara_l_activitat") || getBudgetText(row, "espai_proposat"),
    district: getBudgetText(row, "districte") || "Sense districte",
    institution: getBudgetText(row, "institucio"),
    gene: getBudgetText(row, "gene"),
    commemoration: getBudgetText(row, "commemoracions"),
    agreement: getBudgetText(row, "acord_firmat"),
    international: getBudgetText(row, "international"),
    heritage: getBudgetText(row, "patrimoni"),
    sponsorship: getBudgetText(row, "patrocini"),
    group: getBudgetText(row, "agrupador"),
    amountVat: parseBudgetMoney(row?.import_capi_amb_iva),
    amountNoVat: parseBudgetMoney(row?.import_capi_sense_iva),
    raw: row,
  };
}

function getActivityDate(row) {
  return row?.dataFinal || row?.dataInici || "";
}

function isActivityFinished(row, today) {
  const date = getActivityDate(row);
  return isValidDateString(date) && date < today;
}

function getBudgetMonthLabel(monthKey) {
  if (!monthKey || monthKey === "Sense mes") return "—";
  const labels = ["GEN", "FEB", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OCT", "NOV", "DES"];
  const month = Number(String(monthKey).slice(5, 7));
  return labels[Math.max(0, Math.min(11, month - 1))] || monthKey;
}

function monthKeyFromDate(value) {
  return isValidDateString(value) ? String(value).slice(0, 7) : "Sense mes";
}

function buildBudgetModel(budgetRows, activityRows) {
  const today = toLocalISODate(new Date());
  const activitiesByProposal = groupBy(activityRows.filter((row) => row.id), (row) => row.id);

  const proposals = budgetRows
    .map(normalizeBudgetProposal)
    .filter((proposal) => proposal.id || proposal.title)
    .map((proposal) => {
      const activities = activitiesByProposal[proposal.id] || [];
      const activityCount = Math.max(activities.length, 1);
      const finishedActivities = activities.filter((activity) => isActivityFinished(activity, today));
      const pendingActivities = activities.filter((activity) => !isActivityFinished(activity, today));
      const syntheticPending = activities.length ? pendingActivities.length : (isValidDateString(proposal.endDate) && proposal.endDate < today ? 0 : 1);
      const syntheticFinished = activities.length ? finishedActivities.length : (syntheticPending ? 0 : 1);
      const unitCost = proposal.amountVat / activityCount;

      return {
        ...proposal,
        activities,
        activityCount,
        finishedCount: syntheticFinished,
        pendingCount: syntheticPending,
        unitCost,
        executedBudget: syntheticFinished * unitCost,
        pendingBudget: syntheticPending * unitCost,
        hasBudget: proposal.amountVat > 0 || proposal.amountNoVat > 0,
        missingNoVat: proposal.amountVat > 0 && proposal.amountNoVat <= 0,
        missingVat: proposal.amountNoVat > 0 && proposal.amountVat <= 0,
        noAgreementWithBudget: proposal.amountVat > 0 && !normalizeLooseText(proposal.agreement),
      };
    });

  return proposals;
}

function sumBudget(items, key) {
  return items.reduce((sum, item) => sum + Number(item[key] || 0), 0);
}

function groupBudgetBy(items, keyFn) {
  const map = {};

  items.forEach((item) => {
    const key = keyFn(item) || "Sense dades";

    if (!map[key]) {
      map[key] = {
        key,
        proposals: 0,
        activities: 0,
        finished: 0,
        pending: 0,
        amountVat: 0,
        amountNoVat: 0,
        executed: 0,
        pendingBudget: 0,
      };
    }

    map[key].proposals += 1;
    map[key].activities += item.activityCount;
    map[key].finished += item.finishedCount;
    map[key].pending += item.pendingCount;
    map[key].amountVat += item.amountVat;
    map[key].amountNoVat += item.amountNoVat;
    map[key].executed += item.executedBudget;
    map[key].pendingBudget += item.pendingBudget;
  });

  return Object.values(map).map((entry) => ({
    ...entry,
    avgCost: entry.activities ? entry.amountVat / entry.activities : 0,
    share: 0,
  }));
}

function applyBudgetFilters(proposals, filters) {
  return proposals.filter((proposal) => {
    const matchesMode = filters.modality === "all" || proposal.modality === filters.modality;
    const matchesManager = filters.manager === "all" || proposal.managerKey === filters.manager;
    const matchesCategory = filters.category === "all" || proposal.category === filters.category;
    const matchesQuery = !filters.query || `${proposal.id} ${proposal.title} ${proposal.manager} ${proposal.category}`.toLowerCase().includes(filters.query.toLowerCase());

    return matchesMode && matchesManager && matchesCategory && matchesQuery;
  });
}

function BudgetKpi({ label, value, sublabel, tone = "blue", icon = "€" }) {
  return (
    <article className={`budgetKpi ${tone}`}>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <p>{sublabel}</p>
      </div>
      <i>{icon}</i>
    </article>
  );
}

function BudgetComboChart({ data }) {
  const width = 720;
  const height = 330;
  const pad = { left: 54, right: 64, top: 28, bottom: 54 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const maxActivities = Math.max(1, ...data.map((item) => Math.max(item.finished, item.pending)));
  const maxCost = Math.max(1, ...data.map((item) => item.avgCost));

  const points = data.map((item, index) => {
    const groupX = pad.left + (index + 0.5) * (chartW / data.length);
    const y = pad.top + chartH - (item.avgCost / maxCost) * chartH;
    return { x: groupX, y, value: item.avgCost };
  });

  const linePath = smoothPath(points);

  return (
    <div className="budgetChartCard wide">
      <div className="budgetChartHead">
        <div>
          <h2>Activitats i cost per modalitat</h2>
          <p>Finalitzades, pendents i cost mitjà estimat per activitat.</p>
        </div>
        <span>Modalitat A/B/C</span>
      </div>

      <svg className="budgetComboSvg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Activitats i cost per modalitat">
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const y = pad.top + chartH - tick * chartH;
          return (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} className="gridLine" />
              <text x={pad.left - 10} y={y + 4} textAnchor="end">{Math.round(tick * maxActivities)}</text>
            </g>
          );
        })}

        {data.map((item, index) => {
          const groupW = chartW / data.length;
          const baseX = pad.left + index * groupW;
          const barW = 42;
          const finishedH = (item.finished / maxActivities) * chartH;
          const pendingH = (item.pending / maxActivities) * chartH;
          const x1 = baseX + groupW / 2 - barW - 5;
          const x2 = baseX + groupW / 2 + 5;

          return (
            <g key={item.key}>
              <rect x={x1} y={pad.top + chartH - finishedH} width={barW} height={finishedH} rx="8" className="barFinished" />
              <rect x={x2} y={pad.top + chartH - pendingH} width={barW} height={pendingH} rx="8" className="barPending" />
              <text x={x1 + barW / 2} y={pad.top + chartH - finishedH - 8} textAnchor="middle" className="barLabel">{item.finished}</text>
              <text x={x2 + barW / 2} y={pad.top + chartH - pendingH - 8} textAnchor="middle" className="barLabel">{item.pending}</text>
              <text x={baseX + groupW / 2} y={height - 18} textAnchor="middle" className="axisLabel">{item.key}</text>
            </g>
          );
        })}

        <path d={linePath} className="costLine" />
        {points.map((point, index) => (
          <g key={index}>
            <circle cx={point.x} cy={point.y} r="6" className="costDot" />
            <text x={point.x} y={point.y - 13} textAnchor="middle" className="costLabel">{formatBudgetCurrency(point.value, true)}</text>
          </g>
        ))}
      </svg>

      <div className="budgetLegend">
        <span><i className="finished" /> Finalitzades</span>
        <span><i className="pending" /> Pendents</span>
        <span><i className="line" /> Cost mitjà</span>
      </div>
    </div>
  );
}

function BudgetBubbleChart({ data }) {
  const width = 620;
  const height = 330;
  const pad = { left: 58, right: 32, top: 26, bottom: 52 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const maxPending = Math.max(1, ...data.map((item) => item.pending));
  const maxCost = Math.max(1, ...data.map((item) => item.avgCost));
  const maxBudget = Math.max(1, ...data.map((item) => item.pendingBudget));
  const colors = { A: "#9CA3AF", B: "#3478F6", C: "#8B5CF6" };

  return (
    <div className="budgetChartCard">
      <div className="budgetChartHead">
        <div>
          <h2>Impacte econòmic pendent</h2>
          <p>Activitats pendents × cost mitjà × pressupost pendent.</p>
        </div>
      </div>

      <svg className="budgetBubbleSvg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Impacte econòmic pendent">
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
          const x = pad.left + tick * chartW;
          const y = pad.top + chartH - tick * chartH;
          return (
            <g key={tick}>
              <line x1={x} x2={x} y1={pad.top} y2={pad.top + chartH} className="gridLine" />
              <line x1={pad.left} x2={pad.left + chartW} y1={y} y2={y} className="gridLine" />
            </g>
          );
        })}

        {data.map((item) => {
          const x = pad.left + (item.pending / maxPending) * chartW;
          const y = pad.top + chartH - (item.avgCost / maxCost) * chartH;
          const radius = 18 + Math.sqrt(item.pendingBudget / maxBudget) * 35;
          return (
            <g key={item.key} className="bubbleGroup">
              <circle cx={x} cy={y} r={radius} fill={colors[item.key] || "#5AA9E6"} opacity=".72" />
              <text x={x} y={y + 4} textAnchor="middle" className="bubbleLetter">{item.key}</text>
              <text x={x + radius + 8} y={y + 4} className="bubbleValue">{formatBudgetCurrency(item.pendingBudget, true)}</text>
            </g>
          );
        })}

        <text x={pad.left + chartW / 2} y={height - 10} textAnchor="middle" className="axisLabel">Activitats pendents</text>
        <text x="16" y={pad.top + chartH / 2} textAnchor="middle" className="axisLabel" transform={`rotate(-90 16 ${pad.top + chartH / 2})`}>Cost mitjà</text>
      </svg>
    </div>
  );
}

function BudgetWaterfall({ executed, modalData }) {
  const width = 620;
  const height = 290;
  const pad = { left: 36, right: 28, top: 34, bottom: 50 };
  const steps = [
    { label: "Executat", value: executed, type: "base" },
    ...modalData.map((item) => ({ label: `Pendent ${item.key}`, value: item.pendingBudget, type: item.key })),
  ];
  const total = steps.reduce((sum, step) => sum + step.value, 0);
  const max = Math.max(1, total);
  let cumulative = 0;

  return (
    <div className="budgetChartCard">
      <div className="budgetChartHead">
        <div>
          <h2>Evolució del pressupost</h2>
          <p>Executat estimat + pendent per modalitat.</p>
        </div>
        <b>{formatBudgetCurrency(total, true)}</b>
      </div>

      <svg className="budgetWaterfallSvg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Evolució del pressupost">
        {steps.map((step, index) => {
          const stepW = (width - pad.left - pad.right) / (steps.length + 1);
          const x = pad.left + index * stepW + 16;
          const y0 = pad.top + (1 - cumulative / max) * (height - pad.top - pad.bottom);
          const y1 = pad.top + (1 - (cumulative + step.value) / max) * (height - pad.top - pad.bottom);
          const barY = Math.min(y0, y1);
          const barH = Math.max(8, Math.abs(y1 - y0));
          cumulative += step.value;

          return (
            <g key={step.label}>
              <rect x={x} y={barY} width={stepW * .72} height={barH} rx="6" className={`waterfall ${step.type}`} />
              <text x={x + stepW * .36} y={barY - 8} textAnchor="middle" className="waterfallValue">{formatBudgetCurrency(step.value, true)}</text>
              <text x={x + stepW * .36} y={height - 18} textAnchor="middle" className="axisLabel">{step.label}</text>
              {index < steps.length - 1 && <line x1={x + stepW * .72} x2={x + stepW + 16} y1={y1} y2={y1} className="waterfallConnector" />}
            </g>
          );
        })}
        <rect x={width - pad.right - 78} y={pad.top} width="74" height={height - pad.top - pad.bottom} rx="6" className="waterfall total" />
        <text x={width - pad.right - 41} y={pad.top - 8} textAnchor="middle" className="waterfallValue">{formatBudgetCurrency(total, true)}</text>
        <text x={width - pad.right - 41} y={height - 18} textAnchor="middle" className="axisLabel">Total</text>
      </svg>
    </div>
  );
}

function BudgetTrendChart({ data }) {
  const width = 640;
  const height = 290;
  const pad = { left: 48, right: 26, top: 26, bottom: 44 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...data.flatMap((item) => [item.executed, item.pending]));
  const executedPoints = data.map((item, index) => ({
    x: pad.left + (index / Math.max(1, data.length - 1)) * chartW,
    y: pad.top + chartH - (item.executed / max) * chartH,
  }));
  const pendingPoints = data.map((item, index) => ({
    x: pad.left + (index / Math.max(1, data.length - 1)) * chartW,
    y: pad.top + chartH - (item.pending / max) * chartH,
  }));

  return (
    <div className="budgetChartCard">
      <div className="budgetChartHead">
        <div>
          <h2>Tendència mensual d’execució</h2>
          <p>Pressupost executat i pendent estimat per mes.</p>
        </div>
      </div>

      <svg className="budgetTrendSvg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Tendència mensual d'execució">
        {[0, .25, .5, .75, 1].map((tick) => {
          const y = pad.top + chartH - tick * chartH;
          return <line key={tick} x1={pad.left} x2={pad.left + chartW} y1={y} y2={y} className="gridLine" />;
        })}
        <path d={smoothPath(executedPoints)} className="trendExecuted" />
        <path d={smoothPath(pendingPoints)} className="trendPending" />
        {data.map((item, index) => (
          <text key={item.month} x={executedPoints[index].x} y={height - 12} textAnchor="middle" className="axisLabel">{item.label}</text>
        ))}
        {executedPoints.map((point, index) => <circle key={`e${index}`} cx={point.x} cy={point.y} r="4" className="trendDot executed" />)}
        {pendingPoints.map((point, index) => <circle key={`p${index}`} cx={point.x} cy={point.y} r="4" className="trendDot pending" />)}
      </svg>
      <div className="budgetLegend">
        <span><i className="finished" /> Executat estimat</span>
        <span><i className="pending" /> Pendent estimat</span>
      </div>
    </div>
  );
}

function BudgetHorizontalBars({ title, subtitle, data, valueKey = "amountVat", maxItems = 7 }) {
  const list = [...data].sort((a, b) => b[valueKey] - a[valueKey]).slice(0, maxItems);
  const max = Math.max(1, ...list.map((item) => item[valueKey]));

  return (
    <div className="budgetChartCard">
      <div className="budgetChartHead">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      </div>

      <div className="budgetBarList">
        {list.map((item, index) => (
          <div className="budgetBarRow" key={item.key || item.id || index}>
            <span>{item.key || item.title}</span>
            <div><i style={{ width: `${(item[valueKey] / max) * 100}%` }} /></div>
            <b>{formatBudgetCurrency(item[valueKey], true)}</b>
            {item.avgCost !== undefined && <em>{formatBudgetCurrency(item.avgCost, true)}/act.</em>}
          </div>
        ))}
      </div>
    </div>
  );
}

function BudgetModalityTable({ data }) {
  const total = data.reduce((sum, item) => sum + item.amountVat, 0) || 1;

  return (
    <div className="budgetChartCard budgetTableCard">
      <div className="budgetChartHead">
        <div>
          <h2>Detall per modalitat</h2>
          <p>Propostes, activitats, cost mitjà i pes sobre el pressupost.</p>
        </div>
      </div>

      <table className="budgetTable">
        <thead>
          <tr>
            <th>Modalitat</th>
            <th>Propostes</th>
            <th>Finalitzades</th>
            <th>Pendents</th>
            <th>Cost mitjà</th>
            <th>Pressupost</th>
            <th>% total</th>
          </tr>
        </thead>
        <tbody>
          {data.map((item) => {
            const percent = Math.round((item.amountVat / total) * 100);
            return (
              <tr key={item.key}>
                <td><span className={`budgetBadge ${item.key}`}>{item.key}</span></td>
                <td>{item.proposals}</td>
                <td>{item.finished}</td>
                <td>{item.pending}</td>
                <td>{formatBudgetCurrency(item.avgCost)}</td>
                <td><strong>{formatBudgetCurrency(item.amountVat)}</strong></td>
                <td><div className="budgetPct"><i style={{ width: `${percent}%` }} /> {percent}%</div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function BudgetAlerts({ proposals }) {
  const alerts = [
    {
      title: "Amb import però sense acord firmat",
      value: proposals.filter((item) => item.noAgreementWithBudget).length,
      tone: "red",
    },
    {
      title: "Amb IVA però sense import sense IVA",
      value: proposals.filter((item) => item.missingNoVat).length,
      tone: "yellow",
    },
    {
      title: "Sense import assignat",
      value: proposals.filter((item) => !item.hasBudget).length,
      tone: "blue",
    },
  ];

  return (
    <div className="budgetAlertCard">
      <h2>Alertes econòmiques</h2>
      <p>Controls ràpids sobre qualitat i risc documental.</p>
      <div>
        {alerts.map((alert) => (
          <article className={alert.tone} key={alert.title}>
            <strong>{alert.value}</strong>
            <span>{alert.title}</span>
          </article>
        ))}
      </div>
    </div>
  );
}

function BudgetAccess({ onUnlocked }) {
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setStatus("");

    try {
      const response = await fetch("/api/budget-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await response.json();

      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Contrasenya incorrecta");
      }

      setPassword("");
      onUnlocked();
    } catch (error) {
      setStatus(error.message || "No s'ha pogut validar l'accés");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="budgetLock">
      <div>
        <span>🔐 Accés protegit</span>
        <h1>Pressupost · Direcció</h1>
        <p>Aquesta pestanya consulta dades econòmiques protegides. Introdueix la contrasenya per carregar el pressupost.</p>

        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Contrasenya de pressupost"
            autoComplete="current-password"
          />
          <button type="submit" disabled={submitting || !password.trim()}>
            {submitting ? "Validant..." : "Entrar"}
          </button>
        </form>

        {status && <strong className="budgetAccessError">{status}</strong>}
      </div>
    </section>
  );
}

function BudgetView({ activityRows }) {
  const [budgetRows, setBudgetRows] = useState([]);
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingBudget, setLoadingBudget] = useState(false);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({
    modality: "all",
    manager: "all",
    category: "all",
    query: "",
  });

  async function loadBudget() {
    setLoadingBudget(true);
    setError("");

    try {
      const response = await fetch("/api/budget");
      const data = await response.json();

      if (response.status === 401) {
        setAuthorized(false);
        setBudgetRows([]);
        return;
      }

      if (!response.ok || !data.ok) {
        throw new Error(data.error || "No s'ha pogut carregar pressupost");
      }

      setBudgetRows(data.rows || []);
      setAuthorized(true);
    } catch (err) {
      setError(err.message || "Error carregant pressupost");
    } finally {
      setLoading(false);
      setLoadingBudget(false);
    }
  }

  useEffect(() => {
    loadBudget();
  }, []);

  const proposals = useMemo(() => buildBudgetModel(budgetRows, activityRows), [budgetRows, activityRows]);
  const filtered = useMemo(() => applyBudgetFilters(proposals, filters), [proposals, filters]);

  const filterOptions = useMemo(() => ({
    managers: Array.from(new Map(proposals.map((item) => [item.managerKey, item.manager])).entries())
      .filter(([key]) => key)
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "ca")),
    categories: Array.from(new Set(proposals.map((item) => item.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
  }), [proposals]);

  const totals = useMemo(() => {
    const totalVat = sumBudget(filtered, "amountVat");
    const totalNoVat = sumBudget(filtered, "amountNoVat");
    const executed = sumBudget(filtered, "executedBudget");
    const pending = sumBudget(filtered, "pendingBudget");
    const activities = sumBudget(filtered, "activityCount");
    const pendingActivities = sumBudget(filtered, "pendingCount");
    const finishedActivities = sumBudget(filtered, "finishedCount");
    const avgCost = activities ? totalVat / activities : 0;
    const modalityData = groupBudgetBy(filtered, (item) => item.modality || "Sense modalitat")
      .filter((item) => ["A", "B", "C"].includes(item.key))
      .sort((a, b) => a.key.localeCompare(b.key));

    const allModalities = ["A", "B", "C"].map((key) => modalityData.find((item) => item.key === key) || {
      key,
      proposals: 0,
      activities: 0,
      finished: 0,
      pending: 0,
      amountVat: 0,
      amountNoVat: 0,
      executed: 0,
      pendingBudget: 0,
      avgCost: 0,
    });

    const mostImpact = [...allModalities].sort((a, b) => b.pendingBudget - a.pendingBudget)[0] || { key: "—", pendingBudget: 0 };
    const highestUnit = [...allModalities].sort((a, b) => b.avgCost - a.avgCost)[0] || { key: "—", avgCost: 0 };
    const categoryData = groupBudgetBy(filtered, (item) => item.category);
    const topProposals = [...filtered].sort((a, b) => b.amountVat - a.amountVat).slice(0, 10);
    const topUnitCost = [...filtered].sort((a, b) => b.unitCost - a.unitCost).slice(0, 8);
    const months = Array.from(new Set(filtered.flatMap((proposal) => proposal.activities.map((activity) => monthKeyFromDate(activity.dataInici)))))
      .filter((month) => month !== "Sense mes")
      .sort();

    const trendMonths = months.length ? months : ["2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
    const monthlyTrend = trendMonths.map((month) => {
      let executedMonth = 0;
      let pendingMonth = 0;

      filtered.forEach((proposal) => {
        const unit = proposal.unitCost;
        const matchingActivities = proposal.activities.length
          ? proposal.activities.filter((activity) => monthKeyFromDate(activity.dataInici) === month)
          : (monthKeyFromDate(proposal.startDate) === month ? [{ dataInici: proposal.startDate, dataFinal: proposal.endDate }] : []);

        matchingActivities.forEach((activity) => {
          if (isActivityFinished(activity, toLocalISODate(new Date()))) {
            executedMonth += unit;
          } else {
            pendingMonth += unit;
          }
        });
      });

      return {
        month,
        label: getBudgetMonthLabel(month),
        executed: executedMonth,
        pending: pendingMonth,
      };
    });

    return {
      totalVat,
      totalNoVat,
      taxDiff: totalVat - totalNoVat,
      executed,
      pending,
      activities,
      pendingActivities,
      finishedActivities,
      avgCost,
      allModalities,
      mostImpact,
      highestUnit,
      categoryData,
      topProposals,
      topUnitCost,
      monthlyTrend,
    };
  }, [filtered]);

  if (loading) {
    return (
      <>
        <Top title="Pressupost · Direcció" subtitle="Carregant accés econòmic segur..." />
        <div className="budgetLoading">Carregant pressupost segur...</div>
      </>
    );
  }

  if (!authorized) {
    return (
      <>
        <Top title="Pressupost · Direcció" subtitle="Anàlisi econòmica protegida del programa." />
        <BudgetAccess onUnlocked={loadBudget} />
      </>
    );
  }

  return (
    <>
      <Top
        title="Pressupost · Direcció"
        subtitle="Anàlisi de l’estat econòmic, previsió d’execució i tendències per proposta, activitat i format."
      >
        <span className="budgetSecurePill">🔐 Accés protegit</span>
      </Top>

      <section className="budgetFilters">
        <label>
          <span>Buscar proposta</span>
          <input
            value={filters.query}
            onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))}
            placeholder="ID, títol, encarregada..."
          />
        </label>

        <label>
          <span>Modalitat</span>
          <select value={filters.modality} onChange={(event) => setFilters((current) => ({ ...current, modality: event.target.value }))}>
            <option value="all">Totes</option>
            <option value="A">Modalitat A</option>
            <option value="B">Modalitat B</option>
            <option value="C">Modalitat C</option>
          </select>
        </label>

        <label>
          <span>Encarregada</span>
          <select value={filters.manager} onChange={(event) => setFilters((current) => ({ ...current, manager: event.target.value }))}>
            <option value="all">Totes</option>
            {filterOptions.managers.map((manager) => (
              <option key={manager.key} value={manager.key}>{manager.label}</option>
            ))}
          </select>
        </label>

        <label>
          <span>Categoria</span>
          <select value={filters.category} onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))}>
            <option value="all">Totes</option>
            {filterOptions.categories.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
        </label>

        <button type="button" onClick={() => setFilters({ modality: "all", manager: "all", category: "all", query: "" })}>
          Netejar filtres
        </button>
      </section>

      {error && <div className="budgetError">{error}</div>}
      {loadingBudget && <div className="budgetLoading inline">Actualitzant dades...</div>}

      <section className="budgetKpiGrid">
        <BudgetKpi label="Pressupost total amb IVA" value={formatBudgetCurrency(totals.totalVat, true)} sublabel={`${filtered.length} propostes filtrades`} icon="€" tone="blue" />
        <BudgetKpi label="Executat estimat" value={formatBudgetCurrency(totals.executed, true)} sublabel={`${totals.finishedActivities} activitats finalitzades`} icon="✓" tone="green" />
        <BudgetKpi label="Pendent estimat" value={formatBudgetCurrency(totals.pending, true)} sublabel={`${totals.pendingActivities} activitats pendents`} icon="⌛" tone="yellow" />
        <BudgetKpi label="Cost mitjà / activitat" value={formatBudgetCurrency(totals.avgCost, true)} sublabel={`${totals.activities} activitats associades`} icon="÷" tone="purple" />
        <BudgetKpi label="Modalitat amb més impacte" value={totals.mostImpact.key} sublabel={`${formatBudgetCurrency(totals.mostImpact.pendingBudget, true)} pendent`} icon="◎" tone="pink" />
      </section>

      <section className="budgetMainGrid">
        <BudgetComboChart data={totals.allModalities} />
        <BudgetBubbleChart data={totals.allModalities} />
      </section>

      <section className="budgetSecondGrid">
        <BudgetTrendChart data={totals.monthlyTrend} />
        <BudgetWaterfall executed={totals.executed} modalData={totals.allModalities} />
      </section>

      <section className="budgetThirdGrid">
        <BudgetHorizontalBars title="Cost per tipologia / categoria" subtitle="Pressupost total i cost mitjà per activitat." data={totals.categoryData} valueKey="amountVat" maxItems={8} />
        <BudgetHorizontalBars title="Top propostes per pressupost" subtitle="Propostes amb major import CAPI amb IVA." data={totals.topProposals} valueKey="amountVat" maxItems={10} />
      </section>

      <section className="budgetFourthGrid">
        <BudgetModalityTable data={totals.allModalities} />
        <BudgetAlerts proposals={filtered} />
      </section>

      <section className="budgetProposalTableCard">
        <div className="budgetChartHead">
          <div>
            <h2>Ranking intel·ligent de propostes</h2>
            <p>Cost mitjà per activitat, pressupost pendent i estat documental.</p>
          </div>
        </div>

        <div className="budgetProposalTableWrap">
          <table className="budgetTable proposal">
            <thead>
              <tr>
                <th>ID</th>
                <th>Proposta</th>
                <th>Mod.</th>
                <th>Enc.</th>
                <th>Act.</th>
                <th>Cost mitjà</th>
                <th>Pendent</th>
                <th>Total IVA</th>
                <th>Acord</th>
              </tr>
            </thead>
            <tbody>
              {totals.topUnitCost.map((proposal) => (
                <tr key={`${proposal.id}-${proposal.title}`}>
                  <td>{proposal.id}</td>
                  <td>{proposal.title}</td>
                  <td><span className={`budgetBadge ${proposal.modality}`}>{proposal.modality || "—"}</span></td>
                  <td>{proposal.manager}</td>
                  <td>{proposal.activityCount}</td>
                  <td>{formatBudgetCurrency(proposal.unitCost)}</td>
                  <td>{formatBudgetCurrency(proposal.pendingBudget)}</td>
                  <td><strong>{formatBudgetCurrency(proposal.amountVat)}</strong></td>
                  <td>{proposal.agreement || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="budgetNote">
          El pressupost executat i pendent es calcula repartint l’import de cada proposta entre les activitats associades.
        </p>
      </section>
    </>
  );
}




function parseParticipationNumber(value) {
  if (value === null || value === undefined) return 0;

  const text = String(value)
    .trim()
    .replace(/\./g, "")
    .replace(",", ".")
    .replace(/[^\d.-]/g, "");

  const number = Number(text);
  return Number.isFinite(number) ? number : 0;
}

function formatParticipationNumber(value) {
  return Math.round(Number(value) || 0).toLocaleString("ca-ES");
}

function formatParticipationPercent(value) {
  if (!Number.isFinite(value)) return "—";
  return `${Math.round(value * 10) / 10}%`;
}

function normalizeParticipationStatus(value) {
  const text = normalizeLooseText(value);
  if (!text) return "Sense dades";
  if (["si", "yes", "true", "1", "finalitzat", "finalitzada"].includes(text)) return "Finalitzat";
  if (["no", "false", "0", "pendent", "no finalitzat", "no finalitzada"].includes(text)) return "Pendent";
  return String(value || "").trim();
}

function isParticipationChecked(value) {
  const text = normalizeLooseText(value);
  return value === true || ["si", "yes", "true", "1", "x", "check", "checked", "ok"].includes(text);
}

function normalizeParticipacioRow(row) {
  const inscritsRaw = row.nombre_d_inscrits;
  const visitantsRaw = row.nombre_de_visitants;
  const aforamentRaw = row.aformment || row.aforment || row.aforament;
  const inscrits = parseParticipationNumber(inscritsRaw);
  const visitants = parseParticipationNumber(visitantsRaw);
  const aforament = parseParticipationNumber(aforamentRaw);
  const hasInscritsData = String(inscritsRaw ?? "").trim() !== "";
  const hasVisitantsData = String(visitantsRaw ?? "").trim() !== "";
  const hasAforamentData = String(aforamentRaw ?? "").trim() !== "";
  const propiesChecked = isParticipationChecked(row.propies);
  const einaNovaChecked = isParticipationChecked(row.eina_nova);

  return {
    _row: row._row || "",
    id: String(row.id || ""),
    idIntern: String(row.id_intern || ""),
    idWeb: String(row.id_web || ""),
    encarregada: getManagerLabel(row.encarregada),
    managerKey: getManagerKey(row.encarregada),
    propies: String(row.propies || ""),
    propiesChecked,
    einaNova: String(row.eina_nova || ""),
    einaNovaChecked,
    teInscripcions: propiesChecked || einaNovaChecked,
    titol: String(row.titol_activitat_cat || ""),
    modalitat: String(row.modalitat || ""),
    modalitatKey: getModalitatKey(row.modalitat),
    dataInici: normalizeDate(row.data_inici_ || row.data_inici),
    horaInici: normalizeTime(row.hora_inici),
    dataFinal: normalizeDate(row.data_final_ || row.data_final),
    horaFinal: normalizeTime(row.hora_final),
    categoria: String(row.categoria || ""),
    espai: String(row.espai_on_es_desenvolupara_l_activitat || ""),
    districte: String(row.districte || ""),
    entrada: String(row.entrada || ""),
    infoInscripcio: String(row.informacio_de_la_inscripcio || ""),
    enllacInscripcions: String(row.enllac_inscripcions || ""),
    aforament,
    inscrits,
    visitants,
    desDeCasa: parseParticipationNumber(row.des_de_casa || row.desdecasa || row.audiencia_online || row.audiencies_online),
    hasDesDeCasaData: String(row.des_de_casa ?? row.desdecasa ?? row.audiencia_online ?? row.audiencies_online ?? "").trim() !== "",
    hasInscritsData,
    hasVisitantsData,
    hasAforamentData,
    comentaris: String(row.comentaris || ""),
    assistencia: String(row.assistencia || ""),
    finalitzat: normalizeParticipationStatus(row.finalitzat),
  };
}

function sumParticipation(rows, key) {
  return rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
}

function aggregateParticipationBy(rows, keyFn, limit = 12) {
  const map = new Map();

  rows.forEach((row) => {
    const key = keyFn(row) || "Sense dades";
    const previous = map.get(key) || {
      name: key,
      activitats: 0,
      inscrits: 0,
      visitants: 0,
      aforament: 0,
    };

    previous.activitats += 1;
    previous.inscrits += row.inscrits || 0;
    previous.visitants += row.visitants || 0;
    previous.aforament += row.aforament || 0;

    map.set(key, previous);
  });

  return Array.from(map.values())
    .map((item) => ({
      ...item,
      assistenciaRate: item.inscrits > 0 ? (item.visitants / item.inscrits) * 100 : 0,
    }))
    .sort((a, b) => b.visitants - a.visitants)
    .slice(0, limit);
}

function ParticipacioOficialPanel({ oficial }) {
  const [showAll, setShowAll] = useState(false);

  if (!oficial || oficial.status === "loading") {
    return <div className="participacioOficial loading">Carregant les xifres oficials del full de Capitalitat…</div>;
  }

  if (oficial.status === "error" || !oficial.data) {
    return (
      <div className="notice">
        ⚠ No s'han pogut carregar les xifres oficials del full de Capitalitat ({oficial.error}). Es mostren només les dades per passi.
      </div>
    );
  }

  const { propostes, warning } = oficial.data;
  const hasResum = Boolean(oficial.data.resum);
  const resum = oficial.data.resum || { total: 0, propostesAmbDades: 0, propostesSenseDades: 0, propostesTotal: 0, propostesPendents: 0, origen: [], formats: [], revisar: [] };
  const ranking = [...propostes].filter((row) => row.xifra > 0).sort((a, b) => b.xifra - a.xifra);
  const visibleRanking = showAll ? ranking.slice(0, 50) : ranking.slice(0, 10);
  const criteriCount = propostes.reduce((acc, row) => {
    const key = row.criteri || "Sense criteri";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  const origenMax = Math.max(...resum.origen.map((item) => item.value), 1);
  const formatsMax = Math.max(...resum.formats.map((item) => item.value), 1);
  const coverage = resum.propostesTotal ? Math.round((resum.propostesAmbDades / resum.propostesTotal) * 100) : 0;

  return (
    <section className="participacioOficial" aria-label="Xifres oficials de participació">
      <div className="participacioOficialHead">
        <div>
          <p className="eyebrow">Full de Capitalitat · pestanya PARTICIPACIÓ</p>
          <h2>Xifres oficials de participació</h2>
          <p>Una sola font per proposta, sense comptar res dues vegades. Aquestes xifres no depenen dels filtres de més avall.</p>
        </div>
      </div>

      {warning && <div className="notice">⚠ {warning} Es tornarà a provar en recarregar la pàgina.</div>}

      {hasResum && (
      <div className="participacioOficialKpis">
        <div className="oficialKpi main">
          <span>Participació total</span>
          <strong>{formatCount(resum.total)}</strong>
          <small>persones</small>
        </div>
        <div className="oficialKpi">
          <span>Propostes amb dades</span>
          <strong>{formatCount(resum.propostesAmbDades)}<em> / {formatCount(resum.propostesTotal)}</em></strong>
          <small>{coverage}% de les propostes</small>
        </div>
        <div className="oficialKpi">
          <span>Propostes sense dades</span>
          <strong>{formatCount(resum.propostesSenseDades)}</strong>
          <small>participació = 0</small>
        </div>
        <div className={`oficialKpi ${resum.propostesPendents > 0 ? "warn" : ""}`}>
          <span>Pendents de revisar</span>
          <strong>{formatCount(resum.propostesPendents)}</strong>
          <small>inscripcions i formulari no quadren</small>
        </div>
      </div>
      )}

      {hasResum && (
      <div className="participacioOficialGrid">
        <div className="oficialCard">
          <h3>Segons l'origen de la dada</h3>
          <div className="oficialBars">
            {resum.origen.map((item) => (
              <div className="oficialBar" key={item.name} title={item.note}>
                <div><span>{item.name}</span><b>{formatCount(item.value)}</b></div>
                <i><em style={{ width: `${(item.value / origenMax) * 100}%` }} /></i>
              </div>
            ))}
          </div>
        </div>

        <div className="oficialCard">
          <h3>Per format <small>segons els formularis</small></h3>
          <div className="oficialBars">
            {resum.formats.map((item) => (
              <div className="oficialBar alt" key={item.name} title={item.note}>
                <div><span>{item.name}</span><b>{formatCount(item.value)}</b></div>
                <i><em style={{ width: `${(item.value / formatsMax) * 100}%` }} /></i>
              </div>
            ))}
          </div>
        </div>
      </div>
      )}

      {propostes.length > 0 && (
      <div className="oficialCard">
        <div className="oficialRankingHead">
          <h3>Propostes amb més participació <small>xifra que compta</small></h3>
          <div className="oficialCriteris">
            {Object.entries(criteriCount).map(([name, count]) => (
              <span key={name}>{name} · {formatCount(count)}</span>
            ))}
          </div>
        </div>
        <div className="oficialRanking">
          {visibleRanking.map((row, index) => (
            <div className="oficialRankingRow" key={`${row.id}-${index}`}>
              <b>{index + 1}</b>
              <div>
                <strong>{row.titol || "Sense títol"}</strong>
                <span>{row.id} · {row.encarregada || "Sense encarregada"}</span>
              </div>
              <em className={`criteri ${row.criteri === "Formulari" ? "form" : "insc"}`}>{row.criteri}</em>
              <strong className="oficialRankingValue">{formatCount(row.xifra)}</strong>
            </div>
          ))}
        </div>
        {ranking.length > 10 && (
          <button type="button" className="oficialMore" onClick={() => setShowAll((value) => !value)}>
            {showAll ? "Mostrar només el top 10" : `Veure més (${Math.min(ranking.length, 50)} de ${formatCount(ranking.length)})`}
          </button>
        )}
      </div>
      )}

      {resum.revisar.length > 0 && (
        <div className="ocupacioReview">
          <div className="ocupacioReviewHead">
            <strong>⚠ {resum.revisar.length} {resum.revisar.length === 1 ? "proposta" : "propostes"} a revisar</strong>
            <span>Les inscripcions i el formulari no quadren. Cal triar la xifra a la columna DECISIÓ del full.</span>
          </div>
          <ul>
            {resum.revisar.map((row) => (
              <li key={row.id}>
                <span>{row.id}</span>
                <b>{row.titol}</b>
                <em>Inscripcions {formatCount(row.inscripcions)} · Formulari {formatCount(row.formulari)}</em>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="participacioOficialDivider">
        <span>Detall per passi · pestanya INSCRIPCIONS</span>
      </div>
    </section>
  );
}

function ParticipacioView({ rows, oficial }) {
  const initialRange = getDateRange(rows.map((row) => ({ dataInici: row.dataInici })));
  const [query, setQuery] = useState("");
  const [startDate, setStartDate] = useState(initialRange.start && initialRange.start !== "—" ? initialRange.start : "");
  const [endDate, setEndDate] = useState(initialRange.end && initialRange.end !== "—" ? initialRange.end : "");
  const [modalitatFilter, setModalitatFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [districtFilter, setDistrictFilter] = useState("all");
  const [managerFilter, setManagerFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [fonts, setFonts] = useState({ presencial: true, casa: true, formulari: true });
  const toggleFont = (key) =>
    setFonts((current) => {
      const next = { ...current, [key]: !current[key] };
      return next.presencial || next.casa || next.formulari ? next : current;
    });
  const formulariPerProposta = useMemo(() => {
    const map = new Map();
    (oficial?.data?.propostes || []).forEach((row) => {
      if (row.id && row.formulariTotal > 0) map.set(String(row.id), row.formulariTotal);
    });
    return map;
  }, [oficial]);

  const filterOptions = useMemo(() => ({
    modalitats: Array.from(new Set(rows.map((row) => row.modalitatKey).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
    categories: Array.from(new Set(rows.map((row) => row.categoria).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
    districts: Array.from(new Set(rows.map((row) => row.districte).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
    managers: Array.from(
      new Map(rows.map((row) => [row.managerKey, row.encarregada]).filter(([key]) => Boolean(key))).entries()
    )
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "ca")),
    statuses: Array.from(new Set(rows.map((row) => row.finalitzat).filter(Boolean))).sort((a, b) => a.localeCompare(b, "ca")),
  }), [rows]);

  const filteredRows = useMemo(() => {
    const q = query.toLowerCase().trim();

    return rows.filter((row) => {
      const text = [
        row.id,
        row.idIntern,
        row.idWeb,
        row.titol,
        row.categoria,
        row.districte,
        row.espai,
        row.encarregada,
        row.modalitat,
        row.entrada,
      ].join(" ").toLowerCase();

      const activityStart = isValidDateString(row.dataInici) ? row.dataInici : "";
      const activityEnd = isValidDateString(row.dataFinal) ? row.dataFinal : activityStart;
      const inDateRange =
        (!activityStart && !activityEnd) ||
        ((!startDate || activityEnd >= startDate) && (!endDate || activityStart <= endDate));

      return (
        inDateRange &&
        (!q || text.includes(q)) &&
        (modalitatFilter === "all" || row.modalitatKey === modalitatFilter) &&
        (categoryFilter === "all" || row.categoria === categoryFilter) &&
        (districtFilter === "all" || row.districte === districtFilter) &&
        (managerFilter === "all" || row.managerKey === managerFilter) &&
        (statusFilter === "all" || row.finalitzat === statusFilter)
      );
    });
  }, [rows, query, startDate, endDate, modalitatFilter, categoryFilter, districtFilter, managerFilter, statusFilter]);

  const inscriptionRows = useMemo(() => {
    return filteredRows.filter((row) => row.teInscripcions);
  }, [filteredRows]);

  // Suma de les fonts escollides: NOMBRE DE VISITANTS, DES DE CASA i FORMULARI · TOTAL (per proposta).
  // El formulari és per proposta: s'assigna al primer passi de la proposta dins dels filtres.
  const metricRows = useMemo(() => {
    const formAssigned = new Set();
    const sorted = [...filteredRows].sort((a, b) => String(a.dataInici || "9999").localeCompare(String(b.dataInici || "9999")));
    const formByRow = new Map();

    sorted.forEach((row) => {
      const proposalId = String(row.id || "");
      if (!proposalId || formAssigned.has(proposalId) || !formulariPerProposta.has(proposalId)) return;
      formAssigned.add(proposalId);
      formByRow.set(row, formulariPerProposta.get(proposalId));
    });

    return filteredRows.map((row) => {
      const presencial = row.visitants || 0;
      const casa = row.desDeCasa || 0;
      const formulari = formByRow.get(row) || 0;
      const value = (fonts.presencial ? presencial : 0) + (fonts.casa ? casa : 0) + (fonts.formulari ? formulari : 0);
      return { ...row, visitantsPresencials: presencial, formulari, visitants: value };
    });
  }, [filteredRows, fonts, formulariPerProposta]);

  const metricLabel = (() => {
    const active = [fonts.presencial && "presencial", fonts.casa && "des de casa", fonts.formulari && "formularis"].filter(Boolean);
    if (active.length === 3) return "Participants";
    if (active.length === 1) return active[0] === "presencial" ? "Visitants presencials" : active[0] === "des de casa" ? "Des de casa" : "Formularis";
    return `Participants (${active.join(" + ")})`;
  })();

  const totals = useMemo(() => {
    const occupancyRows = inscriptionRows.filter((row) => row.hasAforamentData && row.hasVisitantsData);
    const absentismeRows = inscriptionRows.filter((row) => row.hasInscritsData && row.hasVisitantsData);
    const inscrits = sumParticipation(inscriptionRows, "inscrits");
    const inscritsAmbVisitants = sumParticipation(absentismeRows, "inscrits");
    const visitantsAmbInscrits = sumParticipation(absentismeRows, "visitants");
    const absents = Math.max(inscritsAmbVisitants - visitantsAmbInscrits, 0);
    const aforamentAmbDades = sumParticipation(occupancyRows, "aforament");
    const visitantsAmbAforament = sumParticipation(occupancyRows, "visitants");
    const visitantsTotals = sumParticipation(metricRows, "visitants");
    const presencialsTotals = sumParticipation(filteredRows, "visitants");
    const desDeCasaTotals = sumParticipation(filteredRows, "desDeCasa");
    const formulariTotals = sumParticipation(metricRows, "formulari");
    const activitatsAmbDades = filteredRows.filter((row) => row.inscrits || row.visitants || row.aforament).length;
    const activitatsAmbInscripcio = inscriptionRows.length;
    const activitatsAmbOcupacio = occupancyRows.length;
    const activitatsAmbAbsentisme = absentismeRows.length;

    return {
      inscrits,
      inscritsAmbVisitants,
      visitantsAmbInscrits,
      absents,
      aforamentAmbDades,
      visitantsAmbAforament,
      visitantsTotals,
      presencialsTotals,
      desDeCasaTotals,
      formulariTotals,
      activitats: filteredRows.length,
      activitatsAmbDades,
      activitatsAmbInscripcio,
      activitatsAmbOcupacio,
      activitatsAmbAbsentisme,
      ocupacioRate: aforamentAmbDades > 0 ? (visitantsAmbAforament / aforamentAmbDades) * 100 : 0,
      absentismeRate: inscritsAmbVisitants > 0 ? (absents / inscritsAmbVisitants) * 100 : 0,
    };
  }, [filteredRows, inscriptionRows, metricRows]);

  const byModalitat = useMemo(() => aggregateParticipationBy(metricRows, (row) => row.modalitatKey || row.modalitat, 8), [metricRows]);
  const byDistrict = useMemo(() => aggregateParticipationBy(metricRows, (row) => row.districte, 10), [metricRows]);
  const byCategory = useMemo(() => aggregateParticipationBy(metricRows, (row) => row.categoria, 10), [metricRows]);

  const byMonth = useMemo(() => {
    return aggregateParticipationBy(metricRows, (row) => getMonthKey(row.dataInici), 24)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [metricRows]);

  const topVisitants = useMemo(() => {
    return [...metricRows]
      .filter((row) => row.visitants > 0)
      .sort((a, b) => (b.visitants || 0) - (a.visitants || 0))
      .slice(0, 12);
  }, [metricRows]);

  const topOcupacio = useMemo(() => {
    return [...inscriptionRows]
      .filter((row) => row.hasAforamentData && row.hasVisitantsData && row.aforament > 0)
      .map((row) => ({
        ...row,
        ocupacioRate: (row.visitants / row.aforament) * 100,
      }))
      .sort((a, b) => b.ocupacioRate - a.ocupacioRate);
  }, [inscriptionRows]);

  const topOcupacioValida = useMemo(() => topOcupacio.filter((row) => row.ocupacioRate <= 100).slice(0, 8), [topOcupacio]);
  const ocupacioARevisar = useMemo(() => topOcupacio.filter((row) => row.ocupacioRate > 100), [topOcupacio]);

  return (
    <div className="participacioView">
      <Top
        title="Participació"
        subtitle="Lectura d'inscrits, visitants i ocupació de les activitats de la Capitalitat."
      >
        <div className="todayPill">{formatParticipationNumber(rows.length)} files carregades</div>
      </Top>

      <ParticipacioOficialPanel oficial={oficial} />

      <div className="participacioFilters">
        <div className="participacioFiltersTop">
          <label className="participacioSearchField">
            <span>Cerca</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Activitat, espai, ID..." />
          </label>

          <label>
            <span>Data inici</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>

          <label>
            <span>Data final</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>

        <div className="participacioTipus" role="group" aria-label="Fonts de participació a sumar">
          <span>Sumar</span>
          {[
            ["presencial", "Visitants presencials"],
            ["casa", "Des de casa"],
            ["formulari", "Formularis"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={fonts[id] ? "active" : ""}
              aria-pressed={fonts[id]}
              onClick={() => toggleFont(id)}
            >
              <i aria-hidden="true">{fonts[id] ? "✓" : "+"}</i>
              {label}
            </button>
          ))}
        </div>

        <div className="participacioFiltersBottom">
          <label>
            <span>Modalitat</span>
            <select value={modalitatFilter} onChange={(e) => setModalitatFilter(e.target.value)}>
              <option value="all">Totes</option>
              {filterOptions.modalitats.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>

          <label>
            <span>Categoria</span>
            <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="all">Totes</option>
              {filterOptions.categories.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>

          <label>
            <span>Districte</span>
            <select value={districtFilter} onChange={(e) => setDistrictFilter(e.target.value)}>
              <option value="all">Tots</option>
              {filterOptions.districts.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>

          <label>
            <span>Encarregada</span>
            <select value={managerFilter} onChange={(e) => setManagerFilter(e.target.value)}>
              <option value="all">Totes</option>
              {filterOptions.managers.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </label>

          <label>
            <span>Estat</span>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">Tots</option>
              {filterOptions.statuses.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="participacioNote">
        <strong>Ocupació:</strong> només amb activitats marcades a <b>PRÒPIES</b> o <b>EINA NOVA</b> i amb <b>AFORAMENT</b> + <b>NOMBRE DE VISITANTS</b>. <strong>Absentisme:</strong> només amb activitats marcades a <b>PRÒPIES</b> o <b>EINA NOVA</b> i amb <b>NOMBRE D'INSCRITS</b> + <b>NOMBRE DE VISITANTS</b>.
      </div>

      <div className="participacioKpis">
        <StatCard label="Inscrits totals" value={formatParticipationNumber(totals.inscrits)} hint="Només PRÒPIES / EINA NOVA" />
        <StatCard label={metricLabel} value={formatParticipationNumber(totals.visitantsTotals)} hint={`${formatParticipationNumber(totals.presencialsTotals)} presencials · ${formatParticipationNumber(totals.desDeCasaTotals)} des de casa · ${formatParticipationNumber(totals.formulariTotals)} formularis`} />
        <StatCard label="Ocupació" value={formatParticipationPercent(totals.ocupacioRate)} hint="Visitants / aforament, només activitats amb dades completes" />
        <StatCard label="Absentisme" value={formatParticipationPercent(totals.absentismeRate)} hint="Absents / inscrits, només activitats amb inscrits i visitants" />
        <StatCard label="Activitats amb inscripció" value={formatParticipationNumber(totals.activitatsAmbInscripcio)} hint="Check a PRÒPIES o EINA NOVA" />
        <StatCard label="Activitats amb ocupació" value={formatParticipationNumber(totals.activitatsAmbOcupacio)} hint={`${formatParticipationNumber(totals.activitats)} activitats filtrades`} />
      </div>

      <div className="participacioCharts">
        <ChartCard title="Inscrits vs visitants per modalitat" icon="◩" totalLabel={`${formatParticipationNumber(totals.visitantsTotals)} ${metricLabel.toLowerCase()}`}>
          <div className="participacioChartBody">
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={byModalitat} margin={{ top: 18, right: 20, bottom: 18, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={formatAxisNumber} width={56} />
                <Tooltip formatter={formatTooltipNumber} />
                <Legend {...CHART_LEGEND_PROPS} />
                <Bar dataKey="inscrits" name="Inscrits" fill="#5AA9E6" radius={[8, 8, 0, 0]} />
                <Bar dataKey="visitants" name={metricLabel} fill="#FFE45E" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Visitants per districte" icon="▰" totalLabel="Top districtes">
          <div className="participacioChartBody">
            <ResponsiveContainer width="100%" height={340}>
              <BarChart data={byDistrict} layout="vertical" margin={{ top: 12, right: 28, bottom: 10, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={formatAxisNumber} />
                <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={150} interval={0} tick={{ fontSize: 12 }} tickFormatter={formatCategoryTick} />
                <Tooltip formatter={formatTooltipNumber} />
                <Bar dataKey="visitants" name={metricLabel} fill="#FF6392" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Evolució mensual" icon="⌁" totalLabel="Inscrits / visitants">
          <div className="participacioChartBody">
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={byMonth} margin={{ top: 18, right: 20, bottom: 18, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} tickFormatter={formatAxisNumber} width={56} />
                <Tooltip formatter={formatTooltipNumber} />
                <Legend {...CHART_LEGEND_PROPS} />
                <Bar dataKey="inscrits" name="Inscrits" fill="#7FC8F8" radius={[8, 8, 0, 0]} />
                <Bar dataKey="visitants" name={metricLabel} fill="#B9FBC0" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Visitants per categoria" icon="◍" totalLabel="Top categories">
          <div className="participacioChartBody">
            <ResponsiveContainer width="100%" height={340}>
              <BarChart data={byCategory} layout="vertical" margin={{ top: 12, right: 28, bottom: 10, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={formatAxisNumber} />
                <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} width={150} interval={0} tick={{ fontSize: 12 }} tickFormatter={formatCategoryTick} />
                <Tooltip formatter={formatTooltipNumber} />
                <Bar dataKey="visitants" name={metricLabel} fill="#CDB4DB" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="participacioColumns">
        <div className="panel participacioPanel">
          <div className="sectionTitle">
            <h3>Activitats amb més {metricLabel.toLowerCase()}</h3>
            <span>Top 12</span>
          </div>
          <div className="participacioRanking">
            {topVisitants.map((row, index) => (
              <div className="participacioRankingRow" key={`${row.idIntern}-${index}`}>
                <b>{index + 1}</b>
                <div>
                  <strong>{row.titol || "Sense títol"}</strong>
                  <span>{row.idIntern || row.idWeb || row.id} · {row.districte || "Sense districte"}</span>
                </div>
                <em>{formatParticipationNumber(row.visitants)}</em>
              </div>
            ))}
          </div>
        </div>

        <div className="panel participacioPanel">
          <div className="sectionTitle">
            <h3>Millor ocupació</h3>
            <span>Fins al 100% d'aforament</span>
          </div>
          <div className="participacioRanking">
            {topOcupacioValida.length === 0 && <div className="liveEmpty">No hi ha activitats amb aforament i visitants per a aquests filtres.</div>}
            {topOcupacioValida.map((row, index) => (
              <div className="participacioRankingRow" key={`${row.idIntern}-ocupacio-${index}`}>
                <b>{index + 1}</b>
                <div>
                  <strong>{row.titol || "Sense títol"}</strong>
                  <span>{formatParticipationNumber(row.visitants)} visitants / {formatParticipationNumber(row.aforament)} aforament</span>
                </div>
                <em>{formatParticipationPercent(row.ocupacioRate)}</em>
              </div>
            ))}
          </div>
          {ocupacioARevisar.length > 0 && (
            <div className="ocupacioReview">
              <div className="ocupacioReviewHead">
                <strong>⚠ {ocupacioARevisar.length} {ocupacioARevisar.length === 1 ? "activitat" : "activitats"} per sobre del 100%</strong>
                <span>Més visitants que aforament: probablement l'aforament no és correcte. Cal revisar-ho al full.</span>
              </div>
              <ul>
                {ocupacioARevisar.slice(0, 6).map((row, index) => (
                  <li key={`${row.idIntern}-revisar-${index}`}>
                    <span>{row.idIntern || row.idWeb || row.id}</span>
                    <b>{row.titol || "Sense títol"}</b>
                    <em>{formatParticipationNumber(row.visitants)} / {formatParticipationNumber(row.aforament)} · {formatParticipationPercent(row.ocupacioRate)}</em>
                  </li>
                ))}
              </ul>
              {ocupacioARevisar.length > 6 && <small>I {ocupacioARevisar.length - 6} més a la taula de detall.</small>}
            </div>
          )}
        </div>
      </div>

      <div className="panel participacioTablePanel">
        <div className="sectionTitle">
          <h3>Detall d'activitats</h3>
          <span>{formatParticipationNumber(filteredRows.length)} files</span>
        </div>

        <div className="participacioTableWrap">
          <table className="participacioTable">
            <thead>
              <tr>
                <th>ID intern</th>
                <th>Activitat</th>
                <th>Data</th>
                <th>Modalitat</th>
                <th>Districte</th>
                <th>Tipus inscripció</th>
                <th>Inscrits</th>
                <th>Visitants</th>
                <th>Aforament</th>
                <th>Ocup.</th>
                <th>Finalitzat</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.slice(0, 350).map((row, index) => {
                const ocupacioRate = row.teInscripcions && row.hasAforamentData && row.hasVisitantsData && row.aforament > 0 ? (row.visitants / row.aforament) * 100 : null;
                const tipusInscripcio = [
                  row.propiesChecked ? "PRÒPIES" : "",
                  row.einaNovaChecked ? "EINA NOVA" : "",
                ].filter(Boolean).join(" + ") || "Sense inscripció";

                return (
                  <tr key={`${row.idIntern}-${index}`}>
                    <td><b>{row.idIntern || row.idWeb || row.id || "—"}</b></td>
                    <td>
                      <strong>{row.titol || "Sense títol"}</strong>
                      <span>{row.espai || "Sense espai"}</span>
                    </td>
                    <td>{formatCompactDate(row.dataInici)}</td>
                    <td>{row.modalitatKey || row.modalitat || "—"}</td>
                    <td>{row.districte || "—"}</td>
                    <td>{tipusInscripcio}</td>
                    <td>{formatParticipationNumber(row.inscrits)}</td>
                    <td>{formatParticipationNumber(row.visitants)}</td>
                    <td>{row.hasAforamentData ? formatParticipationNumber(row.aforament) : "—"}</td>
                    <td>{ocupacioRate === null ? "—" : formatParticipationPercent(ocupacioRate)}</td>
                    <td>{row.finalitzat || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredRows.length > 350 && (
          <p className="participacioTableNote">Es mostren les primeres 350 files filtrades per mantenir la vista àgil.</p>
        )}
      </div>
    </div>
  );
}


function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [userName, setUserName] = useState("");
  const [role, setRole] = useState("direccio");
  const [rows, setRows] = useState([]);
  const [dataScope, setDataScope] = useState("published");
  const [inscripcions, setInscripcions] = useState([]);
  const [inscripcionsTotes, setInscripcionsTotes] = useState([]);
  const [inscripcionsMeta, setInscripcionsMeta] = useState(null);
  const [participacio, setParticipacio] = useState([]);
  const [participacioOficial, setParticipacioOficial] = useState({ status: "loading", data: null, error: "" });
  const [apiSpaces, setApiSpaces] = useState([]);
  const [selectedActivityId, setSelectedActivityId] = useState("");
  const [view, setView] = useState("dashboard");
  const [presenting, setPresenting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("Carregant API...");
  const [error, setError] = useState("");

  const scopedRows = useMemo(() => getScopedRows(rows, dataScope), [rows, dataScope]);

  useEffect(() => {
    Promise.all([
      loadPassisFromIndex(),
      loadInscripcionsAnon().catch((anonError) => {
        console.warn("No s'ha pogut carregar el fitxer d'inscripcions anonimitzat; es fa servir el full antic", anonError);
        return loadInscripcionsFromCsv().catch(() => []);
      }),
      loadParticipacioFromCsv().catch((error) => {
        console.error("No s'ha pogut carregar Participació", error);
        return { __participacioError: error.message || String(error), rows: [] };
      }),
    ])
      .then(([jsonRows, inscripcionsRowsRaw, participacioRowsRaw]) => {
        const passisAll = jsonRows
          .filter((row) => row.id || row.id_intern || row.titol_activitat || row.titol_activitat_cat)
          .map((row) =>
            normalizeRow({
              _row: row._row,
              id: row.id,
              idIntern: row.id_intern,
              idWeb: row.id_web,
              encarregada: row.encarregada,
              titol: row.titol_activitat_cat || row.titol_activitat,
              titolWeb: row.titol_activitat_cat || row.titol_activitat,
              categoria: row.categoria,
              agrupador: row.agrupador,
              modalitat: row.modalitat,
              dataInici: row.data_inici,
              horaInici: row.hora_inici,
              dataFinal: row.data_final,
              horaFinal: row.hora_final,
              espai: row.espai_on_es_desenvolupara_l_activitat,
              districte: row.districte,
              imatge: row.imatge_principal_mida_900x600_72_dpi_pes_maxim_400kb,
              importar: row.importar,
              autores: row.autores,
              contacteAutores: row.contacte_autores,
              presencialitat: row.presencialitat,
              franjaHoraria: row.franja_horaria,
              dataEscritaCat: row.data_escrita_cat_en_cas_de_tenir_varis_passis,
              municipi: row.municipi_fora_bcn,
              entrada: row.entrada,
              infoInscripcio: row.informacio_de_la_inscripcio,
              enllacInscripcions: row.enllac_inscripcions,
              aforament: row.aforment || row.aforament,
              entradetaCat: row.entradeta_cat,
              voluntaris: row.necesito_voluntaris,
              idiomaCatala: row.idioma_catala,
              idiomaCastella: row.idioma_castella,
              idiomaAngles: row.idioma_angles,
              idiomaFrances: row.idioma_frances,
              accessRadioGuia: row.accesibilitat_radioguia,
              accessSubtitulacio: row.accesibilitat_subtitulacio,
              accessLlenguaSignes: row.accesibilitat_llengua_de_signes,
              accessBraille: row.accesibilitat_braille,
              accessLecturaFacil: row.accesibilitat_lectura_facil,
              accessMobilitatReduida: row.accesibilitat_accessible_per_persones_amb_mobilitat_reduida,
              accessDetalls: row.accessibilitat_detalls,
              cancelada: row.activitat_cancelada || row.activitat_cancellada || row.cancelada,
            })
          );

        const cancelledRows = passisAll.filter((row) => row.cancelada);
        const cancelledIds = new Set(
          cancelledRows.flatMap((row) => [row.idIntern, row.idWeb]).filter(Boolean)
        );
        const passis = passisAll.filter((row) => !row.cancelada);
        const isCancelledRef = (row) =>
          (row.idIntern && cancelledIds.has(row.idIntern)) || (row.idWeb && cancelledIds.has(row.idWeb));

        const inscripcionsAnon = inscripcionsRowsRaw && !Array.isArray(inscripcionsRowsRaw) ? inscripcionsRowsRaw : null;
        const inscripcionsTotesNormalitzades = inscripcionsAnon
          ? inscripcionsAnon.rows.filter((row) => !isCancelledRef(row))
          : (inscripcionsRowsRaw || [])
              .filter((row) => row.id || row.id_intern || row.id_web || row.nom || row.cognom)
              .map(normalizeInscripcio)
              .filter((row) => !isCancelledRef(row));
        // A la resta de la web només compten les inscripcions confirmades (confirmada o promocionada).
        const inscripcionsNormalitzades = inscripcionsAnon
          ? inscripcionsTotesNormalitzades.filter(isInscripcioConfirmada)
          : inscripcionsTotesNormalitzades;

        const participacioError = participacioRowsRaw?.__participacioError || "";
        const participacioRowsSafe = Array.isArray(participacioRowsRaw) ? participacioRowsRaw : [];
        const participacioNormalitzada = participacioRowsSafe
          .filter((row) => row.id || row.id_intern || row.id_web || row.titol_activitat_cat)
          .map(normalizeParticipacioRow)
          .filter((row) => !isCancelledRef(row));

        setRows(passis);
        setInscripcions(inscripcionsNormalitzades);
        setInscripcionsTotes(inscripcionsTotesNormalitzades);
        setInscripcionsMeta(inscripcionsAnon ? inscripcionsAnon.meta : null);
        setParticipacio(participacioNormalitzada);
        setApiSpaces([]);

        if (passis[0]) {
          setSelectedActivityId(passis[0]._row || passis[0].idIntern);
        }

        const cancelledLabel = cancelledRows.length ? ` · ${cancelledRows.length} cancel·lades excloses` : "";
        setStatus(`Dades carregades · ${passis.length} activitats${cancelledLabel} · ${inscripcionsNormalitzades.length} inscripcions · ${participacioNormalitzada.length} participació · carregant espais…`);
        if (participacioError) {
          setError(`Participació no carregada: ${participacioError}`);
        }
        setLoading(false);

        loadParticipacioOficial()
          .then((data) => setParticipacioOficial({ status: "ready", data, error: "" }))
          .catch((officialError) => {
            console.error("No s'han pogut carregar les xifres oficials de participació", officialError);
            setParticipacioOficial({ status: "error", data: null, error: officialError.message || String(officialError) });
          });

        loadEspaisFromCsv()
          .then((espaisRowsRaw) => {
            const espaisNormalitzats = espaisRowsRaw
              .filter((row) => row.title_ca || row.adreca || row.latitud || row.longitud)
              .map(normalizeSpace);

            setApiSpaces(espaisNormalitzats);
            setStatus(`Dades carregades · ${passis.length} activitats${cancelledLabel} · ${inscripcionsNormalitzades.length} inscripcions · ${participacioNormalitzada.length} participació · ${espaisNormalitzats.length} espais`);
          })
          .catch(() => {
            setStatus(`Dades carregades · ${passis.length} activitats${cancelledLabel} · ${inscripcionsNormalitzades.length} inscripcions · ${participacioNormalitzada.length} participació · espais pendents`);
          });
      })
      .catch((err) => {
        setError(err.message || "Error carregant dades");
        setStatus("Error dades");
        setLoading(false);
      });
  }, []);

  if (!authenticated) {
    return (
      <>
        <LoginScreen
          userName={userName}
          setUserName={setUserName}
          role={role}
          setRole={setRole}
          onEnter={() => {
            setView(getDefaultViewForRole(role));
            setAuthenticated(true);
          }}
        />
        <style>{css}</style>
      </>
    );
  }

  if (loading) return <div className="screen">Carregant dades reals...</div>;

  return (
    <>
      <Shell
        view={view}
        setView={setView}
        rows={scopedRows}
        status={status}
        userName={userName}
        role={role}
        onLogout={() => setAuthenticated(false)}
        toolbar={
          <>
            {(role === "direccio" || role === "admin") && (
              <DataScopeControl dataScope={dataScope} setDataScope={setDataScope} rows={rows} />
            )}
            {(role === "direccio" || role === "admin") && (
              <button type="button" className="presOpenButton" onClick={() => setPresenting(true)} title="Obrir el mode presentació">
                <span aria-hidden="true">▶</span> Presentació
              </button>
            )}
          </>
        }
      >
        {error && <div className="notice">⚠ {error}</div>}
        {!canSeeView(role, view) && (
          <div className="notice">Aquest perfil no té accés a aquesta vista. Selecciona una pestanya disponible al menú lateral.</div>
        )}
        {role === "data_informe_boss" && view.startsWith("boss_") && (
          <BossDataView
            section={view}
            rows={rows}
            inscripcions={inscripcions}
            participacio={participacio}
            apiSpaces={apiSpaces}
          />
        )}
        {view === "dashboard" && <DashboardView rows={scopedRows} inscripcions={inscripcions} />}
        {view === "clipping" && <ClippingView />}
        {view === "temps" && <TempsCapitalitatView rows={scopedRows} inscripcions={inscripcions} apiSpaces={apiSpaces} />}
        {view === "pressupost" && canSeeView(role, "direccio") && <BudgetView activityRows={rows} />}
        {view === "pressupost" && !canSeeView(role, "direccio") && (
          <Top title="Pressupost · Direcció" subtitle="No tens permisos per veure aquesta pestanya." />
        )}
        {view === "direccio" && canSeeView(role, "direccio") && (
          <DireccioView
            rows={scopedRows}
            allRows={rows}
            dataScope={dataScope}
            inscripcions={inscripcions}
            setView={setView}
            setSelectedActivityId={setSelectedActivityId}
          />
        )}
        {view === "activitats" && (
          <ActivitiesView
            rows={scopedRows}
            setView={setView}
            selectedActivityId={selectedActivityId}
            setSelectedActivityId={setSelectedActivityId}
          />
        )}
        {view === "propostes" && <ProposalsView rows={scopedRows} />}
        {view === "calendari" && (
          <CalendarView
            rows={scopedRows}
            inscripcions={inscripcions}
            setView={setView}
            setSelectedActivityId={setSelectedActivityId}
          />
        )}
        {view === "espais" && (
          <SpacesView
            rows={scopedRows}
            apiSpaces={apiSpaces}
            setView={setView}
            setSelectedActivityId={setSelectedActivityId}
          />
        )}
        {view === "inscripcions" && (
          inscripcionsMeta
            ? <InscripcionsMapView rows={inscripcionsTotes} meta={inscripcionsMeta} />
            : <InscripcionsView inscripcions={inscripcions} />
        )}
        {view === "participacio" && <ParticipacioView rows={participacio} oficial={participacioOficial} />}
        {view === "informe" && canSeeView(role, "informe") && (
          <InformeFinalView rows={rows} inscripcions={inscripcionsTotes} inscripcionsMeta={inscripcionsMeta} participacioOficial={participacioOficial} />
        )}
      </Shell>
      {presenting && (
        <PresentacioCapitalitat
          rows={scopedRows}
          inscripcions={inscripcionsTotes}
          inscripcionsMeta={inscripcionsMeta}
          participacioOficial={participacioOficial}
          apiSpaces={apiSpaces}
          startView={view}
          onClose={() => setPresenting(false)}
        />
      )}
      <style>{css}</style>
    </>
  );
}

const css = `
@import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800;900&display=swap');

* { box-sizing: border-box; }
body { margin: 0; font-family: Montserrat, Arial, sans-serif; background: #f7f7f5; color: #111; }
button, input { font: inherit; }
button { cursor: pointer; }
.app { display: grid; grid-template-columns: 280px 1fr; min-height: 100vh; }
.sidebar { background: #fff; border-right: 1px solid #ddd; padding: 30px; position: sticky; top: 0; height: 100vh; }
.brand { display: flex; align-items: flex-start; gap: 10px; font-size: 15px; line-height: 1.05; font-weight: 900; letter-spacing: -0.035em; margin-bottom: 42px; }
.brandLogo { width: 42px; height: auto; flex-shrink: 0; margin-top: 1px; }
.brandText { display: grid; gap: 1px; }
nav button { width: 100%; border: 0; background: transparent; text-align: left; padding: 14px 16px; border-radius: 16px; margin-bottom: 8px; font-weight: 650; }
nav button.active, nav button:hover { background: #efefed; }
.sideMeta { position: absolute; left: 30px; right: 30px; bottom: 30px; background: #f3f3f1; border-radius: 20px; padding: 18px; }
.sideMeta p, .sideMeta span { color: #666; margin: 0; }
.sideMeta strong { display: block; font-size: 34px; margin-top: 6px; }
.content { padding: 36px; max-width: 1500px; width: 100%; }
.top { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 26px; }
.eyebrow { text-transform: uppercase; letter-spacing: .08em; font-size: 12px; margin: 0 0 8px; color: #777; }
h1 { margin: 0; font-size: 42px; line-height: 1; letter-spacing: -0.04em; }
h2 { margin: 0 0 10px; letter-spacing: -0.02em; }
h3 { margin: 0; }
p { color: #666; }
.stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 14px; margin-bottom: 24px; }
.stats.four { grid-template-columns: repeat(4, 1fr); margin: 20px 0; }
.stat, .panel, .chart, .calendarBlock { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 22px; box-shadow: 0 1px 0 rgba(0,0,0,.02); }
.statValue { font-size: 35px; font-weight: 800; letter-spacing: -0.04em; }
.statLabel { color: #666; margin-top: 4px; }
.statHint { color: #888; font-size: 12px; margin-top: 4px; }
.toolbar { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 14px; margin-bottom: 22px; }
.toolbar input { width: 100%; border: 1px solid #ddd; border-radius: 16px; padding: 14px 16px; margin-bottom: 12px; background: #fafafa; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chips button { border: 1px solid #ddd; background: white; border-radius: 999px; padding: 8px 12px; }
.chips button.selected { background: #111; color: white; border-color: #111; }
.split { display: grid; grid-template-columns: 430px 1fr; gap: 22px; align-items: start; }
.list { display: flex; flex-direction: column; gap: 12px; max-height: calc(100vh - 210px); overflow: auto; padding-right: 4px; }
.activityCard { background: #fff; border: 1px solid #ddd; border-radius: 22px; padding: 18px; text-align: left; transition: .15s ease; }
.activityCard:hover, .activityCard.selected { border-color: #111; transform: translateY(-1px); }
.cardTop { display: flex; justify-content: space-between; gap: 12px; align-items: start; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.badge { display: inline-flex; align-items: center; border-radius: 999px; background: #eee; padding: 5px 9px; font-size: 12px; font-weight: 650; }
.badge.success { background: #e5f4e8; }
.activityCard h3 { font-size: 16px; margin: 0 0 6px; }
.activityCard p { margin: 0; }
.warn { color: #aa6b00; font-weight: 800; }
.ok { color: #147d32; font-weight: 800; }
.metaGrid { display: grid; gap: 6px; margin-top: 14px; color: #666; font-size: 13px; }
.panel { position: sticky; top: 28px; }
.hero { height: 190px; border-radius: 20px; background: #efefed; display: flex; align-items: center; justify-content: center; color: #777; margin-bottom: 18px; }
.detail h2 { font-size: 28px; }
.infoGrid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin: 22px 0; }
.info { background: #f4f4f2; border-radius: 18px; padding: 14px; }
.info span { display: block; color: #777; font-size: 12px; margin-bottom: 4px; }
.info strong { font-size: 14px; }
.notice { background: #fff7e6; border: 1px solid #f0d7a5; border-radius: 18px; padding: 14px; margin-bottom: 10px; }
.notice.success { background: #eaf7ee; border-color: #bfe2c9; }
.errorList { margin-top: 10px; }
.webGroups { display: flex; flex-direction: column; gap: 14px; margin-top: 14px; }
.webGroup { border: 1px solid #ddd; border-radius: 20px; padding: 16px; background: #fafafa; }
.miniRows { display: flex; flex-direction: column; gap: 7px; margin-top: 12px; }
.miniRows span { background: #fff; border: 1px solid #eee; border-radius: 12px; padding: 9px 10px; color: #555; font-size: 13px; }
.calendarList { display: flex; flex-direction: column; gap: 16px; }
.calendarHeader { display: flex; justify-content: space-between; gap: 12px; align-items: start; border-bottom: 1px solid #eee; padding-bottom: 14px; margin-bottom: 10px; }
.calendarItem { display: grid; grid-template-columns: 80px 1fr; gap: 16px; border-bottom: 1px solid #eee; padding: 14px 0; }
.calendarItem:last-child { border-bottom: 0; }
.calendarItem p { margin: 4px 0 0; }
.monthGrid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; }
.monthCell { min-height: 120px; background: #f5f5f3; border-radius: 16px; padding: 10px; }
.monthCell strong, .monthCell span, .monthCell small { display: block; }
.monthCell span { color: #666; margin: 6px 0; }
.monthCell small { color: #666; margin-top: 4px; line-height: 1.2; }
.spaceGrid, .dashboardGrid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; }
.chart h2 { margin-bottom: 18px; }
.bar { display: grid; grid-template-columns: minmax(160px, 260px) 1fr 44px; gap: 12px; align-items: center; margin: 11px 0; font-size: 13px; }
.bar div { height: 11px; background: #efefed; border-radius: 999px; overflow: hidden; }
.bar i { display: block; height: 100%; background: #111; border-radius: 999px; }
.bar b { text-align: right; }
.screen { padding: 40px; font-size: 22px; }

.badge.warning { background: #fff0d6; color: #8a5700; }
.tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; background: #f3f3f1; padding: 6px; border-radius: 18px; margin: 20px 0; }
.tabs button { border: 0; background: transparent; border-radius: 13px; padding: 10px 8px; font-weight: 700; color: #666; }
.tabs button.active { background: #111; color: #fff; }
.tabBody { margin-top: 12px; }
.sectionTitle { font-weight: 800; margin: 22px 0 12px; letter-spacing: -0.02em; }
.heroImage { display: flex; flex-direction: column; gap: 10px; align-items: center; }
.heroImage a, .externalLink { color: #111; font-weight: 800; text-decoration: underline; text-underline-offset: 4px; }
.externalLink { display: inline-block; margin-top: 12px; }
.checkList { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-top: 10px; }
.checkList span { border-radius: 14px; padding: 11px 12px; font-weight: 700; }
.checkList .good { background: #eaf7ee; color: #146c2e; }
.checkList .bad { background: #fff0d6; color: #8a5700; }


.loginScreen { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 30px; background: #f7f7f5; }
.loginCard { width: min(560px, 100%); background: #fff; border: 1px solid #ddd; border-radius: 32px; padding: 34px; box-shadow: 0 10px 35px rgba(0,0,0,.05); }
.loginBrand { margin-bottom: 28px; }
.loginCard label { display: block; font-weight: 800; margin: 18px 0 8px; }
.loginCard input { width: 100%; border: 1px solid #ddd; border-radius: 16px; padding: 14px 16px; background: #fafafa; }
.roleGrid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.roleGrid button { border: 1px solid #ddd; background: #fff; border-radius: 16px; padding: 14px; font-weight: 800; }
.roleGrid button.active { background: #111; color: #fff; border-color: #111; }
.enterButton { width: 100%; border: 0; background: #111; color: #fff; border-radius: 18px; padding: 16px; margin-top: 24px; font-weight: 900; }
.enterButton:disabled { opacity: .35; cursor: not-allowed; }
.loginNote { background: #f3f3f1; border-radius: 18px; padding: 14px; margin-top: 18px; color: #666; font-size: 14px; }
.userBox { border-top: 1px solid #ddd; margin-top: 14px; padding-top: 14px; display: grid; gap: 4px; }
.userBox b { font-size: 15px; }
.userBox small { color: #777; }
.userBox button { margin-top: 8px; border: 1px solid #ddd; background: #fff; border-radius: 12px; padding: 9px 10px; font-weight: 800; }
.quickActions { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 4px; }
.quickActions button { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 8px 11px; font-size: 12px; font-weight: 800; }
.quickActions button:hover { background: #111; color: #fff; border-color: #111; }


.clickable { width: 100%; border: 0; background: transparent; text-align: left; cursor: pointer; }
.clickable:hover { background: #f5f5f3; }
.monthMini { display: block; width: 100%; border: 0; background: #fff; border-radius: 10px; padding: 6px 7px; margin-top: 5px; text-align: left; font-size: 11px; line-height: 1.25; white-space: normal; }
.monthMini:hover { background: #111; color: #fff; }
.mapPlaceholder { height: 230px; border-radius: 22px; border: 1px dashed #cfcfca; background: linear-gradient(135deg, #f2f2ef, #fff); display: flex; align-items: center; justify-content: center; text-align: center; color: #777; padding: 20px; margin-top: 16px; }
.clickableRows button { border: 1px solid #eee; background: #fff; border-radius: 12px; padding: 10px 11px; text-align: left; color: #444; font-weight: 650; }
.clickableRows button:hover { background: #111; color: #fff; border-color: #111; }


.kpiCard.clean { justify-content: center; text-align: left; }
.kpiCard.clean .kpiValue { font-size: 34px; }
.inscriptionsChartsGrid { margin-top: 18px; }
.compactRankList { display: flex; flex-direction: column; gap: 13px; padding: 8px 2px 2px; }
.compactRankRow { display: grid; gap: 7px; }
.compactRankTop { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: center; font-size: 13px; }
.compactRankTop span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #333; font-weight: 700; }
.compactRankTop b { color: #111; }
.compactRankTrack { height: 9px; border-radius: 999px; background: #ededeb; overflow: hidden; }
.compactRankTrack i { display: block; height: 100%; border-radius: 999px; }
.districtOriginMap { display: grid; grid-template-columns: repeat(5, 1fr); grid-template-rows: repeat(4, 78px); gap: 8px; min-height: 330px; }
.originDistrictCell { background: #2f6fdd; color: #fff; border-radius: 18px; padding: 10px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
.originDistrictCell strong { font-size: 17px; }
.originDistrictCell span { font-size: 23px; font-weight: 900; line-height: 1; }
.originDistrictCell small { font-size: 10px; line-height: 1.05; opacity: .92; }
.originDistrictCell.od1 { grid-column: 3; grid-row: 3; }
.originDistrictCell.od2 { grid-column: 3; grid-row: 2; }
.originDistrictCell.od3 { grid-column: 2; grid-row: 3; }
.originDistrictCell.od4 { grid-column: 1; grid-row: 3; }
.originDistrictCell.od5 { grid-column: 1 / span 2; grid-row: 2; }
.originDistrictCell.od6 { grid-column: 3; grid-row: 1; }
.originDistrictCell.od7 { grid-column: 2 / span 2; grid-row: 1; }
.originDistrictCell.od8 { grid-column: 4; grid-row: 1; }
.originDistrictCell.od9 { grid-column: 4; grid-row: 2; }
.originDistrictCell.od10 { grid-column: 4 / span 2; grid-row: 3; }
.tempsDonutWrap .recharts-wrapper { overflow: visible; }
.tempsDonutWrap svg { overflow: visible; }


.sameDistrictSummary { display: grid; grid-template-columns: 150px 1fr; gap: 18px; align-items: center; margin-bottom: 10px; }
.sameDistrictSummary strong { display: block; font-size: 44px; line-height: 1; letter-spacing: -0.05em; }
.sameDistrictSummary span { display: block; margin-top: 5px; color: #555; font-weight: 800; font-size: 13px; line-height: 1.2; }
.sameDistrictSummary p { margin: 0; color: #666; font-size: 13px; line-height: 1.35; }
.chartCard .chartCard { border: 0; box-shadow: none; padding: 0; margin: 0; background: transparent; min-height: 0; }
.chartCard .chartCard .chartCardHeader { display: none; }
.chartCard .chartCard .detailLink { display: none; }
.chartCard .chartCard .donutCardBody { margin-top: 0; }


.sameDistrictControls { margin-bottom: 14px; }
.sameDistrictControls label { display: grid; gap: 6px; }
.sameDistrictControls span { color: #666; font-size: 12px; font-weight: 800; }
.sameDistrictControls select { width: 100%; border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 11px 12px; font-weight: 800; color: #111; }
.sameDistrictMiniStats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0 14px; }
.sameDistrictMiniStats div { background: #f7f7f5; border: 1px solid #e7e7e2; border-radius: 16px; padding: 10px; }
.sameDistrictMiniStats strong { display: block; font-size: 22px; line-height: 1; letter-spacing: -0.04em; }
.sameDistrictMiniStats span { display: block; color: #666; font-size: 11px; font-weight: 800; margin-top: 5px; line-height: 1.15; }


.spacesLayout { display: grid; grid-template-columns: 430px 1fr; gap: 22px; align-items: start; }
.spacesList { display: flex; flex-direction: column; gap: 12px; max-height: calc(100vh - 280px); overflow: auto; padding-right: 4px; }
.spaceCard { display: grid; grid-template-columns: 88px 1fr; gap: 14px; background: #fff; border: 1px solid #ddd; border-radius: 22px; padding: 14px; text-align: left; transition: .15s ease; }
.spaceCard:hover, .spaceCard.selected { border-color: #111; transform: translateY(-1px); }
.spaceThumb { width: 88px; height: 88px; border-radius: 16px; background: #f0f0ec; overflow: hidden; display: flex; align-items: center; justify-content: center; color: #777; font-size: 11px; text-align: center; }
.spaceThumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.spaceCard h3 { font-size: 16px; margin: 0 0 5px; }
.spaceCard p { margin: 0 0 6px; font-size: 13px; }
.spaceCard small { color: #666; font-weight: 800; }
.spaceDetailPanel { max-height: calc(100vh - 72px); overflow: auto; }
.spaceHero { height: 240px; }
.spaceDescription { white-space: pre-wrap; line-height: 1.45; }
.osmMap { width: 100%; height: 360px; border: 0; border-radius: 22px; margin-top: 16px; background: #f1f1ed; }
.spaceActivityHeader { margin-bottom: 14px; }
.spaceActivityHeader h3 { margin: 0 0 4px; }
.spaceActivityHeader p { margin: 0; }
.clickableRows button strong { display: block; margin-bottom: 4px; }
.clickableRows button span { display: block; color: inherit; font-weight: 500; line-height: 1.25; }
.spaceTimeline { display: flex; flex-direction: column; gap: 10px; }
.spaceTimeline button { display: grid; grid-template-columns: 112px 1fr; gap: 14px; text-align: left; border: 1px solid #eee; background: #fff; border-radius: 16px; padding: 12px; }
.spaceTimeline button:hover { border-color: #111; background: #f7f7f5; }
.spaceTimeline time { font-weight: 900; color: #111; }
.spaceTimeline strong, .spaceTimeline span { display: block; }
.spaceTimeline span { color: #666; margin-top: 4px; }
.spaceWebLinks { display: flex; flex-wrap: wrap; gap: 12px; margin: 12px 0 18px; }
.spaceGalleryPreview { width: 100%; border-radius: 22px; overflow: hidden; background: #f1f1ed; }
.spaceGalleryPreview img { width: 100%; max-height: 260px; object-fit: cover; display: block; }


.spacesSelectFilters { align-items: end; }
.spacesMapLayout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(420px, .65fr); gap: 22px; align-items: start; }
.spacesMapPanel { position: sticky; top: 28px; background: #fff; border: 1px solid #ddd; border-radius: 26px; padding: 14px; box-shadow: 0 1px 0 rgba(0,0,0,.02); }
.spacesMapCanvas { width: 100%; height: calc(100vh - 250px); min-height: 560px; border-radius: 20px; overflow: hidden; background: #f1f1ed; }
.mapHint { display: flex; gap: 6px; align-items: center; color: #666; font-size: 13px; padding: 12px 4px 2px; }
.mapHint strong { color: #111; }
.mapPopup { display: grid; gap: 4px; min-width: 160px; }
.mapPopup strong { font-size: 14px; }
.mapPopup span, .mapPopup small { color: #555; }
.marker-cluster-small, .marker-cluster-medium, .marker-cluster-large { background-color: rgba(47, 111, 221, .18); }
.marker-cluster-small div, .marker-cluster-medium div, .marker-cluster-large div { background-color: rgba(47, 111, 221, .88); color: #fff; font-weight: 900; }


.leaflet-tooltip { border: 0 !important; border-radius: 12px !important; box-shadow: 0 8px 22px rgba(0,0,0,.12) !important; font-weight: 800; line-height: 1.25; padding: 8px 10px !important; }
.leaflet-container { font-family: Montserrat, Arial, sans-serif; }


.spaceMapMarker { background: transparent; border: 0; }
.spaceMapMarker span { display: block; width: 22px; height: 22px; border-radius: 999px; background: #2f6fdd; border: 3px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,.22); }
.spaceMapMarker.selected span { width: 32px; height: 32px; background: #111; border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0,0,0,.32); }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.spacesMapShell { position: relative; }
.mapNoPoints { position: absolute; inset: 18px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.86); border-radius: 18px; color: #666; font-weight: 800; text-align: center; padding: 20px; pointer-events: none; }
.spaceMapMarker { background: transparent; border: 0; }
.spaceMapMarker span { display: block; width: 22px; height: 22px; border-radius: 999px; background: #2f6fdd; border: 3px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,.22); }
.spaceMapMarker.selected span { width: 32px; height: 32px; background: #111; border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0,0,0,.32); }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.dashboardFilterPanel { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 16px; margin: 0 0 22px; display: grid; gap: 14px; }
.dashboardDateInputs, .dashboardSelectFilters { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.dashboardDateInputs label, .dashboardSelectFilters label { display: grid; gap: 6px; }
.dashboardDateInputs span, .dashboardSelectFilters span { color: #666; font-size: 12px; font-weight: 800; }
.dashboardDateInputs input, .dashboardSelectFilters select { border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 11px 12px; font-weight: 800; color: #111; min-width: 160px; }
.resetDashboardFilters { border: 1px solid #111; background: #111; color: #fff; border-radius: 14px; padding: 12px 14px; font-weight: 900; }
.todayPill { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 10px 13px; color: #555; font-weight: 800; font-size: 13px; white-space: nowrap; }
.dashboardExtraGrid { margin-top: 18px; }
.districtGapList { display: flex; flex-direction: column; gap: 13px; padding-top: 8px; }
.districtGapHeader { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; font-size: 13px; }
.districtGapHeader strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.districtGapHeader span { color: #666; font-weight: 800; font-size: 12px; }
.districtGapBars { display: grid; gap: 5px; }
.districtGapBars i, .districtGapBars b { display: block; height: 8px; border-radius: 999px; }
.districtGapBars i { background: #2f6fdd; }
.districtGapBars b { background: #4aa79c; }


.spacesSelectFilters { align-items: end; }
.spacesMapLayout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(420px, .65fr); gap: 22px; align-items: start; }
.spacesMapPanel { position: sticky; top: 28px; background: #fff; border: 1px solid #ddd; border-radius: 26px; padding: 14px; box-shadow: 0 1px 0 rgba(0,0,0,.02); overflow: hidden; }
.tileMapShell { position: relative; width: 100%; }
.tileMapCanvas { position: relative; width: 100%; height: calc(100vh - 250px); min-height: 560px; border-radius: 20px; overflow: hidden; background: #e9ece8; }
.tileMapInner { position: absolute; left: 50%; top: 50%; width: 920px; height: 600px; transform: translate(-50%, -50%); }
.tileMapTile { position: absolute; width: 256px; height: 256px; user-select: none; pointer-events: none; filter: grayscale(.15) saturate(.72) brightness(1.04); }
.tileMapControls { position: absolute; z-index: 30; top: 12px; left: 12px; display: flex; align-items: center; gap: 6px; background: rgba(255,255,255,.92); border: 1px solid #ddd; border-radius: 999px; padding: 6px; box-shadow: 0 4px 16px rgba(0,0,0,.08); }
.tileMapControls button { width: 30px; height: 30px; border-radius: 999px; border: 1px solid #ddd; background: #fff; font-weight: 900; }
.tileMapControls span { color: #555; font-size: 12px; font-weight: 900; padding: 0 7px 0 2px; }
.tileMapPoint { position: absolute; z-index: 20; border: 3px solid #fff; border-radius: 999px; background: #2f6fdd; color: #fff; box-shadow: 0 8px 22px rgba(0,0,0,.24); display: grid; place-items: center; padding: 0; font-size: 10px; font-weight: 900; cursor: pointer; transition: transform .12s ease, background .12s ease; }
.tileMapPoint:hover { transform: scale(1.18); z-index: 40; background: #111; }
.tileMapPoint.selected { background: #111; transform: scale(1.22); z-index: 50; }
.tileMapPoint span { line-height: 1; }
.mapHint { display: flex; gap: 6px; align-items: center; color: #666; font-size: 13px; padding: 12px 4px 2px; }
.mapHint strong { color: #111; }
.mapNoPoints { position: absolute; inset: 18px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.88); border-radius: 18px; color: #666; font-weight: 800; text-align: center; padding: 20px; pointer-events: none; z-index: 500; }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.tileMapCanvas.dragging { cursor: grabbing; }
.tileMapCanvas:not(.dragging) { cursor: default; }
.tileMapCtrlHint { position: absolute; z-index: 30; top: 12px; right: 12px; background: rgba(255,255,255,.94); border: 1px solid #ddd; border-radius: 999px; padding: 10px 13px; color: #555; font-size: 12px; font-weight: 800; box-shadow: 0 4px 16px rgba(0,0,0,.08); pointer-events: none; }
.tileMapPoint.cluster { background: #111; border-color: #fff; }
.tileMapPoint.cluster span { font-size: 12px; }


.spacesMapPanel .spacesList,
.spacesMapPanel .spaceCard,
.spacesMapPanel > .spacesList,
.spacesMapPanel > .spaceCard {
  display: none !important;
}

.spacesMapPanel {
  overflow: hidden;
}

.spacesMapPanel .tileMapShell {
  display: block !important;
}


.tileMapControls {
  display: none !important;
}

.tileMapCtrlHint {
  left: 12px;
  right: auto;
}

.tileMapTile {
  filter: grayscale(.08) saturate(.55) brightness(1.05) contrast(.96);
}


.directionGrid { display: grid; grid-template-columns: 420px 1fr; gap: 18px; align-items: start; }
.directionSummary { position: sticky; top: 28px; }
.directionIssueChips { margin-top: 12px; }
.directionIssueList { display: flex; flex-direction: column; gap: 11px; max-height: calc(100vh - 330px); overflow: auto; padding-right: 4px; }
.directionIssueItem { border: 1px solid #e3e3df; background: #fff; border-radius: 18px; padding: 14px; text-align: left; display: grid; grid-template-columns: minmax(0, 1fr) 230px; gap: 14px; transition: .15s ease; }
.directionIssueItem:hover { border-color: #111; transform: translateY(-1px); }
.directionIssueMain h3 { margin: 0 0 5px; font-size: 16px; line-height: 1.2; }
.directionIssueMain p { margin: 0; font-size: 13px; }
.directionIssueTags { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; align-content: flex-start; }
.directionIssueTags span { background: #fff0d6; border: 1px solid #f0d7a5; color: #8a5700; border-radius: 999px; padding: 5px 8px; font-size: 11px; font-weight: 900; }
.directionToolbar { margin-bottom: 18px; }


.dataScopeControl { background: #111; color: #fff; border-radius: 22px; padding: 12px 14px; margin-bottom: 22px; display: flex; justify-content: space-between; gap: 14px; align-items: center; }
.dataScopeControl span { display: block; color: rgba(255,255,255,.62); font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .06em; }
.dataScopeControl strong { display: block; font-size: 18px; letter-spacing: -0.03em; }
.dataScopeButtons { display: flex; flex-wrap: wrap; gap: 8px; }
.dataScopeButtons button { border: 1px solid rgba(255,255,255,.25); background: rgba(255,255,255,.08); color: #fff; border-radius: 999px; padding: 8px 11px; font-size: 12px; font-weight: 900; }
.dataScopeButtons button.active { background: #fff; color: #111; border-color: #fff; }
.directionSecondaryStats { margin-top: -10px; }


.agendaView { display: grid; gap: 18px; }
.agendaHero { background: #111; color: #fff; border-radius: 28px; padding: 24px; display: flex; justify-content: space-between; gap: 22px; align-items: center; }
.agendaHero h2 { font-size: 31px; margin: 0 0 8px; }
.agendaHero p { color: rgba(255,255,255,.68); margin: 0; }
.agendaHeroStats { display: grid; grid-template-columns: repeat(3, 110px); gap: 10px; }
.agendaHeroStats div { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16); border-radius: 20px; padding: 14px; }
.agendaHeroStats strong { display: block; font-size: 31px; line-height: 1; letter-spacing: -0.04em; }
.agendaHeroStats span { display: block; color: rgba(255,255,255,.66); margin-top: 6px; font-size: 12px; font-weight: 900; }
.agendaAlerts { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; }
.agendaAlert { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 14px; }
.agendaAlert strong { display: block; font-size: 28px; line-height: 1; letter-spacing: -0.04em; }
.agendaAlert span { display: block; color: #666; margin-top: 6px; font-size: 12px; font-weight: 800; line-height: 1.15; }
.agendaAlert.critical { background: #fff0e9; border-color: #f1c8b8; }
.agendaAlert.review { background: #fff7e6; border-color: #f0d7a5; }
.agendaAlert.ok { background: #eaf7ee; border-color: #bfe2c9; }
.agendaGrid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; align-items: start; }
.agendaSection { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 18px; }
.agendaSectionHeader { display: flex; justify-content: space-between; gap: 12px; align-items: center; border-bottom: 1px solid #eee; padding-bottom: 12px; margin-bottom: 12px; }
.agendaSectionHeader div { display: flex; align-items: center; gap: 9px; }
.agendaSectionHeader h2 { margin: 0; font-size: 20px; }
.agendaItems { display: flex; flex-direction: column; gap: 10px; max-height: 560px; overflow: auto; padding-right: 4px; }
.agendaItem { display: grid; grid-template-columns: 62px 1fr; gap: 12px; width: 100%; border: 1px solid #eee; background: #fff; border-radius: 18px; padding: 12px; text-align: left; transition: .15s ease; }
.agendaItem:hover { border-color: #111; transform: translateY(-1px); }
.agendaItem time { font-weight: 950; font-size: 16px; letter-spacing: -0.03em; color: #111; padding-top: 3px; }
.agendaItem.critical { border-left: 5px solid #e35d3d; }
.agendaItem.review { border-left: 5px solid #e0a12a; }
.agendaItem.ok { border-left: 5px solid #38a35a; }
.agendaItemMain h3 { margin: 0 0 5px; font-size: 15px; line-height: 1.2; }
.agendaItemMain p { margin: 0; font-size: 12px; }
.agendaStatus { display: inline-flex; align-items: center; border-radius: 999px; padding: 5px 9px; font-size: 12px; font-weight: 900; }
.agendaStatus.critical { background: #fff0e9; color: #a63b20; }
.agendaStatus.review { background: #fff7e6; color: #8a5700; }
.agendaStatus.ok { background: #eaf7ee; color: #146c2e; }
.agendaMeta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; color: #666; font-size: 12px; font-weight: 800; }
.agendaIssueTags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.agendaIssueTags span { background: #fff0d6; border: 1px solid #f0d7a5; color: #8a5700; border-radius: 999px; padding: 5px 8px; font-size: 11px; font-weight: 900; }


.weeklyProgramView { display: grid; gap: 18px; }
.weeklyProgramControls { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 18px; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 16px; align-items: end; }
.weeklyProgramControls h2 { margin: 0 0 6px; font-size: 28px; }
.weeklyProgramControls p { margin: 0; }
.weeklyProgramActions { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; justify-content: flex-end; }
.weeklyProgramActions button, .weeklyExportButtons button { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 10px 12px; font-size: 12px; font-weight: 900; }
.weeklyProgramActions button:hover, .weeklyExportButtons button:hover { background: #111; color: #fff; border-color: #111; }
.weeklyProgramActions label { display: grid; gap: 5px; }
.weeklyProgramActions label span { color: #666; font-size: 11px; font-weight: 900; text-transform: uppercase; }
.weeklyProgramActions input { border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 10px 12px; font-weight: 800; }
.weeklyExportButtons { display: flex; gap: 7px; align-items: center; justify-content: flex-end; }
.weeklyProgramExportArea { background: #f7f7f5; border-radius: 28px; padding: 24px; border: 1px solid #ddd; }
.weeklyProgramHeader { background: #111; color: #fff; border-radius: 24px; padding: 22px; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 22px; align-items: center; margin-bottom: 16px; }
.weeklyProgramHeader .brand { color: #fff; margin: 0; }
.weeklyProgramHeader h1 { color: #fff; font-size: 38px; }
.weeklyProgramHeader p { color: rgba(255,255,255,.7); margin: 4px 0 0; }
.weeklyProgramKpis { display: grid; grid-template-columns: repeat(3, 96px); gap: 8px; }
.weeklyProgramKpis div { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16); border-radius: 18px; padding: 13px; }
.weeklyProgramKpis strong { display: block; font-size: 28px; line-height: 1; letter-spacing: -0.04em; }
.weeklyProgramKpis span { display: block; color: rgba(255,255,255,.68); font-size: 11px; font-weight: 900; margin-top: 5px; }
.weeklyProgramSummary { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 16px; }
.compactPills { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 14px; }
.compactPills > strong { display: block; margin-bottom: 9px; }
.compactPills div { display: flex; flex-wrap: wrap; gap: 6px; }
.compactPills span { background: #efefed; border-radius: 999px; padding: 6px 9px; font-size: 11px; font-weight: 900; color: #555; }
.weeklyDaysGrid { display: grid; grid-template-columns: repeat(7, minmax(190px, 1fr)); gap: 10px; align-items: stretch; }
.weeklyDayCard { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 12px; min-height: 360px; }
.weeklyDayHeader { border-bottom: 1px solid #eee; padding-bottom: 10px; margin-bottom: 10px; }
.weeklyDayHeader strong { display: block; font-size: 14px; line-height: 1.2; }
.weeklyDayHeader span { display: block; color: #666; font-size: 12px; font-weight: 800; margin-top: 3px; }
.weeklyDayItems { display: flex; flex-direction: column; gap: 8px; }
.weeklyProgramItem { border: 1px solid #eee; background: #fafafa; border-radius: 14px; padding: 9px; display: grid; grid-template-columns: 42px 1fr; gap: 8px; text-align: left; }
.weeklyProgramItem:hover { border-color: #111; background: #fff; }
.weeklyProgramItem time { font-weight: 950; font-size: 12px; letter-spacing: -0.03em; }
.weeklyProgramItem h3 { font-size: 12px; line-height: 1.15; margin: 0 0 4px; }
.weeklyProgramItem p { font-size: 11px; line-height: 1.2; margin: 0 0 4px; }
.weeklyProgramItem small { color: #777; font-size: 10px; line-height: 1.2; display: block; }
.weeklyEmpty { background: #f3f3f1; color: #777; border-radius: 14px; padding: 12px; font-size: 12px; font-weight: 800; text-align: center; }


.barcelonaLivePanel { background: #fff; border: 1px solid #ddd; border-radius: 28px; padding: 20px; margin-bottom: 22px; }
.barcelonaLiveHeader { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; margin-bottom: 16px; }
.barcelonaLiveHeader h2 { margin: 0 0 6px; font-size: 30px; letter-spacing: -0.04em; }
.barcelonaLiveHeader p { margin: 0; color: #666; }
.liveNowBadge { background: #111; color: #fff; border-radius: 20px; padding: 14px 18px; min-width: 120px; text-align: right; }
.liveNowBadge span { display: block; color: rgba(255,255,255,.65); font-size: 11px; font-weight: 900; text-transform: uppercase; }
.liveNowBadge strong { display: block; font-size: 26px; line-height: 1; letter-spacing: -0.04em; margin-top: 5px; }
.liveKpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
.liveKpis div { background: #f7f7f5; border: 1px solid #eee; border-radius: 20px; padding: 15px; }
.liveKpis strong { display: block; font-size: 32px; line-height: 1; letter-spacing: -0.05em; }
.liveKpis span { display: block; color: #666; font-size: 12px; font-weight: 900; margin-top: 6px; }
.liveContentGrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, .8fr) minmax(0, 1fr); gap: 14px; }
.liveBlock { border: 1px solid #eee; background: #fafafa; border-radius: 22px; padding: 15px; min-height: 230px; }
.liveBlock.featured { background: #111; color: #fff; }
.liveBlockHeader { display: flex; justify-content: space-between; gap: 10px; align-items: center; margin-bottom: 11px; }
.liveBlockHeader h3 { margin: 0; font-size: 18px; }
.liveList { display: flex; flex-direction: column; gap: 9px; }
.liveMiniCard { display: grid; grid-template-columns: 50px 1fr; gap: 10px; border: 1px solid #eee; background: #fff; border-radius: 16px; padding: 11px; }
.liveMiniCard time { font-weight: 950; font-size: 14px; letter-spacing: -0.03em; }
.liveMiniCard h4 { margin: 0 0 4px; font-size: 13px; line-height: 1.2; }
.liveMiniCard p { margin: 0 0 3px; color: #555; font-size: 12px; }
.liveMiniCard small { color: #777; font-size: 11px; font-weight: 800; }
.nextActivityCard { display: grid; gap: 9px; }
.nextActivityCard time { display: inline-flex; width: fit-content; background: #fff; color: #111; border-radius: 999px; padding: 8px 11px; font-size: 18px; font-weight: 950; letter-spacing: -0.04em; }
.nextActivityCard h3 { margin: 0; font-size: 24px; line-height: 1.1; color: #fff; }
.nextActivityCard p { margin: 0; color: rgba(255,255,255,.72); }
.nextActivityCard .agendaMeta { color: rgba(255,255,255,.75); }
.liveEmpty { background: #fff; border: 1px dashed #ddd; border-radius: 16px; padding: 18px; color: #666; font-weight: 800; }
.liveBlock.featured .liveEmpty { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.18); color: rgba(255,255,255,.7); }


:root {
  --cma-cool-sky: #5AA9E6;
  --cma-sky-blue: #7FC8F8;
  --cma-bright-snow: #F9F9F9;
  --cma-royal-gold: #FFE45E;
  --cma-rose-kiss: #FF6392;
  --cma-ink: #111111;
  --cma-soft-border: #dedede;
}

body {
  background:
    radial-gradient(circle at 12% 8%, rgba(127, 200, 248, .22), transparent 26%),
    radial-gradient(circle at 88% 3%, rgba(255, 99, 146, .16), transparent 24%),
    radial-gradient(circle at 70% 88%, rgba(255, 228, 94, .17), transparent 26%),
    var(--cma-bright-snow);
}

.sidebar {
  background: rgba(255,255,255,.86);
  backdrop-filter: blur(18px);
}

.sidebar nav button.active {
  background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-sky-blue));
  color: #fff;
}

.sidebar nav button:hover {
  background: rgba(90, 169, 230, .12);
}

.kpiIcon.blue { background: rgba(90,169,230,.22); color: #1f78b7; }
.kpiIcon.green { background: rgba(185,251,192,.42); color: #23703a; }
.kpiIcon.purple { background: rgba(205,180,219,.42); color: #6f4c84; }
.kpiIcon.yellow { background: rgba(255,228,94,.42); color: #8a6a00; }
.kpiIcon.peach { background: rgba(255,99,146,.22); color: #b72d61; }

.resultsCounter,
.dateRangePill,
.todayPill,
.chartTotal,
.badge,
.liveNowBadge,
.dataScopeControl,
.agendaHero,
.weeklyProgramHeader {
  box-shadow: 0 8px 26px rgba(90,169,230,.08);
}

.resultsCounter {
  background: #111;
  color: #fff;
}

.chips button.selected,
.tabs button.active,
.exportButtons button:hover,
.weeklyProgramActions button:hover,
.weeklyExportButtons button:hover,
.activityExportControls button:hover {
  background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-rose-kiss));
  color: #fff;
  border-color: transparent;
}

.chartCard,
.kpiCard,
.toolbar,
.panel,
.spaceCard,
.agendaSection,
.weeklyProgramControls,
.weeklyProgramExportArea,
.barcelonaLivePanel,
.dashboardFilterPanel {
  border-color: rgba(17,17,17,.10);
  box-shadow: 0 10px 28px rgba(17,17,17,.035);
}

.chartCardHeader .chartTitle span {
  background: rgba(127,200,248,.18);
  color: #1f78b7;
  border-radius: 999px;
  width: 30px;
  height: 30px;
  display: inline-grid;
  place-items: center;
}

.barcelonaLivePanel {
  background:
    linear-gradient(135deg, rgba(255,255,255,.96), rgba(249,249,249,.96)),
    radial-gradient(circle at 10% 0%, rgba(127,200,248,.22), transparent 32%),
    radial-gradient(circle at 100% 12%, rgba(255,99,146,.16), transparent 30%);
}

.liveNowBadge,
.dataScopeControl,
.agendaHero,
.weeklyProgramHeader,
.liveBlock.featured {
  background:
    radial-gradient(circle at 12% 20%, rgba(90,169,230,.36), transparent 34%),
    radial-gradient(circle at 90% 5%, rgba(255,99,146,.32), transparent 31%),
    #111;
}

.liveKpis div:nth-child(1),
.agendaAlert.ok,
.compactPills span:nth-child(4n+1) {
  background: rgba(90,169,230,.14);
}

.liveKpis div:nth-child(2),
.compactPills span:nth-child(4n+2) {
  background: rgba(127,200,248,.18);
}

.liveKpis div:nth-child(3),
.agendaAlert.review,
.compactPills span:nth-child(4n+3) {
  background: rgba(255,228,94,.22);
}

.liveKpis div:nth-child(4),
.agendaAlert.critical,
.compactPills span:nth-child(4n+4) {
  background: rgba(255,99,146,.16);
}

.tileMapPoint {
  background: var(--cma-rose-kiss);
}

.tileMapPoint.cluster {
  background: var(--cma-cool-sky);
}

.compactRankTrack i,
.districtGapBars i {
  background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-sky-blue)) !important;
}

.districtGapBars b {
  background: linear-gradient(90deg, var(--cma-royal-gold), var(--cma-rose-kiss)) !important;
}

.agendaStatus.critical,
.directionIssueTags span,
.agendaIssueTags span {
  background: rgba(255,99,146,.14);
  border-color: rgba(255,99,146,.28);
  color: #9f1f50;
}

.agendaStatus.review {
  background: rgba(255,228,94,.24);
  color: #7d6200;
}

.agendaStatus.ok {
  background: rgba(185,251,192,.38);
  color: #1e6b36;
}

.weeklyProgramItem:hover,
.agendaItem:hover,
.directionIssueItem:hover,
.spaceCard:hover {
  border-color: var(--cma-cool-sky);
  box-shadow: 0 10px 24px rgba(90,169,230,.13);
}

.weeklyProgramHeader .brand,
.agendaHero .eyebrow,
.barcelonaLivePanel .eyebrow {
  color: #fff;
}


.barcelona2026Welcome {
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(circle at 12% 20%, rgba(255,228,94,.55), transparent 26%),
    radial-gradient(circle at 88% 10%, rgba(255,99,146,.34), transparent 30%),
    linear-gradient(135deg, #5AA9E6, #7FC8F8);
  color: #fff;
  border-radius: 30px;
  padding: 26px;
  margin-bottom: 22px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, .6fr);
  gap: 22px;
  align-items: center;
  box-shadow: 0 18px 42px rgba(90,169,230,.22);
}

.barcelona2026Welcome::after {
  content: "";
  position: absolute;
  inset: -80px -120px auto auto;
  width: 260px;
  height: 260px;
  border-radius: 999px;
  background: rgba(255,255,255,.2);
  filter: blur(4px);
}

.barcelona2026Welcome h2 {
  position: relative;
  margin: 0 0 9px;
  color: #fff;
  font-size: clamp(30px, 4vw, 52px);
  line-height: .95;
  letter-spacing: -0.06em;
}

.barcelona2026Welcome p {
  position: relative;
  margin: 0;
  color: rgba(255,255,255,.86);
  font-size: 16px;
  line-height: 1.35;
}

.barcelona2026Welcome p strong {
  color: #fff;
}

.welcomeNext {
  position: relative;
  background: rgba(255,255,255,.18);
  border: 1px solid rgba(255,255,255,.3);
  border-radius: 24px;
  padding: 18px;
  backdrop-filter: blur(12px);
}

.welcomeNext span {
  display: block;
  color: rgba(255,255,255,.72);
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .06em;
  margin-bottom: 8px;
}

.welcomeNext strong {
  display: block;
  font-size: 21px;
  line-height: 1.12;
  letter-spacing: -0.035em;
}

.welcomeNext small {
  display: block;
  color: rgba(255,255,255,.76);
  margin-top: 10px;
  font-weight: 800;
}


.catalogLayout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(440px, .55fr); gap: 22px; align-items: start; }
.catalogGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 16px; }
.catalogCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 26px; overflow: hidden; text-align: left; display: flex; flex-direction: column; min-height: 430px; box-shadow: 0 10px 28px rgba(17,17,17,.035); transition: .16s ease; }
.catalogCard:hover, .catalogCard.selected { transform: translateY(-2px); border-color: var(--cma-cool-sky); box-shadow: 0 16px 34px rgba(90,169,230,.16); }
.catalogImage { height: 170px; background: linear-gradient(135deg, rgba(90,169,230,.18), rgba(255,99,146,.12)); display: grid; place-items: center; color: #777; font-weight: 900; }
.catalogImage img { width: 100%; height: 100%; object-fit: cover; display: block; }
.catalogBody { padding: 16px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
.catalogBody h3 { margin: 0; font-size: 19px; line-height: 1.08; letter-spacing: -0.035em; }
.catalogBody p { margin: 0; color: #555; font-size: 13px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.catalogMeta { display: grid; gap: 5px; color: #666; font-size: 12px; font-weight: 800; margin-top: auto; }
.catalogFooter { border-top: 1px solid #eee; padding-top: 11px; display: flex; justify-content: space-between; gap: 12px; align-items: center; font-size: 12px; color: #666; font-weight: 900; }
.catalogFooter strong { color: var(--cma-rose-kiss); }


body, button, input, select, textarea { font-family: Montserrat, Arial, sans-serif; }

.tempsHero { position: relative; display: grid; grid-template-columns: 220px minmax(0, 1fr) 220px; gap: 22px; align-items: stretch; background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 34px; padding: 24px; box-shadow: 0 12px 34px rgba(17,17,17,.04); overflow: hidden; }
.tempsHero::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle at 15% 10%, rgba(127,200,248,.18), transparent 28%), radial-gradient(circle at 86% 18%, rgba(255,99,146,.12), transparent 30%), radial-gradient(circle at 50% 90%, rgba(255,228,94,.18), transparent 34%); pointer-events: none; }
.saintFigure { position: relative; z-index: 1; border: 1px solid #e7e7e2; background: rgba(255,255,255,.7); border-radius: 28px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between; min-height: 360px; }
.saintFigure strong { display: block; font-size: 18px; letter-spacing: -0.04em; }
.saintFigure span { color: #666; font-size: 12px; font-weight: 800; }
.saintDrawing { position: relative; height: 270px; filter: grayscale(1); opacity: .78; }
.saintDrawing * { position: absolute; left: 50%; transform: translateX(-50%); border: 3px solid #111; }
.saintHalo { top: 12px; width: 96px; height: 96px; border-radius: 999px; border-width: 2px; }
.saintHead { top: 56px; width: 54px; height: 62px; border-radius: 45%; background: #fff; }
.saintBody { top: 122px; width: 96px; height: 128px; border-radius: 48px 48px 16px 16px; background: #fff; }
.saintCape { top: 132px; width: 150px; height: 126px; border-radius: 80px 80px 18px 18px; border-top-color: transparent; background: transparent; }
.saintPalm { top: 72px; left: 68%; width: 4px; height: 160px; border-width: 0 0 0 3px; transform: rotate(-18deg); }
.saintPalm::after { content: ""; position: absolute; top: -4px; left: -28px; width: 58px; height: 42px; border: 2px solid #111; border-bottom: 0; border-radius: 100% 100% 0 0; transform: rotate(24deg); }
.tempsCenter { position: relative; z-index: 1; text-align: center; display: flex; flex-direction: column; justify-content: center; padding: 26px; }
.tempsCenter h2 { font-size: clamp(92px, 14vw, 190px); line-height: .8; margin: 0; letter-spacing: -0.09em; color: #111; }
.tempsCenter > span { color: #555; font-size: 18px; font-weight: 900; margin-top: 12px; }
.tempsProgress { height: 18px; background: #efefed; border-radius: 999px; overflow: hidden; margin: 32px 0 12px; border: 1px solid #ddd; }
.tempsProgress i { display: block; height: 100%; background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-royal-gold), var(--cma-rose-kiss)); border-radius: inherit; }
.tempsDates { display: flex; justify-content: space-between; gap: 12px; color: #777; font-weight: 900; font-size: 12px; text-transform: uppercase; }
.tempsDates strong { color: #111; }
.tempsBigCounters { display: grid; grid-template-columns: 1.35fr 1fr 1fr 1fr; gap: 14px; margin: 18px 0; }
.tempsCounterCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 28px; padding: 20px; box-shadow: 0 10px 28px rgba(17,17,17,.035); min-height: 190px; display: flex; flex-direction: column; justify-content: space-between; }
.tempsCounterCard.main { background: radial-gradient(circle at 10% 10%, rgba(255,228,94,.42), transparent 34%), radial-gradient(circle at 90% 30%, rgba(127,200,248,.35), transparent 34%), #111; color: #fff; }
.tempsCounterCard span { color: #666; font-size: 12px; font-weight: 950; text-transform: uppercase; letter-spacing: .05em; }
.tempsCounterCard.main span, .tempsCounterCard.main p { color: rgba(255,255,255,.72); }
.tempsCounterCard strong { display: block; font-size: clamp(48px, 7vw, 92px); line-height: .85; letter-spacing: -0.08em; }
.tempsCounterCard p { margin: 0; color: #666; font-weight: 700; }
.tempsInsightGrid { display: grid; grid-template-columns: 1.45fr 1fr 1fr; gap: 14px; }
.tempsInsightCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 28px; padding: 20px; min-height: 260px; box-shadow: 0 10px 28px rgba(17,17,17,.035); }
.tempsInsightCard h2 { font-size: 32px; line-height: 1; letter-spacing: -0.055em; margin: 0 0 10px; }
.tempsInsightCard p { margin: 0; }
.tempsInsightCard.district { display: grid; grid-template-columns: .9fr 1.1fr; gap: 18px; align-items: center; }
.tempsMiniMap { height: 250px; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(5, 1fr); gap: 6px; transform: rotate(-2deg); }
.tempsMapCell { border: 1px solid #ddd; background: #f4f4f0; border-radius: 12px; display: grid; place-items: center; padding: 4px; text-align: center; color: #999; font-size: 8px; font-weight: 900; line-height: 1; }
.tempsMapCell.active { background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-rose-kiss)); color: #fff; border-color: transparent; box-shadow: 0 12px 28px rgba(90,169,230,.24); transform: scale(1.08); }
.tm-d1 { grid-column: 2; grid-row: 4; } .tm-d2 { grid-column: 2 / 4; grid-row: 3; } .tm-d3 { grid-column: 1 / 3; grid-row: 5; } .tm-d4 { grid-column: 1; grid-row: 4; } .tm-d5 { grid-column: 1 / 3; grid-row: 2; } .tm-d6 { grid-column: 3; grid-row: 2; } .tm-d7 { grid-column: 2 / 4; grid-row: 1; } .tm-d8 { grid-column: 4; grid-row: 1 / 3; } .tm-d9 { grid-column: 4; grid-row: 3; } .tm-d10 { grid-column: 4; grid-row: 4 / 6; }
.tempsMessage { margin-top: 18px; background: radial-gradient(circle at 12% 20%, rgba(255,228,94,.34), transparent 30%), linear-gradient(135deg, #5AA9E6, #7FC8F8); color: #fff; border-radius: 30px; padding: 26px; }
.tempsMessage h2 { color: #fff; font-size: clamp(28px, 4vw, 54px); line-height: .95; letter-spacing: -0.065em; margin: 0 0 10px; }
.tempsMessage p { color: rgba(255,255,255,.78); margin: 0; font-weight: 800; }

@media (max-width: 1000px) {

  .tempsHero { grid-template-columns: 1fr; }
  .saintFigure { min-height: 260px; }
  .tempsBigCounters { grid-template-columns: 1fr; }
  .tempsInsightGrid { grid-template-columns: 1fr; }
  .tempsInsightCard.district { grid-template-columns: 1fr; }

  .app { grid-template-columns: 1fr; }
  .sidebar { position: static; height: auto; }
  .sideMeta { position: static; margin-top: 24px; }
  .split, .spaceGrid, .dashboardGrid { grid-template-columns: 1fr; }
  .stats { grid-template-columns: repeat(2, 1fr); }
  .panel { position: static; }

  .spacesLayout { grid-template-columns: 1fr; }
  .spacesList { max-height: none; }
  .spaceDetailPanel { max-height: none; }

  .directionGrid { grid-template-columns: 1fr; }
  .directionSummary { position: static; }
  .directionIssueList { max-height: none; }
  .directionIssueItem { grid-template-columns: 1fr; }
  .directionIssueTags { justify-content: flex-start; }

  .dataScopeControl { align-items: flex-start; flex-direction: column; }

  .agendaHero { flex-direction: column; align-items: stretch; }
  .agendaHeroStats { grid-template-columns: repeat(3, 1fr); }
  .agendaAlerts { grid-template-columns: repeat(2, 1fr); }
  .agendaGrid { grid-template-columns: 1fr; }
  .agendaItems { max-height: none; }

  .weeklyProgramControls { grid-template-columns: 1fr; }
  .weeklyProgramActions, .weeklyExportButtons { justify-content: flex-start; }
  .weeklyProgramHeader { grid-template-columns: 1fr; }
  .weeklyProgramKpis { grid-template-columns: repeat(3, 1fr); }
  .weeklyProgramSummary { grid-template-columns: 1fr; }
  .weeklyDaysGrid { grid-template-columns: 1fr; }
  .weeklyDayCard { min-height: auto; }

  .barcelonaLiveHeader { flex-direction: column; }
  .liveNowBadge { text-align: left; }
  .liveKpis { grid-template-columns: repeat(2, 1fr); }
  .liveContentGrid { grid-template-columns: 1fr; }

  .barcelona2026Welcome { grid-template-columns: 1fr; }

  .spacesMapLayout { grid-template-columns: 1fr; }
  .spacesMapPanel { position: static; }
  .tileMapCanvas { height: 520px; min-height: 420px; }

  .spacesMapLayout { grid-template-columns: 1fr; }
  .spacesMapPanel { position: static; }
  .spacesMapCanvas { height: 520px; min-height: 420px; }

  .dashboardVisualGrid { grid-template-columns: 1fr; }
  .pieLayout { grid-template-columns: 1fr; justify-items: center; }
  .monthDashboard { grid-template-columns: repeat(2, 1fr); }
  .districtMap { grid-template-columns: repeat(2, 1fr); grid-template-rows: none; }
  .districtCell, .districtCell.d1, .districtCell.d2, .districtCell.d3, .districtCell.d4, .districtCell.d5, .districtCell.d6, .districtCell.d7, .districtCell.d8, .districtCell.d9, .districtCell.d10 { grid-column: auto; grid-row: auto; }
}


/* Dashboard mockup style */
.dashboardExportArea { width: 100%; }
.dashboardTopControls { display: flex; align-items: center; justify-content: flex-end; gap: 12px; flex-wrap: wrap; }
.dateRangePill, .exportButtons { background: #fff; border: 1px solid #ddd; border-radius: 12px; min-height: 42px; display: inline-flex; align-items: center; box-shadow: 0 1px 0 rgba(0,0,0,.02); }
.dateRangePill { padding: 0 14px; font-size: 13px; color: #333; white-space: nowrap; }
.exportButtons { overflow: hidden; }
.exportButtons button { border: 0; border-right: 1px solid #eee; background: #fff; padding: 0 13px; height: 42px; font-weight: 800; font-size: 12px; }
.exportButtons button:last-child { border-right: 0; }
.exportButtons button:hover { background: #f3f3f1; }
.exportButtons button:disabled { opacity: .55; cursor: wait; }
.dashboardStats { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; margin: 26px 0 18px; }
.kpiCard { background: #fff; border: 1px solid #ddd; border-radius: 22px; padding: 22px; min-height: 100px; display: flex; align-items: center; gap: 18px; box-shadow: 0 10px 24px rgba(0,0,0,.045); }
.kpiIcon { width: 62px; height: 62px; border-radius: 50%; display: grid; place-items: center; font-size: 26px; flex-shrink: 0; }
.kpiIcon.blue { background: #dfeeff; }
.kpiIcon.green { background: #ddf4e6; }
.kpiIcon.purple { background: #e7e2ff; }
.kpiIcon.yellow { background: #fff0c6; }
.kpiIcon.peach { background: #ffe1d5; }
.kpiValue { font-size: 31px; font-weight: 900; line-height: 1; letter-spacing: -0.04em; }
.kpiLabel { color: #555; margin-top: 7px; font-size: 15px; }
.dashboardChartsGrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.chartCard { background: #fff; border: 1px solid #ddd; border-radius: 22px; padding: 22px; min-height: 360px; box-shadow: 0 10px 24px rgba(0,0,0,.045); position: relative; }
.chartCardHeader { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
.chartTitle { display: flex; align-items: center; gap: 10px; }
.chartTitle > span { width: 24px; height: 24px; display: grid; place-items: center; color: #333; font-size: 20px; }
.chartTitle h2 { margin: 0; font-size: 20px; }
.chartTotal { background: #f3f3f1; border: 1px solid #eee; border-radius: 999px; padding: 7px 11px; font-size: 12px; color: #555; white-space: nowrap; }
.chartBody { height: 300px; }
.donutCardBody { display: grid; grid-template-columns: 300px 1fr; gap: 24px; align-items: center; min-height: 290px; }
.tempsDonutWrap { position: relative; height: 260px; }
.donutCenter {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -40%);
  text-align: center;
}
.donutCenter strong { display: block; font-size: 28px; line-height: 1; }
.donutCenter span { display: block; margin-top: 5px; color: #555; font-size: 13px; }
.tempsDonutLegend { display: grid; gap: 10px; }
.tempsDonutLegendRow { display: grid; grid-template-columns: 12px minmax(120px, 1fr) 42px 42px; gap: 9px; align-items: center; font-size: 13px; }
.tempsDonutLegendRow i { width: 10px; height: 10px; border-radius: 50%; }
.tempsDonutLegendRow b, .tempsDonutLegendRow em { text-align: right; font-style: normal; font-weight: 800; }
.tempsDonutLegendRow em { color: #555; }
.detailLink { position: absolute; right: 22px; bottom: 18px; border: 0; background: transparent; color: #1d5fd0; font-weight: 800; padding: 0; font-size: 13px; }
.recharts-cartesian-axis-tick-value { fill: #555; }
.recharts-default-tooltip { border-radius: 12px !important; border-color: #ddd !important; }
@media (max-width: 1280px) { .donutCardBody { grid-template-columns: 1fr; } .tempsDonutWrap { max-width: 320px; width: 100%; margin: 0 auto; } }

.kpiCard.clean { justify-content: center; text-align: left; }
.kpiCard.clean .kpiValue { font-size: 34px; }
.inscriptionsChartsGrid { margin-top: 18px; }
.compactRankList { display: flex; flex-direction: column; gap: 13px; padding: 8px 2px 2px; }
.compactRankRow { display: grid; gap: 7px; }
.compactRankTop { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: center; font-size: 13px; }
.compactRankTop span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #333; font-weight: 700; }
.compactRankTop b { color: #111; }
.compactRankTrack { height: 9px; border-radius: 999px; background: #ededeb; overflow: hidden; }
.compactRankTrack i { display: block; height: 100%; border-radius: 999px; }
.districtOriginMap { display: grid; grid-template-columns: repeat(5, 1fr); grid-template-rows: repeat(4, 78px); gap: 8px; min-height: 330px; }
.originDistrictCell { background: #2f6fdd; color: #fff; border-radius: 18px; padding: 10px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
.originDistrictCell strong { font-size: 17px; }
.originDistrictCell span { font-size: 23px; font-weight: 900; line-height: 1; }
.originDistrictCell small { font-size: 10px; line-height: 1.05; opacity: .92; }
.originDistrictCell.od1 { grid-column: 3; grid-row: 3; }
.originDistrictCell.od2 { grid-column: 3; grid-row: 2; }
.originDistrictCell.od3 { grid-column: 2; grid-row: 3; }
.originDistrictCell.od4 { grid-column: 1; grid-row: 3; }
.originDistrictCell.od5 { grid-column: 1 / span 2; grid-row: 2; }
.originDistrictCell.od6 { grid-column: 3; grid-row: 1; }
.originDistrictCell.od7 { grid-column: 2 / span 2; grid-row: 1; }
.originDistrictCell.od8 { grid-column: 4; grid-row: 1; }
.originDistrictCell.od9 { grid-column: 4; grid-row: 2; }
.originDistrictCell.od10 { grid-column: 4 / span 2; grid-row: 3; }
.tempsDonutWrap .recharts-wrapper { overflow: visible; }
.tempsDonutWrap svg { overflow: visible; }


.sameDistrictSummary { display: grid; grid-template-columns: 150px 1fr; gap: 18px; align-items: center; margin-bottom: 10px; }
.sameDistrictSummary strong { display: block; font-size: 44px; line-height: 1; letter-spacing: -0.05em; }
.sameDistrictSummary span { display: block; margin-top: 5px; color: #555; font-weight: 800; font-size: 13px; line-height: 1.2; }
.sameDistrictSummary p { margin: 0; color: #666; font-size: 13px; line-height: 1.35; }
.chartCard .chartCard { border: 0; box-shadow: none; padding: 0; margin: 0; background: transparent; min-height: 0; }
.chartCard .chartCard .chartCardHeader { display: none; }
.chartCard .chartCard .detailLink { display: none; }
.chartCard .chartCard .donutCardBody { margin-top: 0; }


.sameDistrictControls { margin-bottom: 14px; }
.sameDistrictControls label { display: grid; gap: 6px; }
.sameDistrictControls span { color: #666; font-size: 12px; font-weight: 800; }
.sameDistrictControls select { width: 100%; border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 11px 12px; font-weight: 800; color: #111; }
.sameDistrictMiniStats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0 14px; }
.sameDistrictMiniStats div { background: #f7f7f5; border: 1px solid #e7e7e2; border-radius: 16px; padding: 10px; }
.sameDistrictMiniStats strong { display: block; font-size: 22px; line-height: 1; letter-spacing: -0.04em; }
.sameDistrictMiniStats span { display: block; color: #666; font-size: 11px; font-weight: 800; margin-top: 5px; line-height: 1.15; }


.spacesLayout { display: grid; grid-template-columns: 430px 1fr; gap: 22px; align-items: start; }
.spacesList { display: flex; flex-direction: column; gap: 12px; max-height: calc(100vh - 280px); overflow: auto; padding-right: 4px; }
.spaceCard { display: grid; grid-template-columns: 88px 1fr; gap: 14px; background: #fff; border: 1px solid #ddd; border-radius: 22px; padding: 14px; text-align: left; transition: .15s ease; }
.spaceCard:hover, .spaceCard.selected { border-color: #111; transform: translateY(-1px); }
.spaceThumb { width: 88px; height: 88px; border-radius: 16px; background: #f0f0ec; overflow: hidden; display: flex; align-items: center; justify-content: center; color: #777; font-size: 11px; text-align: center; }
.spaceThumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.spaceCard h3 { font-size: 16px; margin: 0 0 5px; }
.spaceCard p { margin: 0 0 6px; font-size: 13px; }
.spaceCard small { color: #666; font-weight: 800; }
.spaceDetailPanel { max-height: calc(100vh - 72px); overflow: auto; }
.spaceHero { height: 240px; }
.spaceDescription { white-space: pre-wrap; line-height: 1.45; }
.osmMap { width: 100%; height: 360px; border: 0; border-radius: 22px; margin-top: 16px; background: #f1f1ed; }
.spaceActivityHeader { margin-bottom: 14px; }
.spaceActivityHeader h3 { margin: 0 0 4px; }
.spaceActivityHeader p { margin: 0; }
.clickableRows button strong { display: block; margin-bottom: 4px; }
.clickableRows button span { display: block; color: inherit; font-weight: 500; line-height: 1.25; }
.spaceTimeline { display: flex; flex-direction: column; gap: 10px; }
.spaceTimeline button { display: grid; grid-template-columns: 112px 1fr; gap: 14px; text-align: left; border: 1px solid #eee; background: #fff; border-radius: 16px; padding: 12px; }
.spaceTimeline button:hover { border-color: #111; background: #f7f7f5; }
.spaceTimeline time { font-weight: 900; color: #111; }
.spaceTimeline strong, .spaceTimeline span { display: block; }
.spaceTimeline span { color: #666; margin-top: 4px; }
.spaceWebLinks { display: flex; flex-wrap: wrap; gap: 12px; margin: 12px 0 18px; }
.spaceGalleryPreview { width: 100%; border-radius: 22px; overflow: hidden; background: #f1f1ed; }
.spaceGalleryPreview img { width: 100%; max-height: 260px; object-fit: cover; display: block; }


.spacesSelectFilters { align-items: end; }
.spacesMapLayout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(420px, .65fr); gap: 22px; align-items: start; }
.spacesMapPanel { position: sticky; top: 28px; background: #fff; border: 1px solid #ddd; border-radius: 26px; padding: 14px; box-shadow: 0 1px 0 rgba(0,0,0,.02); }
.spacesMapCanvas { width: 100%; height: calc(100vh - 250px); min-height: 560px; border-radius: 20px; overflow: hidden; background: #f1f1ed; }
.mapHint { display: flex; gap: 6px; align-items: center; color: #666; font-size: 13px; padding: 12px 4px 2px; }
.mapHint strong { color: #111; }
.mapPopup { display: grid; gap: 4px; min-width: 160px; }
.mapPopup strong { font-size: 14px; }
.mapPopup span, .mapPopup small { color: #555; }
.marker-cluster-small, .marker-cluster-medium, .marker-cluster-large { background-color: rgba(47, 111, 221, .18); }
.marker-cluster-small div, .marker-cluster-medium div, .marker-cluster-large div { background-color: rgba(47, 111, 221, .88); color: #fff; font-weight: 900; }


.leaflet-tooltip { border: 0 !important; border-radius: 12px !important; box-shadow: 0 8px 22px rgba(0,0,0,.12) !important; font-weight: 800; line-height: 1.25; padding: 8px 10px !important; }
.leaflet-container { font-family: Montserrat, Arial, sans-serif; }


.spaceMapMarker { background: transparent; border: 0; }
.spaceMapMarker span { display: block; width: 22px; height: 22px; border-radius: 999px; background: #2f6fdd; border: 3px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,.22); }
.spaceMapMarker.selected span { width: 32px; height: 32px; background: #111; border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0,0,0,.32); }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.spacesMapShell { position: relative; }
.mapNoPoints { position: absolute; inset: 18px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.86); border-radius: 18px; color: #666; font-weight: 800; text-align: center; padding: 20px; pointer-events: none; }
.spaceMapMarker { background: transparent; border: 0; }
.spaceMapMarker span { display: block; width: 22px; height: 22px; border-radius: 999px; background: #2f6fdd; border: 3px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,.22); }
.spaceMapMarker.selected span { width: 32px; height: 32px; background: #111; border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0,0,0,.32); }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.dashboardFilterPanel { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 16px; margin: 0 0 22px; display: grid; gap: 14px; }
.dashboardDateInputs, .dashboardSelectFilters { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.dashboardDateInputs label, .dashboardSelectFilters label { display: grid; gap: 6px; }
.dashboardDateInputs span, .dashboardSelectFilters span { color: #666; font-size: 12px; font-weight: 800; }
.dashboardDateInputs input, .dashboardSelectFilters select { border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 11px 12px; font-weight: 800; color: #111; min-width: 160px; }
.resetDashboardFilters { border: 1px solid #111; background: #111; color: #fff; border-radius: 14px; padding: 12px 14px; font-weight: 900; }
.todayPill { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 10px 13px; color: #555; font-weight: 800; font-size: 13px; white-space: nowrap; }
.dashboardExtraGrid { margin-top: 18px; }
.districtGapList { display: flex; flex-direction: column; gap: 13px; padding-top: 8px; }
.districtGapHeader { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; font-size: 13px; }
.districtGapHeader strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.districtGapHeader span { color: #666; font-weight: 800; font-size: 12px; }
.districtGapBars { display: grid; gap: 5px; }
.districtGapBars i, .districtGapBars b { display: block; height: 8px; border-radius: 999px; }
.districtGapBars i { background: #2f6fdd; }
.districtGapBars b { background: #4aa79c; }


.spacesSelectFilters { align-items: end; }
.spacesMapLayout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(420px, .65fr); gap: 22px; align-items: start; }
.spacesMapPanel { position: sticky; top: 28px; background: #fff; border: 1px solid #ddd; border-radius: 26px; padding: 14px; box-shadow: 0 1px 0 rgba(0,0,0,.02); overflow: hidden; }
.tileMapShell { position: relative; width: 100%; }
.tileMapCanvas { position: relative; width: 100%; height: calc(100vh - 250px); min-height: 560px; border-radius: 20px; overflow: hidden; background: #e9ece8; }
.tileMapInner { position: absolute; left: 50%; top: 50%; width: 920px; height: 600px; transform: translate(-50%, -50%); }
.tileMapTile { position: absolute; width: 256px; height: 256px; user-select: none; pointer-events: none; filter: grayscale(.15) saturate(.72) brightness(1.04); }
.tileMapControls { position: absolute; z-index: 30; top: 12px; left: 12px; display: flex; align-items: center; gap: 6px; background: rgba(255,255,255,.92); border: 1px solid #ddd; border-radius: 999px; padding: 6px; box-shadow: 0 4px 16px rgba(0,0,0,.08); }
.tileMapControls button { width: 30px; height: 30px; border-radius: 999px; border: 1px solid #ddd; background: #fff; font-weight: 900; }
.tileMapControls span { color: #555; font-size: 12px; font-weight: 900; padding: 0 7px 0 2px; }
.tileMapPoint { position: absolute; z-index: 20; border: 3px solid #fff; border-radius: 999px; background: #2f6fdd; color: #fff; box-shadow: 0 8px 22px rgba(0,0,0,.24); display: grid; place-items: center; padding: 0; font-size: 10px; font-weight: 900; cursor: pointer; transition: transform .12s ease, background .12s ease; }
.tileMapPoint:hover { transform: scale(1.18); z-index: 40; background: #111; }
.tileMapPoint.selected { background: #111; transform: scale(1.22); z-index: 50; }
.tileMapPoint span { line-height: 1; }
.mapHint { display: flex; gap: 6px; align-items: center; color: #666; font-size: 13px; padding: 12px 4px 2px; }
.mapHint strong { color: #111; }
.mapNoPoints { position: absolute; inset: 18px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.88); border-radius: 18px; color: #666; font-weight: 800; text-align: center; padding: 20px; pointer-events: none; z-index: 500; }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.tileMapCanvas.dragging { cursor: grabbing; }
.tileMapCanvas:not(.dragging) { cursor: default; }
.tileMapCtrlHint { position: absolute; z-index: 30; top: 12px; right: 12px; background: rgba(255,255,255,.94); border: 1px solid #ddd; border-radius: 999px; padding: 10px 13px; color: #555; font-size: 12px; font-weight: 800; box-shadow: 0 4px 16px rgba(0,0,0,.08); pointer-events: none; }
.tileMapPoint.cluster { background: #111; border-color: #fff; }
.tileMapPoint.cluster span { font-size: 12px; }


.spacesMapPanel .spacesList,
.spacesMapPanel .spaceCard,
.spacesMapPanel > .spacesList,
.spacesMapPanel > .spaceCard {
  display: none !important;
}

.spacesMapPanel {
  overflow: hidden;
}

.spacesMapPanel .tileMapShell {
  display: block !important;
}


.tileMapControls {
  display: none !important;
}

.tileMapCtrlHint {
  left: 12px;
  right: auto;
}

.tileMapTile {
  filter: grayscale(.08) saturate(.55) brightness(1.05) contrast(.96);
}


.directionGrid { display: grid; grid-template-columns: 420px 1fr; gap: 18px; align-items: start; }
.directionSummary { position: sticky; top: 28px; }
.directionIssueChips { margin-top: 12px; }
.directionIssueList { display: flex; flex-direction: column; gap: 11px; max-height: calc(100vh - 330px); overflow: auto; padding-right: 4px; }
.directionIssueItem { border: 1px solid #e3e3df; background: #fff; border-radius: 18px; padding: 14px; text-align: left; display: grid; grid-template-columns: minmax(0, 1fr) 230px; gap: 14px; transition: .15s ease; }
.directionIssueItem:hover { border-color: #111; transform: translateY(-1px); }
.directionIssueMain h3 { margin: 0 0 5px; font-size: 16px; line-height: 1.2; }
.directionIssueMain p { margin: 0; font-size: 13px; }
.directionIssueTags { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; align-content: flex-start; }
.directionIssueTags span { background: #fff0d6; border: 1px solid #f0d7a5; color: #8a5700; border-radius: 999px; padding: 5px 8px; font-size: 11px; font-weight: 900; }
.directionToolbar { margin-bottom: 18px; }


.dataScopeControl { background: #111; color: #fff; border-radius: 22px; padding: 12px 14px; margin-bottom: 22px; display: flex; justify-content: space-between; gap: 14px; align-items: center; }
.dataScopeControl span { display: block; color: rgba(255,255,255,.62); font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .06em; }
.dataScopeControl strong { display: block; font-size: 18px; letter-spacing: -0.03em; }
.dataScopeButtons { display: flex; flex-wrap: wrap; gap: 8px; }
.dataScopeButtons button { border: 1px solid rgba(255,255,255,.25); background: rgba(255,255,255,.08); color: #fff; border-radius: 999px; padding: 8px 11px; font-size: 12px; font-weight: 900; }
.dataScopeButtons button.active { background: #fff; color: #111; border-color: #fff; }
.directionSecondaryStats { margin-top: -10px; }


.agendaView { display: grid; gap: 18px; }
.agendaHero { background: #111; color: #fff; border-radius: 28px; padding: 24px; display: flex; justify-content: space-between; gap: 22px; align-items: center; }
.agendaHero h2 { font-size: 31px; margin: 0 0 8px; }
.agendaHero p { color: rgba(255,255,255,.68); margin: 0; }
.agendaHeroStats { display: grid; grid-template-columns: repeat(3, 110px); gap: 10px; }
.agendaHeroStats div { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16); border-radius: 20px; padding: 14px; }
.agendaHeroStats strong { display: block; font-size: 31px; line-height: 1; letter-spacing: -0.04em; }
.agendaHeroStats span { display: block; color: rgba(255,255,255,.66); margin-top: 6px; font-size: 12px; font-weight: 900; }
.agendaAlerts { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; }
.agendaAlert { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 14px; }
.agendaAlert strong { display: block; font-size: 28px; line-height: 1; letter-spacing: -0.04em; }
.agendaAlert span { display: block; color: #666; margin-top: 6px; font-size: 12px; font-weight: 800; line-height: 1.15; }
.agendaAlert.critical { background: #fff0e9; border-color: #f1c8b8; }
.agendaAlert.review { background: #fff7e6; border-color: #f0d7a5; }
.agendaAlert.ok { background: #eaf7ee; border-color: #bfe2c9; }
.agendaGrid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; align-items: start; }
.agendaSection { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 18px; }
.agendaSectionHeader { display: flex; justify-content: space-between; gap: 12px; align-items: center; border-bottom: 1px solid #eee; padding-bottom: 12px; margin-bottom: 12px; }
.agendaSectionHeader div { display: flex; align-items: center; gap: 9px; }
.agendaSectionHeader h2 { margin: 0; font-size: 20px; }
.agendaItems { display: flex; flex-direction: column; gap: 10px; max-height: 560px; overflow: auto; padding-right: 4px; }
.agendaItem { display: grid; grid-template-columns: 62px 1fr; gap: 12px; width: 100%; border: 1px solid #eee; background: #fff; border-radius: 18px; padding: 12px; text-align: left; transition: .15s ease; }
.agendaItem:hover { border-color: #111; transform: translateY(-1px); }
.agendaItem time { font-weight: 950; font-size: 16px; letter-spacing: -0.03em; color: #111; padding-top: 3px; }
.agendaItem.critical { border-left: 5px solid #e35d3d; }
.agendaItem.review { border-left: 5px solid #e0a12a; }
.agendaItem.ok { border-left: 5px solid #38a35a; }
.agendaItemMain h3 { margin: 0 0 5px; font-size: 15px; line-height: 1.2; }
.agendaItemMain p { margin: 0; font-size: 12px; }
.agendaStatus { display: inline-flex; align-items: center; border-radius: 999px; padding: 5px 9px; font-size: 12px; font-weight: 900; }
.agendaStatus.critical { background: #fff0e9; color: #a63b20; }
.agendaStatus.review { background: #fff7e6; color: #8a5700; }
.agendaStatus.ok { background: #eaf7ee; color: #146c2e; }
.agendaMeta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; color: #666; font-size: 12px; font-weight: 800; }
.agendaIssueTags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.agendaIssueTags span { background: #fff0d6; border: 1px solid #f0d7a5; color: #8a5700; border-radius: 999px; padding: 5px 8px; font-size: 11px; font-weight: 900; }


.weeklyProgramView { display: grid; gap: 18px; }
.weeklyProgramControls { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 18px; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 16px; align-items: end; }
.weeklyProgramControls h2 { margin: 0 0 6px; font-size: 28px; }
.weeklyProgramControls p { margin: 0; }
.weeklyProgramActions { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; justify-content: flex-end; }
.weeklyProgramActions button, .weeklyExportButtons button { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 10px 12px; font-size: 12px; font-weight: 900; }
.weeklyProgramActions button:hover, .weeklyExportButtons button:hover { background: #111; color: #fff; border-color: #111; }
.weeklyProgramActions label { display: grid; gap: 5px; }
.weeklyProgramActions label span { color: #666; font-size: 11px; font-weight: 900; text-transform: uppercase; }
.weeklyProgramActions input { border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 10px 12px; font-weight: 800; }
.weeklyExportButtons { display: flex; gap: 7px; align-items: center; justify-content: flex-end; }
.weeklyProgramExportArea { background: #f7f7f5; border-radius: 28px; padding: 24px; border: 1px solid #ddd; }
.weeklyProgramHeader { background: #111; color: #fff; border-radius: 24px; padding: 22px; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 22px; align-items: center; margin-bottom: 16px; }
.weeklyProgramHeader .brand { color: #fff; margin: 0; }
.weeklyProgramHeader h1 { color: #fff; font-size: 38px; }
.weeklyProgramHeader p { color: rgba(255,255,255,.7); margin: 4px 0 0; }
.weeklyProgramKpis { display: grid; grid-template-columns: repeat(3, 96px); gap: 8px; }
.weeklyProgramKpis div { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16); border-radius: 18px; padding: 13px; }
.weeklyProgramKpis strong { display: block; font-size: 28px; line-height: 1; letter-spacing: -0.04em; }
.weeklyProgramKpis span { display: block; color: rgba(255,255,255,.68); font-size: 11px; font-weight: 900; margin-top: 5px; }
.weeklyProgramSummary { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 16px; }
.compactPills { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 14px; }
.compactPills > strong { display: block; margin-bottom: 9px; }
.compactPills div { display: flex; flex-wrap: wrap; gap: 6px; }
.compactPills span { background: #efefed; border-radius: 999px; padding: 6px 9px; font-size: 11px; font-weight: 900; color: #555; }
.weeklyDaysGrid { display: grid; grid-template-columns: repeat(7, minmax(190px, 1fr)); gap: 10px; align-items: stretch; }
.weeklyDayCard { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 12px; min-height: 360px; }
.weeklyDayHeader { border-bottom: 1px solid #eee; padding-bottom: 10px; margin-bottom: 10px; }
.weeklyDayHeader strong { display: block; font-size: 14px; line-height: 1.2; }
.weeklyDayHeader span { display: block; color: #666; font-size: 12px; font-weight: 800; margin-top: 3px; }
.weeklyDayItems { display: flex; flex-direction: column; gap: 8px; }
.weeklyProgramItem { border: 1px solid #eee; background: #fafafa; border-radius: 14px; padding: 9px; display: grid; grid-template-columns: 42px 1fr; gap: 8px; text-align: left; }
.weeklyProgramItem:hover { border-color: #111; background: #fff; }
.weeklyProgramItem time { font-weight: 950; font-size: 12px; letter-spacing: -0.03em; }
.weeklyProgramItem h3 { font-size: 12px; line-height: 1.15; margin: 0 0 4px; }
.weeklyProgramItem p { font-size: 11px; line-height: 1.2; margin: 0 0 4px; }
.weeklyProgramItem small { color: #777; font-size: 10px; line-height: 1.2; display: block; }
.weeklyEmpty { background: #f3f3f1; color: #777; border-radius: 14px; padding: 12px; font-size: 12px; font-weight: 800; text-align: center; }


.barcelonaLivePanel { background: #fff; border: 1px solid #ddd; border-radius: 28px; padding: 20px; margin-bottom: 22px; }
.barcelonaLiveHeader { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; margin-bottom: 16px; }
.barcelonaLiveHeader h2 { margin: 0 0 6px; font-size: 30px; letter-spacing: -0.04em; }
.barcelonaLiveHeader p { margin: 0; color: #666; }
.liveNowBadge { background: #111; color: #fff; border-radius: 20px; padding: 14px 18px; min-width: 120px; text-align: right; }
.liveNowBadge span { display: block; color: rgba(255,255,255,.65); font-size: 11px; font-weight: 900; text-transform: uppercase; }
.liveNowBadge strong { display: block; font-size: 26px; line-height: 1; letter-spacing: -0.04em; margin-top: 5px; }
.liveKpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
.liveKpis div { background: #f7f7f5; border: 1px solid #eee; border-radius: 20px; padding: 15px; }
.liveKpis strong { display: block; font-size: 32px; line-height: 1; letter-spacing: -0.05em; }
.liveKpis span { display: block; color: #666; font-size: 12px; font-weight: 900; margin-top: 6px; }
.liveContentGrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, .8fr) minmax(0, 1fr); gap: 14px; }
.liveBlock { border: 1px solid #eee; background: #fafafa; border-radius: 22px; padding: 15px; min-height: 230px; }
.liveBlock.featured { background: #111; color: #fff; }
.liveBlockHeader { display: flex; justify-content: space-between; gap: 10px; align-items: center; margin-bottom: 11px; }
.liveBlockHeader h3 { margin: 0; font-size: 18px; }
.liveList { display: flex; flex-direction: column; gap: 9px; }
.liveMiniCard { display: grid; grid-template-columns: 50px 1fr; gap: 10px; border: 1px solid #eee; background: #fff; border-radius: 16px; padding: 11px; }
.liveMiniCard time { font-weight: 950; font-size: 14px; letter-spacing: -0.03em; }
.liveMiniCard h4 { margin: 0 0 4px; font-size: 13px; line-height: 1.2; }
.liveMiniCard p { margin: 0 0 3px; color: #555; font-size: 12px; }
.liveMiniCard small { color: #777; font-size: 11px; font-weight: 800; }
.nextActivityCard { display: grid; gap: 9px; }
.nextActivityCard time { display: inline-flex; width: fit-content; background: #fff; color: #111; border-radius: 999px; padding: 8px 11px; font-size: 18px; font-weight: 950; letter-spacing: -0.04em; }
.nextActivityCard h3 { margin: 0; font-size: 24px; line-height: 1.1; color: #fff; }
.nextActivityCard p { margin: 0; color: rgba(255,255,255,.72); }
.nextActivityCard .agendaMeta { color: rgba(255,255,255,.75); }
.liveEmpty { background: #fff; border: 1px dashed #ddd; border-radius: 16px; padding: 18px; color: #666; font-weight: 800; }
.liveBlock.featured .liveEmpty { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.18); color: rgba(255,255,255,.7); }


:root {
  --cma-cool-sky: #5AA9E6;
  --cma-sky-blue: #7FC8F8;
  --cma-bright-snow: #F9F9F9;
  --cma-royal-gold: #FFE45E;
  --cma-rose-kiss: #FF6392;
  --cma-ink: #111111;
  --cma-soft-border: #dedede;
}

body {
  background:
    radial-gradient(circle at 12% 8%, rgba(127, 200, 248, .22), transparent 26%),
    radial-gradient(circle at 88% 3%, rgba(255, 99, 146, .16), transparent 24%),
    radial-gradient(circle at 70% 88%, rgba(255, 228, 94, .17), transparent 26%),
    var(--cma-bright-snow);
}

.sidebar {
  background: rgba(255,255,255,.86);
  backdrop-filter: blur(18px);
}

.sidebar nav button.active {
  background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-sky-blue));
  color: #fff;
}

.sidebar nav button:hover {
  background: rgba(90, 169, 230, .12);
}

.kpiIcon.blue { background: rgba(90,169,230,.22); color: #1f78b7; }
.kpiIcon.green { background: rgba(185,251,192,.42); color: #23703a; }
.kpiIcon.purple { background: rgba(205,180,219,.42); color: #6f4c84; }
.kpiIcon.yellow { background: rgba(255,228,94,.42); color: #8a6a00; }
.kpiIcon.peach { background: rgba(255,99,146,.22); color: #b72d61; }

.resultsCounter,
.dateRangePill,
.todayPill,
.chartTotal,
.badge,
.liveNowBadge,
.dataScopeControl,
.agendaHero,
.weeklyProgramHeader {
  box-shadow: 0 8px 26px rgba(90,169,230,.08);
}

.resultsCounter {
  background: #111;
  color: #fff;
}

.chips button.selected,
.tabs button.active,
.exportButtons button:hover,
.weeklyProgramActions button:hover,
.weeklyExportButtons button:hover,
.activityExportControls button:hover {
  background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-rose-kiss));
  color: #fff;
  border-color: transparent;
}

.chartCard,
.kpiCard,
.toolbar,
.panel,
.spaceCard,
.agendaSection,
.weeklyProgramControls,
.weeklyProgramExportArea,
.barcelonaLivePanel,
.dashboardFilterPanel {
  border-color: rgba(17,17,17,.10);
  box-shadow: 0 10px 28px rgba(17,17,17,.035);
}

.chartCardHeader .chartTitle span {
  background: rgba(127,200,248,.18);
  color: #1f78b7;
  border-radius: 999px;
  width: 30px;
  height: 30px;
  display: inline-grid;
  place-items: center;
}

.barcelonaLivePanel {
  background:
    linear-gradient(135deg, rgba(255,255,255,.96), rgba(249,249,249,.96)),
    radial-gradient(circle at 10% 0%, rgba(127,200,248,.22), transparent 32%),
    radial-gradient(circle at 100% 12%, rgba(255,99,146,.16), transparent 30%);
}

.liveNowBadge,
.dataScopeControl,
.agendaHero,
.weeklyProgramHeader,
.liveBlock.featured {
  background:
    radial-gradient(circle at 12% 20%, rgba(90,169,230,.36), transparent 34%),
    radial-gradient(circle at 90% 5%, rgba(255,99,146,.32), transparent 31%),
    #111;
}

.liveKpis div:nth-child(1),
.agendaAlert.ok,
.compactPills span:nth-child(4n+1) {
  background: rgba(90,169,230,.14);
}

.liveKpis div:nth-child(2),
.compactPills span:nth-child(4n+2) {
  background: rgba(127,200,248,.18);
}

.liveKpis div:nth-child(3),
.agendaAlert.review,
.compactPills span:nth-child(4n+3) {
  background: rgba(255,228,94,.22);
}

.liveKpis div:nth-child(4),
.agendaAlert.critical,
.compactPills span:nth-child(4n+4) {
  background: rgba(255,99,146,.16);
}

.tileMapPoint {
  background: var(--cma-rose-kiss);
}

.tileMapPoint.cluster {
  background: var(--cma-cool-sky);
}

.compactRankTrack i,
.districtGapBars i {
  background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-sky-blue)) !important;
}

.districtGapBars b {
  background: linear-gradient(90deg, var(--cma-royal-gold), var(--cma-rose-kiss)) !important;
}

.agendaStatus.critical,
.directionIssueTags span,
.agendaIssueTags span {
  background: rgba(255,99,146,.14);
  border-color: rgba(255,99,146,.28);
  color: #9f1f50;
}

.agendaStatus.review {
  background: rgba(255,228,94,.24);
  color: #7d6200;
}

.agendaStatus.ok {
  background: rgba(185,251,192,.38);
  color: #1e6b36;
}

.weeklyProgramItem:hover,
.agendaItem:hover,
.directionIssueItem:hover,
.spaceCard:hover {
  border-color: var(--cma-cool-sky);
  box-shadow: 0 10px 24px rgba(90,169,230,.13);
}

.weeklyProgramHeader .brand,
.agendaHero .eyebrow,
.barcelonaLivePanel .eyebrow {
  color: #fff;
}


.barcelona2026Welcome {
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(circle at 12% 20%, rgba(255,228,94,.55), transparent 26%),
    radial-gradient(circle at 88% 10%, rgba(255,99,146,.34), transparent 30%),
    linear-gradient(135deg, #5AA9E6, #7FC8F8);
  color: #fff;
  border-radius: 30px;
  padding: 26px;
  margin-bottom: 22px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, .6fr);
  gap: 22px;
  align-items: center;
  box-shadow: 0 18px 42px rgba(90,169,230,.22);
}

.barcelona2026Welcome::after {
  content: "";
  position: absolute;
  inset: -80px -120px auto auto;
  width: 260px;
  height: 260px;
  border-radius: 999px;
  background: rgba(255,255,255,.2);
  filter: blur(4px);
}

.barcelona2026Welcome h2 {
  position: relative;
  margin: 0 0 9px;
  color: #fff;
  font-size: clamp(30px, 4vw, 52px);
  line-height: .95;
  letter-spacing: -0.06em;
}

.barcelona2026Welcome p {
  position: relative;
  margin: 0;
  color: rgba(255,255,255,.86);
  font-size: 16px;
  line-height: 1.35;
}

.barcelona2026Welcome p strong {
  color: #fff;
}

.welcomeNext {
  position: relative;
  background: rgba(255,255,255,.18);
  border: 1px solid rgba(255,255,255,.3);
  border-radius: 24px;
  padding: 18px;
  backdrop-filter: blur(12px);
}

.welcomeNext span {
  display: block;
  color: rgba(255,255,255,.72);
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .06em;
  margin-bottom: 8px;
}

.welcomeNext strong {
  display: block;
  font-size: 21px;
  line-height: 1.12;
  letter-spacing: -0.035em;
}

.welcomeNext small {
  display: block;
  color: rgba(255,255,255,.76);
  margin-top: 10px;
  font-weight: 800;
}


.catalogLayout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(440px, .55fr); gap: 22px; align-items: start; }
.catalogGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 16px; }
.catalogCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 26px; overflow: hidden; text-align: left; display: flex; flex-direction: column; min-height: 430px; box-shadow: 0 10px 28px rgba(17,17,17,.035); transition: .16s ease; }
.catalogCard:hover, .catalogCard.selected { transform: translateY(-2px); border-color: var(--cma-cool-sky); box-shadow: 0 16px 34px rgba(90,169,230,.16); }
.catalogImage { height: 170px; background: linear-gradient(135deg, rgba(90,169,230,.18), rgba(255,99,146,.12)); display: grid; place-items: center; color: #777; font-weight: 900; }
.catalogImage img { width: 100%; height: 100%; object-fit: cover; display: block; }
.catalogBody { padding: 16px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
.catalogBody h3 { margin: 0; font-size: 19px; line-height: 1.08; letter-spacing: -0.035em; }
.catalogBody p { margin: 0; color: #555; font-size: 13px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.catalogMeta { display: grid; gap: 5px; color: #666; font-size: 12px; font-weight: 800; margin-top: auto; }
.catalogFooter { border-top: 1px solid #eee; padding-top: 11px; display: flex; justify-content: space-between; gap: 12px; align-items: center; font-size: 12px; color: #666; font-weight: 900; }
.catalogFooter strong { color: var(--cma-rose-kiss); }


body, button, input, select, textarea { font-family: Montserrat, Arial, sans-serif; }

.tempsHero { position: relative; display: grid; grid-template-columns: 220px minmax(0, 1fr) 220px; gap: 22px; align-items: stretch; background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 34px; padding: 24px; box-shadow: 0 12px 34px rgba(17,17,17,.04); overflow: hidden; }
.tempsHero::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle at 15% 10%, rgba(127,200,248,.18), transparent 28%), radial-gradient(circle at 86% 18%, rgba(255,99,146,.12), transparent 30%), radial-gradient(circle at 50% 90%, rgba(255,228,94,.18), transparent 34%); pointer-events: none; }
.saintFigure { position: relative; z-index: 1; border: 1px solid #e7e7e2; background: rgba(255,255,255,.7); border-radius: 28px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between; min-height: 360px; }
.saintFigure strong { display: block; font-size: 18px; letter-spacing: -0.04em; }
.saintFigure span { color: #666; font-size: 12px; font-weight: 800; }
.saintDrawing { position: relative; height: 270px; filter: grayscale(1); opacity: .78; }
.saintDrawing * { position: absolute; left: 50%; transform: translateX(-50%); border: 3px solid #111; }
.saintHalo { top: 12px; width: 96px; height: 96px; border-radius: 999px; border-width: 2px; }
.saintHead { top: 56px; width: 54px; height: 62px; border-radius: 45%; background: #fff; }
.saintBody { top: 122px; width: 96px; height: 128px; border-radius: 48px 48px 16px 16px; background: #fff; }
.saintCape { top: 132px; width: 150px; height: 126px; border-radius: 80px 80px 18px 18px; border-top-color: transparent; background: transparent; }
.saintPalm { top: 72px; left: 68%; width: 4px; height: 160px; border-width: 0 0 0 3px; transform: rotate(-18deg); }
.saintPalm::after { content: ""; position: absolute; top: -4px; left: -28px; width: 58px; height: 42px; border: 2px solid #111; border-bottom: 0; border-radius: 100% 100% 0 0; transform: rotate(24deg); }
.tempsCenter { position: relative; z-index: 1; text-align: center; display: flex; flex-direction: column; justify-content: center; padding: 26px; }
.tempsCenter h2 { font-size: clamp(92px, 14vw, 190px); line-height: .8; margin: 0; letter-spacing: -0.09em; color: #111; }
.tempsCenter > span { color: #555; font-size: 18px; font-weight: 900; margin-top: 12px; }
.tempsProgress { height: 18px; background: #efefed; border-radius: 999px; overflow: hidden; margin: 32px 0 12px; border: 1px solid #ddd; }
.tempsProgress i { display: block; height: 100%; background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-royal-gold), var(--cma-rose-kiss)); border-radius: inherit; }
.tempsDates { display: flex; justify-content: space-between; gap: 12px; color: #777; font-weight: 900; font-size: 12px; text-transform: uppercase; }
.tempsDates strong { color: #111; }
.tempsBigCounters { display: grid; grid-template-columns: 1.35fr 1fr 1fr 1fr; gap: 14px; margin: 18px 0; }
.tempsCounterCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 28px; padding: 20px; box-shadow: 0 10px 28px rgba(17,17,17,.035); min-height: 190px; display: flex; flex-direction: column; justify-content: space-between; }
.tempsCounterCard.main { background: radial-gradient(circle at 10% 10%, rgba(255,228,94,.42), transparent 34%), radial-gradient(circle at 90% 30%, rgba(127,200,248,.35), transparent 34%), #111; color: #fff; }
.tempsCounterCard span { color: #666; font-size: 12px; font-weight: 950; text-transform: uppercase; letter-spacing: .05em; }
.tempsCounterCard.main span, .tempsCounterCard.main p { color: rgba(255,255,255,.72); }
.tempsCounterCard strong { display: block; font-size: clamp(48px, 7vw, 92px); line-height: .85; letter-spacing: -0.08em; }
.tempsCounterCard p { margin: 0; color: #666; font-weight: 700; }
.tempsInsightGrid { display: grid; grid-template-columns: 1.45fr 1fr 1fr; gap: 14px; }
.tempsInsightCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 28px; padding: 20px; min-height: 260px; box-shadow: 0 10px 28px rgba(17,17,17,.035); }
.tempsInsightCard h2 { font-size: 32px; line-height: 1; letter-spacing: -0.055em; margin: 0 0 10px; }
.tempsInsightCard p { margin: 0; }
.tempsInsightCard.district { display: grid; grid-template-columns: .9fr 1.1fr; gap: 18px; align-items: center; }
.tempsMiniMap { height: 250px; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(5, 1fr); gap: 6px; transform: rotate(-2deg); }
.tempsMapCell { border: 1px solid #ddd; background: #f4f4f0; border-radius: 12px; display: grid; place-items: center; padding: 4px; text-align: center; color: #999; font-size: 8px; font-weight: 900; line-height: 1; }
.tempsMapCell.active { background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-rose-kiss)); color: #fff; border-color: transparent; box-shadow: 0 12px 28px rgba(90,169,230,.24); transform: scale(1.08); }
.tm-d1 { grid-column: 2; grid-row: 4; } .tm-d2 { grid-column: 2 / 4; grid-row: 3; } .tm-d3 { grid-column: 1 / 3; grid-row: 5; } .tm-d4 { grid-column: 1; grid-row: 4; } .tm-d5 { grid-column: 1 / 3; grid-row: 2; } .tm-d6 { grid-column: 3; grid-row: 2; } .tm-d7 { grid-column: 2 / 4; grid-row: 1; } .tm-d8 { grid-column: 4; grid-row: 1 / 3; } .tm-d9 { grid-column: 4; grid-row: 3; } .tm-d10 { grid-column: 4; grid-row: 4 / 6; }
.tempsMessage { margin-top: 18px; background: radial-gradient(circle at 12% 20%, rgba(255,228,94,.34), transparent 30%), linear-gradient(135deg, #5AA9E6, #7FC8F8); color: #fff; border-radius: 30px; padding: 26px; }
.tempsMessage h2 { color: #fff; font-size: clamp(28px, 4vw, 54px); line-height: .95; letter-spacing: -0.065em; margin: 0 0 10px; }
.tempsMessage p { color: rgba(255,255,255,.78); margin: 0; font-weight: 800; }

@media (max-width: 1000px) {

  .tempsHero { grid-template-columns: 1fr; }
  .saintFigure { min-height: 260px; }
  .tempsBigCounters { grid-template-columns: 1fr; }
  .tempsInsightGrid { grid-template-columns: 1fr; }
  .tempsInsightCard.district { grid-template-columns: 1fr; }
 .dashboardStats, .dashboardChartsGrid { grid-template-columns: 1fr; } .dashboardTopControls { justify-content: flex-start; } }
@media (max-width: 700px) { .kpiCard { padding: 18px; } .tempsDonutLegendRow { grid-template-columns: 12px 1fr auto; } .tempsDonutLegendRow em { display: none; } }

/* Activitats · filtros, contador, imagen y exportación */
.activitiesToolbar {
  padding: 14px;
}

.activitySearchRow {
  display: grid;
  grid-template-columns: 1fr 150px;
  gap: 12px;
  align-items: stretch;
  margin-bottom: 12px;
}

.activitySearchRow input {
  margin-bottom: 0;
}

.resultsCounter {
  background: #111;
  color: #fff;
  border-radius: 16px;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  line-height: 1.05;
  min-height: 48px;
}

.resultsCounter strong {
  font-size: 22px;
  letter-spacing: -0.04em;
}

.resultsCounter span {
  font-size: 11px;
  color: #ddd;
  font-weight: 800;
  text-transform: uppercase;
  margin-top: 3px;
}

.activityFiltersRow {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
}

.selectFilters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-left: auto;
}

.selectFilters label {
  display: flex;
  align-items: center;
  gap: 7px;
  background: #f3f3f1;
  border: 1px solid #ddd;
  border-radius: 999px;
  padding: 5px 8px 5px 12px;
}

.selectFilters label span {
  font-size: 12px;
  font-weight: 900;
  color: #555;
}

.selectFilters select {
  border: 0;
  background: transparent;
  max-width: 210px;
  font-size: 12px;
  font-weight: 800;
  color: #111;
  outline: none;
  cursor: pointer;
}

.emptyList {
  background: #fff;
  border: 1px dashed #ccc;
  border-radius: 20px;
  padding: 22px;
  color: #666;
  text-align: center;
}

.detailTopBar {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  align-items: flex-start;
  margin-bottom: 14px;
}

.detailStatus {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.activityExportControls {
  display: flex;
  align-items: center;
  gap: 6px;
  background: #f3f3f1;
  border: 1px solid #ddd;
  border-radius: 999px;
  padding: 5px;
  flex-shrink: 0;
}

.activityExportControls span {
  font-size: 11px;
  font-weight: 900;
  color: #555;
  padding: 0 5px 0 7px;
  text-transform: uppercase;
}

.activityExportControls button {
  border: 1px solid #ddd;
  background: #fff;
  border-radius: 999px;
  padding: 6px 9px;
  font-size: 11px;
  font-weight: 900;
}

.activityExportControls button:hover {
  background: #111;
  color: #fff;
  border-color: #111;
}

.activityExportControls button:disabled {
  opacity: .45;
  cursor: not-allowed;
}

.heroImageReal {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 20px;
  overflow: hidden;
  background: #efefed;
}

.heroImageReal img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.driveImagePreview {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
}

.heroImageReal a {
  position: absolute;
  right: 12px;
  bottom: 12px;
  background: rgba(255,255,255,.92);
  color: #111;
  border-radius: 999px;
  padding: 8px 11px;
  font-size: 12px;
  font-weight: 900;
  text-decoration: none;
  box-shadow: 0 3px 12px rgba(0,0,0,.12);
}

.activityExportArea {
  background: #fff;
}


.kpiCard.clean { justify-content: center; text-align: left; }
.kpiCard.clean .kpiValue { font-size: 34px; }
.inscriptionsChartsGrid { margin-top: 18px; }
.compactRankList { display: flex; flex-direction: column; gap: 13px; padding: 8px 2px 2px; }
.compactRankRow { display: grid; gap: 7px; }
.compactRankTop { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: center; font-size: 13px; }
.compactRankTop span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #333; font-weight: 700; }
.compactRankTop b { color: #111; }
.compactRankTrack { height: 9px; border-radius: 999px; background: #ededeb; overflow: hidden; }
.compactRankTrack i { display: block; height: 100%; border-radius: 999px; }
.districtOriginMap { display: grid; grid-template-columns: repeat(5, 1fr); grid-template-rows: repeat(4, 78px); gap: 8px; min-height: 330px; }
.originDistrictCell { background: #2f6fdd; color: #fff; border-radius: 18px; padding: 10px; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
.originDistrictCell strong { font-size: 17px; }
.originDistrictCell span { font-size: 23px; font-weight: 900; line-height: 1; }
.originDistrictCell small { font-size: 10px; line-height: 1.05; opacity: .92; }
.originDistrictCell.od1 { grid-column: 3; grid-row: 3; }
.originDistrictCell.od2 { grid-column: 3; grid-row: 2; }
.originDistrictCell.od3 { grid-column: 2; grid-row: 3; }
.originDistrictCell.od4 { grid-column: 1; grid-row: 3; }
.originDistrictCell.od5 { grid-column: 1 / span 2; grid-row: 2; }
.originDistrictCell.od6 { grid-column: 3; grid-row: 1; }
.originDistrictCell.od7 { grid-column: 2 / span 2; grid-row: 1; }
.originDistrictCell.od8 { grid-column: 4; grid-row: 1; }
.originDistrictCell.od9 { grid-column: 4; grid-row: 2; }
.originDistrictCell.od10 { grid-column: 4 / span 2; grid-row: 3; }
.tempsDonutWrap .recharts-wrapper { overflow: visible; }
.tempsDonutWrap svg { overflow: visible; }


.sameDistrictSummary { display: grid; grid-template-columns: 150px 1fr; gap: 18px; align-items: center; margin-bottom: 10px; }
.sameDistrictSummary strong { display: block; font-size: 44px; line-height: 1; letter-spacing: -0.05em; }
.sameDistrictSummary span { display: block; margin-top: 5px; color: #555; font-weight: 800; font-size: 13px; line-height: 1.2; }
.sameDistrictSummary p { margin: 0; color: #666; font-size: 13px; line-height: 1.35; }
.chartCard .chartCard { border: 0; box-shadow: none; padding: 0; margin: 0; background: transparent; min-height: 0; }
.chartCard .chartCard .chartCardHeader { display: none; }
.chartCard .chartCard .detailLink { display: none; }
.chartCard .chartCard .donutCardBody { margin-top: 0; }


.sameDistrictControls { margin-bottom: 14px; }
.sameDistrictControls label { display: grid; gap: 6px; }
.sameDistrictControls span { color: #666; font-size: 12px; font-weight: 800; }
.sameDistrictControls select { width: 100%; border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 11px 12px; font-weight: 800; color: #111; }
.sameDistrictMiniStats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0 14px; }
.sameDistrictMiniStats div { background: #f7f7f5; border: 1px solid #e7e7e2; border-radius: 16px; padding: 10px; }
.sameDistrictMiniStats strong { display: block; font-size: 22px; line-height: 1; letter-spacing: -0.04em; }
.sameDistrictMiniStats span { display: block; color: #666; font-size: 11px; font-weight: 800; margin-top: 5px; line-height: 1.15; }


.spacesLayout { display: grid; grid-template-columns: 430px 1fr; gap: 22px; align-items: start; }
.spacesList { display: flex; flex-direction: column; gap: 12px; max-height: calc(100vh - 280px); overflow: auto; padding-right: 4px; }
.spaceCard { display: grid; grid-template-columns: 88px 1fr; gap: 14px; background: #fff; border: 1px solid #ddd; border-radius: 22px; padding: 14px; text-align: left; transition: .15s ease; }
.spaceCard:hover, .spaceCard.selected { border-color: #111; transform: translateY(-1px); }
.spaceThumb { width: 88px; height: 88px; border-radius: 16px; background: #f0f0ec; overflow: hidden; display: flex; align-items: center; justify-content: center; color: #777; font-size: 11px; text-align: center; }
.spaceThumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.spaceCard h3 { font-size: 16px; margin: 0 0 5px; }
.spaceCard p { margin: 0 0 6px; font-size: 13px; }
.spaceCard small { color: #666; font-weight: 800; }
.spaceDetailPanel { max-height: calc(100vh - 72px); overflow: auto; }
.spaceHero { height: 240px; }
.spaceDescription { white-space: pre-wrap; line-height: 1.45; }
.osmMap { width: 100%; height: 360px; border: 0; border-radius: 22px; margin-top: 16px; background: #f1f1ed; }
.spaceActivityHeader { margin-bottom: 14px; }
.spaceActivityHeader h3 { margin: 0 0 4px; }
.spaceActivityHeader p { margin: 0; }
.clickableRows button strong { display: block; margin-bottom: 4px; }
.clickableRows button span { display: block; color: inherit; font-weight: 500; line-height: 1.25; }
.spaceTimeline { display: flex; flex-direction: column; gap: 10px; }
.spaceTimeline button { display: grid; grid-template-columns: 112px 1fr; gap: 14px; text-align: left; border: 1px solid #eee; background: #fff; border-radius: 16px; padding: 12px; }
.spaceTimeline button:hover { border-color: #111; background: #f7f7f5; }
.spaceTimeline time { font-weight: 900; color: #111; }
.spaceTimeline strong, .spaceTimeline span { display: block; }
.spaceTimeline span { color: #666; margin-top: 4px; }
.spaceWebLinks { display: flex; flex-wrap: wrap; gap: 12px; margin: 12px 0 18px; }
.spaceGalleryPreview { width: 100%; border-radius: 22px; overflow: hidden; background: #f1f1ed; }
.spaceGalleryPreview img { width: 100%; max-height: 260px; object-fit: cover; display: block; }


.spacesSelectFilters { align-items: end; }
.spacesMapLayout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(420px, .65fr); gap: 22px; align-items: start; }
.spacesMapPanel { position: sticky; top: 28px; background: #fff; border: 1px solid #ddd; border-radius: 26px; padding: 14px; box-shadow: 0 1px 0 rgba(0,0,0,.02); }
.spacesMapCanvas { width: 100%; height: calc(100vh - 250px); min-height: 560px; border-radius: 20px; overflow: hidden; background: #f1f1ed; }
.mapHint { display: flex; gap: 6px; align-items: center; color: #666; font-size: 13px; padding: 12px 4px 2px; }
.mapHint strong { color: #111; }
.mapPopup { display: grid; gap: 4px; min-width: 160px; }
.mapPopup strong { font-size: 14px; }
.mapPopup span, .mapPopup small { color: #555; }
.marker-cluster-small, .marker-cluster-medium, .marker-cluster-large { background-color: rgba(47, 111, 221, .18); }
.marker-cluster-small div, .marker-cluster-medium div, .marker-cluster-large div { background-color: rgba(47, 111, 221, .88); color: #fff; font-weight: 900; }


.leaflet-tooltip { border: 0 !important; border-radius: 12px !important; box-shadow: 0 8px 22px rgba(0,0,0,.12) !important; font-weight: 800; line-height: 1.25; padding: 8px 10px !important; }
.leaflet-container { font-family: Montserrat, Arial, sans-serif; }


.spaceMapMarker { background: transparent; border: 0; }
.spaceMapMarker span { display: block; width: 22px; height: 22px; border-radius: 999px; background: #2f6fdd; border: 3px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,.22); }
.spaceMapMarker.selected span { width: 32px; height: 32px; background: #111; border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0,0,0,.32); }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.spacesMapShell { position: relative; }
.mapNoPoints { position: absolute; inset: 18px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.86); border-radius: 18px; color: #666; font-weight: 800; text-align: center; padding: 20px; pointer-events: none; }
.spaceMapMarker { background: transparent; border: 0; }
.spaceMapMarker span { display: block; width: 22px; height: 22px; border-radius: 999px; background: #2f6fdd; border: 3px solid #fff; box-shadow: 0 6px 18px rgba(0,0,0,.22); }
.spaceMapMarker.selected span { width: 32px; height: 32px; background: #111; border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0,0,0,.32); }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.dashboardFilterPanel { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 16px; margin: 0 0 22px; display: grid; gap: 14px; }
.dashboardDateInputs, .dashboardSelectFilters { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
.dashboardDateInputs label, .dashboardSelectFilters label { display: grid; gap: 6px; }
.dashboardDateInputs span, .dashboardSelectFilters span { color: #666; font-size: 12px; font-weight: 800; }
.dashboardDateInputs input, .dashboardSelectFilters select { border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 11px 12px; font-weight: 800; color: #111; min-width: 160px; }
.resetDashboardFilters { border: 1px solid #111; background: #111; color: #fff; border-radius: 14px; padding: 12px 14px; font-weight: 900; }
.todayPill { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 10px 13px; color: #555; font-weight: 800; font-size: 13px; white-space: nowrap; }
.dashboardExtraGrid { margin-top: 18px; }
.districtGapList { display: flex; flex-direction: column; gap: 13px; padding-top: 8px; }
.districtGapHeader { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: center; font-size: 13px; }
.districtGapHeader strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.districtGapHeader span { color: #666; font-weight: 800; font-size: 12px; }
.districtGapBars { display: grid; gap: 5px; }
.districtGapBars i, .districtGapBars b { display: block; height: 8px; border-radius: 999px; }
.districtGapBars i { background: #2f6fdd; }
.districtGapBars b { background: #4aa79c; }


.spacesSelectFilters { align-items: end; }
.spacesMapLayout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(420px, .65fr); gap: 22px; align-items: start; }
.spacesMapPanel { position: sticky; top: 28px; background: #fff; border: 1px solid #ddd; border-radius: 26px; padding: 14px; box-shadow: 0 1px 0 rgba(0,0,0,.02); overflow: hidden; }
.tileMapShell { position: relative; width: 100%; }
.tileMapCanvas { position: relative; width: 100%; height: calc(100vh - 250px); min-height: 560px; border-radius: 20px; overflow: hidden; background: #e9ece8; }
.tileMapInner { position: absolute; left: 50%; top: 50%; width: 920px; height: 600px; transform: translate(-50%, -50%); }
.tileMapTile { position: absolute; width: 256px; height: 256px; user-select: none; pointer-events: none; filter: grayscale(.15) saturate(.72) brightness(1.04); }
.tileMapControls { position: absolute; z-index: 30; top: 12px; left: 12px; display: flex; align-items: center; gap: 6px; background: rgba(255,255,255,.92); border: 1px solid #ddd; border-radius: 999px; padding: 6px; box-shadow: 0 4px 16px rgba(0,0,0,.08); }
.tileMapControls button { width: 30px; height: 30px; border-radius: 999px; border: 1px solid #ddd; background: #fff; font-weight: 900; }
.tileMapControls span { color: #555; font-size: 12px; font-weight: 900; padding: 0 7px 0 2px; }
.tileMapPoint { position: absolute; z-index: 20; border: 3px solid #fff; border-radius: 999px; background: #2f6fdd; color: #fff; box-shadow: 0 8px 22px rgba(0,0,0,.24); display: grid; place-items: center; padding: 0; font-size: 10px; font-weight: 900; cursor: pointer; transition: transform .12s ease, background .12s ease; }
.tileMapPoint:hover { transform: scale(1.18); z-index: 40; background: #111; }
.tileMapPoint.selected { background: #111; transform: scale(1.22); z-index: 50; }
.tileMapPoint span { line-height: 1; }
.mapHint { display: flex; gap: 6px; align-items: center; color: #666; font-size: 13px; padding: 12px 4px 2px; }
.mapHint strong { color: #111; }
.mapNoPoints { position: absolute; inset: 18px; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.88); border-radius: 18px; color: #666; font-weight: 800; text-align: center; padding: 20px; pointer-events: none; z-index: 500; }
.mapEmptyPanel { min-height: 360px; display: flex; flex-direction: column; justify-content: center; }
.mapEmptyPanel h2 { font-size: 28px; }
.mapEmptyPanel p { line-height: 1.45; max-width: 360px; }


.tileMapCanvas.dragging { cursor: grabbing; }
.tileMapCanvas:not(.dragging) { cursor: default; }
.tileMapCtrlHint { position: absolute; z-index: 30; top: 12px; right: 12px; background: rgba(255,255,255,.94); border: 1px solid #ddd; border-radius: 999px; padding: 10px 13px; color: #555; font-size: 12px; font-weight: 800; box-shadow: 0 4px 16px rgba(0,0,0,.08); pointer-events: none; }
.tileMapPoint.cluster { background: #111; border-color: #fff; }
.tileMapPoint.cluster span { font-size: 12px; }


.spacesMapPanel .spacesList,
.spacesMapPanel .spaceCard,
.spacesMapPanel > .spacesList,
.spacesMapPanel > .spaceCard {
  display: none !important;
}

.spacesMapPanel {
  overflow: hidden;
}

.spacesMapPanel .tileMapShell {
  display: block !important;
}


.tileMapControls {
  display: none !important;
}

.tileMapCtrlHint {
  left: 12px;
  right: auto;
}

.tileMapTile {
  filter: grayscale(.08) saturate(.55) brightness(1.05) contrast(.96);
}


.directionGrid { display: grid; grid-template-columns: 420px 1fr; gap: 18px; align-items: start; }
.directionSummary { position: sticky; top: 28px; }
.directionIssueChips { margin-top: 12px; }
.directionIssueList { display: flex; flex-direction: column; gap: 11px; max-height: calc(100vh - 330px); overflow: auto; padding-right: 4px; }
.directionIssueItem { border: 1px solid #e3e3df; background: #fff; border-radius: 18px; padding: 14px; text-align: left; display: grid; grid-template-columns: minmax(0, 1fr) 230px; gap: 14px; transition: .15s ease; }
.directionIssueItem:hover { border-color: #111; transform: translateY(-1px); }
.directionIssueMain h3 { margin: 0 0 5px; font-size: 16px; line-height: 1.2; }
.directionIssueMain p { margin: 0; font-size: 13px; }
.directionIssueTags { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; align-content: flex-start; }
.directionIssueTags span { background: #fff0d6; border: 1px solid #f0d7a5; color: #8a5700; border-radius: 999px; padding: 5px 8px; font-size: 11px; font-weight: 900; }
.directionToolbar { margin-bottom: 18px; }


.dataScopeControl { background: #111; color: #fff; border-radius: 22px; padding: 12px 14px; margin-bottom: 22px; display: flex; justify-content: space-between; gap: 14px; align-items: center; }
.dataScopeControl span { display: block; color: rgba(255,255,255,.62); font-size: 11px; font-weight: 900; text-transform: uppercase; letter-spacing: .06em; }
.dataScopeControl strong { display: block; font-size: 18px; letter-spacing: -0.03em; }
.dataScopeButtons { display: flex; flex-wrap: wrap; gap: 8px; }
.dataScopeButtons button { border: 1px solid rgba(255,255,255,.25); background: rgba(255,255,255,.08); color: #fff; border-radius: 999px; padding: 8px 11px; font-size: 12px; font-weight: 900; }
.dataScopeButtons button.active { background: #fff; color: #111; border-color: #fff; }
.directionSecondaryStats { margin-top: -10px; }


.agendaView { display: grid; gap: 18px; }
.agendaHero { background: #111; color: #fff; border-radius: 28px; padding: 24px; display: flex; justify-content: space-between; gap: 22px; align-items: center; }
.agendaHero h2 { font-size: 31px; margin: 0 0 8px; }
.agendaHero p { color: rgba(255,255,255,.68); margin: 0; }
.agendaHeroStats { display: grid; grid-template-columns: repeat(3, 110px); gap: 10px; }
.agendaHeroStats div { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16); border-radius: 20px; padding: 14px; }
.agendaHeroStats strong { display: block; font-size: 31px; line-height: 1; letter-spacing: -0.04em; }
.agendaHeroStats span { display: block; color: rgba(255,255,255,.66); margin-top: 6px; font-size: 12px; font-weight: 900; }
.agendaAlerts { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; }
.agendaAlert { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 14px; }
.agendaAlert strong { display: block; font-size: 28px; line-height: 1; letter-spacing: -0.04em; }
.agendaAlert span { display: block; color: #666; margin-top: 6px; font-size: 12px; font-weight: 800; line-height: 1.15; }
.agendaAlert.critical { background: #fff0e9; border-color: #f1c8b8; }
.agendaAlert.review { background: #fff7e6; border-color: #f0d7a5; }
.agendaAlert.ok { background: #eaf7ee; border-color: #bfe2c9; }
.agendaGrid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; align-items: start; }
.agendaSection { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 18px; }
.agendaSectionHeader { display: flex; justify-content: space-between; gap: 12px; align-items: center; border-bottom: 1px solid #eee; padding-bottom: 12px; margin-bottom: 12px; }
.agendaSectionHeader div { display: flex; align-items: center; gap: 9px; }
.agendaSectionHeader h2 { margin: 0; font-size: 20px; }
.agendaItems { display: flex; flex-direction: column; gap: 10px; max-height: 560px; overflow: auto; padding-right: 4px; }
.agendaItem { display: grid; grid-template-columns: 62px 1fr; gap: 12px; width: 100%; border: 1px solid #eee; background: #fff; border-radius: 18px; padding: 12px; text-align: left; transition: .15s ease; }
.agendaItem:hover { border-color: #111; transform: translateY(-1px); }
.agendaItem time { font-weight: 950; font-size: 16px; letter-spacing: -0.03em; color: #111; padding-top: 3px; }
.agendaItem.critical { border-left: 5px solid #e35d3d; }
.agendaItem.review { border-left: 5px solid #e0a12a; }
.agendaItem.ok { border-left: 5px solid #38a35a; }
.agendaItemMain h3 { margin: 0 0 5px; font-size: 15px; line-height: 1.2; }
.agendaItemMain p { margin: 0; font-size: 12px; }
.agendaStatus { display: inline-flex; align-items: center; border-radius: 999px; padding: 5px 9px; font-size: 12px; font-weight: 900; }
.agendaStatus.critical { background: #fff0e9; color: #a63b20; }
.agendaStatus.review { background: #fff7e6; color: #8a5700; }
.agendaStatus.ok { background: #eaf7ee; color: #146c2e; }
.agendaMeta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; color: #666; font-size: 12px; font-weight: 800; }
.agendaIssueTags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
.agendaIssueTags span { background: #fff0d6; border: 1px solid #f0d7a5; color: #8a5700; border-radius: 999px; padding: 5px 8px; font-size: 11px; font-weight: 900; }


.weeklyProgramView { display: grid; gap: 18px; }
.weeklyProgramControls { background: #fff; border: 1px solid #ddd; border-radius: 24px; padding: 18px; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 16px; align-items: end; }
.weeklyProgramControls h2 { margin: 0 0 6px; font-size: 28px; }
.weeklyProgramControls p { margin: 0; }
.weeklyProgramActions { display: flex; flex-wrap: wrap; gap: 8px; align-items: end; justify-content: flex-end; }
.weeklyProgramActions button, .weeklyExportButtons button { border: 1px solid #ddd; background: #fff; border-radius: 999px; padding: 10px 12px; font-size: 12px; font-weight: 900; }
.weeklyProgramActions button:hover, .weeklyExportButtons button:hover { background: #111; color: #fff; border-color: #111; }
.weeklyProgramActions label { display: grid; gap: 5px; }
.weeklyProgramActions label span { color: #666; font-size: 11px; font-weight: 900; text-transform: uppercase; }
.weeklyProgramActions input { border: 1px solid #ddd; background: #f7f7f5; border-radius: 14px; padding: 10px 12px; font-weight: 800; }
.weeklyExportButtons { display: flex; gap: 7px; align-items: center; justify-content: flex-end; }
.weeklyProgramExportArea { background: #f7f7f5; border-radius: 28px; padding: 24px; border: 1px solid #ddd; }
.weeklyProgramHeader { background: #111; color: #fff; border-radius: 24px; padding: 22px; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 22px; align-items: center; margin-bottom: 16px; }
.weeklyProgramHeader .brand { color: #fff; margin: 0; }
.weeklyProgramHeader h1 { color: #fff; font-size: 38px; }
.weeklyProgramHeader p { color: rgba(255,255,255,.7); margin: 4px 0 0; }
.weeklyProgramKpis { display: grid; grid-template-columns: repeat(3, 96px); gap: 8px; }
.weeklyProgramKpis div { background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.16); border-radius: 18px; padding: 13px; }
.weeklyProgramKpis strong { display: block; font-size: 28px; line-height: 1; letter-spacing: -0.04em; }
.weeklyProgramKpis span { display: block; color: rgba(255,255,255,.68); font-size: 11px; font-weight: 900; margin-top: 5px; }
.weeklyProgramSummary { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 16px; }
.compactPills { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 14px; }
.compactPills > strong { display: block; margin-bottom: 9px; }
.compactPills div { display: flex; flex-wrap: wrap; gap: 6px; }
.compactPills span { background: #efefed; border-radius: 999px; padding: 6px 9px; font-size: 11px; font-weight: 900; color: #555; }
.weeklyDaysGrid { display: grid; grid-template-columns: repeat(7, minmax(190px, 1fr)); gap: 10px; align-items: stretch; }
.weeklyDayCard { background: #fff; border: 1px solid #ddd; border-radius: 20px; padding: 12px; min-height: 360px; }
.weeklyDayHeader { border-bottom: 1px solid #eee; padding-bottom: 10px; margin-bottom: 10px; }
.weeklyDayHeader strong { display: block; font-size: 14px; line-height: 1.2; }
.weeklyDayHeader span { display: block; color: #666; font-size: 12px; font-weight: 800; margin-top: 3px; }
.weeklyDayItems { display: flex; flex-direction: column; gap: 8px; }
.weeklyProgramItem { border: 1px solid #eee; background: #fafafa; border-radius: 14px; padding: 9px; display: grid; grid-template-columns: 42px 1fr; gap: 8px; text-align: left; }
.weeklyProgramItem:hover { border-color: #111; background: #fff; }
.weeklyProgramItem time { font-weight: 950; font-size: 12px; letter-spacing: -0.03em; }
.weeklyProgramItem h3 { font-size: 12px; line-height: 1.15; margin: 0 0 4px; }
.weeklyProgramItem p { font-size: 11px; line-height: 1.2; margin: 0 0 4px; }
.weeklyProgramItem small { color: #777; font-size: 10px; line-height: 1.2; display: block; }
.weeklyEmpty { background: #f3f3f1; color: #777; border-radius: 14px; padding: 12px; font-size: 12px; font-weight: 800; text-align: center; }


.barcelonaLivePanel { background: #fff; border: 1px solid #ddd; border-radius: 28px; padding: 20px; margin-bottom: 22px; }
.barcelonaLiveHeader { display: flex; justify-content: space-between; gap: 18px; align-items: flex-start; margin-bottom: 16px; }
.barcelonaLiveHeader h2 { margin: 0 0 6px; font-size: 30px; letter-spacing: -0.04em; }
.barcelonaLiveHeader p { margin: 0; color: #666; }
.liveNowBadge { background: #111; color: #fff; border-radius: 20px; padding: 14px 18px; min-width: 120px; text-align: right; }
.liveNowBadge span { display: block; color: rgba(255,255,255,.65); font-size: 11px; font-weight: 900; text-transform: uppercase; }
.liveNowBadge strong { display: block; font-size: 26px; line-height: 1; letter-spacing: -0.04em; margin-top: 5px; }
.liveKpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
.liveKpis div { background: #f7f7f5; border: 1px solid #eee; border-radius: 20px; padding: 15px; }
.liveKpis strong { display: block; font-size: 32px; line-height: 1; letter-spacing: -0.05em; }
.liveKpis span { display: block; color: #666; font-size: 12px; font-weight: 900; margin-top: 6px; }
.liveContentGrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, .8fr) minmax(0, 1fr); gap: 14px; }
.liveBlock { border: 1px solid #eee; background: #fafafa; border-radius: 22px; padding: 15px; min-height: 230px; }
.liveBlock.featured { background: #111; color: #fff; }
.liveBlockHeader { display: flex; justify-content: space-between; gap: 10px; align-items: center; margin-bottom: 11px; }
.liveBlockHeader h3 { margin: 0; font-size: 18px; }
.liveList { display: flex; flex-direction: column; gap: 9px; }
.liveMiniCard { display: grid; grid-template-columns: 50px 1fr; gap: 10px; border: 1px solid #eee; background: #fff; border-radius: 16px; padding: 11px; }
.liveMiniCard time { font-weight: 950; font-size: 14px; letter-spacing: -0.03em; }
.liveMiniCard h4 { margin: 0 0 4px; font-size: 13px; line-height: 1.2; }
.liveMiniCard p { margin: 0 0 3px; color: #555; font-size: 12px; }
.liveMiniCard small { color: #777; font-size: 11px; font-weight: 800; }
.nextActivityCard { display: grid; gap: 9px; }
.nextActivityCard time { display: inline-flex; width: fit-content; background: #fff; color: #111; border-radius: 999px; padding: 8px 11px; font-size: 18px; font-weight: 950; letter-spacing: -0.04em; }
.nextActivityCard h3 { margin: 0; font-size: 24px; line-height: 1.1; color: #fff; }
.nextActivityCard p { margin: 0; color: rgba(255,255,255,.72); }
.nextActivityCard .agendaMeta { color: rgba(255,255,255,.75); }
.liveEmpty { background: #fff; border: 1px dashed #ddd; border-radius: 16px; padding: 18px; color: #666; font-weight: 800; }
.liveBlock.featured .liveEmpty { background: rgba(255,255,255,.08); border-color: rgba(255,255,255,.18); color: rgba(255,255,255,.7); }


:root {
  --cma-cool-sky: #5AA9E6;
  --cma-sky-blue: #7FC8F8;
  --cma-bright-snow: #F9F9F9;
  --cma-royal-gold: #FFE45E;
  --cma-rose-kiss: #FF6392;
  --cma-ink: #111111;
  --cma-soft-border: #dedede;
}

body {
  background:
    radial-gradient(circle at 12% 8%, rgba(127, 200, 248, .22), transparent 26%),
    radial-gradient(circle at 88% 3%, rgba(255, 99, 146, .16), transparent 24%),
    radial-gradient(circle at 70% 88%, rgba(255, 228, 94, .17), transparent 26%),
    var(--cma-bright-snow);
}

.sidebar {
  background: rgba(255,255,255,.86);
  backdrop-filter: blur(18px);
}

.sidebar nav button.active {
  background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-sky-blue));
  color: #fff;
}

.sidebar nav button:hover {
  background: rgba(90, 169, 230, .12);
}

.kpiIcon.blue { background: rgba(90,169,230,.22); color: #1f78b7; }
.kpiIcon.green { background: rgba(185,251,192,.42); color: #23703a; }
.kpiIcon.purple { background: rgba(205,180,219,.42); color: #6f4c84; }
.kpiIcon.yellow { background: rgba(255,228,94,.42); color: #8a6a00; }
.kpiIcon.peach { background: rgba(255,99,146,.22); color: #b72d61; }

.resultsCounter,
.dateRangePill,
.todayPill,
.chartTotal,
.badge,
.liveNowBadge,
.dataScopeControl,
.agendaHero,
.weeklyProgramHeader {
  box-shadow: 0 8px 26px rgba(90,169,230,.08);
}

.resultsCounter {
  background: #111;
  color: #fff;
}

.chips button.selected,
.tabs button.active,
.exportButtons button:hover,
.weeklyProgramActions button:hover,
.weeklyExportButtons button:hover,
.activityExportControls button:hover {
  background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-rose-kiss));
  color: #fff;
  border-color: transparent;
}

.chartCard,
.kpiCard,
.toolbar,
.panel,
.spaceCard,
.agendaSection,
.weeklyProgramControls,
.weeklyProgramExportArea,
.barcelonaLivePanel,
.dashboardFilterPanel {
  border-color: rgba(17,17,17,.10);
  box-shadow: 0 10px 28px rgba(17,17,17,.035);
}

.chartCardHeader .chartTitle span {
  background: rgba(127,200,248,.18);
  color: #1f78b7;
  border-radius: 999px;
  width: 30px;
  height: 30px;
  display: inline-grid;
  place-items: center;
}

.barcelonaLivePanel {
  background:
    linear-gradient(135deg, rgba(255,255,255,.96), rgba(249,249,249,.96)),
    radial-gradient(circle at 10% 0%, rgba(127,200,248,.22), transparent 32%),
    radial-gradient(circle at 100% 12%, rgba(255,99,146,.16), transparent 30%);
}

.liveNowBadge,
.dataScopeControl,
.agendaHero,
.weeklyProgramHeader,
.liveBlock.featured {
  background:
    radial-gradient(circle at 12% 20%, rgba(90,169,230,.36), transparent 34%),
    radial-gradient(circle at 90% 5%, rgba(255,99,146,.32), transparent 31%),
    #111;
}

.liveKpis div:nth-child(1),
.agendaAlert.ok,
.compactPills span:nth-child(4n+1) {
  background: rgba(90,169,230,.14);
}

.liveKpis div:nth-child(2),
.compactPills span:nth-child(4n+2) {
  background: rgba(127,200,248,.18);
}

.liveKpis div:nth-child(3),
.agendaAlert.review,
.compactPills span:nth-child(4n+3) {
  background: rgba(255,228,94,.22);
}

.liveKpis div:nth-child(4),
.agendaAlert.critical,
.compactPills span:nth-child(4n+4) {
  background: rgba(255,99,146,.16);
}

.tileMapPoint {
  background: var(--cma-rose-kiss);
}

.tileMapPoint.cluster {
  background: var(--cma-cool-sky);
}

.compactRankTrack i,
.districtGapBars i {
  background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-sky-blue)) !important;
}

.districtGapBars b {
  background: linear-gradient(90deg, var(--cma-royal-gold), var(--cma-rose-kiss)) !important;
}

.agendaStatus.critical,
.directionIssueTags span,
.agendaIssueTags span {
  background: rgba(255,99,146,.14);
  border-color: rgba(255,99,146,.28);
  color: #9f1f50;
}

.agendaStatus.review {
  background: rgba(255,228,94,.24);
  color: #7d6200;
}

.agendaStatus.ok {
  background: rgba(185,251,192,.38);
  color: #1e6b36;
}

.weeklyProgramItem:hover,
.agendaItem:hover,
.directionIssueItem:hover,
.spaceCard:hover {
  border-color: var(--cma-cool-sky);
  box-shadow: 0 10px 24px rgba(90,169,230,.13);
}

.weeklyProgramHeader .brand,
.agendaHero .eyebrow,
.barcelonaLivePanel .eyebrow {
  color: #fff;
}


.barcelona2026Welcome {
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(circle at 12% 20%, rgba(255,228,94,.55), transparent 26%),
    radial-gradient(circle at 88% 10%, rgba(255,99,146,.34), transparent 30%),
    linear-gradient(135deg, #5AA9E6, #7FC8F8);
  color: #fff;
  border-radius: 30px;
  padding: 26px;
  margin-bottom: 22px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(300px, .6fr);
  gap: 22px;
  align-items: center;
  box-shadow: 0 18px 42px rgba(90,169,230,.22);
}

.barcelona2026Welcome::after {
  content: "";
  position: absolute;
  inset: -80px -120px auto auto;
  width: 260px;
  height: 260px;
  border-radius: 999px;
  background: rgba(255,255,255,.2);
  filter: blur(4px);
}

.barcelona2026Welcome h2 {
  position: relative;
  margin: 0 0 9px;
  color: #fff;
  font-size: clamp(30px, 4vw, 52px);
  line-height: .95;
  letter-spacing: -0.06em;
}

.barcelona2026Welcome p {
  position: relative;
  margin: 0;
  color: rgba(255,255,255,.86);
  font-size: 16px;
  line-height: 1.35;
}

.barcelona2026Welcome p strong {
  color: #fff;
}

.welcomeNext {
  position: relative;
  background: rgba(255,255,255,.18);
  border: 1px solid rgba(255,255,255,.3);
  border-radius: 24px;
  padding: 18px;
  backdrop-filter: blur(12px);
}

.welcomeNext span {
  display: block;
  color: rgba(255,255,255,.72);
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .06em;
  margin-bottom: 8px;
}

.welcomeNext strong {
  display: block;
  font-size: 21px;
  line-height: 1.12;
  letter-spacing: -0.035em;
}

.welcomeNext small {
  display: block;
  color: rgba(255,255,255,.76);
  margin-top: 10px;
  font-weight: 800;
}


.catalogLayout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(440px, .55fr); gap: 22px; align-items: start; }
.catalogGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 16px; }
.catalogCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 26px; overflow: hidden; text-align: left; display: flex; flex-direction: column; min-height: 430px; box-shadow: 0 10px 28px rgba(17,17,17,.035); transition: .16s ease; }
.catalogCard:hover, .catalogCard.selected { transform: translateY(-2px); border-color: var(--cma-cool-sky); box-shadow: 0 16px 34px rgba(90,169,230,.16); }
.catalogImage { height: 170px; background: linear-gradient(135deg, rgba(90,169,230,.18), rgba(255,99,146,.12)); display: grid; place-items: center; color: #777; font-weight: 900; }
.catalogImage img { width: 100%; height: 100%; object-fit: cover; display: block; }
.catalogBody { padding: 16px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
.catalogBody h3 { margin: 0; font-size: 19px; line-height: 1.08; letter-spacing: -0.035em; }
.catalogBody p { margin: 0; color: #555; font-size: 13px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.catalogMeta { display: grid; gap: 5px; color: #666; font-size: 12px; font-weight: 800; margin-top: auto; }
.catalogFooter { border-top: 1px solid #eee; padding-top: 11px; display: flex; justify-content: space-between; gap: 12px; align-items: center; font-size: 12px; color: #666; font-weight: 900; }
.catalogFooter strong { color: var(--cma-rose-kiss); }


body, button, input, select, textarea { font-family: Montserrat, Arial, sans-serif; }

.tempsHero { position: relative; display: grid; grid-template-columns: 220px minmax(0, 1fr) 220px; gap: 22px; align-items: stretch; background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 34px; padding: 24px; box-shadow: 0 12px 34px rgba(17,17,17,.04); overflow: hidden; }
.tempsHero::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle at 15% 10%, rgba(127,200,248,.18), transparent 28%), radial-gradient(circle at 86% 18%, rgba(255,99,146,.12), transparent 30%), radial-gradient(circle at 50% 90%, rgba(255,228,94,.18), transparent 34%); pointer-events: none; }
.saintFigure { position: relative; z-index: 1; border: 1px solid #e7e7e2; background: rgba(255,255,255,.7); border-radius: 28px; padding: 18px; display: flex; flex-direction: column; justify-content: space-between; min-height: 360px; }
.saintFigure strong { display: block; font-size: 18px; letter-spacing: -0.04em; }
.saintFigure span { color: #666; font-size: 12px; font-weight: 800; }
.saintDrawing { position: relative; height: 270px; filter: grayscale(1); opacity: .78; }
.saintDrawing * { position: absolute; left: 50%; transform: translateX(-50%); border: 3px solid #111; }
.saintHalo { top: 12px; width: 96px; height: 96px; border-radius: 999px; border-width: 2px; }
.saintHead { top: 56px; width: 54px; height: 62px; border-radius: 45%; background: #fff; }
.saintBody { top: 122px; width: 96px; height: 128px; border-radius: 48px 48px 16px 16px; background: #fff; }
.saintCape { top: 132px; width: 150px; height: 126px; border-radius: 80px 80px 18px 18px; border-top-color: transparent; background: transparent; }
.saintPalm { top: 72px; left: 68%; width: 4px; height: 160px; border-width: 0 0 0 3px; transform: rotate(-18deg); }
.saintPalm::after { content: ""; position: absolute; top: -4px; left: -28px; width: 58px; height: 42px; border: 2px solid #111; border-bottom: 0; border-radius: 100% 100% 0 0; transform: rotate(24deg); }
.tempsCenter { position: relative; z-index: 1; text-align: center; display: flex; flex-direction: column; justify-content: center; padding: 26px; }
.tempsCenter h2 { font-size: clamp(92px, 14vw, 190px); line-height: .8; margin: 0; letter-spacing: -0.09em; color: #111; }
.tempsCenter > span { color: #555; font-size: 18px; font-weight: 900; margin-top: 12px; }
.tempsProgress { height: 18px; background: #efefed; border-radius: 999px; overflow: hidden; margin: 32px 0 12px; border: 1px solid #ddd; }
.tempsProgress i { display: block; height: 100%; background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-royal-gold), var(--cma-rose-kiss)); border-radius: inherit; }
.tempsDates { display: flex; justify-content: space-between; gap: 12px; color: #777; font-weight: 900; font-size: 12px; text-transform: uppercase; }
.tempsDates strong { color: #111; }
.tempsBigCounters { display: grid; grid-template-columns: 1.35fr 1fr 1fr 1fr; gap: 14px; margin: 18px 0; }
.tempsCounterCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 28px; padding: 20px; box-shadow: 0 10px 28px rgba(17,17,17,.035); min-height: 190px; display: flex; flex-direction: column; justify-content: space-between; }
.tempsCounterCard.main { background: radial-gradient(circle at 10% 10%, rgba(255,228,94,.42), transparent 34%), radial-gradient(circle at 90% 30%, rgba(127,200,248,.35), transparent 34%), #111; color: #fff; }
.tempsCounterCard span { color: #666; font-size: 12px; font-weight: 950; text-transform: uppercase; letter-spacing: .05em; }
.tempsCounterCard.main span, .tempsCounterCard.main p { color: rgba(255,255,255,.72); }
.tempsCounterCard strong { display: block; font-size: clamp(48px, 7vw, 92px); line-height: .85; letter-spacing: -0.08em; }
.tempsCounterCard p { margin: 0; color: #666; font-weight: 700; }
.tempsInsightGrid { display: grid; grid-template-columns: 1.45fr 1fr 1fr; gap: 14px; }
.tempsInsightCard { background: #fff; border: 1px solid rgba(17,17,17,.10); border-radius: 28px; padding: 20px; min-height: 260px; box-shadow: 0 10px 28px rgba(17,17,17,.035); }
.tempsInsightCard h2 { font-size: 32px; line-height: 1; letter-spacing: -0.055em; margin: 0 0 10px; }
.tempsInsightCard p { margin: 0; }
.tempsInsightCard.district { display: grid; grid-template-columns: .9fr 1.1fr; gap: 18px; align-items: center; }
.tempsMiniMap { height: 250px; display: grid; grid-template-columns: repeat(4, 1fr); grid-template-rows: repeat(5, 1fr); gap: 6px; transform: rotate(-2deg); }
.tempsMapCell { border: 1px solid #ddd; background: #f4f4f0; border-radius: 12px; display: grid; place-items: center; padding: 4px; text-align: center; color: #999; font-size: 8px; font-weight: 900; line-height: 1; }
.tempsMapCell.active { background: linear-gradient(135deg, var(--cma-cool-sky), var(--cma-rose-kiss)); color: #fff; border-color: transparent; box-shadow: 0 12px 28px rgba(90,169,230,.24); transform: scale(1.08); }
.tm-d1 { grid-column: 2; grid-row: 4; } .tm-d2 { grid-column: 2 / 4; grid-row: 3; } .tm-d3 { grid-column: 1 / 3; grid-row: 5; } .tm-d4 { grid-column: 1; grid-row: 4; } .tm-d5 { grid-column: 1 / 3; grid-row: 2; } .tm-d6 { grid-column: 3; grid-row: 2; } .tm-d7 { grid-column: 2 / 4; grid-row: 1; } .tm-d8 { grid-column: 4; grid-row: 1 / 3; } .tm-d9 { grid-column: 4; grid-row: 3; } .tm-d10 { grid-column: 4; grid-row: 4 / 6; }
.tempsMessage { margin-top: 18px; background: radial-gradient(circle at 12% 20%, rgba(255,228,94,.34), transparent 30%), linear-gradient(135deg, #5AA9E6, #7FC8F8); color: #fff; border-radius: 30px; padding: 26px; }
.tempsMessage h2 { color: #fff; font-size: clamp(28px, 4vw, 54px); line-height: .95; letter-spacing: -0.065em; margin: 0 0 10px; }
.tempsMessage p { color: rgba(255,255,255,.78); margin: 0; font-weight: 800; }

@media (max-width: 1000px) {

  .tempsHero { grid-template-columns: 1fr; }
  .saintFigure { min-height: 260px; }
  .tempsBigCounters { grid-template-columns: 1fr; }
  .tempsInsightGrid { grid-template-columns: 1fr; }
  .tempsInsightCard.district { grid-template-columns: 1fr; }

  .activitySearchRow {
    grid-template-columns: 1fr;
  }

  .resultsCounter {
    align-items: flex-start;
  }

  .activityFiltersRow {
    align-items: stretch;
  }

  .selectFilters {
    width: 100%;
    margin-left: 0;
  }

  .selectFilters label {
    width: 100%;
    justify-content: space-between;
  }

  .selectFilters select {
    max-width: 100%;
  }

  .detailTopBar {
    flex-direction: column;
  }

  .activityExportControls {
    align-self: flex-start;
  }
}


/* Temps de Capitalitat V2 visual */
.tempsHero,
.tempsBigCounters,
.tempsInsightGrid,
.tempsMessage {
  display: none !important;
}

.tempsV2Hero {
  position: relative;
  min-height: 460px;
  background:
    radial-gradient(circle at 10% 12%, rgba(90,169,230,.18), transparent 28%),
    radial-gradient(circle at 92% 15%, rgba(255,99,146,.14), transparent 30%),
    radial-gradient(circle at 52% 90%, rgba(255,228,94,.16), transparent 36%),
    #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 34px;
  overflow: hidden;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr) 260px;
  align-items: stretch;
  box-shadow: 0 18px 46px rgba(17,17,17,.045);
}

.tempsSaintImage {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: grayscale(1) contrast(1.06);
  opacity: .84;
  mix-blend-mode: multiply;
}

.tempsSaintImage.left {
  object-position: center;
  mask-image: linear-gradient(90deg, black 62%, transparent 100%);
}

.tempsSaintImage.right {
  object-position: center;
  mask-image: linear-gradient(270deg, black 62%, transparent 100%);
}

.tempsV2Center {
  position: relative;
  z-index: 2;
  text-align: center;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 38px 10px;
}

.tempsV2Center .eyebrow {
  color: #b34565;
  font-weight: 950;
}

.tempsV2Center h2 {
  margin: 0;
  font-size: clamp(112px, 16vw, 230px);
  line-height: .78;
  letter-spacing: -0.105em;
  color: #111;
}

.tempsV2Center > strong {
  display: block;
  margin-top: 12px;
  color: #333;
  font-size: 18px;
  letter-spacing: -0.02em;
}

.tempsV2Progress {
  height: 18px;
  width: min(720px, 90%);
  margin: 34px auto 12px;
  border-radius: 999px;
  background: #efefed;
  border: 1px solid rgba(17,17,17,.10);
  overflow: hidden;
}

.tempsV2Progress i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, var(--cma-cool-sky), var(--cma-royal-gold), var(--cma-rose-kiss));
  box-shadow: 0 8px 24px rgba(255,99,146,.22);
}

.tempsV2Dates {
  width: min(720px, 90%);
  margin: 0 auto;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: #777;
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
}

.tempsV2Dates b {
  color: #111;
}

.tempsV2Counters {
  display: grid;
  grid-template-columns: 1.35fr 1fr 1fr 1fr;
  gap: 14px;
  margin: 18px 0;
}

.tempsV2Counter {
  min-height: 200px;
  background:
    radial-gradient(circle at 86% 85%, rgba(90,169,230,.13), transparent 34%),
    #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 28px;
  padding: 22px;
  box-shadow: 0 12px 30px rgba(17,17,17,.035);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.tempsV2Counter.dark {
  background:
    radial-gradient(circle at 86% 35%, rgba(90,169,230,.28), transparent 32%),
    #111;
  color: #fff;
}

.tempsV2Counter span {
  color: #666;
  font-size: 12px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .05em;
}

.tempsV2Counter.dark span,
.tempsV2Counter.dark p {
  color: rgba(255,255,255,.76);
}

.tempsV2Counter strong {
  display: block;
  font-size: clamp(52px, 7vw, 96px);
  line-height: .82;
  letter-spacing: -0.09em;
}

.tempsV2Counter p {
  margin: 0;
  color: #666;
  font-size: 13px;
  font-weight: 800;
  line-height: 1.25;
}

.tempsV2MainGrid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(340px, .65fr);
  gap: 14px;
  margin-bottom: 18px;
}

.tempsV2MapCard {
  background: #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 30px;
  padding: 22px;
  display: grid;
  grid-template-columns: .42fr .58fr;
  gap: 18px;
  align-items: center;
  min-height: 460px;
  box-shadow: 0 12px 30px rgba(17,17,17,.035);
}

.tempsV2MapText h2 {
  font-size: clamp(34px, 4.5vw, 64px);
  line-height: .9;
  letter-spacing: -0.07em;
  margin: 0 0 12px;
}

.tempsV2MapText p {
  margin: 0;
  font-size: 14px;
  line-height: 1.35;
}

.tempsV2MapImageWrap {
  width: 100%;
  aspect-ratio: 1.35 / 1;
  border-radius: 26px;
  overflow: hidden;
  background: #f4f4f0;
}

.tempsV2MapImageWrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transform: scale(1.02);
}

.tempsV2SideCards {
  display: grid;
  gap: 14px;
}

.tempsV2InsightCard {
  background: #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 30px;
  padding: 22px;
  box-shadow: 0 12px 30px rgba(17,17,17,.035);
  min-height: 223px;
}

.tempsV2InsightCard h2 {
  font-size: clamp(26px, 3vw, 44px);
  line-height: .95;
  letter-spacing: -0.065em;
  margin: 0 0 12px;
}

.tempsV2InsightCard p {
  margin: 0;
}

.tempsV2Quote {
  background:
    radial-gradient(circle at 10% 20%, rgba(255,228,94,.24), transparent 30%),
    linear-gradient(135deg, #5AA9E6, #7FC8F8);
  color: #fff;
  border-radius: 32px;
  padding: 26px;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 28px;
}

.tempsV2Quote div {
  display: flex;
  gap: 18px;
  align-items: flex-start;
}

.tempsV2Quote span {
  font-size: 76px;
  line-height: .8;
  color: rgba(255,255,255,.55);
}

.tempsV2Quote h2 {
  color: #fff;
  font-size: clamp(28px, 4vw, 56px);
  line-height: .95;
  letter-spacing: -0.07em;
  margin: 0;
}

.tempsV2Quote p {
  color: rgba(255,255,255,.78);
  margin: 0;
  font-size: 12px;
  font-weight: 900;
  white-space: nowrap;
}

@media (max-width: 1000px) {
  .tempsV2Hero {
    grid-template-columns: 1fr;
  }

  .tempsSaintImage {
    display: none;
  }

  .tempsV2Counters,
  .tempsV2MainGrid,
  .tempsV2MapCard {
    grid-template-columns: 1fr;
  }

  .tempsV2Quote {
    flex-direction: column;
    align-items: flex-start;
  }

  .tempsV2Quote p {
    white-space: normal;
  }
}


/* Temps de Capitalitat V3 · interacció i jajas elegants */
.tempsInteractiveHero {
  cursor: crosshair;
}

.tempsConfettiLayer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 6;
  overflow: hidden;
}

.tempsConfettiLayer i {
  position: absolute;
  width: 9px;
  height: 14px;
  border-radius: 3px;
  opacity: .95;
  animation-name: tempsConfettiFall;
  animation-timing-function: cubic-bezier(.22,.8,.28,1);
  animation-fill-mode: forwards;
}

@keyframes tempsConfettiFall {
  0% {
    opacity: 1;
    translate: 0 0;
    scale: 1;
  }
  100% {
    opacity: 0;
    translate: calc((50vw - 50%) * .08) 130px;
    scale: .4;
  }
}

.tempsDaysButton {
  border: 0;
  background: transparent;
  font: inherit;
  font-size: clamp(112px, 16vw, 230px);
  line-height: .78;
  letter-spacing: -0.105em;
  color: #111;
  font-weight: 950;
  cursor: pointer;
  padding: 0;
  transition: transform .18s ease, filter .18s ease;
}

.tempsDaysButton:hover {
  transform: scale(1.035) rotate(-1deg);
  filter: drop-shadow(0 20px 28px rgba(255,99,146,.20));
}

.tempsV2Counter.interactive,
.tempsV2InsightCard.interactive {
  border: 1px solid rgba(17,17,17,.10);
  text-align: left;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease;
}

.tempsV2Counter.interactive:hover,
.tempsV2InsightCard.interactive:hover {
  transform: translateY(-4px);
  border-color: rgba(90,169,230,.42);
  box-shadow: 0 18px 42px rgba(90,169,230,.14);
}

.tempsV2Counter.interactive::after,
.tempsV2InsightCard.interactive::after {
  content: "clic";
  position: absolute;
  right: 14px;
  top: 14px;
  background: rgba(17,17,17,.06);
  color: #555;
  border-radius: 999px;
  padding: 6px 9px;
  font-size: 10px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .05em;
}

.tempsV2Counter.dark.interactive::after {
  background: rgba(255,255,255,.14);
  color: rgba(255,255,255,.72);
}

.tempsSparkline {
  position: absolute;
  right: 18px;
  bottom: 14px;
  width: 45%;
  height: 58px;
  opacity: .82;
  overflow: visible;
}

.tempsSparkline path {
  fill: none;
  stroke: currentColor;
  stroke-width: 5;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 250;
  stroke-dashoffset: 250;
  animation: tempsDrawLine 1.8s ease forwards;
}

.tempsV2Counter:hover .tempsSparkline path {
  animation: tempsDrawLine .9s ease forwards;
}

@keyframes tempsDrawLine {
  to { stroke-dashoffset: 0; }
}

.tempsSparkline.blue { color: #5AA9E6; }
.tempsSparkline.yellow { color: #E9A90D; }
.tempsSparkline.pink { color: #FF6392; }
.tempsSparkline.green { color: #48A868; }

.interactiveMap {
  transition: transform .2s ease, box-shadow .2s ease;
}

.interactiveMap:hover {
  transform: translateY(-3px);
  box-shadow: 0 20px 52px rgba(255,99,146,.12);
}

.interactiveMap:hover .tempsV2MapImageWrap img {
  transform: scale(1.055);
}

.tempsV2MapImageWrap img {
  transition: transform .45s ease;
}

.tempsV2Quote {
  transition: background .25s ease, transform .18s ease;
}

.tempsV2Quote.blue {
  background:
    radial-gradient(circle at 12% 20%, rgba(255,228,94,.24), transparent 30%),
    linear-gradient(135deg, #5AA9E6, #7FC8F8);
}

.tempsV2Quote.pink {
  background:
    radial-gradient(circle at 12% 20%, rgba(255,228,94,.28), transparent 30%),
    linear-gradient(135deg, #FF6392, #7FC8F8);
}

.tempsV2Quote.yellow {
  background:
    radial-gradient(circle at 80% 20%, rgba(255,99,146,.16), transparent 30%),
    linear-gradient(135deg, #FFE45E, #7FC8F8);
  color: #111;
}

.tempsV2Quote.yellow h2,
.tempsV2Quote.yellow p {
  color: #111;
}

.tempsV2Quote.green {
  background:
    radial-gradient(circle at 80% 20%, rgba(255,228,94,.24), transparent 30%),
    linear-gradient(135deg, #B9FBC0, #7FC8F8);
  color: #111;
}

.tempsV2Quote.green h2,
.tempsV2Quote.green p {
  color: #111;
}


/* Countdown en directe */
.tempsCountdownButton {
  display: inline-grid;
  justify-items: center;
  gap: 8px;
}

.tempsCountdownButton .countDays {
  display: block;
  font-size: clamp(112px, 16vw, 230px);
  line-height: .78;
  letter-spacing: -0.105em;
  font-weight: 950;
}

.tempsCountdownButton .countUnits {
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
  background: rgba(255,255,255,.72);
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 999px;
  padding: 9px 15px;
  box-shadow: 0 8px 24px rgba(17,17,17,.05);
}

.tempsCountdownButton .countUnits b {
  font-size: clamp(18px, 2.2vw, 32px);
  line-height: 1;
  letter-spacing: -0.06em;
}

.tempsCountdownButton .countUnits em {
  font-style: normal;
  color: #777;
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
  margin-right: 4px;
}

.tempsCountdownButton:hover .countUnits {
  border-color: rgba(255,99,146,.28);
  box-shadow: 0 12px 28px rgba(255,99,146,.14);
}



/* Temps de Capitalitat V4 · gràfics reals i preview */
.tempsHero,
.tempsBigCounters,
.tempsInsightGrid,
.tempsMessage,
.tempsV2MainGrid {
  display: none !important;
}

.tempsPreviewHero {
  min-height: 520px;
  box-shadow: none;
  border-color: rgba(17,17,17,.08);
}

.tempsCountdownButton {
  display: inline-grid;
  justify-items: center;
  gap: 10px;
}

.tempsCountdownButton .countDays {
  display: block;
  font-size: clamp(116px, 16vw, 230px);
  line-height: .78;
  letter-spacing: -0.105em;
  font-weight: 950;
}

.tempsCountdownButton .countUnits {
  display: inline-flex !important;
  align-items: stretch;
  justify-content: center;
  gap: 8px;
  background: rgba(255,255,255,.82);
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 18px;
  padding: 8px 10px !important;
  box-shadow: 0 10px 28px rgba(17,17,17,.06);
}

.tempsCountdownButton .countUnits > span {
  display: grid;
  min-width: 68px;
  text-align: center;
  padding: 4px 10px;
  border-right: 1px dashed rgba(255,99,146,.35);
}

.tempsCountdownButton .countUnits > span:last-child {
  border-right: 0;
}

.tempsCountdownButton .countUnits b {
  display: block !important;
  position: static !important;
  transform: none !important;
  font-size: 28px !important;
  line-height: 1 !important;
  letter-spacing: -0.055em !important;
}

.tempsCountdownButton .countUnits em {
  display: block !important;
  position: static !important;
  transform: none !important;
  margin: 4px 0 0 !important;
  color: #666 !important;
  font-size: 9px !important;
  font-weight: 950 !important;
  line-height: 1 !important;
  text-transform: uppercase;
  font-style: normal;
}

.tempsRealCounters {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.tempsV2Counter.real {
  min-height: 230px;
  padding: 22px;
}

.tempsV2Counter.real strong {
  font-size: clamp(52px, 6vw, 88px);
  margin: 4px 0;
}

.tempsV2Counter.real p {
  max-width: 70%;
  position: relative;
  z-index: 2;
}

.realMiniChart {
  position: absolute;
  left: 18px;
  right: 18px;
  bottom: 14px;
  width: calc(100% - 36px);
  height: 104px;
  overflow: visible;
}

.realMiniChart .area {
  opacity: .18;
}

.realMiniChart .linePath {
  fill: none;
  stroke: currentColor;
  stroke-width: 4.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  filter: drop-shadow(0 8px 14px rgba(0,0,0,.08));
}

.realMiniChart circle {
  fill: #fff;
  stroke: currentColor;
  stroke-width: 2.5;
}

.realMiniChart text {
  fill: #777;
  font-size: 9px;
  font-weight: 950;
  text-anchor: middle;
}

.realMiniChart.blue { color: #5AA9E6; }
.realMiniChart.yellow { color: #EAB308; }
.realMiniChart.green { color: #4CAF69; }

.realMiniChart.blue .area { fill: #5AA9E6; }
.realMiniChart.yellow .area { fill: #FFE45E; }
.realMiniChart.green .area { fill: #B9FBC0; }

.realBarChart {
  position: absolute;
  left: 22px;
  right: 22px;
  bottom: 18px;
  height: 100px;
  display: flex;
  align-items: end;
  gap: 11px;
}

.realBarChart span {
  flex: 1;
  display: grid;
  align-items: end;
  gap: 6px;
}

.realBarChart i {
  display: block;
  border-radius: 10px 10px 2px 2px;
  background: linear-gradient(180deg, #FF6392, rgba(255,99,146,.18));
  box-shadow: 0 10px 20px rgba(255,99,146,.18);
}

.realBarChart b {
  color: #777;
  font-size: 8px;
  font-weight: 950;
  text-align: center;
}

.tempsDashboardGrid {
  display: grid;
  grid-template-columns: minmax(0, 1.9fr) minmax(360px, .8fr);
  gap: 16px;
  margin-bottom: 18px;
}

.tempsDistrictStory {
  background: #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 30px;
  padding: 24px;
  display: grid;
  grid-template-columns: .42fr .58fr;
  gap: 22px;
  align-items: center;
  min-height: 430px;
  box-shadow: 0 12px 30px rgba(17,17,17,.035);
}

.districtHeadline h2 {
  margin: 0 0 12px;
  font-size: clamp(44px, 6vw, 78px);
  line-height: .85;
  letter-spacing: -0.085em;
}

.districtHeadline p {
  margin: 0;
  font-size: 14px;
}

.districtMapFrame {
  position: relative;
  aspect-ratio: 1.35 / 1;
  border-radius: 26px;
  overflow: hidden;
  background: #f4f4f0;
  box-shadow: inset 0 0 0 1px rgba(17,17,17,.06);
}

.districtMapFrame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transform: scale(1.02);
  transition: transform .45s ease;
}

.tempsDistrictStory:hover .districtMapFrame img {
  transform: scale(1.065);
}

.mapTooltip {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translateX(-50%);
  background: rgba(255,255,255,.92);
  border: 1px solid rgba(255,99,146,.20);
  border-radius: 16px;
  padding: 11px 13px;
  min-width: 150px;
  box-shadow: 0 12px 28px rgba(17,17,17,.10);
}

.mapTooltip b,
.mapTooltip span,
.mapTooltip small {
  display: block;
}

.mapTooltip b {
  font-size: 14px;
  letter-spacing: -0.03em;
}

.mapTooltip span {
  color: #555;
  font-size: 12px;
  font-weight: 800;
}

.mapTooltip small {
  color: #777;
  font-size: 11px;
  font-weight: 800;
}

.tempsSidePanel {
  display: grid;
  gap: 16px;
}

.spaceHeroCard,
.categoryDonutCard {
  position: relative;
  overflow: hidden;
  min-height: 207px;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 30px;
  background: #fff;
  padding: 22px;
  text-align: left;
  box-shadow: 0 12px 30px rgba(17,17,17,.035);
  cursor: pointer;
}

.spaceHeroCard img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: .48;
  filter: saturate(.8) contrast(.95);
}

.spaceHeroCard.hasImage::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, rgba(255,255,255,.96) 0%, rgba(255,255,255,.78) 52%, rgba(255,255,255,.12) 100%);
}

.spaceHeroCard div {
  position: relative;
  z-index: 2;
  max-width: 70%;
}

.spaceHeroCard h2,
.categoryDonutCard h2 {
  margin: 0 0 10px;
  font-size: clamp(28px, 3.4vw, 46px);
  line-height: .92;
  letter-spacing: -0.07em;
}

.spaceHeroCard span,
.categoryDonutCard p {
  color: #555;
  font-size: 14px;
  font-weight: 700;
}

.categoryDonutCard {
  display: grid;
  grid-template-columns: .65fr .85fr;
  gap: 14px;
  align-items: center;
}

.tempsDonutWrap {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
}

.tempsDonutChart {
  width: 120px;
  height: 120px;
  transform: rotate(-90deg);
}

.tempsDonutBase {
  fill: none;
  stroke: #eee;
  stroke-width: 18;
}

.tempsDonutSegment {
  fill: none;
  stroke-width: 18;
  stroke-linecap: butt;
  transition: stroke-width .18s ease;
}

.tempsDonutHole {
  fill: #fff;
}

.tempsDonutLegend {
  display: grid;
  gap: 7px;
}

.tempsDonutLegend span {
  display: grid;
  grid-template-columns: 10px minmax(0,1fr) auto;
  gap: 7px;
  align-items: center;
  font-size: 11px;
  font-weight: 850;
}

.tempsDonutLegend i {
  width: 9px;
  height: 9px;
  border-radius: 999px;
}

.tempsDonutLegend b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tempsDonutLegend em {
  color: #555;
  font-style: normal;
}

.tempsConfettiLayer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 6;
  overflow: hidden;
}

.tempsConfettiLayer i {
  position: absolute;
  width: 9px;
  height: 14px;
  border-radius: 3px;
  opacity: .95;
  animation-name: tempsConfettiFall;
  animation-timing-function: cubic-bezier(.22,.8,.28,1);
  animation-fill-mode: forwards;
}

@keyframes tempsConfettiFall {
  0% { opacity: 1; translate: 0 0; scale: 1; }
  100% { opacity: 0; translate: 0 130px; scale: .4; }
}

.tempsV2Quote {
  min-height: 92px;
}

@media (max-width: 1200px) {
  .tempsRealCounters,
  .tempsDashboardGrid {
    grid-template-columns: 1fr 1fr;
  }

  .tempsDistrictStory {
    grid-column: 1 / -1;
  }
}

@media (max-width: 800px) {
  .tempsRealCounters,
  .tempsDashboardGrid,
  .tempsDistrictStory,
  .categoryDonutCard {
    grid-template-columns: 1fr;
  }

  .spaceHeroCard div {
    max-width: 100%;
  }

  .tempsCountdownButton .countUnits {
    flex-wrap: wrap;
  }
}


/* Temps de Capitalitat V5 · maquetació fina de comptador i KPIs */
.tempsCountdownButton .countUnits {
  display: inline-flex !important;
  align-items: stretch !important;
  justify-content: center !important;
  gap: 8px !important;
  background: rgba(255,255,255,.88) !important;
  border: 1px solid rgba(17,17,17,.10) !important;
  border-radius: 22px !important;
  padding: 8px !important;
  box-shadow: 0 12px 30px rgba(17,17,17,.065) !important;
  min-width: 260px;
}

.tempsCountdownButton .countUnits > span {
  display: grid !important;
  grid-template-rows: auto auto;
  place-items: center;
  min-width: 72px;
  padding: 7px 10px 6px !important;
  border-right: 1px dashed rgba(255,99,146,.28) !important;
  line-height: 1 !important;
}

.tempsCountdownButton .countUnits > span:last-child {
  border-right: 0 !important;
}

.tempsCountdownButton .countUnits b {
  display: block !important;
  position: static !important;
  transform: none !important;
  font-size: 31px !important;
  line-height: .86 !important;
  letter-spacing: -0.06em !important;
  font-weight: 950 !important;
  margin: 0 !important;
  color: #111 !important;
}

.tempsCountdownButton .countUnits em {
  display: block !important;
  position: static !important;
  transform: none !important;
  font-style: normal !important;
  color: #666 !important;
  font-size: 9px !important;
  font-weight: 950 !important;
  line-height: 1 !important;
  text-transform: uppercase !important;
  letter-spacing: .06em !important;
  margin: 7px 0 0 !important;
  white-space: nowrap !important;
}

/* KPI cards: separar número/text i gràfic */
.tempsV2Counters.tempsRealCounters {
  align-items: stretch;
}

.tempsV2Counter.real {
  min-height: 270px !important;
  padding: 22px !important;
  display: grid !important;
  grid-template-rows: auto minmax(92px, 1fr) !important;
  gap: 14px !important;
  overflow: hidden !important;
}

.tempsV2Counter.real .kpiTextZone {
  position: relative;
  z-index: 3;
  display: grid;
  gap: 6px;
  align-content: start;
}

.tempsV2Counter.real .kpiTextZone span {
  display: block;
  color: inherit;
  opacity: .72;
  font-size: 12px;
  font-weight: 950;
  letter-spacing: .045em;
  text-transform: uppercase;
}

.tempsV2Counter.real .kpiTextZone strong {
  display: block;
  font-size: clamp(54px, 6vw, 88px) !important;
  line-height: .82 !important;
  letter-spacing: -0.09em !important;
  margin: 2px 0 0 !important;
}

.tempsV2Counter.real .kpiTextZone p {
  max-width: 100% !important;
  margin: 0 !important;
  font-size: 12.5px !important;
  line-height: 1.2 !important;
  position: static !important;
  z-index: auto !important;
}

.tempsV2Counter.dark.real .kpiTextZone span,
.tempsV2Counter.dark.real .kpiTextZone p {
  color: rgba(255,255,255,.76) !important;
}

.kpiChartZone {
  position: relative;
  z-index: 1;
  min-height: 96px;
  align-self: end;
  margin-top: 2px;
}

.kpiChartZone .realMiniChart {
  position: relative !important;
  left: auto !important;
  right: auto !important;
  bottom: auto !important;
  width: 100% !important;
  height: 98px !important;
  display: block;
}

.kpiChartZone .realBarChart {
  position: relative !important;
  left: auto !important;
  right: auto !important;
  bottom: auto !important;
  width: 100% !important;
  height: 96px !important;
  display: flex !important;
  align-items: end !important;
  margin-top: 0 !important;
}

.kpiChartZone .realBarChart i {
  max-height: 78px;
}

.kpiChartZone .realMiniChart text {
  font-size: 8.5px !important;
  opacity: .82;
}

.tempsV2Counter.real::after,
.tempsV2InsightCard.interactive::after {
  z-index: 5;
}

/* Ajustos específics per evitar trepitjaments */
.tempsV2Counter.real.pink .kpiChartZone {
  min-height: 104px;
}

.tempsV2Counter.real.green .kpiChartZone .realMiniChart {
  height: 100px !important;
}

.tempsV2Counter.dark.real {
  background:
    radial-gradient(circle at 88% 42%, rgba(90,169,230,.24), transparent 34%),
    linear-gradient(135deg, #111, #101214) !important;
}

.tempsV2Counter.dark.real .realMiniChart {
  opacity: .95;
}

@media (max-width: 800px) {
  .tempsCountdownButton .countUnits {
    min-width: 0;
    width: min(330px, 92vw);
    gap: 5px !important;
    padding: 7px !important;
  }

  .tempsCountdownButton .countUnits > span {
    min-width: 0;
    flex: 1;
    padding: 7px 6px 6px !important;
  }

  .tempsCountdownButton .countUnits b {
    font-size: 24px !important;
  }

  .tempsV2Counter.real {
    min-height: 245px !important;
  }
}


/* FIX: els donuts generals del Dashboard no han de ser afectats pels estils de Temps */
.tempsDonutWrap {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
}

.tempsDonutChart {
  width: 120px;
  height: 120px;
  transform: rotate(-90deg);
  overflow: visible;
}

.tempsDonutBase {
  fill: none;
  stroke: #eee;
  stroke-width: 18;
}

.tempsDonutSegment {
  fill: none;
  stroke-width: 18;
  stroke-linecap: butt;
  transition: stroke-width .18s ease;
}

.tempsDonutHole {
  fill: #fff;
}

.tempsDonutLegend {
  display: grid;
  gap: 7px;
}

.tempsDonutLegend span {
  display: grid;
  grid-template-columns: 10px minmax(0,1fr) auto;
  gap: 7px;
  align-items: center;
  font-size: 11px;
  font-weight: 850;
}

.tempsDonutLegend i {
  width: 9px;
  height: 9px;
  border-radius: 999px;
}

.tempsDonutLegend b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tempsDonutLegend em {
  color: #555;
  font-style: normal;
}


/* Temps-only donut scoped styles. No toca cap donut global del dashboard. */
.categoryDonutCard .tempsDonutWrap {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr);
  gap: 12px;
  align-items: center;
}

.categoryDonutCard .tempsDonutChart {
  width: 120px;
  height: 120px;
  transform: rotate(-90deg);
  overflow: visible;
  flex: 0 0 auto;
}

.categoryDonutCard .tempsDonutBase {
  fill: none;
  stroke: #eee;
  stroke-width: 18;
}

.categoryDonutCard .tempsDonutSegment {
  fill: none;
  stroke-width: 18;
  stroke-linecap: butt;
}

.categoryDonutCard .tempsDonutHole {
  fill: #fff;
}

.categoryDonutCard .tempsDonutLegend {
  display: grid;
  gap: 7px;
}

.categoryDonutCard .tempsDonutLegend span {
  display: grid;
  grid-template-columns: 10px minmax(0,1fr) auto;
  gap: 7px;
  align-items: center;
  font-size: 11px;
  font-weight: 850;
}

.categoryDonutCard .tempsDonutLegend i {
  width: 9px;
  height: 9px;
  border-radius: 999px;
}

.categoryDonutCard .tempsDonutLegend b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.categoryDonutCard .tempsDonutLegend em {
  color: #555;
  font-style: normal;
}


/* FIX definitiu: donuts de Dades Inscripcions centrats i separats de Temps */
.donutCardBody {
  display: grid;
  grid-template-columns: minmax(250px, 0.95fr) minmax(220px, 1.05fr);
  gap: 26px;
  align-items: center;
  min-height: 270px;
}

.inscriptionsDonutWrap {
  position: relative;
  width: 100%;
  height: 250px;
  display: grid;
  place-items: center;
  overflow: visible;
}

.inscriptionsDonutWrap .recharts-responsive-container,
.inscriptionsDonutWrap .recharts-wrapper,
.inscriptionsDonutWrap .recharts-surface {
  width: 100% !important;
  height: 250px !important;
  overflow: visible !important;
}

.inscriptionsDonutWrap .recharts-pie-sector {
  transform-box: fill-box;
  transform-origin: center;
}

.inscriptionsDonutWrap .donutCenter {
  position: absolute !important;
  top: 50% !important;
  left: 50% !important;
  transform: translate(-50%, -50%) !important;
  text-align: center;
  pointer-events: none;
  z-index: 2;
}

.inscriptionsDonutWrap .donutCenter strong {
  display: block;
  font-size: 28px;
  line-height: 1;
  letter-spacing: -0.05em;
}

.inscriptionsDonutWrap .donutCenter span {
  display: block;
  margin-top: 4px;
  color: #666;
  font-size: 13px;
  font-weight: 700;
}

.inscriptionsDonutLegend {
  display: grid;
  gap: 9px;
  align-content: center;
  min-width: 0;
}

.inscriptionsDonutLegend .donutLegendRow {
  display: grid;
  grid-template-columns: 10px minmax(120px, 1fr) auto auto;
  gap: 8px;
  align-items: center;
  font-size: 12px;
  line-height: 1.05;
}

.inscriptionsDonutLegend .donutLegendRow i {
  width: 9px;
  height: 9px;
  border-radius: 50%;
}

.inscriptionsDonutLegend .donutLegendRow span {
  min-width: 0;
  font-weight: 850;
  overflow: hidden;
  text-overflow: ellipsis;
}

.inscriptionsDonutLegend .donutLegendRow b,
.inscriptionsDonutLegend .donutLegendRow em {
  font-weight: 900;
  font-style: normal;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .donutCardBody {
    grid-template-columns: 1fr;
  }
}


/* FIX REAL: donuts de Dades Inscripcions amb SVG propi, sense Recharts */
.inscriptionsDonutBody {
  display: grid !important;
  grid-template-columns: minmax(250px, 0.95fr) minmax(220px, 1.05fr) !important;
  gap: 28px !important;
  align-items: center !important;
  min-height: 270px !important;
}

.inscriptionsSvgDonutWrap {
  position: relative;
  width: 260px;
  height: 260px;
  display: grid;
  place-items: center;
  justify-self: center;
}

.inscriptionsSvgDonut {
  width: 230px;
  height: 230px;
  display: block;
  overflow: visible;
  transform: rotate(-90deg);
}

.inscriptionsSvgDonutBase {
  fill: none;
  stroke: #edf0f3;
  stroke-width: 34;
}

.inscriptionsSvgDonutSegment {
  fill: none;
  stroke-width: 34;
  stroke-linecap: butt;
  transition: stroke-width .18s ease, filter .18s ease;
}

.inscriptionsSvgDonutWrap:hover .inscriptionsSvgDonutSegment {
  filter: drop-shadow(0 7px 10px rgba(90,169,230,.12));
}

.inscriptionsSvgDonutCenter {
  position: absolute !important;
  top: 50% !important;
  left: 50% !important;
  transform: translate(-50%, -50%) !important;
  text-align: center !important;
  pointer-events: none;
}

.inscriptionsSvgDonutCenter strong {
  display: block;
  font-size: 29px;
  line-height: .95;
  letter-spacing: -0.055em;
}

.inscriptionsSvgDonutCenter span {
  display: block;
  margin-top: 5px;
  color: #666;
  font-size: 13px;
  font-weight: 700;
}

.inscriptionsDonutLegend {
  display: grid !important;
  gap: 10px !important;
  align-content: center !important;
  min-width: 0 !important;
}

.inscriptionsDonutLegend .donutLegendRow {
  display: grid !important;
  grid-template-columns: 10px minmax(130px, 1fr) auto auto !important;
  gap: 8px !important;
  align-items: center !important;
  font-size: 12px !important;
  line-height: 1.05 !important;
}

.inscriptionsDonutLegend .donutLegendRow i {
  width: 9px !important;
  height: 9px !important;
  border-radius: 999px !important;
}

.inscriptionsDonutLegend .donutLegendRow span {
  min-width: 0;
  font-weight: 850;
  overflow: hidden;
  text-overflow: ellipsis;
}

.inscriptionsDonutLegend .donutLegendRow b,
.inscriptionsDonutLegend .donutLegendRow em {
  font-weight: 900;
  font-style: normal;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .inscriptionsDonutBody {
    grid-template-columns: 1fr !important;
  }

  .inscriptionsSvgDonutWrap {
    width: 230px;
    height: 230px;
  }

  .inscriptionsSvgDonut {
    width: 210px;
    height: 210px;
  }
}


/* Sidebar V2 · plegable, amb scroll intern i sense solapar el peu */
.app {
  grid-template-columns: var(--sidebar-width, 280px) minmax(0, 1fr) !important;
  transition: grid-template-columns .24s ease;
}

.app.sidebarCollapsed {
  --sidebar-width: 84px;
}

.sidebar {
  position: sticky !important;
  top: 0 !important;
  height: 100vh !important;
  min-height: 0 !important;
  padding: 22px 18px !important;
  display: flex !important;
  flex-direction: column !important;
  gap: 16px !important;
  overflow: hidden !important;
}

.sidebarTop {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 36px;
  gap: 10px;
  align-items: start;
  flex: 0 0 auto;
}

.sidebarTop .brand {
  margin-bottom: 0 !important;
  min-width: 0;
}

.sidebarToggle {
  width: 36px;
  height: 36px;
  border: 1px solid rgba(17,17,17,.10);
  background: #fff;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-weight: 950;
  line-height: 1;
  box-shadow: 0 8px 22px rgba(17,17,17,.05);
  transition: transform .18s ease, background .18s ease;
}

.sidebarToggle:hover {
  background: rgba(90,169,230,.12);
  transform: translateY(-1px);
}

.sidebarNav {
  flex: 1 1 auto !important;
  min-height: 0 !important;
  overflow-y: auto !important;
  overflow-x: hidden !important;
  padding: 4px 4px 18px !important;
  margin: 0 -4px !important;
  scrollbar-width: thin;
  scrollbar-color: rgba(90,169,230,.45) transparent;
}

.sidebarNav::-webkit-scrollbar {
  width: 7px;
}

.sidebarNav::-webkit-scrollbar-track {
  background: transparent;
}

.sidebarNav::-webkit-scrollbar-thumb {
  background: rgba(90,169,230,.45);
  border-radius: 999px;
}

.sidebarNav button {
  display: grid !important;
  grid-template-columns: 34px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  min-height: 48px;
  margin-bottom: 7px !important;
  padding: 9px 12px !important;
}

.navIcon {
  width: 34px;
  height: 34px;
  border-radius: 13px;
  display: grid;
  place-items: center;
  background: rgba(17,17,17,.045);
  color: #111;
  font-size: 12px;
  font-weight: 950;
  letter-spacing: -.04em;
  flex-shrink: 0;
}

.sidebarNav button.active .navIcon,
.sidebarNav button:hover .navIcon {
  background: rgba(255,255,255,.26);
  color: inherit;
}

.navLabel {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sideMeta {
  position: static !important;
  left: auto !important;
  right: auto !important;
  bottom: auto !important;
  flex: 0 0 auto !important;
  max-height: 220px;
  overflow: auto;
  padding: 14px !important;
  border-radius: 18px !important;
  margin-top: auto;
}

.sideMeta strong {
  font-size: 28px !important;
}

.userBox {
  display: grid;
  gap: 5px;
  margin-top: 10px;
}

.userBox button {
  margin-top: 6px;
}

/* Estat plegat */
.app.sidebarCollapsed .sidebar {
  padding: 18px 12px !important;
  align-items: stretch;
}

.app.sidebarCollapsed .sidebarTop {
  grid-template-columns: 1fr;
  justify-items: center;
}

.app.sidebarCollapsed .brand {
  justify-content: center;
  margin-bottom: 0 !important;
}

.app.sidebarCollapsed .brandText {
  display: none !important;
}

.app.sidebarCollapsed .brandLogo {
  width: 44px !important;
  margin: 0 !important;
}

.app.sidebarCollapsed .sidebarToggle {
  width: 42px;
  height: 32px;
  border-radius: 14px;
}

.app.sidebarCollapsed .sidebarNav {
  margin: 0 !important;
  padding: 2px 0 16px !important;
}

.app.sidebarCollapsed .sidebarNav button {
  grid-template-columns: 1fr;
  justify-items: center;
  padding: 8px !important;
  border-radius: 18px !important;
  min-height: 50px;
}

.app.sidebarCollapsed .navIcon {
  width: 38px;
  height: 38px;
  border-radius: 15px;
}

.app.sidebarCollapsed .navLabel {
  display: none !important;
}

.app.sidebarCollapsed .sideMeta {
  padding: 10px 8px !important;
  text-align: center;
  border-radius: 16px !important;
  max-height: 170px;
}

.app.sidebarCollapsed .sideMeta p,
.app.sidebarCollapsed .sideMeta span,
.app.sidebarCollapsed .userBox small,
.app.sidebarCollapsed .userBox b {
  display: none !important;
}

.app.sidebarCollapsed .sideMeta strong {
  font-size: 18px !important;
  margin: 0 !important;
}

.app.sidebarCollapsed .userBox {
  margin-top: 8px;
}

.app.sidebarCollapsed .userBox button {
  width: 100%;
  min-height: 34px;
  padding: 0 !important;
  font-size: 0;
  border-radius: 12px;
}

.app.sidebarCollapsed .userBox button::before {
  content: "↺";
  font-size: 18px;
  font-weight: 950;
}

/* Millor comportament en pantalles baixes o zoom alt */
@media (max-height: 760px) {
  .sidebar {
    padding-top: 16px !important;
    padding-bottom: 14px !important;
    gap: 10px !important;
  }

  .sidebarTop .brandLogo {
    width: 38px;
  }

  .sidebarTop .brandText {
    font-size: 12px;
  }

  .sidebarNav button {
    min-height: 42px;
    margin-bottom: 5px !important;
  }

  .sideMeta {
    max-height: 150px;
    padding: 10px !important;
  }

  .sideMeta strong {
    font-size: 22px !important;
  }
}

@media (max-width: 900px) {
  .app {
    --sidebar-width: 84px;
  }

  .sidebar {
    padding: 16px 10px !important;
  }

  .brandText,
  .navLabel,
  .sideMeta p,
  .sideMeta span,
  .userBox b,
  .userBox small {
    display: none !important;
  }

  .sidebarTop {
    grid-template-columns: 1fr;
    justify-items: center;
  }

  .sidebarNav button {
    grid-template-columns: 1fr;
    justify-items: center;
  }

  .content {
    padding: 22px !important;
  }
}


/* Pressupost privat · dashboard direcció */
.budgetSecurePill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid rgba(52,120,246,.16);
  background: rgba(52,120,246,.08);
  color: #1d4ed8;
  border-radius: 999px;
  padding: 10px 14px;
  font-size: 12px;
  font-weight: 950;
}

.budgetLock {
  min-height: 520px;
  display: grid;
  place-items: center;
  background:
    radial-gradient(circle at 12% 18%, rgba(90,169,230,.18), transparent 32%),
    radial-gradient(circle at 88% 20%, rgba(255,99,146,.12), transparent 30%),
    #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 34px;
  box-shadow: 0 18px 46px rgba(17,17,17,.04);
}

.budgetLock > div {
  width: min(560px, 92%);
  text-align: center;
}

.budgetLock span {
  display: inline-flex;
  margin-bottom: 16px;
  background: #111;
  color: #fff;
  border-radius: 999px;
  padding: 9px 13px;
  font-size: 12px;
  font-weight: 950;
}

.budgetLock h1 {
  font-size: clamp(42px, 6vw, 76px);
  letter-spacing: -.075em;
  margin-bottom: 10px;
}

.budgetLock form {
  margin-top: 24px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
}

.budgetLock input {
  border: 1px solid rgba(17,17,17,.14);
  background: rgba(255,255,255,.82);
  border-radius: 18px;
  padding: 16px 18px;
  font-weight: 800;
}

.budgetLock button,
.budgetFilters button {
  border: 0;
  background: #111;
  color: #fff;
  border-radius: 18px;
  padding: 0 20px;
  font-weight: 950;
}

.budgetAccessError,
.budgetError {
  display: block;
  margin-top: 14px;
  color: #b42318;
  background: rgba(255,99,146,.10);
  border: 1px solid rgba(255,99,146,.22);
  border-radius: 16px;
  padding: 12px 14px;
}

.budgetLoading {
  display: grid;
  place-items: center;
  min-height: 300px;
  background: #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 28px;
  font-weight: 950;
}

.budgetLoading.inline {
  min-height: 0;
  margin-bottom: 14px;
  padding: 12px 16px;
}

.budgetFilters {
  display: grid;
  grid-template-columns: 1.4fr .8fr 1fr 1fr auto;
  gap: 12px;
  align-items: end;
  background: rgba(255,255,255,.86);
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 28px;
  padding: 18px;
  margin-bottom: 18px;
  box-shadow: 0 12px 32px rgba(17,17,17,.035);
}

.budgetFilters label {
  display: grid;
  gap: 6px;
}

.budgetFilters span {
  color: #666;
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
}

.budgetFilters input,
.budgetFilters select {
  width: 100%;
  border: 1px solid rgba(17,17,17,.12);
  background: #fff;
  border-radius: 16px;
  padding: 13px 14px;
  font-weight: 850;
}

.budgetKpiGrid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}

.budgetKpi {
  min-height: 150px;
  background: #fff;
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 26px;
  padding: 18px;
  display: flex;
  justify-content: space-between;
  gap: 16px;
  box-shadow: 0 12px 30px rgba(17,17,17,.035);
}

.budgetKpi span {
  display: block;
  color: #4b5563;
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .045em;
}

.budgetKpi strong {
  display: block;
  font-size: clamp(30px, 3.4vw, 48px);
  line-height: .92;
  letter-spacing: -.075em;
  margin: 14px 0 8px;
}

.budgetKpi p {
  margin: 0;
  color: #667085;
  font-size: 13px;
  font-weight: 750;
}

.budgetKpi i {
  width: 58px;
  height: 58px;
  border-radius: 22px;
  display: grid;
  place-items: center;
  font-style: normal;
  font-size: 24px;
  font-weight: 950;
  flex: 0 0 auto;
}

.budgetKpi.blue i { background: rgba(52,120,246,.14); color: #2563eb; }
.budgetKpi.green i { background: rgba(34,197,94,.15); color: #16a34a; }
.budgetKpi.yellow i { background: rgba(255,228,94,.45); color: #a16207; }
.budgetKpi.purple i { background: rgba(139,92,246,.15); color: #7c3aed; }
.budgetKpi.pink i { background: rgba(255,99,146,.16); color: #db2777; }

.budgetMainGrid,
.budgetSecondGrid,
.budgetThirdGrid,
.budgetFourthGrid {
  display: grid;
  gap: 16px;
  margin-bottom: 16px;
}

.budgetMainGrid {
  grid-template-columns: 1.1fr .9fr;
}

.budgetSecondGrid,
.budgetThirdGrid,
.budgetFourthGrid {
  grid-template-columns: 1fr 1fr;
}

.budgetChartCard,
.budgetProposalTableCard,
.budgetAlertCard {
  background: rgba(255,255,255,.92);
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 28px;
  padding: 20px;
  box-shadow: 0 14px 34px rgba(17,17,17,.035);
  overflow: hidden;
}

.budgetChartCard.wide {
  min-height: 420px;
}

.budgetChartHead {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 14px;
}

.budgetChartHead h2 {
  font-size: 20px;
  margin: 0 0 5px;
  letter-spacing: -.035em;
}

.budgetChartHead p {
  margin: 0;
  color: #667085;
  font-size: 13px;
}

.budgetChartHead span,
.budgetChartHead b {
  background: rgba(52,120,246,.08);
  color: #1d4ed8;
  border: 1px solid rgba(52,120,246,.14);
  border-radius: 999px;
  padding: 8px 11px;
  font-size: 12px;
  font-weight: 950;
  white-space: nowrap;
}

.budgetComboSvg,
.budgetBubbleSvg,
.budgetWaterfallSvg,
.budgetTrendSvg {
  width: 100%;
  height: auto;
  display: block;
  overflow: visible;
}

.gridLine {
  stroke: rgba(17,17,17,.09);
  stroke-dasharray: 4 5;
}

.budgetComboSvg text,
.budgetBubbleSvg text,
.budgetWaterfallSvg text,
.budgetTrendSvg text {
  font-size: 12px;
  fill: #475467;
  font-weight: 800;
}

.barFinished {
  fill: url(#none);
  fill: #2563eb;
  filter: drop-shadow(0 10px 12px rgba(37,99,235,.18));
}

.barPending {
  fill: #a9c7ff;
}

.barLabel,
.costLabel,
.waterfallValue,
.bubbleValue {
  fill: #111 !important;
  font-size: 12px !important;
  font-weight: 950 !important;
}

.axisLabel {
  fill: #667085 !important;
  font-size: 11px !important;
  font-weight: 850 !important;
}

.costLine {
  fill: none;
  stroke: #ff3b53;
  stroke-width: 3.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.costDot {
  fill: #fff;
  stroke: #ff3b53;
  stroke-width: 3;
}

.budgetLegend {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  margin-top: 8px;
  color: #475467;
  font-size: 12px;
  font-weight: 850;
}

.budgetLegend span {
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.budgetLegend i {
  width: 18px;
  height: 9px;
  border-radius: 999px;
  display: inline-block;
}

.budgetLegend .finished { background: #2563eb; }
.budgetLegend .pending { background: #a9c7ff; }
.budgetLegend .line { height: 3px; background: #ff3b53; }

.bubbleLetter {
  fill: #111 !important;
  font-size: 18px !important;
  font-weight: 950 !important;
}

.waterfall.base { fill: #9ca3af; }
.waterfall.A { fill: #9ca3af; }
.waterfall.B { fill: #2563eb; }
.waterfall.C { fill: #8b5cf6; }
.waterfall.total { fill: #061a3a; }
.waterfallConnector {
  stroke: #98a2b3;
  stroke-dasharray: 5 5;
}

.trendExecuted,
.trendPending {
  fill: none;
  stroke-width: 4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.trendExecuted { stroke: #2563eb; }
.trendPending { stroke: #a9c7ff; stroke-dasharray: 8 7; }

.trendDot.executed { fill: #fff; stroke: #2563eb; stroke-width: 3; }
.trendDot.pending { fill: #fff; stroke: #8bb5ff; stroke-width: 3; }

.budgetBarList {
  display: grid;
  gap: 13px;
}

.budgetBarRow {
  display: grid;
  grid-template-columns: minmax(150px, 1.2fr) minmax(130px, 2fr) auto auto;
  gap: 12px;
  align-items: center;
  font-size: 13px;
}

.budgetBarRow span {
  font-weight: 900;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.budgetBarRow div {
  height: 18px;
  background: #edf2fb;
  border-radius: 999px;
  overflow: hidden;
}

.budgetBarRow i {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, #2563eb, #7fc8f8);
  border-radius: inherit;
}

.budgetBarRow b,
.budgetBarRow em {
  white-space: nowrap;
  font-style: normal;
  font-weight: 900;
}

.budgetBarRow em {
  color: #667085;
  font-size: 12px;
}

.budgetTable {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.budgetTable th,
.budgetTable td {
  padding: 12px 10px;
  border-bottom: 1px solid rgba(17,17,17,.08);
  text-align: left;
  vertical-align: middle;
}

.budgetTable th {
  color: #475467;
  font-size: 11px;
  text-transform: uppercase;
  font-weight: 950;
  background: rgba(17,17,17,.025);
}

.budgetBadge {
  width: 30px;
  height: 30px;
  border-radius: 999px;
  display: inline-grid;
  place-items: center;
  color: #fff;
  font-weight: 950;
}

.budgetBadge.A { background: #9ca3af; }
.budgetBadge.B { background: #2563eb; }
.budgetBadge.C { background: #8b5cf6; }

.budgetPct {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  min-width: 92px;
}

.budgetPct i {
  display: block;
  width: 52px;
  max-width: 52px;
  height: 8px;
  background: #2563eb;
  border-radius: 999px;
}

.budgetAlertCard h2 {
  font-size: 22px;
  margin-bottom: 6px;
}

.budgetAlertCard > p {
  margin-top: 0;
  margin-bottom: 18px;
}

.budgetAlertCard > div {
  display: grid;
  gap: 12px;
}

.budgetAlertCard article {
  display: grid;
  grid-template-columns: 72px 1fr;
  gap: 12px;
  align-items: center;
  border-radius: 20px;
  padding: 16px;
}

.budgetAlertCard article strong {
  font-size: 38px;
  line-height: 1;
  letter-spacing: -.06em;
}

.budgetAlertCard article span {
  font-weight: 900;
}

.budgetAlertCard .red { background: rgba(255,99,146,.12); color: #b42318; }
.budgetAlertCard .yellow { background: rgba(255,228,94,.28); color: #8a6100; }
.budgetAlertCard .blue { background: rgba(90,169,230,.14); color: #175a91; }

.budgetProposalTableWrap {
  overflow-x: auto;
}

.budgetTable.proposal td:nth-child(2) {
  min-width: 280px;
  font-weight: 850;
}

.budgetNote {
  margin: 14px 0 0;
  color: #667085;
  font-size: 12px;
  font-weight: 750;
}

@media (max-width: 1300px) {
  .budgetKpiGrid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .budgetMainGrid,
  .budgetSecondGrid,
  .budgetThirdGrid,
  .budgetFourthGrid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 900px) {
  .budgetFilters,
  .budgetKpiGrid {
    grid-template-columns: 1fr;
  }

  .budgetLock form {
    grid-template-columns: 1fr;
  }

  .budgetLock button {
    padding: 14px 20px;
  }

  .budgetBarRow {
    grid-template-columns: 1fr;
  }
}


/* Exportació global de totes les pantalles */
.contentExportArea {
  position: relative;
}

.globalExportControls {
  position: sticky;
  top: 18px;
  z-index: 60;
  width: fit-content;
  margin-left: auto;
  margin-bottom: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(255,255,255,.88);
  border: 1px solid rgba(17,17,17,.10);
  border-radius: 18px;
  padding: 6px;
  box-shadow: 0 16px 36px rgba(17,17,17,.08);
  backdrop-filter: blur(14px);
}

.globalExportControls span {
  color: #666;
  font-size: 11px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: .04em;
  padding: 0 8px;
}

.globalExportControls button {
  border: 0;
  background: #111;
  color: #fff;
  border-radius: 13px;
  padding: 10px 12px;
  font-size: 11px;
  font-weight: 950;
  min-width: 48px;
}

.globalExportControls button:hover {
  background: #2b2b2b;
}

.globalExportControls button:disabled {
  opacity: .6;
  cursor: wait;
}

@media (max-width: 900px) {
  .globalExportControls {
    position: static;
    margin-left: 0;
    width: 100%;
    justify-content: flex-end;
    flex-wrap: wrap;
  }
}


/* Participació */
.participacioView {
  display: grid;
  gap: 22px;
}

.participacioFilters {
  display: grid;
  gap: 14px;
  background: #fff;
  border: 1px solid #e5e5e1;
  border-radius: 28px;
  padding: 18px;
}

.participacioFiltersTop {
  display: grid;
  grid-template-columns: minmax(320px, 1fr) 190px 190px;
  gap: 14px;
  align-items: end;
}

.participacioFiltersBottom {
  display: grid;
  grid-template-columns: repeat(5, minmax(150px, 1fr));
  gap: 14px;
  align-items: end;
}

.participacioSearchField input {
  min-width: 0;
}

.participacioFilters label {
  display: grid;
  gap: 6px;
}

.participacioFilters span {
  color: #666;
  font-size: 11px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: .04em;
}

.participacioFilters input,
.participacioFilters select {
  width: 100%;
  border: 1px solid #ddd;
  border-radius: 16px;
  padding: 12px 13px;
  background: #f7f7f5;
  font-weight: 700;
}

.participacioKpis {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 14px;
}

.participacioNote {
  background: #fff8d9;
  border: 1px solid rgba(255, 228, 94, .75);
  border-radius: 20px;
  padding: 14px 16px;
  color: #4a3b00;
  font-size: 13px;
  font-weight: 750;
}

.participacioNote b {
  font-weight: 950;
}

.participacioCharts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.participacioChartBody {
  width: 100%;
  min-height: 310px;
}

.participacioColumns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}

.participacioPanel,
.participacioTablePanel {
  background: #fff;
  border: 1px solid #e6e6e2;
  border-radius: 28px;
  padding: 20px;
}

.participacioRanking {
  display: grid;
  gap: 10px;
}

.participacioRankingRow {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 12px;
  border-radius: 18px;
  background: #f7f7f5;
}

.participacioRankingRow b {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #111;
  color: #fff;
  font-size: 12px;
}

.participacioRankingRow strong {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.participacioRankingRow span {
  display: block;
  margin-top: 3px;
  color: #666;
  font-size: 12px;
  font-weight: 700;
}

.participacioRankingRow em {
  font-style: normal;
  font-size: 22px;
  font-weight: 950;
  letter-spacing: -0.04em;
}

.participacioTableWrap {
  overflow: auto;
  max-height: 720px;
}

.participacioTable {
  width: 100%;
  border-collapse: collapse;
  min-width: 1080px;
}

.participacioTable th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: #111;
  color: #fff;
  text-align: left;
  padding: 12px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: .04em;
}

.participacioTable td {
  border-bottom: 1px solid #ecece8;
  padding: 12px;
  vertical-align: top;
  font-size: 13px;
}

.participacioTable td strong {
  display: block;
  max-width: 380px;
}

.participacioTable td span {
  display: block;
  margin-top: 4px;
  color: #666;
  font-size: 12px;
}

.participacioTableNote {
  color: #666;
  font-size: 13px;
  margin: 12px 0 0;
}

@media (max-width: 1200px) {
  .participacioFiltersTop,
  .participacioFiltersBottom,
  .participacioKpis,
  .participacioCharts,
  .participacioColumns {
    grid-template-columns: 1fr;
  }
}


/* DATA INFORME BOSS */
.bossDataView {
  display: grid;
  gap: 22px;
}

.bossTopPill {
  background: #111;
  color: #fff;
  border-radius: 999px;
  padding: 10px 14px;
  font-weight: 900;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: .06em;
}

.bossFilters {
  position: sticky;
  top: 0;
  z-index: 20;
  display: grid;
  grid-template-columns: 1.4fr repeat(5, minmax(150px, 1fr)) auto;
  gap: 10px;
  align-items: end;
  background: rgba(247, 247, 245, .92);
  backdrop-filter: blur(16px);
  border: 1px solid #e4e4dd;
  border-radius: 26px;
  padding: 14px;
  box-shadow: 0 20px 40px rgba(0,0,0,.06);
}

.bossFilters label,
.bossCutoffBox {
  display: grid;
  gap: 6px;
}

.bossFilters span,
.bossCutoffBox span {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: .08em;
  font-weight: 900;
  color: #666;
}

.bossFilters input,
.bossFilters select {
  width: 100%;
  border: 1px solid #d9d9d2;
  border-radius: 16px;
  background: #fff;
  padding: 12px;
  font-weight: 800;
}

.bossCutoffBox {
  grid-template-columns: 1fr auto;
}

.bossCutoffBox span { grid-column: 1 / -1; }

.bossFilters button {
  border: 0;
  border-radius: 16px;
  background: #111;
  color: #fff;
  padding: 12px 14px;
  font-weight: 900;
}

.bossHero {
  display: grid;
  grid-template-columns: .85fr 1.15fr;
  gap: 18px;
  align-items: stretch;
  background: #111;
  color: #fff;
  border-radius: 34px;
  padding: 28px;
  min-height: 260px;
  overflow: hidden;
  position: relative;
}

.bossHero::after {
  content: "";
  position: absolute;
  right: -90px;
  top: -90px;
  width: 280px;
  height: 280px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255,228,94,.75), rgba(255,99,146,.12) 60%, transparent 70%);
}

.bossHero h2 {
  margin: 0;
  font-size: clamp(42px, 6vw, 92px);
  letter-spacing: -.08em;
  line-height: .9;
}

.bossHero p {
  max-width: 520px;
  color: rgba(255,255,255,.72);
  font-weight: 700;
  line-height: 1.5;
}

.bossHeroNumbers,
.bossKpiGrid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.bossKpiGrid {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}

.bossBigNumber {
  background: #fff;
  border: 1px solid #e6e6df;
  border-radius: 28px;
  padding: 18px;
  min-height: 138px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  box-shadow: 0 18px 35px rgba(0,0,0,.045);
}

.bossHero .bossBigNumber {
  background: rgba(255,255,255,.1);
  color: #fff;
  border-color: rgba(255,255,255,.16);
  box-shadow: none;
}

.bossBigNumber span {
  color: #70706a;
  font-size: 11px;
  font-weight: 950;
  text-transform: uppercase;
  letter-spacing: .08em;
}

.bossHero .bossBigNumber span { color: rgba(255,255,255,.62); }

.bossBigNumber strong {
  display: block;
  margin-top: 12px;
  font-size: clamp(30px, 4.2vw, 58px);
  line-height: .86;
  letter-spacing: -.08em;
  font-weight: 950;
}

.bossBigNumber em {
  margin-top: 12px;
  color: #777;
  font-size: 12px;
  font-style: normal;
  font-weight: 800;
}

.bossHero .bossBigNumber em { color: rgba(255,255,255,.68); }

.bossGrid {
  display: grid;
  gap: 18px;
}

.bossGrid.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.bossGrid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }

.bossPanel {
  background: #fff;
  border: 1px solid #e6e6df;
  border-radius: 30px;
  padding: 20px;
  box-shadow: 0 18px 35px rgba(0,0,0,.045);
}

.bossPanelHead {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: start;
  margin-bottom: 16px;
}

.bossPanelHead h2 {
  margin: 0;
  font-size: 20px;
  letter-spacing: -.04em;
}

.bossPanelHead span {
  background: #f1f1ec;
  border-radius: 999px;
  padding: 7px 10px;
  font-size: 11px;
  font-weight: 900;
  color: #555;
}

.bossMetricList {
  display: grid;
  gap: 14px;
}

.bossMetricRow {
  display: grid;
  gap: 8px;
}

.bossMetricRow div {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.bossMetricRow b {
  max-width: 78%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bossMetricRow span {
  font-weight: 950;
}

.bossMetricRow i {
  display: block;
  height: 10px;
  background: #f1f1ec;
  border-radius: 999px;
  overflow: hidden;
}

.bossMetricRow em {
  display: block;
  height: 100%;
  background: #111;
  border-radius: 999px;
}

.bossTableWrap {
  overflow: auto;
  max-height: 620px;
}

.bossTable {
  width: 100%;
  min-width: 720px;
  border-collapse: collapse;
}

.bossTable th {
  position: sticky;
  top: 0;
  z-index: 2;
  background: #111;
  color: #fff;
  padding: 11px;
  text-align: left;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: .06em;
}

.bossTable td {
  border-bottom: 1px solid #eeeeea;
  padding: 12px 11px;
  vertical-align: top;
  font-size: 13px;
  font-weight: 700;
}

.bossTable td strong {
  display: block;
  max-width: 420px;
}

.bossTable td span {
  display: block;
  margin-top: 5px;
  color: #777;
  font-size: 11px;
}

.bossInsightPanel {
  min-height: 300px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  background: linear-gradient(135deg, #111, #2f2f2c);
  color: #fff;
}

.bossInsightPanel h2 {
  margin: 0 0 14px;
  font-size: 34px;
  letter-spacing: -.06em;
}

.bossInsightPanel p {
  color: rgba(255,255,255,.74);
  font-weight: 700;
  line-height: 1.55;
}


/* DATA INFORME BOSS · Ajustos Resum/Participació */
.bossHero {
  grid-template-columns: minmax(360px, .72fr) minmax(0, 1.28fr);
}

.bossHeroNumbers.audited {
  min-width: 0;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.bossHero .bossBigNumber {
  min-width: 0;
  overflow: hidden;
  padding: 18px 14px;
}

.bossHero .bossBigNumber strong {
  font-size: clamp(30px, 3vw, 48px);
  line-height: .9;
  overflow-wrap: anywhere;
}

.bossMetricRow div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 12px;
  align-items: baseline;
}

.bossMetricRow b {
  max-width: 100%;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bossMetricRow span {
  justify-self: end;
  white-space: nowrap;
  font-weight: 950;
}

.bossDataView .bossGrid.two .bossPanel {
  overflow: hidden;
}

.bossDataView .bossGrid.two .donutCardBody {
  grid-template-columns: minmax(240px, 42%) minmax(0, 1fr);
  gap: 18px;
  align-items: center;
  min-width: 0;
}

.bossDataView .bossGrid.two .inscriptionsDonutLegend {
  min-width: 0;
  width: 100%;
}

.bossDataView .bossGrid.two .donutLegendRow {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr);
  gap: 10px;
  align-items: start;
}

.bossDataView .bossGrid.two .donutLegendContent {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.bossDataView .bossGrid.two .donutLegendRow span {
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
  line-height: 1.15;
}

.bossDataView .bossGrid.two .donutLegendStats {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: baseline;
}

.bossDataView .bossGrid.two .donutLegendStats b,
.bossDataView .bossGrid.two .donutLegendStats em {
  white-space: nowrap;
  font-size: 13px;
}

.bossDataView .bossGrid.two .inscriptionsSvgDonut {
  max-width: 230px;
  max-height: 230px;
}

@media (max-width: 1400px) {
  .bossFilters,
  .bossHero,
  .bossGrid.two,
  .bossGrid.three,
  .bossKpiGrid,
  .bossHeroNumbers {
    grid-template-columns: 1fr 1fr;
  }
}

@media (max-width: 900px) {
  .bossFilters,
  .bossHero,
  .bossGrid.two,
  .bossGrid.three,
  .bossKpiGrid,
  .bossHeroNumbers {
    grid-template-columns: 1fr;
  }
}


.bossWebToolbar {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: flex-end;
  margin: -4px 0 18px;
}

.bossWebToolbar button {
  border: 1px solid #111;
  background: #111;
  color: #fff;
  border-radius: 999px;
  padding: 10px 14px;
  font-weight: 800;
  cursor: pointer;
}

.bossWebNotice {
  margin: 10px 0 16px;
}

.bossWebChartPanel {
  grid-column: span 2;
}

.bossWebChart {
  min-height: 390px;
}

.bossPlausibleEmbedPanel {
  min-height: 520px;
}

.bossPlausibleFrame {
  width: 100%;
  height: 455px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 22px;
  background: #fff;
}

.bossTable td strong {
  display: block;
  max-width: 420px;
}

.bossTable td span {
  display: block;
  color: #6b7280;
  font-size: 0.82rem;
  margin-top: 3px;
}

@media (max-width: 1100px) {
  .bossWebChartPanel {
    grid-column: span 1;
  }

  .bossPlausibleFrame {
    height: 360px;
  }
}


/* DATA INFORME BOSS · Ajustos pestanya Programa */
.bossFilters {
  grid-template-columns: 1.25fr repeat(6, minmax(128px, 1fr)) auto;
}

.bossProgramKpis {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}

.bossDataView .bossGrid.three .chartCard {
  overflow: hidden;
}

.bossDataView .bossGrid.three .donutCardBody {
  grid-template-columns: 46% minmax(0, 1fr);
  gap: 8px;
  align-items: center;
  min-width: 0;
}

.bossDataView .bossGrid.three .inscriptionsSvgDonutWrap {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.bossDataView .bossGrid.three .inscriptionsSvgDonut {
  width: 176px !important;
  height: 176px !important;
  max-width: 100%;
}

.bossDataView .bossGrid.three .inscriptionsSvgDonutCenter strong {
  font-size: 30px;
}

.bossDataView .bossGrid.three .inscriptionsSvgDonutCenter span {
  font-size: 11px;
}

.bossDataView .bossGrid.three .inscriptionsDonutLegend {
  min-width: 0;
  width: 100%;
  overflow: visible;
}


.bossDataView .districtChartBody {
  width: 100%;
  min-width: 0;
}

.bossDataView .districtChartBody .recharts-wrapper,
.bossDataView .districtChartBody .recharts-surface {
  overflow: visible;
}

.bossDataView .bossGrid.three .donutLegendRow {
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
  font-size: 12px;
  line-height: 1.15;
}

.bossDataView .bossGrid.three .donutLegendContent {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.bossDataView .bossGrid.three .donutLegendRow span {
  min-width: 0;
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}

.bossDataView .bossGrid.three .donutLegendStats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: baseline;
}

.bossDataView .bossGrid.three .donutLegendStats b,
.bossDataView .bossGrid.three .donutLegendStats em {
  white-space: nowrap;
  font-size: 12px;
}

.bossDataView .bossGrid.three .donutLegendStats em {
  color: #555;
}

.bossDistrictChartBody {
  padding-right: 6px;
}

@media (max-width: 1420px) {
  .bossFilters {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .bossProgramKpis,
  .bossKpiGrid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .bossGrid.three {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 900px) {
  .bossFilters,
  .bossProgramKpis,
  .bossKpiGrid,
  .bossGrid.three {
    grid-template-columns: 1fr;
  }
  .bossDataView .bossGrid.three .donutCardBody {
    grid-template-columns: 1fr;
  }
}


.dashboardAuditPanel {
  margin: 18px 0 22px;
  padding: 22px;
  border: 1px solid #e2dfda;
  border-radius: 28px;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 18px 40px rgba(0,0,0,0.06);
}

.dashboardAuditHead {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  align-items: flex-start;
  margin-bottom: 10px;
}

.dashboardAuditHead span {
  display: block;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #777;
  font-weight: 900;
  margin-bottom: 4px;
}

.dashboardAuditHead h2 {
  margin: 0;
  font-size: 22px;
  line-height: 1.1;
}

.dashboardAuditHead b {
  padding: 10px 14px;
  border-radius: 999px;
  background: #111;
  color: #fff;
  white-space: nowrap;
  font-size: 13px;
}

.dashboardAuditPanel p {
  margin: 0 0 16px;
  max-width: 950px;
  color: #5f5f5f;
  line-height: 1.45;
}

.dashboardAuditTableWrap {
  width: 100%;
  overflow-x: auto;
}

.dashboardAuditTable {
  width: 100%;
  border-collapse: collapse;
  min-width: 900px;
  font-size: 13px;
}

.dashboardAuditTable th,
.dashboardAuditTable td {
  padding: 12px 10px;
  border-bottom: 1px solid #ece9e4;
  text-align: left;
  vertical-align: top;
}

.dashboardAuditTable th {
  background: #111;
  color: #fff;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  font-size: 11px;
}

.dashboardAuditTable td:first-child {
  font-weight: 900;
  white-space: nowrap;
}


/* ===== Fase 1 · Estructura: menú agrupat, barra superior i peu compacte ===== */
.app .sidebar {
  background: #fff !important;
  border-right: 1px solid #ebe8e3 !important;
  gap: 14px !important;
}

.app .sidebarNav {
  padding-top: 0 !important;
}

.navGroup + .navGroup {
  margin-top: 14px;
}

.navGroupTitle {
  margin: 0 0 6px;
  padding: 0 12px;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: .09em;
  text-transform: uppercase;
  color: #9a968f;
}

.app .sidebar .sidebarNav button {
  min-height: 40px !important;
  margin-bottom: 2px !important;
  padding: 6px 10px !important;
  border-radius: 12px !important;
  grid-template-columns: 28px minmax(0, 1fr) !important;
  gap: 10px !important;
  font-size: 14px;
  font-weight: 700;
  color: #2b2a28;
  background: transparent;
}

.app .sidebar .sidebarNav button:hover {
  background: #f3f2ef !important;
  color: #111 !important;
}

.app .sidebar .sidebarNav button.active {
  background: #111 !important;
  color: #fff !important;
  box-shadow: 0 8px 20px rgba(17,17,17,.14);
}

.app .sidebar .sidebarNav .navIcon {
  width: 28px;
  height: 28px;
  border-radius: 9px;
  font-size: 11px;
  background: #f1f0ed;
  color: #111;
}

.app .sidebar .sidebarNav button:hover .navIcon {
  background: #e7e5e0;
  color: #111;
}

.app .sidebar .sidebarNav button.active .navIcon {
  background: rgba(255,255,255,.16) !important;
  color: #fff !important;
}

.sideFooter {
  flex: 0 0 auto;
  display: grid;
  gap: 10px;
  padding-top: 12px;
  border-top: 1px solid #ebe8e3;
}

.sideStatus {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  font-size: 12px;
  font-weight: 700;
  color: #77736c;
  cursor: help;
}

.sideStatusDot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #3fb46a;
  box-shadow: 0 0 0 3px rgba(63,180,106,.16);
  flex-shrink: 0;
}

.sideUser {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) 34px;
  align-items: center;
  gap: 10px;
  padding: 8px;
  border-radius: 14px;
  background: #f5f4f1;
}

.sideAvatar {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: #111;
  color: #fff;
  font-size: 12px;
  font-weight: 900;
}

.sideUserText {
  display: grid;
  min-width: 0;
  line-height: 1.2;
}

.sideUserText b {
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sideUserText small {
  font-size: 11.5px;
  color: #77736c;
  font-weight: 700;
}

.sideLogout {
  width: 34px;
  height: 34px;
  border: 1px solid #e3e0da;
  background: #fff;
  border-radius: 10px;
  font-size: 15px;
  font-weight: 900;
  cursor: pointer;
}

.sideLogout:hover {
  background: #111;
  color: #fff;
  border-color: #111;
}

/* Menú plegat */
.app.sidebarCollapsed .navGroupTitle {
  height: 1px;
  margin: 8px 10px 10px;
  padding: 0;
  overflow: hidden;
  font-size: 0;
  background: #ebe8e3;
}

.app.sidebarCollapsed .navGroup + .navGroup {
  margin-top: 0;
}

.app.sidebarCollapsed .sidebar .sidebarNav button {
  grid-template-columns: 1fr !important;
  justify-items: center;
  padding: 6px !important;
}

.app.sidebarCollapsed .sideStatusText,
.app.sidebarCollapsed .sideUserText,
.app.sidebarCollapsed .sideAvatar {
  display: none;
}

.app.sidebarCollapsed .sideStatus {
  justify-content: center;
  padding: 0;
}

.app.sidebarCollapsed .sideUser {
  grid-template-columns: 1fr;
  justify-items: center;
  padding: 6px;
}

/* Barra superior: ruta + mode de dades + exportar */
.appBar {
  position: sticky;
  top: 0;
  z-index: 70;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin: -36px -36px 26px;
  padding: 12px 36px;
  background: rgba(247,247,245,.86);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-bottom: 1px solid rgba(17,17,17,.07);
}

.appBarCrumb {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
  color: #8a867f;
  font-weight: 700;
  white-space: nowrap;
}

.appBarCrumb strong {
  color: #111;
  font-weight: 850;
  overflow: hidden;
  text-overflow: ellipsis;
}

.appBarActions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.dataScopeCompact {
  display: inline-flex;
  padding: 3px;
  gap: 2px;
  background: #ecebe7;
  border-radius: 12px;
}

.dataScopeCompact button {
  border: 0;
  background: transparent;
  border-radius: 9px;
  padding: 7px 11px;
  font-size: 12.5px;
  font-weight: 800;
  color: #5d5a55;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.dataScopeCompact button span {
  font-size: 11px;
  font-weight: 800;
  color: #9a968f;
}

.dataScopeCompact button:hover {
  color: #111;
}

.dataScopeCompact button.active {
  background: #fff;
  color: #111;
  box-shadow: 0 1px 3px rgba(17,17,17,.12);
}

.dataScopeCompact button.active span {
  color: #111;
}

.exportMenu {
  position: relative;
}

.exportMenuButton {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: #111;
  color: #fff;
  border-radius: 12px;
  padding: 9px 14px;
  font-size: 12.5px;
  font-weight: 850;
  cursor: pointer;
}

.exportMenuButton:hover {
  background: #2b2b2b;
}

.exportMenuButton:disabled {
  opacity: .6;
  cursor: wait;
}

.exportMenuList {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  min-width: 170px;
  display: grid;
  padding: 6px;
  background: #fff;
  border: 1px solid #ebe8e3;
  border-radius: 14px;
  box-shadow: 0 18px 40px rgba(17,17,17,.14);
}

.exportMenuList button {
  border: 0;
  background: transparent;
  text-align: left;
  padding: 9px 10px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 750;
  cursor: pointer;
}

.exportMenuList button:hover {
  background: #f3f2ef;
}

@media (max-width: 1000px) {
  .appBar {
    flex-direction: column;
    align-items: flex-start;
  }
  .appBarActions {
    justify-content: flex-start;
  }
}

@media (max-width: 900px) {
  .appBar {
    margin: -22px -22px 20px;
    padding: 10px 22px;
  }
  .navGroupTitle,
  .sideStatusText,
  .sideUserText,
  .sideAvatar {
    display: none;
  }
  .sideUser {
    grid-template-columns: 1fr;
    justify-items: center;
  }
}


/* ===== Fase 2 · Dashboard: salutació compacta, filtres plegables i pestanyes ===== */
.dashboardGreeting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
  margin: -6px 0 18px;
  padding: 12px 16px;
  border-radius: 16px;
  background: linear-gradient(120deg, rgba(127,200,248,.20), rgba(255,99,146,.10));
  border: 1px solid rgba(17,17,17,.06);
}

.dashboardGreetingMain {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 14px;
  color: #3b3934;
}

.dashboardGreetingMain strong {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: -0.02em;
  color: #111;
}

.dashboardGreetingNext {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  font-size: 13px;
}

.dashboardGreetingNext span {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: #77736c;
}

.dashboardGreetingNext b {
  font-weight: 850;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 460px;
}

.dashboardGreetingNext small {
  color: #77736c;
  font-weight: 700;
  white-space: nowrap;
}

.app .dashboardFilterPanel {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 18px;
  margin-bottom: 18px;
}

.app .dashboardFilterPanel .dashboardDateInputs input,
.app .dashboardFilterPanel .dashboardSelectFilters select {
  padding: 8px 10px;
  border-radius: 11px;
  font-size: 13px;
  min-width: 150px;
}

.app .dashboardFilterPanel .dashboardSelectFilters {
  order: 3;
  flex-basis: 100%;
  padding-top: 12px;
  border-top: 1px solid #efede9;
}

.dashboardFilterActions {
  margin-left: auto;
  display: flex;
  gap: 8px;
  align-items: center;
}

.dashboardFilterToggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid #e3e0da;
  background: #fff;
  border-radius: 11px;
  padding: 8px 12px;
  font-size: 13px;
  font-weight: 850;
  cursor: pointer;
}

.dashboardFilterToggle:hover,
.dashboardFilterToggle.open {
  background: #f3f2ef;
}

.dashboardFilterToggle span {
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: #111;
  color: #fff;
  font-size: 11px;
  display: inline-grid;
  place-items: center;
}

.app .dashboardFilterPanel .resetDashboardFilters {
  padding: 8px 12px;
  border-radius: 11px;
  font-size: 13px;
  background: transparent;
  color: #111;
  border-color: #e3e0da;
}

.app .dashboardFilterPanel .resetDashboardFilters:hover {
  background: #111;
  color: #fff;
  border-color: #111;
}

.dashboardTabs {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin: 6px 0 18px;
  padding: 4px;
  width: fit-content;
  max-width: 100%;
  background: #ecebe7;
  border-radius: 14px;
}

.dashboardTabs button {
  border: 0;
  background: transparent;
  border-radius: 11px;
  padding: 9px 16px;
  font-size: 13.5px;
  font-weight: 850;
  color: #5d5a55;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dashboardTabs button:hover {
  color: #111;
}

.dashboardTabs button.active {
  background: #fff;
  color: #111;
  box-shadow: 0 1px 4px rgba(17,17,17,.12);
}

.dashboardTabs button span {
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: #ff6392;
  color: #fff;
  font-size: 11px;
  display: inline-grid;
  place-items: center;
}

.dashboardEmptyTab {
  padding: 28px;
  border-radius: 20px;
  background: #fff;
  border: 1px dashed #d9d6d0;
  color: #5d5a55;
  font-weight: 700;
}


.dashboardChartsGrid .inscriptionsDonutLegend .donutLegendStats {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.dashboardChartsGrid .inscriptionsDonutLegend .donutLegendStats em {
  font-style: normal;
  font-weight: 700;
  color: #77736c;
}

.liveBlock.featured .liveBlockHeader .badge {
  background: rgba(255,255,255,.16) !important;
  color: #fff !important;
  border-color: rgba(255,255,255,.28) !important;
  white-space: nowrap;
}


/* ===== Fase 3 · Acabats ===== */
.tempsCountdownButton .countDays.tempsCycleClosed {
  font-size: clamp(44px, 6vw, 84px) !important;
  line-height: .95 !important;
  letter-spacing: -0.05em;
  white-space: nowrap;
}

.ocupacioReview {
  margin-top: 16px;
  padding: 14px;
  border-radius: 16px;
  background: #fff7e0;
  border: 1px solid #f3dc8c;
  display: grid;
  gap: 10px;
}

.ocupacioReviewHead {
  display: grid;
  gap: 4px;
}

.ocupacioReviewHead strong {
  font-size: 14px;
  color: #6b5200;
}

.ocupacioReviewHead span,
.ocupacioReview small {
  font-size: 12.5px;
  color: #7a6a3a;
  font-weight: 600;
}

.ocupacioReview ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}

.ocupacioReview li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 10px;
  align-items: baseline;
  font-size: 12.5px;
}

.ocupacioReview li span {
  font-weight: 800;
  color: #7a6a3a;
}

.ocupacioReview li b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocupacioReview li em {
  font-style: normal;
  font-weight: 800;
  color: #6b5200;
  white-space: nowrap;
}


.app > .content {
  min-width: 0;
}

.participacioTableWrap {
  max-width: 100%;
  overflow-x: auto;
}


.participacioView {
  grid-template-columns: minmax(0, 1fr);
}

.participacioView > * {
  min-width: 0;
}


/* ===== Xifres oficials de participació ===== */
.participacioOficial {
  display: grid;
  gap: 16px;
}

.participacioOficial.loading {
  padding: 18px;
  border-radius: 18px;
  background: #fff;
  border: 1px dashed #d9d6d0;
  color: #5d5a55;
  font-weight: 700;
}

.participacioOficialHead h2 {
  margin: 2px 0 4px;
  font-size: 24px;
  letter-spacing: -0.03em;
}

.participacioOficialHead p {
  margin: 0;
  color: #5d5a55;
}

.participacioOficialKpis {
  display: grid;
  grid-template-columns: 1.4fr repeat(3, 1fr);
  gap: 12px;
}

.oficialKpi {
  background: #fff;
  border: 1px solid #ebe8e3;
  border-radius: 18px;
  padding: 16px 18px;
  display: grid;
  gap: 2px;
}

.oficialKpi span {
  font-size: 12px;
  font-weight: 850;
  color: #77736c;
  text-transform: uppercase;
  letter-spacing: .05em;
}

.oficialKpi strong {
  font-size: 30px;
  font-weight: 950;
  letter-spacing: -0.04em;
}

.oficialKpi strong em {
  font-style: normal;
  font-size: 18px;
  color: #9a968f;
}

.oficialKpi small {
  color: #77736c;
  font-weight: 700;
}

.oficialKpi.main {
  background: #111;
  color: #fff;
  border-color: #111;
}

.oficialKpi.main span,
.oficialKpi.main small {
  color: rgba(255,255,255,.7);
}

.oficialKpi.main strong {
  font-size: 40px;
}

.oficialKpi.warn {
  background: #fff7e0;
  border-color: #f3dc8c;
}

.participacioOficialGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.oficialCard {
  background: #fff;
  border: 1px solid #ebe8e3;
  border-radius: 20px;
  padding: 18px 20px;
  min-width: 0;
}

.oficialCard h3 {
  margin: 0 0 14px;
  font-size: 17px;
}

.oficialCard h3 small {
  font-size: 12px;
  color: #9a968f;
  font-weight: 700;
  margin-left: 6px;
}

.oficialBars {
  display: grid;
  gap: 10px;
}

.oficialBar div {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
  font-weight: 750;
  margin-bottom: 4px;
}

.oficialBar div b {
  font-weight: 900;
}

.oficialBar i {
  display: block;
  height: 8px;
  border-radius: 999px;
  background: #f1f0ed;
  overflow: hidden;
}

.oficialBar i em {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #5aa9e6, #7fc8f8);
}

.oficialBar.alt i em {
  background: linear-gradient(90deg, #ff6392, #ffa3be);
}

.oficialRankingHead {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}

.oficialCriteris {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.oficialCriteris span {
  font-size: 11.5px;
  font-weight: 800;
  padding: 4px 9px;
  border-radius: 999px;
  background: #f1f0ed;
  color: #5d5a55;
}

.oficialRanking {
  display: grid;
  gap: 6px;
}

.oficialRankingRow {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto auto;
  gap: 12px;
  align-items: center;
  padding: 9px 12px;
  border-radius: 14px;
  background: #f7f6f3;
}

.oficialRankingRow > b {
  width: 26px;
  height: 26px;
  border-radius: 999px;
  background: #111;
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 12px;
}

.oficialRankingRow div {
  display: grid;
  min-width: 0;
}

.oficialRankingRow div strong {
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.oficialRankingRow div span {
  font-size: 12px;
  color: #77736c;
  font-weight: 700;
}

.oficialRankingRow .criteri {
  font-style: normal;
  font-size: 11px;
  font-weight: 850;
  padding: 3px 8px;
  border-radius: 999px;
}

.oficialRankingRow .criteri.insc {
  background: rgba(90,169,230,.16);
  color: #1f78b7;
}

.oficialRankingRow .criteri.form {
  background: rgba(255,99,146,.14);
  color: #b72d61;
}

.oficialRankingValue {
  font-size: 18px;
  font-weight: 950;
  letter-spacing: -0.03em;
  min-width: 80px;
  text-align: right;
}

.oficialMore {
  margin-top: 10px;
  border: 1px solid #e3e0da;
  background: #fff;
  border-radius: 11px;
  padding: 8px 12px;
  font-weight: 850;
  cursor: pointer;
}

.oficialMore:hover {
  background: #f3f2ef;
}

.participacioOficialDivider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  color: #77736c;
  font-size: 12px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: .08em;
}

.participacioOficialDivider::before,
.participacioOficialDivider::after {
  content: "";
  flex: 1;
  height: 1px;
  background: #e3e0da;
}

@media (max-width: 1100px) {
  .participacioOficialKpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .participacioOficialGrid { grid-template-columns: 1fr; }
}


.participacioTipus {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 4px;
  width: fit-content;
  max-width: 100%;
  background: #ecebe7;
  border-radius: 13px;
}

.participacioTipus > span {
  font-size: 11px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: .06em;
  color: #77736c;
  padding: 0 8px;
}

.participacioTipus button {
  border: 0;
  background: transparent;
  border-radius: 10px;
  padding: 8px 13px;
  font-size: 13px;
  font-weight: 850;
  color: #5d5a55;
  cursor: pointer;
}

.participacioTipus button:hover {
  color: #111;
}

.participacioTipus button i {
  font-style: normal;
  margin-right: 6px;
  font-weight: 950;
}

.participacioTipus button.active {
  background: #fff;
  color: #111;
  box-shadow: 0 1px 4px rgba(17,17,17,.12);
}


/* ===== Inscripcions: mapa i filtres creuats ===== */
.inscView { display: grid; gap: 16px; }

.inscFilterPanel {
  background: #fff;
  border: 1px solid #ebe8e3;
  border-radius: 20px;
  padding: 14px 16px;
  display: grid;
  gap: 12px;
}

.inscFilterSelects {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.inscFilterSelects label { display: grid; gap: 4px; min-width: 0; }
.inscFilterSelects span { font-size: 11.5px; font-weight: 850; color: #77736c; }
.inscFilterSelects select {
  border: 1px solid #e3e0da;
  background: #f7f6f3;
  border-radius: 11px;
  padding: 8px 10px;
  font-size: 13px;
  font-weight: 750;
  min-width: 0;
  width: 100%;
}

.inscFilterRow { display: flex; gap: 12px; flex-wrap: wrap; }

.inscSegment {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  background: #ecebe7;
  border-radius: 12px;
}

.inscSegment > span {
  font-size: 11px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: .06em;
  color: #77736c;
  padding: 0 8px;
}

.inscSegment button {
  border: 0;
  background: transparent;
  border-radius: 9px;
  padding: 7px 12px;
  font-size: 12.5px;
  font-weight: 850;
  color: #5d5a55;
  cursor: pointer;
}

.inscSegment button.active { background: #fff; color: #111; box-shadow: 0 1px 3px rgba(17,17,17,.12); }

.inscActive {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid #efede9;
  font-size: 12.5px;
  color: #77736c;
  font-weight: 700;
}

.inscActive > span { margin-right: 6px; }
.inscActive b { color: #111; }

.inscChip {
  border: 0;
  background: #111;
  color: #fff;
  border-radius: 999px;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}

.inscChip b { color: #fff; margin-left: 4px; }
.inscChip.clear { background: #fff; color: #111; border: 1px solid #e3e0da; }

.inscKpis { display: grid; grid-template-columns: 1.3fr repeat(4, minmax(0, 1fr)); gap: 12px; }

.inscKpi {
  background: #fff;
  border: 1px solid #ebe8e3;
  border-radius: 18px;
  padding: 14px 16px;
  display: grid;
  gap: 2px;
}

.inscKpi span { font-size: 11.5px; font-weight: 850; color: #77736c; text-transform: uppercase; letter-spacing: .05em; }
.inscKpi strong { font-size: 28px; font-weight: 950; letter-spacing: -0.04em; }
.inscKpi small { color: #77736c; font-weight: 700; font-size: 12px; }
.inscKpi.main { background: #111; color: #fff; border-color: #111; }
.inscKpi.main span, .inscKpi.main small { color: rgba(255,255,255,.7); }
.inscKpi.main strong { font-size: 36px; }

.inscMapGrid { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.inscMapSide { display: grid; gap: 16px; }

.inscMapCard, .inscBarsCard {
  background: #fff;
  border: 1px solid #ebe8e3;
  border-radius: 20px;
  padding: 16px 18px;
  min-width: 0;
}

.inscMapCard header, .inscBarsCard header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 12px;
}

.inscMapCard h3, .inscBarsCard h3 { margin: 0; font-size: 16px; }
.inscMapCard header span, .inscBarsCard header span { font-size: 12px; color: #9a968f; font-weight: 700; }

.inscMapWrap { position: relative; }
.inscMap { height: 520px; border-radius: 14px; overflow: hidden; background: #f1f0ed; }
.inscMapError { margin-top: 8px; color: #b72d61; font-weight: 700; font-size: 13px; }

.inscMapControls {
  position: absolute;
  z-index: 500;
  top: 10px;
  right: 10px;
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  background: rgba(255,255,255,.92);
  border-radius: 11px;
  box-shadow: 0 4px 14px rgba(17,17,17,.12);
}

.inscMapControls button {
  border: 0;
  background: transparent;
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 850;
  cursor: pointer;
}

.inscMapControls button.active { background: #111; color: #fff; }

.inscMapLegend { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 10px; font-size: 12px; font-weight: 700; color: #5d5a55; }
.inscMapLegend i { display: inline-block; width: 12px; height: 12px; border-radius: 4px; margin-right: 6px; vertical-align: -2px; }
.legendDistrict { background: linear-gradient(135deg, #e8f3fc, #1f78b7); }
.legendCat { background: #ff6392; border-radius: 999px !important; }
.legendEsp { background: #cdb4db; border-radius: 999px !important; }

.inscCardsGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
.inscCardsGrid.two { grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); }

.inscBarsCard.hasSelection { border-color: #111; box-shadow: 0 0 0 1px #111; }

.inscClear {
  border: 0;
  background: #f3f2ef;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11.5px;
  font-weight: 850;
  cursor: pointer;
}

.inscBars { display: grid; gap: 4px; }

.inscBar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 4px 10px;
  border: 0;
  background: transparent;
  text-align: left;
  padding: 6px 8px;
  border-radius: 10px;
  cursor: pointer;
  font: inherit;
}

.inscBar:hover { background: #f5f4f1; }
.inscBar.selected { background: #111; color: #fff; }
.inscBar.dimmed { opacity: .45; }

.inscBarLabel { font-size: 13px; font-weight: 750; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.inscBarValue { font-size: 12.5px; font-weight: 900; white-space: nowrap; }

.inscBarTrack { grid-column: 1 / -1; height: 7px; border-radius: 999px; background: #f1f0ed; overflow: hidden; }
.inscBar.selected .inscBarTrack { background: rgba(255,255,255,.2); }
.inscBarTrack i { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #5aa9e6, #7fc8f8); }
.inscBarTrack.pink i { background: linear-gradient(90deg, #ff6392, #ffa3be); }
.inscBarTrack.purple i { background: linear-gradient(90deg, #a77fc4, #cdb4db); }
.inscBarTrack.green i { background: linear-gradient(90deg, #4aa79c, #b9fbc0); }
.inscBarTrack.yellow i { background: linear-gradient(90deg, #f0c419, #ffe45e); }
.inscBar.selected .inscBarTrack i { background: #fff; }

.inscMore {
  margin-top: 8px;
  border: 1px solid #e3e0da;
  background: #fff;
  border-radius: 10px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 850;
  cursor: pointer;
}

.inscEmpty { color: #9a968f; font-weight: 700; font-size: 13px; margin: 6px 0; }

.inscFootnote { margin: 0; font-size: 12px; color: #77736c; line-height: 1.5; }

@media (max-width: 1200px) {
  .inscFilterSelects { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .inscKpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .inscMapGrid, .inscCardsGrid, .inscCardsGrid.two { grid-template-columns: 1fr; }
}


/* Clipping */
.clippingPending { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.clippingPending a { font-weight: 850; color: inherit; }
.clippingTopList { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; counter-reset: top; }
.clippingTopList li { display: grid; grid-template-columns: 26px 1fr auto; gap: 10px; align-items: start; padding: 9px 4px; border-bottom: 1px solid #efece6; counter-increment: top; }
.clippingTopList li::before { content: counter(top); font-weight: 900; color: #a39e95; font-size: 13px; }
.clippingTopList li:last-child { border-bottom: 0; }
.clippingTopList li div { display: grid; gap: 3px; min-width: 0; }
.clippingTopList li b { font-size: 13.5px; line-height: 1.3; }
.clippingTopList li a { color: inherit; text-decoration: none; }
.clippingTopList li a:hover b { text-decoration: underline; }
.clippingTopList li span { font-size: 12px; color: #77736c; font-weight: 650; }
.clippingTopList li strong { font-size: 13.5px; font-weight: 900; white-space: nowrap; }
.clippingRecullList { display: grid; gap: 6px; max-height: 520px; overflow: auto; }
.clippingRecullList button { display: grid; gap: 2px; text-align: left; background: #f7f5f1; border: 1px solid transparent; border-radius: 12px; padding: 10px 12px; cursor: pointer; font: inherit; }
.clippingRecullList button:hover { border-color: #d9d4cb; }
.clippingRecullList button.selected { background: #111; color: #fff; }
.clippingRecullList button b { font-size: 13.5px; }
.clippingRecullList button span { font-size: 12px; color: #77736c; font-weight: 650; }
.clippingRecullList button.selected span { color: rgba(255,255,255,.7); }

/* ===== Mode presentació ===== */
body.presenting { overflow: hidden; }
.presOpenButton { border: 1px solid #111; background: #fff; color: #111; border-radius: 12px; height: 38px; padding: 0 14px; font-weight: 850; font-size: 12.5px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
.presOpenButton:hover { background: #111; color: #fff; }
.presOpenButton span { font-size: 11px; }

.presRoot { position: fixed; inset: 0; z-index: 2000; display: grid; grid-template-columns: 270px 1fr; background: #f7f6f2; color: #111; font-family: Montserrat, Arial, sans-serif; overflow: hidden; animation: presFadeIn .45s ease both; }
.presRoot.navClosed { grid-template-columns: 0 1fr; }
.presRoot.laserOn, .presRoot.laserOn * { cursor: none !important; }
@keyframes presFadeIn { from { opacity: 0; } to { opacity: 1; } }

.presBackdrop { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }
.presBackdrop i { position: absolute; width: 52vw; height: 52vw; border-radius: 50%; filter: blur(90px); opacity: .45; animation: presFloat 26s ease-in-out infinite alternate; }
.presBackdrop i:nth-child(1) { background: #a2d2ff; left: -10vw; top: -18vw; }
.presBackdrop i:nth-child(2) { background: #ffc2d6; right: -14vw; top: 10vh; animation-duration: 32s; animation-delay: -8s; }
.presBackdrop i:nth-child(3) { background: #e3d5f0; left: 30vw; bottom: -30vw; animation-duration: 38s; animation-delay: -14s; }
@keyframes presFloat { 0% { transform: translate(0, 0) scale(1); } 50% { transform: translate(6vw, 4vh) scale(1.08); } 100% { transform: translate(-4vw, 8vh) scale(.95); } }

.presNav { position: relative; z-index: 1; display: flex; flex-direction: column; padding: 26px 18px 22px 22px; border-right: 1px solid rgba(17,17,17,.07); background: rgba(255,255,255,.55); backdrop-filter: blur(14px); overflow: hidden auto; scrollbar-width: none; transition: opacity .3s ease; }
.presRoot.navClosed .presNav { opacity: 0; pointer-events: none; }
.presBrand { margin-bottom: 26px; font-size: 13px; }
.presBrand .brandLogo { width: 36px; }
.presNavKicker { margin: 0; font-size: 10.5px; font-weight: 850; letter-spacing: .14em; text-transform: uppercase; color: #8a867f; }
.presNavTitle { margin: 2px 0 22px; font-size: 24px; font-weight: 900; letter-spacing: -.04em; color: #111; }
.presNavList { list-style: none; margin: 0; padding: 0; position: relative; display: grid; gap: 4px; }
.presNavList::before { content: ""; position: absolute; left: 6px; top: 10px; bottom: 10px; width: 2px; background: #e4e1db; border-radius: 2px; }
.presNavList > li { position: relative; padding-left: 24px; }
.presDot { position: absolute; left: 0; top: 11px; width: 14px; height: 14px; border-radius: 50%; background: #f7f6f2; border: 2px solid #cfcac1; transition: .3s ease; }
.presNavList > li.done .presDot { background: #111; border-color: #111; transform: scale(.7); }
.presNavList > li.on .presDot { background: #ff6392; border-color: #ff6392; box-shadow: 0 0 0 6px rgba(255,99,146,.18); }
.presNavList button { border: 0; background: transparent; padding: 7px 6px; text-align: left; cursor: pointer; display: flex; gap: 10px; align-items: baseline; width: 100%; border-radius: 10px; color: #77736c; font: inherit; }
.presNavList button:hover { background: rgba(17,17,17,.04); color: #111; }
.presNavNum { font-size: 11px; font-weight: 800; color: #a39e95; width: 18px; flex-shrink: 0; }
.presNavLabel { font-size: 15px; font-weight: 750; line-height: 1.2; display: grid; }
.presNavLabel small { font-size: 11px; color: #a39e95; font-weight: 700; }
.presNavList > li.on > button { color: #111; }
.presNavList > li.on .presNavLabel { font-weight: 900; }
.presNavList ol { list-style: none; margin: 2px 0 8px 28px; padding: 0; display: grid; gap: 3px; }
.presNavList ol button { font-size: 12.5px; font-weight: 750; padding: 6px 10px; background: rgba(17,17,17,.04); }
.presNavList ol li.here button { background: #111; color: #fff; }
.presNavFoot { margin: auto 0 0; padding-top: 18px; font-size: 10.5px; font-weight: 850; letter-spacing: .12em; text-transform: uppercase; color: #a39e95; }

.presMain { position: relative; z-index: 1; display: grid; grid-template-rows: auto 1fr auto; min-width: 0; min-height: 0; }
.presTopbar { display: flex; align-items: center; gap: 8px; padding: 16px 26px 6px; }
.presWhere { font-size: 12px; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: #ff6392; margin-right: auto; margin-left: 6px; }
.presCounter { font-size: 13px; font-weight: 800; color: #8a867f; margin-right: 8px; font-variant-numeric: tabular-nums; }
.presIconBtn { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(17,17,17,.1); background: rgba(255,255,255,.75); color: #111; font-size: 17px; font-weight: 800; display: inline-grid; place-items: center; cursor: pointer; transition: .2s ease; }
.presIconBtn:hover { background: #111; color: #fff; transform: translateY(-1px); }
.presIconBtn.active { background: #111; color: #fff; }
.presIconBtn:disabled { opacity: .3; cursor: default; transform: none; background: rgba(255,255,255,.75); color: #111; }

.presViewport { position: relative; min-height: 0; overflow: hidden; padding: 4px 34px 0; }
.presSlide { height: 100%; animation: presSlideIn .65s cubic-bezier(.2,.8,.2,1) both; }
.presSlide.back { animation-name: presSlideBack; }
@keyframes presSlideIn { from { opacity: 0; transform: translateX(60px) scale(.985); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
@keyframes presSlideBack { from { opacity: 0; transform: translateX(-60px) scale(.985); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
.presAnim { animation: presRise .7s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d, 0ms); }
@keyframes presRise { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: none; } }

.presFooter { display: flex; align-items: center; gap: 10px; padding: 10px 26px 18px 34px; }
.presProgress { flex: 1; height: 3px; background: rgba(17,17,17,.08); border-radius: 3px; overflow: hidden; margin-right: 10px; }
.presProgress i { display: block; height: 100%; background: linear-gradient(90deg, #5aa9e6, #ff6392); border-radius: 3px; transition: width .6s cubic-bezier(.2,.8,.2,1); }

.presSlideInner { height: 100%; display: grid; grid-template-rows: auto 1fr; gap: 18px; min-height: 0; }
.presHead { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; }
.presKicker { margin: 0 0 6px; display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 900; letter-spacing: .14em; text-transform: uppercase; color: #8a867f; }
.presKicker span { color: #ff6392; }
.presHead h2 { margin: 0; font-size: clamp(30px, 3.6vw, 56px); line-height: 1; font-weight: 900; letter-spacing: -.045em; }
.presHeadStat { text-align: right; display: grid; gap: 2px; }
.presHeadStat strong { font-size: clamp(30px, 3.4vw, 52px); font-weight: 950; letter-spacing: -.05em; line-height: 1; font-variant-numeric: tabular-nums; }
.presHeadStat span { font-size: 13px; font-weight: 750; color: #77736c; }
.presHeadStats { display: flex; gap: 28px; }
.presHeadStats div { display: grid; text-align: right; }
.presHeadStats strong { font-size: clamp(26px, 2.8vw, 44px); font-weight: 950; letter-spacing: -.05em; line-height: 1; font-variant-numeric: tabular-nums; }
.presHeadStats span { font-size: 12.5px; font-weight: 750; color: #77736c; }
.presHint { font-size: 13px; font-weight: 750; color: #8a867f; }
.presChip { border: 0; background: #111; color: #fff; border-radius: 999px; padding: 9px 16px; font-weight: 850; font-size: 13px; cursor: pointer; }

.presGrid { display: grid; gap: 16px; min-height: 0; }
.presGridHero { grid-template-columns: 1.1fr 1fr 1fr; }
.presGridProgram { grid-template-columns: 1.6fr 1fr; }
.presGridMap { grid-template-columns: 1.65fr 1fr; }
.presGridFour { grid-template-columns: repeat(4, minmax(0, 1fr)); align-content: start; }
.presWide { grid-column: span 2; }
.presGridPress { grid-template-columns: 1.3fr 1fr 1fr; grid-template-rows: auto 1fr; }
.presStatRow { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }

.presCard { background: rgba(255,255,255,.82); border: 1px solid rgba(17,17,17,.06); border-radius: 24px; padding: 22px 24px; box-shadow: 0 18px 50px -30px rgba(17,17,17,.25); min-height: 0; overflow: auto; scrollbar-width: thin; backdrop-filter: blur(8px); }
.presCard h3 { margin: 0 0 14px; font-size: 15px; font-weight: 900; letter-spacing: -.01em; display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.presCard h3 small { font-size: 11.5px; color: #a39e95; font-weight: 750; }
.presCard h4 { margin: 18px 0 8px; font-size: 12px; font-weight: 900; letter-spacing: .08em; text-transform: uppercase; color: #8a867f; }
.presSubhead { margin-top: 22px !important; }
.presBig { background: #111; color: #fff; display: flex; flex-direction: column; justify-content: center; gap: 8px; position: relative; overflow: hidden; }
.presBig::after { content: ""; position: absolute; width: 380px; height: 380px; right: -140px; bottom: -160px; border-radius: 50%; background: radial-gradient(circle, rgba(255,99,146,.55), transparent 65%); animation: presPulse 6s ease-in-out infinite; }
@keyframes presPulse { 50% { transform: scale(1.15); opacity: .7; } }
.presBig > span { font-size: 13px; font-weight: 850; letter-spacing: .12em; text-transform: uppercase; color: rgba(255,255,255,.65); }
.presBig { container-type: inline-size; }
.presHuge { font-size: min(19cqi, 120px); font-weight: 950; letter-spacing: -.06em; line-height: .92; font-variant-numeric: tabular-nums; position: relative; z-index: 1; }
.presBig small { font-size: 14px; color: rgba(255,255,255,.7); font-weight: 700; position: relative; z-index: 1; }
.presMid { display: block; font-size: clamp(40px, 4.6vw, 72px); font-weight: 950; letter-spacing: -.05em; line-height: 1; margin: 4px 0; font-variant-numeric: tabular-nums; }
.presDetail { margin-top: 18px; padding: 14px 16px; border-radius: 16px; background: rgba(255,255,255,.1); display: grid; gap: 4px; position: relative; z-index: 1; animation: presRise .45s ease both; }
.presCard:not(.presBig) .presDetail { background: #f4f2ee; }
.presDetail b { font-size: 15px; }
.presDetail span { font-size: 13px; font-weight: 700; opacity: .85; }
.presDetail em { font-size: 12px; font-style: normal; opacity: .7; }
.presNote { font-size: 12.5px; color: #8a867f; font-weight: 700; margin: 12px 0 0; }
.presEmpty { padding: 40px; border-radius: 24px; background: rgba(255,255,255,.7); font-weight: 750; color: #77736c; align-self: start; }

.presBars { display: grid; gap: 10px; }
.presBar { display: grid; grid-template-columns: 1fr auto; gap: 5px 12px; align-items: baseline; border: 0; background: transparent; padding: 4px 6px; margin: 0 -6px; border-radius: 10px; text-align: left; font: inherit; color: inherit; animation: presRise .6s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d); transition: opacity .25s ease, background .2s ease; }
button.presBar { cursor: pointer; }
button.presBar:hover { background: rgba(17,17,17,.04); }
.presBar.dimmed { opacity: .35; }
.presBar.selected { background: rgba(17,17,17,.06); }
.presBarLabel { font-size: 13.5px; font-weight: 800; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.25; }
.presBarValue { font-size: 13.5px; font-weight: 900; font-variant-numeric: tabular-nums; white-space: nowrap; }
.presBarValue small { margin-left: 6px; font-size: 11.5px; color: #a39e95; font-weight: 800; }
.presBarTrack { grid-column: 1 / -1; height: 8px; border-radius: 8px; background: rgba(17,17,17,.06); overflow: hidden; }
.presBarTrack i { display: block; height: 100%; width: var(--w); border-radius: 8px; background: var(--c); transform-origin: left; animation: presGrow 1.1s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d); }
.presBig .presBarTrack { background: rgba(255,255,255,.12); }
@keyframes presGrow { from { transform: scaleX(0); } to { transform: scaleX(1); } }

.presColumns { display: flex; align-items: stretch; gap: 8px; height: calc(100% - 34px); min-height: 220px; }
.presColumn { flex: 1; display: grid; grid-template-rows: auto 1fr auto; gap: 6px; border: 0; background: transparent; padding: 0; cursor: default; font: inherit; color: inherit; min-width: 0; }
.presColumnValue { font-size: 12px; font-weight: 900; text-align: center; opacity: 0; transform: translateY(6px); transition: .2s ease; font-variant-numeric: tabular-nums; }
.presColumn.hover .presColumnValue, .presColumn.peak .presColumnValue { opacity: 1; transform: none; }
.presColumnBar { position: relative; display: flex; align-items: flex-end; border-radius: 12px; background: rgba(17,17,17,.035); overflow: hidden; }
.presColumnBar i { display: block; width: 100%; height: var(--h); border-radius: 12px; background: linear-gradient(180deg, var(--c), color-mix(in srgb, var(--c) 55%, #fff)); transform-origin: bottom; animation: presGrowUp 1s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d); transition: filter .2s ease; }
.presColumn.hover .presColumnBar i { filter: brightness(.85) saturate(1.3); }
.presColumnLabel { font-size: clamp(9.5px, .8vw, 11.5px); font-weight: 800; color: #8a867f; text-align: center; text-transform: capitalize; overflow: hidden; white-space: nowrap; }
@keyframes presGrowUp { from { transform: scaleY(0); } to { transform: scaleY(1); } }

.presMapCard { padding: 0; position: relative; overflow: hidden; display: flex; flex-direction: column; }
.presMap { position: relative; flex: 1; min-height: 0; }
.presMapCanvas { position: absolute; inset: 0; background: #eef0f2; }
.presMapError { position: absolute; inset: auto 16px 16px; background: #fff; padding: 10px 14px; border-radius: 12px; font-weight: 700; font-size: 13px; }
.presMapHint { position: absolute; left: 16px; top: 14px; z-index: 500; margin: 0; padding: 8px 12px; border-radius: 999px; background: rgba(17,17,17,.85); color: #fff; font-size: 12px; font-weight: 800; pointer-events: none; }
.presInscMap { padding: 14px; }
.presInscMap .inscMapWrap { height: 100%; display: flex; flex-direction: column; }
.presInscMap .inscMap { height: auto; flex: 1; min-height: 300px; }
.presTooltip { font-family: Montserrat, Arial, sans-serif; font-size: 12.5px; border-radius: 10px; padding: 8px 10px; }
.presSide { display: flex; flex-direction: column; }
.presBack { align-self: flex-start; border: 0; background: #f4f2ee; border-radius: 999px; padding: 7px 12px; font-weight: 850; font-size: 12px; cursor: pointer; margin-bottom: 12px; }
.presBack:hover { background: #111; color: #fff; }
.presDistrictDetail { animation: presRise .45s ease both; }
.presDistrictDetail h3 { font-size: 22px; margin-bottom: 4px; }
.presDistrictDetail > small { font-size: 13px; font-weight: 700; color: #77736c; }

.presTile { background: rgba(255,255,255,.85); border: 1px solid rgba(17,17,17,.06); border-radius: 22px; padding: 18px 20px; display: grid; gap: 4px; box-shadow: 0 18px 50px -30px rgba(17,17,17,.25); }
.presTile span { font-size: 12px; font-weight: 850; letter-spacing: .1em; text-transform: uppercase; color: #8a867f; }
.presTile strong { font-size: clamp(28px, 3.2vw, 52px); font-weight: 950; letter-spacing: -.05em; line-height: 1; font-variant-numeric: tabular-nums; }
.presTile small { font-size: 12.5px; color: #8a867f; font-weight: 700; }
.presTile.main { background: #111; color: #fff; border-color: #111; }
.presTile.main span, .presTile.main small { color: rgba(255,255,255,.65); }

.presQuotes { display: grid; gap: 14px; align-content: start; }
.presQuotes h3 { margin-bottom: 0; }
.presQuotes figure { margin: 0; padding: 14px 16px; border-radius: 16px; background: #f6f4f0; border-left: 4px solid #ff6392; }
.presQuotes blockquote { margin: 0 0 6px; font-size: 15px; font-weight: 800; line-height: 1.3; letter-spacing: -.01em; }
.presQuotes figcaption { font-size: 12px; color: #77736c; font-weight: 700; }

.presCover { height: 100%; display: flex; flex-direction: column; justify-content: center; gap: 4vh; padding: 0 2vw 2vh; }
.presCoverTop { display: flex; justify-content: space-between; align-items: center; }
.presCoverLogo { width: 86px; }
.presCoverTitle { margin: 0; font-size: clamp(54px, 8.2vw, 148px); line-height: .9; font-weight: 950; letter-spacing: -.065em; }
.presCoverTitle em { font-style: normal; background: linear-gradient(90deg, #5aa9e6, #ff6392 60%, #cdb4db); -webkit-background-clip: text; background-clip: text; color: transparent; background-size: 200% 100%; animation: presShine 8s ease-in-out infinite alternate; }
@keyframes presShine { to { background-position: 100% 0; } }
.presCoverTiles { display: grid; grid-template-columns: 1.4fr repeat(3, 1fr); gap: 16px; }
.presCoverTiles .presTile.main strong { font-size: clamp(40px, 4.6vw, 76px); }
.presEnd { align-items: center; text-align: center; }
.presEndLogo { width: 120px; }
.presEndLine { font-size: clamp(18px, 1.8vw, 26px); font-weight: 700; color: #55524c; margin: 0; }
.presEndLine b { color: #111; font-weight: 950; font-variant-numeric: tabular-nums; }

.presOverview { position: absolute; inset: 0; z-index: 30; background: rgba(247,246,242,.94); backdrop-filter: blur(16px); padding: 28px 34px; overflow: auto; animation: presFadeIn .3s ease both; }
.presOverview header { display: flex; align-items: baseline; gap: 14px; margin-bottom: 24px; }
.presOverview h2 { margin: 0; font-size: 28px; font-weight: 900; letter-spacing: -.03em; }
.presOverview header span { color: #8a867f; font-weight: 750; margin-right: auto; }
.presOverviewGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
.presThumb { aspect-ratio: 16 / 10; border: 1px solid rgba(17,17,17,.08); border-radius: 20px; background: #fff; padding: 18px; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; text-align: left; cursor: pointer; font: inherit; color: inherit; animation: presRise .5s ease both; animation-delay: var(--d); transition: transform .2s ease, box-shadow .2s ease; position: relative; overflow: hidden; }
.presThumb::after { content: ""; position: absolute; right: -40px; bottom: -40px; width: 140px; height: 140px; border-radius: 50%; background: radial-gradient(circle, rgba(162,210,255,.7), transparent 70%); }
.presThumb:hover { transform: translateY(-3px); box-shadow: 0 20px 40px -24px rgba(17,17,17,.4); }
.presThumb.current { outline: 3px solid #ff6392; }
.presThumb > span, .presThumb > strong { position: relative; z-index: 1; }
.presThumbNum { font-size: 40px; font-weight: 950; letter-spacing: -.05em; line-height: 1; color: #e4e1db; }
.presThumbSection { font-size: 11px; font-weight: 900; letter-spacing: .12em; text-transform: uppercase; color: #ff6392; margin-top: auto; }
.presThumb strong { font-size: 17px; font-weight: 900; letter-spacing: -.02em; }

.presHelp { position: absolute; inset: 0; z-index: 40; display: grid; place-items: center; background: rgba(17,17,17,.35); animation: presFadeIn .2s ease both; }
.presHelp > div { background: #fff; border-radius: 24px; padding: 26px 30px; min-width: 340px; box-shadow: 0 30px 80px -30px rgba(0,0,0,.5); }
.presHelp h3 { margin: 0 0 14px; font-size: 20px; font-weight: 900; }
.presHelp dl { display: grid; grid-template-columns: auto 1fr; gap: 8px 18px; margin: 0; }
.presHelp dt { font-weight: 900; font-size: 13px; background: #f4f2ee; border-radius: 8px; padding: 3px 8px; justify-self: start; }
.presHelp dd { margin: 0; font-weight: 700; font-size: 14px; align-self: center; }
.presHelp p { margin: 16px 0 0; font-size: 13px; }

.presLaser { position: fixed; left: -9px; top: -9px; width: 18px; height: 18px; border-radius: 50%; background: #ff2d55; box-shadow: 0 0 0 4px rgba(255,45,85,.25), 0 0 24px 8px rgba(255,45,85,.55); pointer-events: none; z-index: 3000; }

@media (max-width: 1100px) {
  .presRoot { grid-template-columns: 0 1fr; }
  .presNav { display: none; }
  .presGridHero, .presGridProgram, .presGridMap, .presGridPress { grid-template-columns: 1fr; }
  .presGridFour, .presStatRow, .presCoverTiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .presViewport { overflow: auto; }
  .presMapCard { min-height: 420px; }
}
@media (prefers-reduced-motion: reduce) {
  .presRoot *, .presRoot *::before, .presRoot *::after { animation-duration: .01ms !important; animation-delay: 0ms !important; transition: none !important; }
}

/* Presentació · diapositives addicionals */
.presCapital::first-letter { text-transform: uppercase; }
.presGridCalendar { grid-template-columns: 1.9fr 1fr; }
.presHeatmap { display: grid; gap: 5px; height: 100%; align-content: center; }
.presHeatDayNums, .presHeatCells { display: grid; grid-template-columns: repeat(31, minmax(0, 1fr)); gap: 4px; }
.presHeatDayNums { margin-left: 52px; font-size: 10.5px; font-weight: 800; color: #a39e95; text-align: center; }
.presHeatRow { display: grid; grid-template-columns: 44px 1fr; gap: 8px; align-items: center; }
.presHeatMonth { font-size: 12px; font-weight: 900; text-transform: capitalize; color: #55524c; }
.presHeatCells button { border: 0; padding: 0; border-radius: 5px; background: var(--c); aspect-ratio: 1; animation: presPop .5s cubic-bezier(.3,1.6,.5,1) both; animation-delay: var(--d); cursor: pointer; transition: transform .15s ease, box-shadow .15s ease; }
.presHeatCells button.weekend { box-shadow: inset 0 -3px 0 rgba(17,17,17,.12); }
.presHeatCells button:hover { transform: scale(1.3); box-shadow: 0 4px 12px rgba(17,17,17,.25); position: relative; z-index: 2; }
.presHeatCells button.selected { outline: 2.5px solid #111; outline-offset: 1px; position: relative; z-index: 2; }
.presHeatCells button.best { box-shadow: 0 0 0 2.5px #ff6392; }
@keyframes presPop { from { transform: scale(0); opacity: 0; } to { transform: scale(1); opacity: 1; } }
.presHeatLegend { display: flex; margin-top: 6px; align-items: center; gap: 4px; justify-content: flex-end; font-size: 11.5px; font-weight: 750; color: #8a867f; }
.presHeatLegend i { width: 14px; height: 14px; border-radius: 3px; }
.presHeatLegend span { margin: 0 4px; }
.presRecordLine { border: 0; background: #111; color: #fff; border-radius: 18px; padding: 16px 18px; text-align: left; display: grid; gap: 2px; cursor: pointer; font: inherit; }
.presRecordLine strong { font-size: 44px; font-weight: 950; letter-spacing: -.05em; line-height: 1; }
.presRecordLine span { font-size: 13.5px; font-weight: 750; color: rgba(255,255,255,.75); }
.presDayList { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 8px; }
.presDayList li { display: grid; grid-template-columns: 48px 1fr; gap: 10px; padding: 9px 10px; border-radius: 12px; background: #f6f4f0; }
.presDayList b { font-size: 13px; font-weight: 900; font-variant-numeric: tabular-nums; }
.presDayList span { font-size: 13px; font-weight: 750; line-height: 1.3; display: grid; gap: 2px; }
.presDayList em { font-style: normal; font-size: 11.5px; color: #8a867f; font-weight: 700; }

.presGridClock { grid-template-columns: 1.5fr 1fr; }
.presClockCard { display: flex; flex-direction: column; align-items: center; justify-content: center; }
.presClock { width: 100%; max-height: calc(100% - 50px); flex: 1; min-height: 0; overflow: visible; }
.presClockFace { fill: #111; animation: presPop .7s cubic-bezier(.3,1.6,.5,1) both; animation-delay: .15s; transform-box: fill-box; transform-origin: center; }
.presClockTick { font-size: 12px; font-weight: 850; fill: #a39e95; text-anchor: middle; }
.presClockHit { stroke: transparent; stroke-width: 22; }
.presClockHour { cursor: pointer; }
.presClockBar { stroke: #5AA9E6; stroke-width: 13; stroke-linecap: round; stroke-dasharray: var(--len) 999; stroke-dashoffset: var(--len); animation: presDraw 1s cubic-bezier(.2,.8,.2,1) forwards; animation-delay: var(--d); transition: stroke .2s ease; }
.presClockBar.active { stroke: #FF6392; }
@keyframes presDraw { to { stroke-dashoffset: 0; } }
.presClockValue { fill: #fff; font-size: 30px; font-weight: 950; text-anchor: middle; letter-spacing: -.04em; }
.presClockLabel { fill: rgba(255,255,255,.7); font-size: 10.5px; font-weight: 800; text-anchor: middle; }
.presClockCard .presNote { text-align: center; max-width: 520px; }

.presGridRings { grid-template-columns: 1.5fr 1fr; }
.presRings { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px 12px; justify-items: center; align-content: center; height: calc(100% - 34px); }
.presRings.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.presRing { position: relative; display: grid; justify-items: center; text-align: center; gap: 2px; }
.presRing svg { width: clamp(96px, 9vw, 132px); height: auto; transform: rotate(-90deg); }
.presRingTrack { fill: none; stroke: rgba(17,17,17,.07); stroke-width: 12; }
.presRingValue { fill: none; stroke: var(--c); stroke-width: 12; stroke-linecap: round; stroke-dasharray: var(--circ); stroke-dashoffset: var(--circ); animation: presRingFill 1.4s cubic-bezier(.2,.8,.2,1) forwards; animation-delay: var(--d); }
@keyframes presRingFill { to { stroke-dashoffset: var(--off); } }
.presRing strong { position: absolute; top: calc(clamp(96px, 9vw, 132px) / 2 - 18px); font-size: clamp(20px, 1.9vw, 28px); font-weight: 950; letter-spacing: -.04em; }
.presRing span { font-size: 13.5px; font-weight: 850; margin-top: 4px; }
.presRing small { font-size: 11.5px; font-weight: 700; color: #8a867f; }

.presLineCard { display: flex; flex-direction: column; gap: 8px; }
.presLine { width: 100%; flex: 1; min-height: 0; }
.presGridLine { stroke: rgba(17,17,17,.07); stroke-dasharray: 4 6; }
.presAxis { font-size: 12px; font-weight: 800; fill: #a39e95; text-transform: capitalize; }
.presLinePath { fill: none; stroke: #FF6392; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 1; animation: presDraw 2.6s cubic-bezier(.45,.05,.25,1) forwards; animation-delay: .35s; }
.presAreaFill { opacity: 0; animation: presFadeIn 1.2s ease forwards; animation-delay: 2.2s; }
.presDayBar { fill: #5AA9E6; opacity: .45; transform-box: fill-box; transform-origin: bottom; animation: presGrowUp .6s ease both; animation-delay: var(--d); }
.presPeak circle { fill: #111; stroke: #fff; stroke-width: 3; }
.presPeak text { font-size: 13px; font-weight: 900; fill: #111; }
.presPeak { opacity: 0; animation: presFadeIn .6s ease forwards; animation-delay: 2.6s; }
.presCursor line { stroke: #111; stroke-width: 1.5; stroke-dasharray: 3 4; }
.presCursor circle { fill: #FF6392; stroke: #fff; stroke-width: 3; }
.presLineInfo { display: flex; gap: 12px; align-items: baseline; font-size: 13.5px; font-weight: 750; color: #55524c; min-height: 22px; }
.presLineInfo b { color: #111; font-weight: 900; }

.presBubbleCard { padding: 10px; position: relative; display: flex; }
.presBubbles { width: 100%; height: 100%; overflow: visible; }
.presBubble { cursor: pointer; animation: presPop .8s cubic-bezier(.3,1.5,.5,1) both; animation-delay: var(--d); transform-box: fill-box; transform-origin: center; transition: opacity .3s ease; }
.presBubble.dimmed { opacity: .3; }
.presBubbleInner { animation: presBob var(--float) ease-in-out infinite alternate; }
@keyframes presBob { from { transform: translateY(-5px); } to { transform: translateY(5px); } }
.presBubble circle { fill: var(--c); fill-opacity: .85; stroke: #fff; stroke-width: 3; transition: fill-opacity .2s ease, stroke .2s ease; }
.presBubble:hover circle { fill-opacity: 1; }
.presBubble.selected circle { stroke: #111; stroke-width: 4; fill-opacity: 1; }
.presBubbleValue { text-anchor: middle; font-weight: 950; fill: #111; letter-spacing: -.03em; pointer-events: none; }
.presBubbleLabel { text-anchor: middle; font-weight: 800; fill: #111; opacity: .8; pointer-events: none; }
.presQuoteMini { display: grid; gap: 4px; margin: 0; padding: 12px 14px; border-radius: 14px; background: #f6f4f0; border-left: 4px solid #ff6392; }
.presQuoteMini b { font-size: 14px; line-height: 1.3; }
.presQuoteMini span { font-size: 12px; color: #77736c; font-weight: 700; }

.presRecords { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: 1fr; gap: 16px; min-height: 0; }
.presFlip { border: 0; background: transparent; padding: 0; perspective: 1200px; cursor: pointer; font: inherit; color: inherit; min-height: 150px; }
.presFlipInner { position: relative; display: block; width: 100%; height: 100%; transition: transform .9s cubic-bezier(.2,.8,.2,1); transform-style: preserve-3d; }
.presFlip.flipped .presFlipInner { transform: rotateY(180deg); }
.presFlipFront, .presFlipBack { position: absolute; inset: 0; border-radius: 24px; backface-visibility: hidden; -webkit-backface-visibility: hidden; display: flex; flex-direction: column; padding: 22px 24px; text-align: left; overflow: hidden; }
.presFlipFront { background: #111; color: #fff; justify-content: space-between; }
.presFlipFront::after { content: ""; position: absolute; width: 220px; height: 220px; right: -70px; bottom: -90px; border-radius: 50%; background: radial-gradient(circle, var(--c), transparent 70%); opacity: .8; }
.presFlipFront em { font-style: normal; font-size: 13px; font-weight: 900; color: rgba(255,255,255,.5); }
.presFlipFront b { font-size: clamp(18px, 1.7vw, 26px); font-weight: 900; letter-spacing: -.03em; line-height: 1.1; position: relative; z-index: 1; }
.presFlipFront small { font-size: 40px; font-weight: 950; color: var(--c); position: relative; z-index: 1; line-height: 1; }
.presFlipBack { background: rgba(255,255,255,.92); border: 1px solid rgba(17,17,17,.06); transform: rotateY(180deg); justify-content: center; gap: 2px; box-shadow: 0 18px 50px -30px rgba(17,17,17,.3); }
.presFlipBack::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 6px; background: var(--c); }
.presFlipBack i { font-style: normal; font-size: 11.5px; font-weight: 900; letter-spacing: .1em; text-transform: uppercase; color: #8a867f; }
.presFlipBack strong { font-size: clamp(40px, 4.4vw, 68px); font-weight: 950; letter-spacing: -.055em; line-height: 1; font-variant-numeric: tabular-nums; }
.presFlipBack small { font-size: 13px; font-weight: 800; color: #77736c; }
.presFlipBack b { font-size: 14px; font-weight: 850; line-height: 1.3; margin-top: 6px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.presFlipBack b::first-letter { text-transform: uppercase; }

@media (max-width: 1100px) {
  .presGridCalendar, .presGridClock, .presGridRings { grid-template-columns: 1fr; }
  .presRecords { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`;


const rootElement = document.getElementById("root");
const root = createRoot(rootElement);
root.render(React.createElement(App));
