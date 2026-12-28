"""Read-only Galpi entry point for the UI UX Pro Max search engine."""

import argparse
import json
from pathlib import Path
import sys

# Isolated mode excludes the script directory. Load only the bundled siblings.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from core import AVAILABLE_STACKS, CSV_CONFIG, search, search_stack
from design_system import (
    DataFileError,
    DesignSystemGenerator,
    build_design_tokens,
    format_markdown,
    format_tokens_css,
    format_tokens_dtcg,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("query")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--domain", choices=sorted(CSV_CONFIG))
    mode.add_argument("--stack", choices=sorted(AVAILABLE_STACKS))
    mode.add_argument("--design-system", action="store_true")
    parser.add_argument("-n", "--max-results", type=int, choices=range(1, 21))
    parser.add_argument("--density", type=int, choices=range(1, 11))
    parser.add_argument("--tokens", choices=("css", "dtcg"))
    args = parser.parse_args()
    if not args.query.strip():
        parser.error("Provide a search query")
    if args.design_system and args.max_results:
        parser.error("--max-results applies only to domain or stack searches")
    if (args.tokens or args.density) and not args.design_system:
        parser.error("--tokens and --density require --design-system")

    try:
        if args.design_system:
            system = DesignSystemGenerator().generate(args.query, "Galpi", density=args.density)
            if not system["source_identities"]["product"] or system["reasoning_default"]:
                print("No matching product or rule. Using fallback guidance.", file=sys.stderr)
            if args.tokens:
                render = format_tokens_css if args.tokens == "css" else format_tokens_dtcg
                print(render(build_design_tokens(system)))
            else:
                print(format_markdown(system))
            return

        lookup = search_stack if args.stack else search
        result = lookup(args.query, args.stack or args.domain, args.max_results or 3)
        if result.get("error"):
            parser.error(result["error"])
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (DataFileError, OSError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
