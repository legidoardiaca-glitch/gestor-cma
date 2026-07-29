const PARTICIPACIO_CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWPBpxuBECSh1kLS1Vm-gdmOQhWw6_aBUUsjrX3wMZlaL17IsIkhFrSa8ovmbMR-uFL07SeX5ClGOM/pub?gid=953396512&single=true&output=csv";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).send("Method not allowed");
  }

  try {
    const response = await fetch(PARTICIPACIO_CSV_URL, {
      headers: {
        "User-Agent": "gestor-cma/participacio-proxy",
      },
    });

    if (!response.ok) {
      return res.status(502).send(`Google Sheets CSV error: ${response.status}`);
    }

    const csvText = await response.text();

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, max-age=0");
    return res.status(200).send(csvText);
  } catch (error) {
    return res.status(500).send(error.message || "No s'ha pogut carregar participació");
  }
}
