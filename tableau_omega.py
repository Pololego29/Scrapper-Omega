"""
tableau_omega.py
Lit le CSV Omega et génère un rapport HTML interactif.
Usage : python tableau_omega.py [fichier.csv]
Le fichier omega_rapport.html s'ouvre automatiquement dans le navigateur.
"""

import sys
import re
import webbrowser
import pandas as pd
from pathlib import Path

BASE_COLS = {"collection", "subcollection", "breadcrumb_title", "title",
             "price", "url", "scraped_at"}

_PRICE_CLEAN = re.compile(r"[\s\u00a0\u2019\u2011']")


# ─────────────────────────────────────────────────────────────────────────────
# CHARGEMENT
# ─────────────────────────────────────────────────────────────────────────────

def load(path: str) -> pd.DataFrame:
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            df = pd.read_csv(path, encoding=enc)
            if not any("Ã" in str(c) or "â€" in str(c) for c in df.columns):
                # Normaliser les tirets spéciaux dans les noms de colonnes
                df.columns = [c.replace("\u2011", "-").replace("\u2013", "-") for c in df.columns]
                return df
        except Exception:
            continue
    raise ValueError(f"Impossible de lire '{path}'.")


# ─────────────────────────────────────────────────────────────────────────────
# CLASSIFICATION AUTOMATIQUE
# ─────────────────────────────────────────────────────────────────────────────

_NUM_PATTERN = re.compile(r"^\s*[\d\s,']+[\.,]?\d*\s*(mm|bars?|g|kg|h|heures?)?", re.I)

def is_numeric_col(series: pd.Series) -> bool:
    sample = series.dropna().astype(str).head(20)
    if len(sample) == 0:
        return False
    return sample.apply(lambda v: bool(_NUM_PATTERN.match(v.strip()))).mean() >= 0.6

def extract_number(val) -> float | None:
    if pd.isna(val) or str(val).strip() in ("", "-", "—"):
        return None
    s = _PRICE_CLEAN.sub("", str(val)).replace(",", ".")
    m = re.search(r"\d+\.?\d*", s)
    return float(m.group()) if m else None

def detect_unit(series: pd.Series) -> str:
    units = (series.dropna().astype(str)
               .str.extract(r"(mm|bars?|g|kg|h(?:eures?)?)", flags=re.I, expand=False)
               .dropna())
    if len(units) == 0:
        return ""
    dominant = units.str.lower().mode()
    if len(dominant) == 0:
        return ""
    return {"heure": "h", "heures": "h", "bar": "bars"}.get(dominant.iloc[0], dominant.iloc[0])

def classify(df: pd.DataFrame):
    tech = [c for c in df.columns if c.lower() not in BASE_COLS]
    numeric, text = [], []
    for col in tech:
        (numeric if is_numeric_col(df[col]) else text).append(col)
    return numeric, text

def get_ref(row: pd.Series) -> str:
    for key in ["Référence", "breadcrumb_title"]:
        v = str(row.get(key, "")).strip()
        if v and v != "nan":
            return v
    return "—"


# ─────────────────────────────────────────────────────────────────────────────
# GÉNÉRATION HTML
# ─────────────────────────────────────────────────────────────────────────────

def build_html(df: pd.DataFrame, numeric_cols: list, text_cols: list, src: str) -> str:

    # ── Tableau de comparaison : specs en lignes, montres en colonnes ──────
    def comparison_table() -> str:
        refs  = [get_ref(r) for _, r in df.iterrows()]
        urls  = [str(r.get("url", "")).strip() for _, r in df.iterrows()]
        cols_order = numeric_cols + text_cols

        th_watches = "".join(
            f'<th><a href="{u}" target="_blank">{ref}</a></th>'
            for ref, u in zip(refs, urls)
        )

        rows = ""
        # Collection / Sous-collection
        for label, key in [("Collection", "collection"), ("Sous-collection", "subcollection")]:
            cells = "".join(
                f'<td>{str(r.get(key,"")).strip() or "—"}</td>'
                for _, r in df.iterrows()
            )
            rows += f'<tr class="meta"><th>{label}</th>{cells}</tr>'

        # Prix
        if "price" in df.columns:
            cells = "".join(
                f'<td class="price">{str(r.get("price","")).strip() or "—"}</td>'
                for _, r in df.iterrows()
            )
            rows += f'<tr class="meta"><th>Prix</th>{cells}</tr>'

        # Données techniques
        for col in cols_order:
            unit = detect_unit(df[col]) if col in numeric_cols else ""
            cells = ""
            for _, r in df.iterrows():
                val = r.get(col)
                if pd.isna(val) or str(val).strip() in ("", "nan"):
                    cells += '<td class="empty">—</td>'
                elif col in numeric_cols:
                    n = extract_number(val)
                    display = f"{n:g} {unit}".strip() if n is not None else str(val)
                    cells += f'<td class="num">{display}</td>'
                else:
                    cells += f'<td>{str(val).strip()}</td>'
            cat = "num-row" if col in numeric_cols else "text-row"
            rows += f'<tr class="{cat}"><th>{col}</th>{cells}</tr>'

        return f"""
        <table id="compare">
          <thead>
            <tr>
              <th class="corner">Caractéristique</th>
              {th_watches}
            </tr>
          </thead>
          <tbody>{rows}</tbody>
        </table>"""

    # ── Tableau stats ──────────────────────────────────────────────────────
    def stats_table() -> str:
        if not numeric_cols:
            return ""
        rows = ""
        for col in numeric_cols:
            vals = df[col].apply(extract_number).dropna()
            if len(vals) == 0:
                continue
            unit = detect_unit(df[col])
            rows += (
                f"<tr><td>{col}</td><td>{unit}</td>"
                f"<td>{vals.min():g}</td><td>{vals.max():g}</td>"
                f"<td>{vals.mean():.2f}</td></tr>"
            )
        return f"""
        <table id="stats">
          <thead>
            <tr><th>Mesure</th><th>Unité</th><th>Min</th><th>Max</th><th>Moyenne</th></tr>
          </thead>
          <tbody>{rows}</tbody>
        </table>"""

    n = len(df)
    return f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<title>Omega Watch Collector — Rapport</title>
<style>
  :root {{
    --bg:      #0d0d1a;
    --surface: #14142b;
    --border:  #2a2a4a;
    --gold:    #d4af37;
    --cyan:    #5bc8d8;
    --green:   #4caf7d;
    --dim:     #555;
    --text:    #e0e0f0;
  }}
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  body {{ background: var(--bg); color: var(--text); font-family: 'Segoe UI', sans-serif; font-size: 14px; padding: 32px; }}

  h1 {{ color: var(--gold); font-size: 22px; margin-bottom: 4px; }}
  .subtitle {{ color: var(--dim); font-size: 13px; margin-bottom: 32px; }}

  h2 {{ color: var(--cyan); font-size: 15px; margin: 36px 0 12px; text-transform: uppercase; letter-spacing: 1px; }}

  /* ── Tableau de comparaison ── */
  .table-wrap {{ overflow-x: auto; border-radius: 10px; border: 1px solid var(--border); }}
  table {{ border-collapse: collapse; min-width: 100%; }}

  #compare thead tr th {{ background: #1a1a3e; color: var(--cyan); padding: 12px 16px; white-space: nowrap; position: sticky; top: 0; }}
  #compare thead tr th.corner {{ background: #12122a; color: var(--gold); text-align: left; position: sticky; left: 0; z-index: 2; }}
  #compare thead tr th a {{ color: var(--gold); text-decoration: none; }}
  #compare thead tr th a:hover {{ text-decoration: underline; }}

  #compare tbody tr th {{
    background: var(--surface); color: var(--text);
    font-weight: 500; text-align: left;
    padding: 9px 16px; white-space: nowrap;
    position: sticky; left: 0; z-index: 1;
    border-right: 1px solid var(--border);
  }}
  #compare tbody tr td {{ padding: 9px 16px; text-align: center; border-top: 1px solid var(--border); }}
  #compare tbody tr:hover td, #compare tbody tr:hover th {{ background: #1c1c38; }}

  #compare .meta th  {{ color: var(--dim); font-size: 12px; }}
  #compare .meta td  {{ color: var(--dim); font-size: 12px; }}
  #compare .num-row th {{ color: var(--cyan); }}
  #compare .num  {{ color: #fff; font-variant-numeric: tabular-nums; }}
  #compare .price {{ color: var(--green); font-weight: 600; }}
  #compare .empty {{ color: var(--dim); }}

  /* ── Stats ── */
  #stats {{ border-collapse: collapse; width: auto; }}
  #stats th {{ background: #1a1a3e; color: var(--cyan); padding: 10px 20px; text-align: left; }}
  #stats td {{ padding: 9px 20px; border-top: 1px solid var(--border); }}
  #stats td:nth-child(n+3) {{ text-align: right; font-variant-numeric: tabular-nums; color: #fff; }}

  /* ── Filtre ── */
  #filter {{ background: var(--surface); border: 1px solid var(--border); color: var(--text);
             padding: 8px 14px; border-radius: 6px; font-size: 13px; width: 260px; margin-bottom: 12px; }}
  #filter:focus {{ outline: none; border-color: var(--gold); }}
  .hidden {{ display: none; }}
</style>
</head>
<body>

<h1>Omega Watch Collector</h1>
<p class="subtitle">{src} &nbsp;·&nbsp; {n} montre{'s' if n > 1 else ''} collectée{'s' if n > 1 else ''}</p>

<h2>Comparaison</h2>
<input id="filter" type="text" placeholder="Filtrer les caractéristiques…" oninput="filterRows(this.value)"/>
<div class="table-wrap">
  {comparison_table()}
</div>

<h2>Statistiques</h2>
<div class="table-wrap">
  {stats_table()}
</div>

<script>
function filterRows(q) {{
  q = q.toLowerCase();
  document.querySelectorAll('#compare tbody tr').forEach(tr => {{
    const label = tr.querySelector('th')?.textContent.toLowerCase() || '';
    tr.classList.toggle('hidden', q !== '' && !label.includes(q));
  }});
}}
</script>
</body>
</html>"""


# ─────────────────────────────────────────────────────────────────────────────
# MAIN
# ─────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    path     = sys.argv[1] if len(sys.argv) > 1 else "omega_watches.csv"
    out_path = Path(path).resolve().with_suffix(".html")

    df = load(path)
    numeric_cols, text_cols = classify(df)

    html = build_html(df, numeric_cols, text_cols, Path(path).name)
    out_path.write_text(html, encoding="utf-8")

    print(f"Rapport généré : {out_path}")
    webbrowser.open(out_path.as_uri())
