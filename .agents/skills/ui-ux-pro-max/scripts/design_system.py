"""UI UX Pro Max recommendation engine, Markdown and token formatting for Galpi."""

import csv
import json
import re
import unicodedata
from pathlib import Path
from typing import Optional

from core import search, DATA_DIR
from reasoning_contract import apply_decision_rules, parse_decision_rules


# ============ CONFIGURATION ============
REASONING_FILE = "ui-reasoning.csv"

_RTL_LANGUAGES = {"ar", "fa", "he", "ps", "ur", "yi"}

# High-frequency characters that exist in only one Chinese script. Characters
# shared by both scripts (e.g. 中, 文, 網 vs 网 aside) carry no signal and are
# ignored, so a query made only of shared characters stays plain "zh".
_HANS_ONLY_CHARS = frozenset(
    "们这个网页设计数据医疗电务应开关员级东车门问间时会对说经济产业实现发动学习书语读写图标"
    "颜体买卖货购单订预约银统视频戏乐爱导仪盘录户册码钱价报赛运农资讯号线络机构际联简为与么"
    "从进选择项题头显状态览浏链层类别处认证权隐护账结馆饭宾剧场画风洁质专职区块历诊费广亲"
)
_HANT_ONLY_CHARS = frozenset(
    "們這個網頁設計數據醫療電務應開關員級東車門問間時會對說經濟產業實現發動學習書語讀寫圖標"
    "顏體買賣貨購單訂預約銀統視頻戲樂愛導儀盤錄戶冊碼錢價報賽運農資訊號線絡機構際聯簡為與麼"
    "從進選擇項題頭顯狀態覽瀏鏈層類別處認證權隱護賬結館飯賓劇場畫風潔質專職區塊歷診費廣親"
) - _HANS_ONLY_CHARS
_HANS_ONLY_CHARS = _HANS_ONLY_CHARS - _HANT_ONLY_CHARS
_HAN_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
_KANA_HANGUL_RE = re.compile(r"[\u3040-\u30ff\uac00-\ud7af]")

# Font pairing rows in typography.csv used for each Chinese script.
_CHINESE_TYPOGRAPHY = {"hant": "Chinese Traditional", "hans": "Chinese Simplified"}


def _infer_chinese_lang(text: str):
    """Return zh-Hant, zh-Hans or zh for Chinese text, None otherwise.

    Japanese (kana) and Korean (hangul) text is left alone. When both scripts
    are equally represented, or only shared characters appear, returns "zh".
    """
    text = str(text or "")
    if not _HAN_RE.search(text) or _KANA_HANGUL_RE.search(text):
        return None
    hant = sum(1 for ch in text if ch in _HANT_ONLY_CHARS)
    hans = sum(1 for ch in text if ch in _HANS_ONLY_CHARS)
    if hant > hans:
        return "zh-Hant"
    if hans > hant:
        return "zh-Hans"
    return "zh"


def _chinese_script(lang: str):
    """Map a BCP 47 tag to "hant" / "hans" (None when not a scripted Chinese tag)."""
    parts = [p.lower() for p in str(lang or "").replace("_", "-").split("-") if p]
    if not parts or parts[0] != "zh":
        return None
    # In BCP 47 tags the explicit script precedes the region.
    for subtag in parts[1:]:
        if subtag in _CHINESE_TYPOGRAPHY:
            return subtag
        if subtag in {"tw", "hk", "mo"}:
            return "hant"
        if subtag in {"cn", "sg", "my"}:
            return "hans"
    return None


def resolve_preview_locale(text: str, lang: str = None, direction: str = None) -> tuple:
    """Resolve preview language and direction; only letters count for inference."""
    normalized_lang = str(lang).strip().replace("_", "-") if lang is not None else ""
    if normalized_lang:
        primary_subtag = normalized_lang.split("-")[0].lower()
        default_direction = "rtl" if primary_subtag in _RTL_LANGUAGES else "ltr"
        return normalized_lang, direction or default_direction

    for character in text:
        if not character.isalpha() or unicodedata.bidirectional(character) not in {"R", "AL"}:
            continue
        name = unicodedata.name(character, "")
        if name.startswith("ARABIC "):
            inferred_lang = "ar"
        elif name.startswith("HEBREW "):
            inferred_lang = "he"
        else:
            inferred_lang = "und"
        return inferred_lang, direction or "rtl"

    chinese_lang = _infer_chinese_lang(text)
    if chinese_lang:
        return chinese_lang, direction or "ltr"
    return "en", direction or "ltr"


SEARCH_CONFIG = {
    "product": {"max_results": 1},
    "style": {"max_results": 3},
    "color": {"max_results": 5},
    "landing": {"max_results": 2},
    "typography": {"max_results": 2}
}

SEMANTIC_COLOR_ENTRIES = (
    ("Primary", "primary", "--color-primary"),
    ("On Primary", "on_primary", "--color-on-primary"),
    ("Secondary", "secondary", "--color-secondary"),
    ("On Secondary", "on_secondary", "--color-on-secondary"),
    ("Accent/CTA", "accent", "--color-accent"),
    ("On Accent/CTA", "on_accent", "--color-on-accent"),
    ("Background", "background", "--color-background"),
    ("Foreground", "foreground", "--color-foreground"),
    ("Card", "card", "--color-card"),
    ("Card Foreground", "card_foreground", "--color-card-foreground"),
    ("Muted", "muted", "--color-muted"),
    ("Muted Foreground", "muted_foreground", "--color-muted-foreground"),
    ("Border", "border", "--color-border"),
    ("Destructive", "destructive", "--color-destructive"),
    ("On Destructive", "on_destructive", "--color-on-destructive"),
    ("Ring", "ring", "--color-ring"),
)

# ============ DESIGN DIALS (1-10) ============
# Inspired by taste-skill's DESIGN_VARIANCE / MOTION_INTENSITY / VISUAL_DENSITY
# knobs: three optional 1-10 sliders that bias the existing query-based search
# instead of replacing it. Each dial buckets into a low/mid/high tier.
DIAL_TIERS = {
    "variance": [
        (1, 3, {"label": "Centered / Minimal", "style_keywords": ["Minimalism", "Exaggerated Minimalism", "centered", "symmetric", "grid-based"]}),
        (4, 7, {"label": "Balanced / Modern", "style_keywords": ["modern", "structured", "balanced"]}),
        (8, 10, {"label": "Bold / Asymmetric", "style_keywords": ["Brutalism", "Bento Grids", "asymmetric", "experimental"]}),
    ],
    "motion": [
        (1, 3, {"label": "Subtle", "tier": "Subtle"}),
        (4, 7, {"label": "Standard", "tier": "Standard"}),
        (8, 10, {"label": "Complex", "tier": "Complex"}),
    ],
    "density": [
        (1, 3, {"label": "Spacious", "spacing": {"xs": "4px", "sm": "8px", "md": "24px", "lg": "32px", "xl": "48px", "2xl": "64px", "3xl": "96px"}}),
        (4, 7, {"label": "Standard", "spacing": {"xs": "4px", "sm": "8px", "md": "16px", "lg": "24px", "xl": "32px", "2xl": "48px", "3xl": "64px"}}),
        (8, 10, {"label": "Dense / Dashboard", "spacing": {"xs": "2px", "sm": "4px", "md": "8px", "lg": "12px", "xl": "16px", "2xl": "24px", "3xl": "32px"}}),
    ],
}


def _resolve_dial(dial_name: str, value) -> dict:
    """Bucket a 1-10 dial value into its tier config. Returns None if value is None."""
    if value is None:
        return None
    value = max(1, min(10, int(value)))
    for lo, hi, info in DIAL_TIERS[dial_name]:
        if lo <= value <= hi:
            return {**info, "value": value}
    return None


# ============ DENSE / INTERNAL APP-SHELL COHERENCE ============
_HIGH_DENSITY_THRESHOLD = 7

_INTERNAL_TOOL_QUERY_MARKERS = (
    "admin", "back-office", "back office", "backoffice", "operations",
    "dispatch", "erp", "internal tool", "console", "workbench",
    "control panel",
)

_LANDING_QUERY_MARKERS = (
    "landing", "landing page", "marketing", "homepage", "home page",
    "waitlist", "coming soon",
)

_BLUR_HEAVY_STYLE_MARKERS = (
    "glassmorphism", "liquid glass", "spatial ui", "frosted glass",
    "backdrop blur", "backdrop-blur", "optical glass",
)

_DENSE_APP_STYLE_PRIORITY = [
    "Data-Dense Dashboard",
    "Flat Design",
    "Minimalism & Swiss Style",
    "Real-Time Monitoring",
]

_LANDING_PATTERN_MARKERS = (
    "landing", "hero", "cta", "conversion", "funnel", "waitlist",
    "lead magnet", "webinar", "pricing",
)

_APP_SHELL_PATTERN = {
    "Pattern Name": "App Shell (Sidebar + Filterable Data Table + Detail Panel)",
    "Section Order": (
        "Sidebar / Top Navigation > Filter & Search Bar > KPI / Status Strip > "
        "Primary Data Table > Detail Panel"
    ),
    "Primary CTA Placement": "Toolbar action buttons (no marketing hero or trial CTA)",
    "Color Strategy": "High-contrast neutral surfaces, crisp 1px borders, semantic status badges",
    "Conversion Optimization": (
        "Internal application workflow — optimize for scan speed, keyboard navigation, "
        "and data density rather than marketing conversion."
    ),
}


def _matches_phrase(text: str, markers: tuple) -> bool:
    if not text:
        return False
    lower = text.lower()
    return any(re.search(r"\b" + re.escape(m) + r"\b", lower) for m in markers)


def _query_wants_app_shell(query: str, density=None) -> bool:
    """Return True when the density dial (>=7) or internal-tool query terms signal a dense internal app."""
    if density is not None and density >= _HIGH_DENSITY_THRESHOLD:
        return True
    if _matches_phrase(query, _LANDING_QUERY_MARKERS):
        return False
    return _matches_phrase(query, _INTERNAL_TOOL_QUERY_MARKERS)


def _query_wants_dense_style(query: str, density=None) -> bool:
    """Return True when high density (>=7) or internal-tool query terms should exclude blur-heavy styles."""
    return _query_wants_app_shell(query, density=density)


def _style_is_blur_heavy(style: dict) -> bool:
    """Return True when a style relies on glass/blur translucency unsuitable for dense tables."""
    if not style:
        return False
    haystack = " ".join(
        str(style.get(field, "") or "")
        for field in ("Style Category", "Style ID", "Keywords", "Effects & Animation")
    ).lower()
    return any(marker in haystack for marker in _BLUR_HEAVY_STYLE_MARKERS)


def _pattern_is_landing(pattern_row: dict, fallback_name: str = "") -> bool:
    """Return True when a pattern row describes a marketing/landing structure."""
    haystack = " ".join(
        str(v or "")
        for v in (
            (pattern_row or {}).get("Pattern Name", fallback_name),
            (pattern_row or {}).get("Section Order", ""),
        )
    ).lower()
    return any(marker in haystack for marker in _LANDING_PATTERN_MARKERS)


def _collect_dial_conflicts(density_info, style: dict) -> list:
    """Report any remaining tension between requested dials and the resolved style."""
    conflicts = []
    if density_info and density_info["value"] >= _HIGH_DENSITY_THRESHOLD and _style_is_blur_heavy(style):
        style_name = (style or {}).get("Style Category", "selected style")
        conflicts.append(
            f"Density {density_info['value']}/10 ({density_info['label']}) conflicts with "
            f"blur-heavy style '{style_name}'; prefer opaque surfaces and crisp 1px borders on dense tables."
        )
    return conflicts


# ============ COLOR MODE RESOLUTION ============
# Style, palette and anti-patterns are resolved from separate CSVs. Without a
# shared notion of "which mode did we land on", a dark-primary style can be
# paired with a light palette and a "don't use dark mode" anti-pattern.

# Phrases in styles.csv "Light Mode ✓" / "Dark Mode ✓" that mark a style as
# dark-first rather than merely dark-capable ("✓ Full" means both work).
_DARK_PRIMARY_MARKERS = (
    "dark mode primary", "dark primary", "dark-only", "dark only",
    "dark preferred", "dark focused", "dark-first", "dark rich",
    "light mode only as exception",
)

# Query phrases that are an explicit request for a dark theme.
_DARK_QUERY_MARKERS = (
    "dark mode", "dark theme", "dark ui", "dark-mode", "darkmode",
    "night mode", "midnight", "oled", "amoled",
)

_THEME_QUERY_RE = re.compile(
    r"\b(?:(?P<negated>no|not|without|avoid)\s+(?:(?:use|using)\s+)?(?:a\s+)?)?"
    r"(?:(?P<light>light[\s-]+(?:modes?|themes?|ui))|"
    r"dark[\s-]*(?:modes?|themes?|ui)|night[\s-]+mode)\b",
    re.IGNORECASE,
)

# Anti-pattern clauses that contradict a resolved dark mode.
_DARK_ANTI_PATTERN_MARKERS = ("dark mode", "dark modes", "dark theme")
_LIGHT_DEFAULT_ANTI_PATTERNS = {"light mode", "light mode default", "light mode by default"}

# Relative luminance below which a Background hex counts as a dark surface.
# #1F2937 (the lightest dark background in colors.csv) sits at ~0.026 and
# #E8ECF1 (the darkest light background) at ~0.79, so the gap is wide.
_DARK_BACKGROUND_MAX_LUMINANCE = 0.18


def _relative_luminance(hex_color: str):
    """WCAG relative luminance of a #RRGGBB string, or None if unparseable."""
    if not hex_color:
        return None
    value = hex_color.strip().lstrip("#")
    if len(value) == 3:
        value = "".join(c * 2 for c in value)
    if len(value) != 6:
        return None
    try:
        channels = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    except ValueError:
        return None
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
              for c in channels]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def _palette_is_dark(palette: dict) -> bool:
    """True when a colors.csv row's Background is a dark surface."""
    luminance = _relative_luminance((palette or {}).get("Background", ""))
    return luminance is not None and luminance < _DARK_BACKGROUND_MAX_LUMINANCE


def _contrast_ratio(first: str, second: str):
    """WCAG contrast ratio for two hex colors, or None if either is invalid."""
    first_luminance = _relative_luminance(first)
    second_luminance = _relative_luminance(second)
    if first_luminance is None or second_luminance is None:
        return None
    lighter = max(first_luminance, second_luminance)
    darker = min(first_luminance, second_luminance)
    return (lighter + 0.05) / (darker + 0.05)


def _style_is_dark_primary(style: dict) -> bool:
    """True when a styles.csv row describes itself as dark-first."""
    if not style:
        return False
    preferred_mode = style.get("Preferred Mode", "").strip().lower()
    if preferred_mode in {"dark", "light"}:
        return preferred_mode == "dark"
    if (style.get("Light Mode ✓") == "not-recommended"
            and style.get("Dark Mode ✓") == "supported"):
        return True
    declared = "{} {}".format(
        style.get("Light Mode ✓", ""), style.get("Dark Mode ✓", "")
    ).lower()
    return any(marker in declared for marker in _DARK_PRIMARY_MARKERS)


def _is_negated_dark(match) -> bool:
    return bool(match["negated"]) and not match["light"]


def _strip_negated_dark(query: str) -> str:
    """Drop "without dark mode"-style phrases so they do not read as a dark request."""
    if not query or not any(_is_negated_dark(match) for match in _THEME_QUERY_RE.finditer(query)):
        return query
    return " ".join(_THEME_QUERY_RE.sub(
        lambda match: " " if _is_negated_dark(match) else match.group(0), query).split())


def _query_wants_dark(query: str) -> bool:
    """True when the query explicitly asks for a dark theme."""
    lowered = (_strip_negated_dark(query) or "").lower()
    # Anchor at a word start so "homeschooled" or "water-cooled" is not "oled".
    return any(re.search(r"(?<!\w)" + re.escape(marker), lowered)
               for marker in _DARK_QUERY_MARKERS)


def _light_mode_search_query(query: str) -> Optional[str]:
    """Separate an explicit light-only request from the product search terms."""
    query = query or ""
    requests = list(_THEME_QUERY_RE.finditer(query))
    if not requests or any(bool(match["light"]) == bool(match["negated"]) for match in requests):
        return None
    return _THEME_QUERY_RE.sub(" ", query).strip()


def _style_suits_light_mode(style: dict) -> bool:
    return not _style_is_dark_primary(style) and style.get("Light Mode ✓") != "not-recommended"


def _resolve_color_mode(query: str, style: dict) -> str:
    """Resolve the mode the rest of the output has to agree with."""
    if _query_wants_dark(query) or _style_is_dark_primary(style):
        return "dark"
    return "light"


def _derive_dark_palette(palette: dict) -> dict:
    """Keep product brand tokens while deriving accessible dark surfaces."""
    derived = dict(palette)
    background = "#0F172A"
    ring_candidates = (
        palette.get("Ring"), palette.get("Accent"), palette.get("Primary"),
        "#60A5FA",
    )
    ring = next(
        (candidate for candidate in ring_candidates
         if (_contrast_ratio(candidate, background) or 0) >= 3),
        "#60A5FA",
    )
    derived.update({
        "Background": background,
        "Foreground": "#F8FAFC",
        "Card": "#111827",
        "Card Foreground": "#F8FAFC",
        "Muted": "#1E293B",
        "Muted Foreground": "#CBD5E1",
        "Border": "#334155",
        "Ring": ring,
        "_mode_derivation": "derived-dark",
    })
    return derived


def _derive_light_palette(palette: dict) -> dict:
    """Keep the product colors and replace dark semantic surfaces with light ones."""
    return {
        **palette,
        "Background": "#F8FAFC",
        "Foreground": "#0F172A",
        "Card": "#FFFFFF",
        "Card Foreground": "#0F172A",
        "Muted": "#E2E8F0",
        "Muted Foreground": "#334155",
        "Border": "#CBD5E1",
        "Ring": "#2563EB",
        "Notes": "Light surfaces with the product palette's accent colors",
        "_mode_derivation": "derived-light",
    }


def _select_palette_for_mode(palettes: list, mode: str,
                             category: str = None, *, explicit_light: bool = False) -> dict:
    """Pick the highest-ranked palette matching the resolved mode.

    Explicit light requests need light surfaces. Implicit light keeps the
    existing top-hit behavior.
    Derive dark surfaces when there is no matching dark ramp.
    """
    if not palettes:
        return {}
    category_palette = next(
        (palette for palette in palettes
         if palette.get("Product Type") == category),
        None,
    )
    if explicit_light:
        palette = category_palette or next(
            (row for row in palettes if not _palette_is_dark(row)), palettes[0]
        )
        return _derive_light_palette(palette) if _palette_is_dark(palette) else palette
    if category_palette:
        if mode == "dark" and not _palette_is_dark(category_palette):
            return _derive_dark_palette(category_palette)
        return category_palette
    if mode == "dark":
        for palette in palettes:
            if _palette_is_dark(palette):
                return palette
        return _derive_dark_palette(palettes[0])
    return palettes[0]


def _filter_anti_patterns_for_mode(anti_patterns: str, mode: str, *,
                                   explicit_light: bool = False) -> str:
    """Drop advice that directly contradicts the chosen color mode."""
    if explicit_light:
        return " + ".join(
            clause.strip() for clause in (anti_patterns or "").split("+")
            if clause.strip() and clause.strip().lower() not in _LIGHT_DEFAULT_ANTI_PATTERNS
        )
    if mode != "dark" or not anti_patterns:
        return anti_patterns
    kept = [
        clause for clause in anti_patterns.split("+")
        if not any(marker in clause.lower() for marker in _DARK_ANTI_PATTERN_MARKERS)
    ]
    return " + ".join(clause.strip() for clause in kept if clause.strip())


def _mode_support_labels(style: dict, anti_patterns: str):
    """Light/dark support labels that agree with the product's anti-patterns.

    A light result keeps its "avoid dark mode" clause, so a dark-capable style
    must not read as a plain "Dark supported" next to it.
    """
    light = style.get("light_mode", "")
    dark = style.get("dark_mode", "")
    avoids_dark = any(
        marker in (anti_patterns or "").lower() for marker in _DARK_ANTI_PATTERN_MARKERS
    )
    if dark and dark != "not-recommended" and avoids_dark:
        dark = f"{dark}, but avoid for this product"
    return light, dark


def _button_outline_text_color(colors: dict) -> str:
    """Primary for outline-button text when it is readable, else the foreground."""
    primary = colors.get("primary", "#2563EB")
    background = colors.get("background", "#FFFFFF")
    if (_contrast_ratio(primary, background) or 0) >= 4.5:
        return primary
    return colors.get("foreground") or primary


class DataFileError(Exception):
    """A data file the design system depends on is missing or unreadable."""


def _read_csv_rows(filepath: Path) -> list:
    """Read every row of a required CSV, raising DataFileError on failure."""
    if not filepath.is_file():
        raise DataFileError(f"Required data file not found: {filepath}")
    try:
        with open(filepath, 'r', encoding='utf-8', newline='') as f:
            rows = list(csv.DictReader(f))
    except (OSError, UnicodeDecodeError, csv.Error) as exc:
        raise DataFileError(f"Unable to read required data file: {filepath}") from exc
    if not rows:
        raise DataFileError(f"Required data file is empty: {filepath}")
    return rows


# ============ DESIGN SYSTEM GENERATOR ============
class DesignSystemGenerator:
    """Generates design system recommendations from aggregated searches."""

    def __init__(self):
        self.reasoning_data = self._load_reasoning()
        self.style_data = self._load_styles()
        self.style_lookup = self._build_style_lookup(self.style_data)
        self.landing_lookup = self._load_landing_patterns()

    def _load_reasoning(self) -> list:
        """Load reasoning rules from CSV."""
        return _read_csv_rows(DATA_DIR / REASONING_FILE)

    def _load_styles(self) -> list:
        return _read_csv_rows(DATA_DIR / "styles.csv")

    @staticmethod
    def _typography_row(pairing_name: str) -> dict:
        """Return the typography.csv row with this Font Pairing Name ({} if absent)."""
        for row in _read_csv_rows(DATA_DIR / "typography.csv"):
            if row.get("Font Pairing Name", "").strip().casefold() == pairing_name.casefold():
                return row
        return {}

    def _load_landing_patterns(self) -> dict:
        lookup = {}
        for row in _read_csv_rows(DATA_DIR / "landing.csv"):
            identities = [row.get("Pattern ID", ""), row.get("Pattern Name", "")]
            identities.extend(row.get("Aliases", "").split("|"))
            for identity in identities:
                if identity.strip():
                    lookup[identity.strip().casefold()] = row
        return lookup

    @staticmethod
    def _build_style_lookup(styles: list) -> dict:
        lookup = {}
        for style in styles:
            keys = [style.get("Style ID", ""), style.get("Style Category", "")]
            keys.extend(style.get("Aliases", "").split("|"))
            for key in keys:
                if key.strip():
                    lookup[key.strip().casefold()] = style
        return lookup

    def _resolve_style(self, reference: str) -> dict:
        style = self.style_lookup.get(str(reference or "").strip().casefold(), {})
        seen = set()
        while style and style.get("Status", "active") == "deprecated":
            style_id = style.get("Style ID", "")
            parent_id = style.get("Parent Style ID", "")
            if not parent_id or style_id in seen:
                return {}
            seen.add(style_id)
            style = self.style_lookup.get(parent_id.casefold(), {})
        return style

    def _multi_domain_search(self, query: str, category: str,
                             reasoning: dict, style_priority: list = None) -> dict:
        """Execute searches across multiple domains."""
        results = {}
        constraints = " ".join(
            item.replace("-", " ")
            for item in reasoning.get("constraints", [])
        )
        resolved_query = " ".join(
            part for part in (query, category, constraints) if part
        )
        for domain, config in SEARCH_CONFIG.items():
            if domain == "style" and style_priority:
                priority_query = " ".join(style_priority[:2])
                results[domain] = search(
                    f"{resolved_query} {priority_query}", domain, config["max_results"])
            elif domain == "color":
                results[domain] = search(
                    f"{reasoning.get('color_mood', '')} {resolved_query}",
                    domain, config["max_results"])
            elif domain == "landing":
                # The reasoning pattern is the landing query contract. Mixing the
                # product prompt into it can push token coverage below the
                # abstention threshold even when the pattern names an exact row.
                pattern = reasoning.get("pattern", "")
                landing_query = pattern if pattern.casefold() in self.landing_lookup else (
                    f"{pattern} {resolved_query}"
                )
                results[domain] = search(
                    landing_query or query, domain, config["max_results"])
            elif domain == "typography":
                results[domain] = search(
                    f"{reasoning.get('typography_mood', '')} {resolved_query}",
                    domain, config["max_results"])
            else:
                results[domain] = search(query, domain, config["max_results"])
        for result in results.values():
            if result.get("error"):
                raise DataFileError(result["error"])
        return results

    def _find_reasoning_rule(self, category: str) -> dict:
        """Find matching reasoning rule for a category."""
        category_lower = category.strip().casefold()
        for rule in self.reasoning_data:
            if rule.get("UI_Category", "").strip().casefold() == category_lower:
                return rule
        return {}

    def _apply_reasoning(self, category: str, query: str) -> dict:
        """Apply reasoning rules to search results."""
        rule = self._find_reasoning_rule(category)

        if not rule:
            return {
                "pattern": "Hero + Features + CTA",
                "style_priority": ["Minimalism", "Flat Design"],
                "color_mood": "Professional",
                "typography_mood": "Clean",
                "key_effects": "Subtle hover transitions",
                "anti_patterns": "",
                "decision_rules": {},
                "activated_rules": [],
                "constraints": [],
                "preferred_mode": None,
                "is_default": True,
                "severity": "MEDIUM"
            }

        decision_rules = parse_decision_rules(rule.get("Decision_Rules", "{}"))
        applied = apply_decision_rules(decision_rules, query)
        style_priority = [s.strip() for s in rule.get("Style_Priority", "").split("+")]
        applied_style_names = [
            self._resolve_style(style_id).get("Style Category", style_id)
            for style_id in applied["style_ids"]
        ]

        return {
            "pattern": applied["pattern"] or rule.get("Recommended_Pattern", ""),
            "style_priority": applied_style_names + style_priority,
            "color_mood": rule.get("Color_Mood", ""),
            "typography_mood": rule.get("Typography_Mood", ""),
            "key_effects": rule.get("Key_Effects", ""),
            "anti_patterns": rule.get("Anti_Patterns", ""),
            "decision_rules": decision_rules,
            "activated_rules": applied["activated"],
            "constraints": applied["constraints"],
            "preferred_mode": applied["mode"],
            "is_default": False,
            "severity": rule.get("Severity", "MEDIUM")
        }

    def _select_best_match(self, results: list, priority_keywords: list,
                           exclude_blur: bool = False) -> dict:
        """Select best matching result based on priority keywords."""
        if not results:
            return {}

        candidate_results = (
            [r for r in results if not _style_is_blur_heavy(r)]
            if exclude_blur else results
        ) or results

        if not priority_keywords:
            return candidate_results[0]

        # Canonical reasoning has authority over lexical candidates. Returning
        # the resolved row directly prevents a platform variant in BM25 top-3
        # from displacing the explicit family recommendation.
        for priority in priority_keywords:
            resolved = self._resolve_style(priority)
            if resolved and resolved.get("Status", "active") != "deprecated":
                if exclude_blur and _style_is_blur_heavy(resolved):
                    continue
                return dict(resolved)

        # Second: score by keyword match in all fields
        scored = []
        for result in candidate_results:
            result_str = str(result).lower()
            score = 0
            for kw in priority_keywords:
                kw_tokens = set(re.findall(r"[a-z0-9]+", kw.lower()))
                name_tokens = set(re.findall(
                    r"[a-z0-9]+", result.get("Style Category", "").lower()))
                if kw_tokens and kw_tokens <= name_tokens:
                    score += 10
                elif kw_tokens & set(re.findall(
                        r"[a-z0-9]+", result.get("Keywords", "").lower())):
                    score += 3
                elif any(token in result_str for token in kw_tokens):
                    score += 1
            scored.append((score, result))

        scored.sort(key=lambda x: x[0], reverse=True)
        return scored[0][1] if scored and scored[0][0] > 0 else candidate_results[0]

    def _extract_results(self, search_result: dict) -> list:
        """Extract results list from search result dict."""
        return search_result.get("results", [])

    def generate(self, query: str, project_name: str = None,
                 variance: int = None, motion: int = None, density: int = None,
                 lang: str = None, direction: str = None,
                 ui_direction: str = None) -> dict:
        """Generate complete design system recommendation.

        variance/motion/density are optional 1-10 dials (see DIAL_TIERS) that bias
        style selection, pull in a matching motion.csv snippet, and override the
        spacing scale, without changing behavior when left unset.
        """
        variance_info = _resolve_dial("variance", variance)
        motion_info = _resolve_dial("motion", motion)
        density_info = _resolve_dial("density", density)
        light_mode_query = _light_mode_search_query(query)
        explicit_light = light_mode_query is not None
        search_query = light_mode_query if explicit_light else _strip_negated_dark(query)

        # Step 1: First search product to get category
        product_result = search(search_query, "product", 1)
        if product_result.get("error"):
            raise DataFileError(product_result["error"])
        product_results = product_result.get("results", [])
        category = "General"
        if product_results:
            category = product_results[0].get("Product Type", "General")

        # Step 2: Get reasoning rules for this category
        reasoning = self._apply_reasoning(category, query)
        style_priority = reasoning.get("style_priority", [])

        # DESIGN_VARIANCE dial: bias style retrieval/selection toward
        # centered-minimal (low) or bold-asymmetric (high) keywords.
        effective_style_priority = list(style_priority)
        if variance_info:
            effective_style_priority = variance_info["style_keywords"] + effective_style_priority

        density_value = density_info["value"] if density_info else None
        dense_app_mode = _query_wants_app_shell(query, density=density_value)
        exclude_blur_styles = _query_wants_dense_style(query, density=density_value)
        if exclude_blur_styles:
            # Exclude blur-heavy priorities while keeping existing non-blur
            # product priorities ahead of dense/flat/minimal fallbacks.
            filtered_priority = [
                kw for kw in effective_style_priority
                if not _style_is_blur_heavy(self._resolve_style(kw) or {"Style Category": kw})
            ]
            effective_style_priority = filtered_priority + _DENSE_APP_STYLE_PRIORITY
        if explicit_light:
            effective_style_priority = [
                keyword for keyword in effective_style_priority
                if _style_suits_light_mode(self._resolve_style(keyword))
            ]

        # Step 3: Multi-domain search with style priority hints
        search_results = self._multi_domain_search(
            search_query, category, reasoning, effective_style_priority)
        search_results["product"] = product_result  # Reuse product search

        # Step 4: Select best matches from each domain using priority
        style_results = self._extract_results(search_results.get("style", {}))
        if explicit_light:
            style_results = [style for style in style_results if _style_suits_light_mode(style)]
            if not style_results:
                style_results = [self._resolve_style("minimalism-and-swiss-style")]
        color_results = self._extract_results(search_results.get("color", {}))
        typography_results = self._extract_results(search_results.get("typography", {}))
        landing_results = self._extract_results(search_results.get("landing", {}))

        best_style = self._select_best_match(
            style_results, effective_style_priority, exclude_blur=exclude_blur_styles
        )
        # Resolve the mode from the style + query first, then pick a palette that
        # agrees with it. Ranking colors independently is what let a dark-primary
        # style ship with a light background.
        color_mode = "light" if explicit_light else (
            "dark" if _query_wants_dark(query) else reasoning.get("preferred_mode") or _resolve_color_mode(query, best_style)
        )
        best_color = _select_palette_for_mode(
            color_results, color_mode, category, explicit_light=explicit_light)
        if best_color:
            color_mode = "dark" if _palette_is_dark(best_color) else "light"
        best_typography = typography_results[0] if typography_results else {}

        preview_lang, preview_direction = resolve_preview_locale(query, lang=lang)
        if not (lang and str(lang).strip()) and not ui_direction and preview_lang == "en" and project_name:
            preview_lang, preview_direction = resolve_preview_locale(project_name)
        # A Chinese UI needs CJK fonts; the mood-ranked Latin pairing cannot render it.
        chinese_script = _chinese_script(preview_lang)
        if chinese_script:
            best_typography = self._typography_row(
                _CHINESE_TYPOGRAPHY[chinese_script]) or best_typography
        best_landing = next(
            (row for row in landing_results
             if row.get("Pattern Name") == reasoning.get("pattern")),
            landing_results[0] if landing_results else {},
        )
        pattern_derivation = None
        resolved_pattern = best_landing
        if dense_app_mode and _pattern_is_landing(best_landing, reasoning.get("pattern", "")):
            resolved_pattern = _APP_SHELL_PATTERN
            pattern_derivation = "app_shell"
        dial_conflicts = _collect_dial_conflicts(density_info, best_style)

        # MOTION_INTENSITY dial: pull a matching GSAP skeleton from motion.csv
        # (domain key is "gsap", not "motion" - PR #296 already owns the "motion"
        # domain for Emil Kowalski's motion-design principles, motion-principles.csv).
        motion_snippet = {}
        if motion_info:
            motion_result = search(f"{query} {motion_info['tier']}", "gsap", 5)
            if motion_result.get("error"):
                raise DataFileError(motion_result["error"])
            motion_matches = motion_result.get("results", [])
            tiered = [m for m in motion_matches if m.get("Intensity Tier") == motion_info["tier"]]
            if tiered:
                motion_snippet = tiered[0]
            elif motion_matches:
                motion_snippet = motion_matches[0]

        # Step 5: Build final recommendation
        # Combine effects from both reasoning and style search
        style_effects = best_style.get("Effects & Animation", "")
        reasoning_effects = reasoning.get("key_effects", "")
        combined_effects = style_effects if style_effects else reasoning_effects

        effective_direction = direction or preview_direction
        effective_ui_direction = ui_direction or effective_direction

        return {
            "project_name": project_name or query.upper(),
            "lang": preview_lang,
            "direction": effective_direction,
            "ui_direction": effective_ui_direction,
            "category": category,
            "pattern": {
                "name": resolved_pattern.get("Pattern Name", reasoning.get("pattern", "Hero + Features + CTA")),
                "sections": resolved_pattern.get("Section Order", "Hero > Features > CTA"),
                "cta_placement": resolved_pattern.get("Primary CTA Placement", "Above fold"),
                "color_strategy": resolved_pattern.get("Color Strategy", ""),
                "conversion": resolved_pattern.get("Conversion Optimization", "")
            },
            "style": {
                "id": best_style.get("Style ID", "minimalism-and-swiss-style"),
                "name": best_style.get("Style Category", "Minimalism"),
                "type": best_style.get("Type", "General"),
                "effects": style_effects,
                "keywords": best_style.get("Keywords", ""),
                "best_for": best_style.get("Best For", ""),
                "performance": best_style.get("Performance", ""),
                "accessibility": best_style.get("Accessibility", ""),
                "light_mode": best_style.get("Light Mode ✓", ""),
                "dark_mode": best_style.get("Dark Mode ✓", ""),
            },
            "colors": {
                "primary": best_color.get("Primary", "#2563EB"),
                "on_primary": best_color.get("On Primary", ""),
                "secondary": best_color.get("Secondary", "#3B82F6"),
                "on_secondary": best_color.get("On Secondary", ""),
                "accent": best_color.get("Accent", "#F97316"),
                "on_accent": best_color.get("On Accent", ""),
                "background": best_color.get("Background", "#F8FAFC"),
                "foreground": best_color.get("Foreground", "#1E293B"),
                "card": best_color.get("Card", ""),
                "card_foreground": best_color.get("Card Foreground", ""),
                "muted": best_color.get("Muted", ""),
                "muted_foreground": best_color.get("Muted Foreground", ""),
                "border": best_color.get("Border", ""),
                "destructive": best_color.get("Destructive", ""),
                "on_destructive": best_color.get("On Destructive", ""),
                "ring": best_color.get("Ring", ""),
                "notes": best_color.get("Notes", ""),
                # Keep legacy keys for backward compat in MASTER.md
                "cta": best_color.get("Accent", "#F97316"),
                "text": best_color.get("Foreground", "#1E293B"),
                "on_cta": best_color.get("On Accent", ""),
            },
            "typography": {
                "heading": best_typography.get("Heading Font", "Inter"),
                "body": best_typography.get("Body Font", "Inter"),
                "mood": best_typography.get("Mood/Style Keywords", reasoning.get("typography_mood", "")),
                "best_for": best_typography.get("Best For", ""),
                "google_fonts_url": best_typography.get("Google Fonts URL", ""),
                "css_import": best_typography.get("CSS Import", ""),
                "tailwind_config": best_typography.get("Tailwind Config", ""),
                "category": best_typography.get("Category", ""),
            },
            "key_effects": combined_effects,
            "anti_patterns": _filter_anti_patterns_for_mode(
                reasoning.get("anti_patterns", ""), color_mode, explicit_light=explicit_light
            ),
            "decision_rules": reasoning.get("decision_rules", {}),
            "activated_rules": reasoning.get("activated_rules", []),
            "constraints": reasoning.get("constraints", []),
            "reasoning_default": reasoning.get("is_default", False),
            "source_identities": {
                "product": category if product_results else None,
                "reasoning": category if not reasoning.get("is_default") else None,
                "style": best_style.get("Style ID") or best_style.get("Style Category"),
                "color": best_color.get("Product Type"),
                "typography": best_typography.get("Font Pairing Name"),
                "landing": best_landing.get("Pattern Name"),
            },
            "color_mode": color_mode,
            "source_derivations": {
                "color_mode": best_color.get("_mode_derivation"),
                "pattern": pattern_derivation,
            },
            "severity": reasoning.get("severity", "MEDIUM"),
            "dials": {
                "variance": variance_info["value"] if variance_info else None,
                "variance_label": variance_info["label"] if variance_info else None,
                "motion": motion_info["value"] if motion_info else None,
                "motion_label": motion_info["label"] if motion_info else None,
                "density": density_info["value"] if density_info else None,
                "density_label": density_info["label"] if density_info else None,
            },
            "dial_conflicts": dial_conflicts,
            "motion_snippet": motion_snippet,
            "spacing_scale": density_info["spacing"] if density_info else None,
        }


def format_markdown(design_system: dict) -> str:
    """Format design system as markdown."""
    project = design_system.get("project_name", "PROJECT")
    pattern = design_system.get("pattern", {})
    style = design_system.get("style", {})
    colors = design_system.get("colors", {})
    typography = design_system.get("typography", {})
    effects = design_system.get("key_effects", "")
    anti_patterns = design_system.get("anti_patterns", "")
    dials = design_system.get("dials", {})
    motion_snippet = design_system.get("motion_snippet", {})

    lines = []
    lines.append(f"## Design System: {project}")
    lines.append("")

    # Design Dials section (only if at least one dial was set)
    if any(dials.get(k) is not None for k in ("variance", "motion", "density")):
        lines.append("### Design Dials")
        if dials.get("variance") is not None:
            lines.append(f"- **Variance:** {dials['variance']}/10 — {dials['variance_label']}")
        if dials.get("motion") is not None:
            lines.append(f"- **Motion:** {dials['motion']}/10 — {dials['motion_label']}")
        if dials.get("density") is not None:
            lines.append(f"- **Density:** {dials['density']}/10 — {dials['density_label']}")
        for conflict in design_system.get("dial_conflicts") or []:
            lines.append(f"- **Dial Note:** {conflict}")
        lines.append("")

    # Pattern section
    lines.append("### Pattern")
    lines.append(f"- **Name:** {pattern.get('name', '')}")
    if pattern.get('conversion'):
        lines.append(f"- **Conversion Focus:** {pattern.get('conversion', '')}")
    if pattern.get('cta_placement'):
        lines.append(f"- **CTA Placement:** {pattern.get('cta_placement', '')}")
    if pattern.get('color_strategy'):
        lines.append(f"- **Color Strategy:** {pattern.get('color_strategy', '')}")
    lines.append(f"- **Sections:** {pattern.get('sections', '')}")
    lines.append("")

    # Style section
    lines.append("### Style")
    lines.append(f"- **Name:** {style.get('name', '')}")
    light, dark = _mode_support_labels(style, anti_patterns)
    if light or dark:
        lines.append(f"- **Mode Support:** Light {light} | Dark {dark}")
    if style.get('keywords'):
        lines.append(f"- **Keywords:** {style.get('keywords', '')}")
    if style.get('best_for'):
        lines.append(f"- **Best For:** {style.get('best_for', '')}")
    if style.get('performance') or style.get('accessibility'):
        lines.append(f"- **Performance:** {style.get('performance', '')} | **Accessibility:** {style.get('accessibility', '')}")
    lines.append("")

    # Colors section (extended palette)
    lines.append("### Colors")
    lines.append("| Role | Hex | CSS Variable |")
    lines.append("|------|-----|--------------|")
    for label, key, css_var in SEMANTIC_COLOR_ENTRIES:
        hex_val = colors.get(key, "")
        if hex_val:
            lines.append(f"| {label} | `{hex_val}` | `{css_var}` |")
    if colors.get("notes"):
        lines.append(f"\n*Notes: {colors.get('notes', '')}*")
    lines.append("")

    # Typography section
    lines.append("### Typography")
    lines.append(f"- **Heading:** {typography.get('heading', '')}")
    lines.append(f"- **Body:** {typography.get('body', '')}")
    if typography.get("mood"):
        lines.append(f"- **Mood:** {typography.get('mood', '')}")
    if typography.get("best_for"):
        lines.append(f"- **Best For:** {typography.get('best_for', '')}")
    lines.append("")

    # Key Effects section
    if effects:
        lines.append("### Key Effects")
        lines.append(f"{effects}")
        lines.append("")

    # Motion section (GSAP skeleton, only if --motion dial was set)
    if motion_snippet:
        lines.append("### Motion")
        lines.append(f"**{motion_snippet.get('Category', '')}** ({motion_snippet.get('Intensity Tier', '')}) — Trigger: {motion_snippet.get('Trigger', '')} | Duration: {motion_snippet.get('Duration', '')} | Easing: `{motion_snippet.get('Easing', '')}`")
        lines.append("```js")
        lines.append(motion_snippet.get("GSAP Snippet", ""))
        lines.append("```")
        if motion_snippet.get("Framework Notes"):
            lines.append(f"*Framework notes: {motion_snippet.get('Framework Notes', '')}*")
        motion_do = motion_snippet.get("Do", "")
        motion_dont = motion_snippet.get("Don't", "")
        if motion_do:
            lines.append(f"- ✅ {motion_do}")
        if motion_dont:
            lines.append(f"- ❌ {motion_dont}")
        lines.append("")

    # Anti-patterns section
    if anti_patterns:
        lines.append("### Avoid (Anti-patterns)")
        newline_bullet = '\n- '
        lines.append(f"- {anti_patterns.replace(' + ', newline_bullet)}")
        lines.append("")

    # Pre-Delivery Checklist section
    lines.append("### Pre-Delivery Checklist")
    lines.append("- [ ] No emojis as icons (use SVG: Heroicons/Lucide)")
    lines.append("- [ ] cursor-pointer on all clickable elements")
    lines.append("- [ ] Hover states with smooth transitions (150-300ms)")
    lines.append("- [ ] Light mode: text contrast 4.5:1 minimum")
    lines.append("- [ ] Focus states visible for keyboard nav")
    lines.append("- [ ] prefers-reduced-motion respected")
    lines.append("- [ ] Responsive: 375px, 768px, 1024px, 1440px")
    lines.append("")

    return "\n".join(lines)


# ============ DESIGN TOKENS (DTCG / CSS) ============
# Token names follow SEMANTIC_COLOR_ENTRIES CSS variables so --tokens css
# and cli/assets/skills/design-system/scripts/generate-tokens.cjs agree:
# semantic.color.primary -> --color-primary.
TOKEN_SCHEMA = "https://design-tokens.org/schema.json"
_HEX6 = re.compile(r"^#[0-9A-Fa-f]{6}$")
_TW_FONT_PAIR = re.compile(r"\['([^']+)',\s*'([^']+)'\]")


def _css_font_family(font_name: str, tailwind_config: str = "") -> str:
    """CSS font-family stack using the pairing's Tailwind Config fallback when present."""
    name = (font_name or "").strip()
    if not name:
        return ""
    generic = "sans-serif"
    for listed_name, fallback in _TW_FONT_PAIR.findall(tailwind_config or ""):
        if listed_name == name and fallback:
            generic = fallback
            break
    quoted = f'"{name}"' if (" " in name or "," in name) else name
    return f"{quoted}, {generic}"


def _token_color_entries(colors: dict):
    """Yield (kebab-name, hex) for 6-digit palette roles the design system actually has."""
    for _label, key, _css_var in SEMANTIC_COLOR_ENTRIES:
        hex_val = (colors or {}).get(key, "")
        if not hex_val:
            continue
        value = str(hex_val).strip()
        if _HEX6.match(value):
            yield key.replace("_", "-"), value


def _resolve_token_reference(value, tokens):
    """Resolve DTCG `{group.token}` references the same way generate-tokens.cjs does."""
    if not isinstance(value, str) or not value.startswith("{") or not value.endswith("}"):
        return value
    node = tokens
    for key in value[1:-1].split("."):
        if not isinstance(node, dict):
            return value
        node = node.get(key)
    if isinstance(node, dict) and "$value" in node:
        return _resolve_token_reference(node["$value"], tokens)
    return value if node is None else node


def _flatten_tokens(obj, tokens, prefix=None, result=None):
    """Flatten a DTCG group into CSS custom properties (generate-tokens.cjs flattenTokens)."""
    prefix = prefix or []
    result = {} if result is None else result
    if not isinstance(obj, dict):
        return result
    for key, value in obj.items():
        if not isinstance(value, dict):
            continue
        current = prefix + [key]
        if "$value" in value:
            css_var = "--" + "-".join(current).replace(".", "-")
            result[css_var] = _resolve_token_reference(value["$value"], tokens)
        else:
            _flatten_tokens(value, tokens, current, result)
    return result


def _root_block(mapping: dict) -> str:
    body = "\n".join(f"  {name}: {value};" for name, value in mapping.items())
    return f":root {{\n{body}\n}}"


def build_design_tokens(design_system: dict) -> dict:
    """W3C DTCG document for a generated design system. Invents nothing beyond CSS generic fallbacks."""
    colors = design_system.get("colors") or {}
    typography = design_system.get("typography") or {}
    mode = design_system.get("color_mode") or "light"
    derivation = (design_system.get("source_derivations") or {}).get("color_mode")
    project = design_system.get("project_name") or "PROJECT"
    description = f"Design tokens for {project} ({mode} mode)."
    if derivation == "derived-dark":
        description += " Surface colors were derived for dark mode from the product palette."

    color_group = {}
    semantic_color = {}
    for name, hex_val in _token_color_entries(colors):
        color_group[name] = {"$value": hex_val, "$type": "color"}
        semantic_color[name] = {"$value": f"{{color.{name}}}", "$type": "color"}

    tailwind_config = typography.get("tailwind_config", "")
    font_group = {}
    semantic_font = {}
    for role in ("heading", "body"):
        stack = _css_font_family(typography.get(role, ""), tailwind_config)
        if not stack:
            continue
        font_group[role] = {"$value": stack, "$type": "fontFamily"}
        semantic_font[role] = {"$value": f"{{font.{role}}}", "$type": "fontFamily"}

    tokens = {
        "$schema": TOKEN_SCHEMA,
        "$description": description,
        "color": color_group,
        "font": font_group,
        "semantic": {},
    }
    if semantic_color:
        tokens["semantic"]["color"] = semantic_color
    if semantic_font:
        tokens["semantic"]["font"] = semantic_font

    spacing_scale = design_system.get("spacing_scale")
    if spacing_scale:
        space_group = {}
        semantic_space = {}
        for token, px_value in spacing_scale.items():
            if not px_value:
                continue
            space_group[token] = {"$value": px_value, "$type": "dimension"}
            semantic_space[token] = {"$value": f"{{space.{token}}}", "$type": "dimension"}
        if space_group:
            tokens["space"] = space_group
            tokens["semantic"]["space"] = semantic_space

    return tokens


def format_tokens_dtcg(tokens: dict) -> str:
    """Pretty-print a DTCG document as JSON."""
    return json.dumps(tokens, indent=2, ensure_ascii=False) + "\n"


def format_tokens_css(tokens: dict) -> str:
    """CSS custom properties matching generate-tokens.cjs generateCSS()."""
    primitive = _flatten_tokens(tokens.get("primitive") or {}, tokens, ["primitive"])
    semantic = _flatten_tokens(tokens.get("semantic") or {}, tokens, [])
    component = _flatten_tokens(tokens.get("component") or {}, tokens, [])
    dark_semantic = _flatten_tokens(
        (tokens.get("dark") or {}).get("semantic") or {}, tokens, []
    )
    css = (
        "/* Design Tokens - Auto-generated */\n"
        "/* Candidate values only - review against the shared Galpi design record */\n"
        "\n"
        "/* === PRIMITIVES === */\n"
        f"{_root_block(primitive)}\n"
        "\n"
        "/* === SEMANTIC === */\n"
        f"{_root_block(semantic)}\n"
        "\n"
        "/* === COMPONENTS === */\n"
        f"{_root_block(component)}\n"
    )
    if dark_semantic:
        dark_body = "\n".join(
            f"  {name}: {value};" for name, value in dark_semantic.items()
        )
        css += f"\n/* === DARK MODE === */\n.dark {{\n{dark_body}\n}}\n"
    return css
