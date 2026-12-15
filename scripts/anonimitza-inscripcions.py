#!/usr/bin/env python3
"""
Converteix l'exportació d'inscripcions de l'eina web (CSV amb ';') en un fitxer
JSON SENSE DADES PERSONALS per a la pantalla Inscripcions del gestor.

No surten mai del fitxer d'entrada: nom, cognoms, correu, telèfon, IP,
user agent ni el codi postal exacte. El codi postal només es fa servir per
calcular la zona de procedència (districte de Barcelona, municipi de
Catalunya, província de la resta d'Espanya o "Estranger").

Ús:
  python3 scripts/anonimitza-inscripcions.py inscripcions-totes.csv

Necessita (es descarreguen sols si no hi són, a scripts/.cache/):
  - Codis postals d'Espanya de GeoNames (CC BY 4.0)
  - Límits de districtes de Barcelona (Open Data BCN)
  - Les dades de passis del gestor (/api/data) per lligar cada inscripció amb
    la seva activitat pel títol i la data de la sessió.
"""

import csv
import io
import json
import re
import sys
import unicodedata
import urllib.request
import zipfile
from collections import Counter
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(__file__).resolve().parent / ".cache"
OUT_DATA = ROOT / "public" / "data" / "inscripcions" / "inscripcions-anon.json"
OUT_GEO = ROOT / "public" / "data" / "geo" / "districtes-bcn.json"

GEONAMES_URL = "https://download.geonames.org/export/zip/ES.zip"
DISTRICTES_URL = "https://raw.githubusercontent.com/martgnz/bcn-geodata/master/districtes/districtes.geojson"
# Pestanya INSCRIPCIONS del nou full (publicada): té títols CAT/CAST/ANG, IDs, data i categoria per passi.
PASSIS_URL = (
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vRWPBpxuBECSh1kLS1Vm-gdmOQhWw6_aBUUsjrX3wMZlaL17IsIkhFrSa8ovmbMR-uFL07SeX5ClGOM"
    "/pub?gid=953396512&single=true&output=csv"
)

ESTATS = {
    "Confirmada": "confirmada",
    "Promocionada": "promocionada",
    "Cancel·lada": "cancellada",
    "Llista d'espera": "espera",
}

PROVINCIES_CAT = {"Barcelona", "Girona", "Lleida", "Tarragona"}


def download(url, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        print(f"Descarregant {url} …", file=sys.stderr)
        request = urllib.request.Request(url, headers={"User-Agent": "gestor-cma/anonimitza"})
        with urllib.request.urlopen(request, timeout=180) as response:
            path.write_bytes(response.read())
    return path


def norm(text):
    text = unicodedata.normalize("NFD", str(text or "").lower())
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = re.sub(r"[*\"'«»“”‘’`]", "", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def point_in_ring(x, y, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def point_in_geometry(x, y, geometry):
    polygons = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    for polygon in polygons:
        if point_in_ring(x, y, polygon[0]) and not any(point_in_ring(x, y, hole) for hole in polygon[1:]):
            return True
    return False


def load_districts():
    geo = json.loads(download(DISTRICTES_URL, CACHE / "districtes.geojson").read_text())
    features = []
    for feature in geo["features"]:
        name = feature["properties"]["NOM"]
        code = feature["properties"]["DISTRICTE"]
        geometry = feature["geometry"]

        def simplify(ring):
            out = []
            for lon, lat, *_ in ring:
                point = [round(lon, 5), round(lat, 5)]
                if not out or out[-1] != point:
                    out.append(point)
            return out

        if geometry["type"] == "Polygon":
            coords = [simplify(r) for r in geometry["coordinates"]]
        else:
            coords = [[simplify(r) for r in poly] for poly in geometry["coordinates"]]
        features.append({
            "type": "Feature",
            "properties": {"nom": name, "codi": code},
            "geometry": {"type": geometry["type"], "coordinates": coords},
        })
    features.sort(key=lambda f: f["properties"]["codi"])
    return features


def load_postal_codes():
    zip_path = download(GEONAMES_URL, CACHE / "ES.zip")
    with zipfile.ZipFile(zip_path) as archive:
        text = archive.read("ES.txt").decode("utf-8")
    table = {}
    for line in text.splitlines():
        parts = line.split("\t")
        if len(parts) < 11:
            continue
        cp = parts[1]
        if cp in table:
            continue
        table[cp] = {
            "lloc": parts[2],
            "comunitat": parts[3],
            "provincia": parts[5],
            "municipi": parts[7] or parts[2],
            "lat": float(parts[9]),
            "lon": float(parts[10]),
        }
    return table


def load_passis():
    path = download(PASSIS_URL, CACHE / "passis-inscripcions.csv")
    reader = csv.DictReader(io.StringIO(path.read_text(encoding="utf-8-sig")))
    passis = []
    for row in reader:
        titles = [row.get("TÍTOL ACTIVITAT CAT"), row.get("TÍTOL ACTIVITAT CAST"), row.get("TÍTOL ACTIVITAT ANG")]
        keys = {norm(t) for t in titles if t and len(norm(t)) >= 3}
        if not keys:
            continue
        passis.append({
            "titol": row.get("TÍTOL ACTIVITAT CAT") or next(t for t in titles if t),
            "keys": keys,
            "tokens": set().union(*(set(k.split()) for k in keys)),
            "idWeb": row.get("ID WEB") or "",
            "idIntern": row.get("ID INTERN") or "",
            "categoria": row.get("CATEGORIA") or "",
            "districte": row.get("DISTRICTE") or "",
            "data": to_iso(row.get("DATA INICI") or row.get("DATA INICI_") or ""),
            "hora": (row.get("HORA INICI") or "")[:5].rjust(5, "0") if row.get("HORA INICI") else "",
        })
    return passis


def to_iso(value):
    value = str(value or "").strip()
    match = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})", value)
    if match:
        d, m, y = match.groups()
        return f"{y}-{int(m):02d}-{int(d):02d}"
    match = re.match(r"^(\d{4})-(\d{2})-(\d{2})", value)
    return match.group(0) if match else ""


def session_date_time(sessio):
    match = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})\s+(\d{1,2}):(\d{2})", sessio or "")
    if not match:
        return "", ""
    d, m, y, hh, mm = match.groups()
    return f"{y}-{int(m):02d}-{int(d):02d}", f"{int(hh):02d}:{mm}"


STOPWORDS = set("a al als amb de del dels el els en i la las les los per que un una y the of and to in on for at by o d l s".split())


def build_matcher(passis):
    by_key = {}
    for passi in passis:
        for key in passi["keys"]:
            by_key.setdefault(key, []).append(passi)

    cache = {}

    def similarity(tokens, passi):
        a = {t for t in tokens if t not in STOPWORDS}
        b = {t for t in passi["tokens"] if t not in STOPWORDS}
        if not a or not b:
            return 0
        return len(a & b) / len(a | b)

    def candidates(title, date):
        key = norm(title)
        cache_key = (key, date)
        if cache_key in cache:
            return cache[cache_key]
        found = by_key.get(key, [])
        if not found and len(key) >= 12:
            found = [p for p in passis if any(k.startswith(key) or key.startswith(k) for k in p["keys"] if len(k) >= 12)]
        if not found:
            tokens = set(key.split())
            pool = [p for p in passis if p["data"] == date] or passis
            scored = sorted(((similarity(tokens, p), p) for p in pool), key=lambda item: -item[0])
            threshold = 0.34 if pool is not passis else 0.5
            if scored and scored[0][0] >= threshold:
                best = scored[0][0]
                found = [p for score, p in scored if score == best]
            elif pool is not passis:
                scored = sorted(((similarity(tokens, p), p) for p in passis), key=lambda item: -item[0])
                if scored and scored[0][0] >= 0.5:
                    best = scored[0][0]
                    found = [p for score, p in scored if score == best]
        cache[cache_key] = found
        return found

    def match(title, date, time):
        options = candidates(title, date)
        if not options:
            return None
        if date:
            same_day = [p for p in options if p["data"] == date]
            if same_day:
                same_time = [p for p in same_day if p["hora"] == time]
                return (same_time or same_day)[0]
        return options[0]

    return match


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)

    source = Path(sys.argv[1])
    raw = source.read_text(encoding="utf-8-sig")
    dialect = csv.Sniffer().sniff(raw[:5000], delimiters=",;\t")
    reader = csv.DictReader(io.StringIO(raw), dialect=dialect)

    districts = load_districts()
    postal = load_postal_codes()
    passis = load_passis()
    match = build_matcher(passis)

    OUT_GEO.parent.mkdir(parents=True, exist_ok=True)
    OUT_GEO.write_text(json.dumps({"type": "FeatureCollection", "features": districts}, ensure_ascii=False, separators=(",", ":")))

    zones = {}
    activities = {}
    activity_index = {}
    rows = []
    # Número de persona intern (1, 2, 3…) per comptar persones úniques amb filtres.
    # No es guarda cap correu ni cap hash: el número no permet saber qui és.
    people = {}
    stats = Counter()

    def zone_for(cp):
        cp = re.sub(r"\s", "", cp or "")
        if not cp:
            return "sense"
        if not re.fullmatch(r"\d{5}", cp):
            return "estranger"
        info = postal.get(cp)
        if not info:
            return "estranger"
        if cp.startswith("080") and info["municipi"] == "Barcelona":
            district = next(
                (f["properties"]["nom"] for f in districts if point_in_geometry(info["lon"], info["lat"], f["geometry"])),
                None,
            )
            if not district:
                # Centroide just a la vora: el districte més proper pel centre del polígon.
                district = min(
                    districts,
                    key=lambda f: (f["geometry"]["coordinates"][0][0][0] - info["lon"]) ** 2
                    + (f["geometry"]["coordinates"][0][0][1] - info["lat"]) ** 2,
                )["properties"]["nom"]
            key = f"bcn:{district}"
            zones.setdefault(key, {"ambit": "Barcelona", "nom": district})
            return key
        if info["provincia"] in PROVINCIES_CAT:
            key = f"cat:{info['municipi']}"
            zone = zones.setdefault(key, {"ambit": "Resta de Catalunya", "nom": info["municipi"], "lat": 0, "lon": 0, "n": 0})
            # Posició: mitjana dels codis postals del municipi que hi apareixen.
            zone["lat"] = (zone["lat"] * zone["n"] + info["lat"]) / (zone["n"] + 1)
            zone["lon"] = (zone["lon"] * zone["n"] + info["lon"]) / (zone["n"] + 1)
            zone["n"] += 1
            return key
        key = f"esp:{info['provincia']}"
        zone = zones.setdefault(key, {"ambit": "Resta d'Espanya", "nom": info["provincia"], "lat": 0, "lon": 0, "n": 0})
        zone["lat"] = (zone["lat"] * zone["n"] + info["lat"]) / (zone["n"] + 1)
        zone["lon"] = (zone["lon"] * zone["n"] + info["lon"]) / (zone["n"] + 1)
        zone["n"] += 1
        return key

    zones["estranger"] = {"ambit": "Estranger o CP no vàlid", "nom": "Estranger o CP no vàlid"}
    zones["sense"] = {"ambit": "Sense codi postal", "nom": "Sense codi postal"}

    for row in reader:
        stats["llegides"] += 1
        if row.get("nom") == "Anon" and row.get("cognoms") == "Registration":
            stats["anonimitzades_excloses"] += 1
            continue

        title = (row.get("activitat") or "").strip()
        date, time = session_date_time(row.get("sessio"))
        passi = match(title, date, time)

        activity_key = (passi["idWeb"] or passi["idIntern"]) if passi else f"t:{norm(title)}"
        if activity_key not in activities:
            activity_index[activity_key] = len(activity_index)
            activities[activity_key] = {
                "titol": passi["titol"] if passi else title,
                "idWeb": passi["idWeb"] if passi else "",
                "idIntern": passi["idIntern"] if passi else "",
                "categoria": passi["categoria"] if passi else "Sense lligar",
                "districte": passi["districte"] if passi else "",
                "data": passi["data"] if passi else date,
            }
        stats["lligades" if passi else "sense_lligar"] += 1

        email = (row.get("email") or "").strip().lower()
        person = people.setdefault(email, len(people) + 1) if email else 0

        alta = (row.get("data_alta") or "")[:10]

        rows.append([
            activity_index[activity_key],
            date,
            ESTATS.get(row.get("estat"), "altres"),
            int(row.get("entrades_confirmades") or 0),
            int(row.get("entrades_demanades") or 0),
            row.get("gènere") or "Sense resposta",
            row.get("es_arquitecte") or "Sense resposta",
            row.get("canal_descoberta") or "Sense resposta",
            row.get("idioma") or "",
            zone_for(row.get("codi_postal")),
            person,
            alta,
        ])

    for zone in zones.values():
        if "lat" in zone:
            zone["lat"] = round(zone["lat"], 4)
            zone["lon"] = round(zone["lon"], 4)
        zone.pop("n", None)

    exported_at = re.search(r"(\d{8})_(\d{6})", source.name)
    payload = {
        "font": "Exportació d'inscripcions de l'eina web (anonimitzada)",
        "exportat": datetime.strptime("".join(exported_at.groups()), "%Y%m%d%H%M%S").isoformat() if exported_at else None,
        "generat": datetime.now().isoformat(timespec="seconds"),
        "columnes": ["activitat", "dataSessio", "estat", "entradesConfirmades", "entradesDemanades", "genere", "arquitecte", "canal", "idioma", "zona", "persona", "dataAlta"],
        "activitats": list(activities.values()),
        "zones": zones,
        "files": rows,
        "resum": dict(stats),
    }

    OUT_DATA.parent.mkdir(parents=True, exist_ok=True)
    OUT_DATA.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    print(json.dumps(dict(stats), ensure_ascii=False), file=sys.stderr)
    print(f"{OUT_DATA.relative_to(ROOT)} · {OUT_DATA.stat().st_size // 1024} KB", file=sys.stderr)
    print(f"{OUT_GEO.relative_to(ROOT)} · {OUT_GEO.stat().st_size // 1024} KB", file=sys.stderr)


if __name__ == "__main__":
    main()
