// Llegeix les pestanyes PARTICIPACIÓ i PARTICIPACIÓ PER PROPOSTA del nou full de Capitalitat
// (publicades com a CSV) des del servidor, amb reintents i memòria cau a Vercel.
// Google de vegades respon 5xx o "Cargando..." mentre recalcula: es reintenta abans de rendir-se.

const PUB_BASE =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWPBpxuBECSh1kLS1Vm-gdmOQhWw6_aBUUsjrX3wMZlaL17IsIkhFrSa8ovmbMR-uFL07SeX5ClGOM/pub";

const SOURCES = {
  resum: `${PUB_BASE}?gid=1556947269&single=true&output=csv`,
  proposta: `${PUB_BASE}?gid=19840348&single=true&output=csv`,
};

const LOADING_PATTERN = /cargando|loading|carregant/i;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchCsv(url, attempts = 4) {
  let lastError = null;
  let lastText = "";

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetch(`${url}&_=${Date.now()}`, {
        headers: { "User-Agent": "gestor-cma/participacio-oficial" },
      });

      if (!response.ok) {
        throw new Error(`Google Sheets ${response.status}`);
      }

      lastText = await response.text();

      if (!LOADING_PATTERN.test(lastText)) {
        return lastText;
      }

      lastError = new Error("El full encara està calculant (Cargando...)");
    } catch (error) {
      lastError = error;
    }

    await wait(800 * (attempt + 1));
  }

  if (lastText) return lastText;
  throw lastError || new Error("No s'ha pogut llegir el full");
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).send("Method not allowed");
  }

  const [resum, proposta] = await Promise.allSettled([fetchCsv(SOURCES.resum), fetchCsv(SOURCES.proposta)]);

  const body = {
    generatedAt: new Date().toISOString(),
    resum: resum.status === "fulfilled" ? resum.value : null,
    proposta: proposta.status === "fulfilled" ? proposta.value : null,
    errors: {
      resum: resum.status === "rejected" ? String(resum.reason?.message || resum.reason) : null,
      proposta: proposta.status === "rejected" ? String(proposta.reason?.message || proposta.reason) : null,
    },
  };

  const ok = Boolean(body.resum || body.proposta);

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  // Si tot ha anat bé, Vercel en guarda una còpia 5 minuts i la pot servir fins a 1 dia mentre refresca.
  res.setHeader(
    "Cache-Control",
    ok && body.resum && body.proposta ? "s-maxage=900, stale-while-revalidate=86400" : "no-store, max-age=0"
  );

  return res.status(ok ? 200 : 502).json(body);
}
