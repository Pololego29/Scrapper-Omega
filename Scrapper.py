import requests
from bs4 import BeautifulSoup
import csv

FIELD_MAP = {
    "sku": "reference",
    "watch_between_lugs_size": "between_lugs",
    "watch_lug_to_lug": "lug_to_lug",
    "watch_thickness": "thickness",
    "watch_casediameter": "case_diameter",
    "watch_watchcase": "case_material",
    "watch_dial": "dial_color",
    "watch_crystal": "crystal",
    "watch_waterresistance": "water_resistance",
    "watch_case_weight": "weight",
    "caliber_product_caliber_option_id": "caliber",
    "caliber_movement_label": "movement_type",
    "caliber_power_reserve": "power_reserve",
}

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/122.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
}

def clean_text(text: str) -> str:
    return " ".join(text.replace("\xa0", " ").split()).strip()

def get_html(url: str) -> str:
    response = requests.get(url, headers=HEADERS, timeout=20)
    response.raise_for_status()
    return response.text

def extract_text(soup: BeautifulSoup, selector: str) -> str:
    tag = soup.select_one(selector)
    return clean_text(tag.get_text(" ", strip=True)) if tag else ""

def extract_main_image(soup: BeautifulSoup) -> str:
    selectors = [
        'meta[property="og:image"]',
        'img[itemprop="image"]',
        '.product.media img',
        '.fotorama__img',
        'img'
    ]

    for selector in selectors:
        tag = soup.select_one(selector)
        if not tag:
            continue

        if tag.name == "meta":
            url = tag.get("content", "").strip()
        else:
            url = (
                tag.get("src", "").strip()
                or tag.get("data-src", "").strip()
                or tag.get("srcset", "").split(" ")[0].strip()
            )

        if url:
            return url

    return ""

def parse_omega_product(html: str, url: str) -> dict:
    soup = BeautifulSoup(html, "html.parser")

    data = {
        "url": url,
        "collection": extract_text(soup, "span.product.attribute.collection"),
        "subcollection": extract_text(soup, "span.product.attribute.subcollection"),
        "reference": extract_text(soup, "span.h1.breadcrumbs-item-text"),
        "image_url": extract_main_image(soup),
    }

    for dd in soup.select("dd.technical-data-value"):
        code = dd.get("data-code", "").strip()
        value = clean_text(dd.get_text(" ", strip=True))

        if not code or not value:
            continue

        field_name = FIELD_MAP.get(code, code)
        data[field_name] = value

    return data

def save_to_csv(products: list[dict], filename: str = "omega_products.csv") -> None:
    if not products:
        return

    all_keys = set()
    for product in products:
        all_keys.update(product.keys())

    ordered_keys = [
        "reference",
        "collection",
        "subcollection",
        "case_diameter",
        "thickness",
        "between_lugs",
        "lug_to_lug",
        "case_material",
        "dial_color",
        "crystal",
        "water_resistance",
        "weight",
        "caliber",
        "movement_type",
        "power_reserve",
        "image_url",
        "url",
    ]

    remaining_keys = [key for key in sorted(all_keys) if key not in ordered_keys]
    final_keys = [key for key in ordered_keys if key in all_keys] + remaining_keys

    with open(filename, "w", newline="", encoding="utf-8-sig") as file:
        writer = csv.DictWriter(file, fieldnames=final_keys)
        writer.writeheader()
        writer.writerows(products)

def main():
    url = "https://www.omegawatches.com/fr-fr/watch-omega-seamaster-aqua-terra-150m-co-axial-master-chronometer-41-mm-22023412102001"

    html = get_html(url)
    product = parse_omega_product(html, url)

    print("=== DONNÉES EXTRAITES ===")
    for key, value in product.items():
        print(f"{key}: {value}")

    save_to_csv([product], "omega_one_product.csv")
    print("\nCSV enregistré : omega_one_product.csv")

if __name__ == "__main__":
    main()