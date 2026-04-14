"""
analyse_omega.py
Nettoyage et analyse du CSV exporté par l'extension Omega Watch Collector.
Usage : python analyse_omega.py omega_watches.csv
"""

import sys
import re
import pandas as pd

# ──────────────────────────────────────────────
# 1. CHARGEMENT avec détection d'encodage
# ──────────────────────────────────────────────

def load_csv(path: str) -> pd.DataFrame:
    # Le CSV est produit par le navigateur (Blob UTF-8).
    # Si le fichier a été ouvert/resauvegardé par Excel il peut devenir cp1252.
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            df = pd.read_csv(path, encoding=enc)
            # Vérification rapide : si les colonnes contiennent des Ã c'est le mauvais codec
            sample = " ".join(df.columns)
            if "Ã" in sample or "â€" in sample:
                continue
            print(f"[OK] Encodage : {enc} — {len(df)} montre(s) — {len(df.columns)} colonnes brutes")
            return df
        except Exception:
            continue

    # Dernier recours : lire en binaire et décoder en forçant
    print("[WARN] Détection automatique échouée, lecture en latin-1 forcée")
    raw = open(path, "rb").read().decode("utf-8", errors="replace")
    from io import StringIO
    df = pd.read_csv(StringIO(raw))
    return df


# ──────────────────────────────────────────────
# 2. NETTOYAGE DES NOMS DE COLONNES
#    Supprime les suffixes parasites laissés par des boutons HTML dans les <dt>
#    Ex : "Diamètre du boîtierOpen Case Measurement Modal" → "Diamètre du boîtier"
# ──────────────────────────────────────────────

# Textes de boutons connus qui polluent les noms de colonnes
_BUTTON_NOISE = [
    "Open Case Measurement Modal",
    "Open Lug-to-Lug Measurement Modal",
    "Open Thickness Measurement Modal",
]

def clean_col_name(name: str) -> str:
    name = str(name).strip()
    for noise in _BUTTON_NOISE:
        name = name.replace(noise, "").strip()
    return name

def clean_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [clean_col_name(c) for c in df.columns]
    # Supprimer les colonnes vides ou entièrement NaN issues du nettoyage
    df = df.loc[:, df.columns != ""]
    return df


# ──────────────────────────────────────────────
# 3. NETTOYAGE DES VALEURS
# ──────────────────────────────────────────────

def extract_number(value) -> float | None:
    """Extrait le premier nombre d'une chaîne (gère virgule décimale française
    et apostrophe comme séparateur de milliers : 8'800)."""
    if pd.isna(value) or str(value).strip() in ("", "-", "—"):
        return None
    s = str(value)
    s = s.replace("'", "")       # séparateur milliers suisse : 8'800 → 8800
    s = s.replace("\u2019", "")  # apostrophe typographique
    s = s.replace(",", ".")      # décimale française : 13,20 → 13.20
    match = re.search(r"\d+\.?\d*", s)
    return float(match.group()) if match else None


# Mapping : nom de colonne (après nettoyage) → nom court pandas + unité
NUMERIC_MAP = {
    "Diamètre du boîtier":             ("diametre_mm",      "mm"),
    "Épaisseur":                        ("epaisseur_mm",     "mm"),
    "Entre-corne":                      ("entre_corne_mm",   "mm"),
    "Hauteur corne à corne":            ("lug_to_lug_mm",    "mm"),
    "Étanchéité":                       ("etancheite_bars",  "bars"),
    "Poids total du produit (approx.)": ("poids_g",          "g"),
    "Réserve de marche":                ("reserve_marche_h", "h"),
}

TEXT_MAP = {
    "Référence":          "reference",
    "Boîtier":            "boitier",
    "Couleur du cadran":  "couleur_cadran",
    "Couleur du bracelet":"couleur_bracelet",
    "Type de bracelet":   "type_bracelet",
    "Dessus du bracelet": "dessus_bracelet",
    "Dessous du bracelet":"dessous_bracelet",
    "Matériau de la boucle": "materiau_boucle",
    "Type de boucle":     "type_boucle",
    "Verre":              "verre",
    "Calibre":            "calibre",
    "Type de mouvement":  "type_mouvement",
}


def build_clean_df(df: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame()

    # Colonnes de base
    for col in ["collection", "subcollection", "breadcrumb_title"]:
        if col in df.columns:
            out[col] = df[col].astype(str).str.strip().replace("nan", pd.NA)

    # Prix : gère "8'800 â‚¬" ou "8'800 €"
    if "price" in df.columns:
        out["prix_eur"] = df["price"].apply(extract_number)

    # Colonnes numériques
    for src, (dst, _unit) in NUMERIC_MAP.items():
        if src in df.columns:
            out[dst] = df[src].apply(extract_number)

    # Colonnes texte
    for src, dst in TEXT_MAP.items():
        if src in df.columns:
            out[dst] = df[src].astype(str).str.strip().replace("nan", pd.NA)

    # Méta
    for col in ["url", "scraped_at"]:
        if col in df.columns:
            out[col] = df[col]

    print(f"[OK] DataFrame nettoyé : {len(out)} lignes × {len(out.columns)} colonnes")
    return out


# ──────────────────────────────────────────────
# 4. TABLEAUX D'ANALYSE
# ──────────────────────────────────────────────

def rapport(df: pd.DataFrame):
    pd.set_option("display.max_columns", None)
    pd.set_option("display.width", 140)
    pd.set_option("display.float_format", "{:.2f}".format)
    pd.set_option("display.max_colwidth", 40)

    sep = "─" * 70

    # 4.1 Catalogue
    print(f"\n{sep}\nCATALOGUE\n{sep}")
    cols = [c for c in ["reference", "collection", "subcollection",
                         "diametre_mm", "epaisseur_mm", "calibre",
                         "type_mouvement", "prix_eur"] if c in df.columns]
    print(df[cols].to_string(index=False))

    # 4.2 Stats descriptives
    num_cols = [c for c in ["diametre_mm", "epaisseur_mm", "entre_corne_mm",
                             "lug_to_lug_mm", "etancheite_bars",
                             "poids_g", "reserve_marche_h", "prix_eur"] if c in df.columns]
    if num_cols:
        print(f"\n{sep}\nSTATISTIQUES TECHNIQUES\n{sep}")
        print(df[num_cols].describe().round(2).to_string())

    # 4.3 Répartition collection
    if "collection" in df.columns:
        print(f"\n{sep}\nRÉPARTITION PAR COLLECTION\n{sep}")
        print(df["collection"].value_counts().to_string())

    # 4.4 Type de mouvement
    if "type_mouvement" in df.columns:
        print(f"\n{sep}\nTYPE DE MOUVEMENT\n{sep}")
        print(df["type_mouvement"].value_counts().to_string())

    # 4.5 Pivot diamètre par collection
    if "collection" in df.columns and "diametre_mm" in df.columns:
        print(f"\n{sep}\nDIAMÈTRE PAR COLLECTION\n{sep}")
        pivot = (df.groupby("collection")["diametre_mm"]
                   .agg(nb="count", moy="mean", min="min", max="max")
                   .round(1).sort_values("moy", ascending=False))
        print(pivot.to_string())

    # 4.6 Comparaison complète
    print(f"\n{sep}\nCOMPARAISON TECHNIQUE COMPLÈTE\n{sep}")
    comp = [c for c in ["reference", "collection", "subcollection",
                         "diametre_mm", "epaisseur_mm", "lug_to_lug_mm",
                         "entre_corne_mm", "etancheite_bars",
                         "reserve_marche_h", "poids_g",
                         "boitier", "couleur_cadran",
                         "calibre", "prix_eur"] if c in df.columns]
    print(df[comp].to_string(index=False))


# ──────────────────────────────────────────────
# 5. EXPORT
# ──────────────────────────────────────────────

def export(df: pd.DataFrame, path: str = "omega_cleaned.csv"):
    df.to_csv(path, index=False, encoding="utf-8-sig")
    print(f"\n[OK] CSV nettoyé → {path}")


# ──────────────────────────────────────────────
# MAIN
# ──────────────────────────────────────────────

if __name__ == "__main__":
    csv_path = sys.argv[1] if len(sys.argv) > 1 else "omega_watches.csv"

    raw = load_csv(csv_path)
    raw = clean_columns(raw)           # supprimer "Open Case Measurement Modal" etc.

    print("\nColonnes détectées :")
    for c in raw.columns:
        print(f"  {c!r}")

    df = build_clean_df(raw)
    rapport(df)
    export(df)
