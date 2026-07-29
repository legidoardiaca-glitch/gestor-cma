const DEFAULT_SHARE_URL =
  "https://plausible.io/share/bcn1015?auth=5aQ1n4ZoDy095uraz96yC&period=day&keybindHint=C&from=2026-01-01&to=2026-07-29&date=2026-05-04";

function normalizeDate(value, fallback) {
  const text = String(value || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : fallback;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const token = process.env.PLAUSIBLE_API_KEY || process.env.PLAUSIBLE_TOKEN || "";
  const siteId = process.env.PLAUSIBLE_SITE_ID || "bcn1015";
  const baseUrl = (process.env.PLAUSIBLE_BASE_URL || "https://plausible.io").replace(/\/$/, "");
  const from = normalizeDate(req.query.from, "2026-01-01");
  const to = normalizeDate(req.query.to, "2026-07-29");

  if (!token) {
    return res.status(200).json({
      ok: false,
      needsToken: true,
      siteId,
      from,
      to,
      results: [],
      shareUrl: DEFAULT_SHARE_URL,
      error: "Falta configurar PLAUSIBLE_API_KEY a Vercel.",
    });
  }

  try {
    const params = new URLSearchParams({
      site_id: siteId,
      period: "custom",
      date: `${from},${to}`,
      interval: "day",
      metrics: "visitors,pageviews,visits,events",
    });

    const response = await fetch(`${baseUrl}/api/v1/stats/timeseries?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });

    const bodyText = await response.text();
    let data = {};

    try {
      data = bodyText ? JSON.parse(bodyText) : {};
    } catch (error) {
      data = { raw: bodyText };
    }

    if (!response.ok) {
      return res.status(response.status).json({
        ok: false,
        siteId,
        from,
        to,
        results: [],
        shareUrl: DEFAULT_SHARE_URL,
        error: data.error || data.message || `Plausible API error: ${response.status}`,
      });
    }

    const results = Array.isArray(data.results) ? data.results : [];

    return res.status(200).json({
      ok: true,
      siteId,
      from,
      to,
      results,
      shareUrl: DEFAULT_SHARE_URL,
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      siteId,
      from,
      to,
      results: [],
      shareUrl: DEFAULT_SHARE_URL,
      error: error.message || "No s'ha pogut consultar Plausible.",
    });
  }
}
