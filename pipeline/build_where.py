"""Writes web/next/where.js: the JustWatch search address for the person's own country.

Needs the tzdata package (pip install tzdata). Run it again to pick up new time zones.
"""
import json
from importlib import resources
from pathlib import Path

# Country codes JustWatch has, under each one's word for "search". Checked against JustWatch on 31 December 2026.
# Britain is "uk" there.
WORDS = {
    "search": "ae ag au bb bg bh bm bs bz ca cm cy dk dz eg fj uk gg gh gi gr gy hk hu ie il in iq jm jo ke kw lb lc "
              "ly ma md mw my ng nl no nz om pg ph pk pl ps qa ro sa se sg tc td tn tt ug ye za zm zw lv lt id th tw us",
    "cerca": "ad it sm va",
    "kërko": "al xk",
    "busca": "ao br cv mz pt",
    "buscar": "ar bo cl co cr cu do ec es gq gt hn mx ni pa pe py sv uy ve",
    "Suche": "at ch de li",
    "traži": "ba",
    "recherche": "be bf cd ci fr gf lu mc mg ml mu ne pf sc sn",
    "vyhledání": "cz",
    "etsi": "fi",
    "pretraživanje": "hr",
    "leita": "is",
    "検索": "jp",
    "검색": "kr",
    "pretraga": "me rs",
    "пребарување": "mk",
    "fittex": "mt",
    "поиск": "ru",
    "iskanje": "si",
    "vyhľadávať": "sk",
    "arama": "tr",
    "otsing": "ee",
}

# Old names that now point at another country's zone, because the two share their clock rules.
WRONG = {
    "Iceland": "is", "Africa/Timbuktu": "ml", "America/Virgin": "us", "America/Coral_Harbour": "ca",
    "Atlantic/Jan_Mayen": "no", "Pacific/Truk": "fm", "Pacific/Yap": "fm", "Pacific/Ponape": "fm",
}


def zones():
    """Time zone name to country code: zone.tab, then the old names in tzdata.zi."""
    data = resources.files("tzdata") / "zoneinfo"
    out = {}
    for line in (data / "zone.tab").read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            country, _, name = line.split("\t")[:3]
            out[name] = "uk" if country == "GB" else country.lower()
    for line in (data / "tzdata.zi").read_text(encoding="utf-8").splitlines():
        if line.startswith("L "):
            _, target, name = line.split()
            if name not in out and target in out:
                out[name] = out[target]
    out.update(WRONG)
    return out


def table():
    """{country: {area: "Place Place"}}. A country JustWatch lacks falls through anyway, so its zones are left out."""
    supported = {c for codes in WORDS.values() for c in codes.split()}
    out = {}
    for name, country in sorted(zones().items()):
        if country not in supported or name.startswith("Etc/"):
            continue
        area, _, place = name.rpartition("/")
        out.setdefault(area, {}).setdefault(country, []).append(place)
    return {area: " ".join(f"{c}={','.join(p)}" for c, p in sorted(by.items())) for area, by in sorted(out.items())}


def text():
    compact = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))
    return f"""/* Where to watch: the JustWatch search for the person's own country. No page code, no request, no location prompt.
   Written by pipeline/build_where.py, so change that and not this. */
(function (root) {{
  const WORDS = {compact(WORDS)};
  /* By area of the world: "country=Place,Place country=Place". */
  const ZONES = {compact(table())};

  const word = new Map(), zones = new Map();
  for (const [w, codes] of Object.entries(WORDS)) for (const c of codes.split(' ')) word.set(c, w);
  for (const [area, list] of Object.entries(ZONES)) for (const part of list.split(' ')) {{
    const [country, places] = part.split('=');
    for (const p of places.split(',')) zones.set(area ? `${{area}}/${{p}}` : p, country);
  }}

  /* The device's time zone, then the region in its languages ("en-GB"), then the US. */
  function country(zone, languages) {{
    const regions = (languages || []).map(l => /^[a-z]{{2,3}}(?:-[a-z]{{4}})?-([a-z]{{2}})(?![a-z0-9])/i.exec(l)?.[1].toLowerCase());
    return [zones.get(zone), ...regions.map(r => r === 'gb' ? 'uk' : r)].find(c => word.has(c)) || 'us';
  }}
  function url(title, zone, languages) {{
    const c = country(zone, languages);
    return `https://www.justwatch.com/${{c}}/${{encodeURIComponent(word.get(c))}}?q=${{encodeURIComponent(title)}}`;
  }}

  const api = {{ url }};
  root.Where = api;
  if (typeof module !== 'undefined') module.exports = api;
}})(typeof window === 'undefined' ? globalThis : window);
"""


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "web" / "next" / "where.js"
    out.write_text(text(), encoding="utf-8", newline="\n")
    print(f"{out}: {out.stat().st_size} bytes")
