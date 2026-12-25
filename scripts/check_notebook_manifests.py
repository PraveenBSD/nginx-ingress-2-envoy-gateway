"""Check that the runnable workshop and CLI teach the same configuration."""
from collections import Counter
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def documents(text):
    return [doc.strip() for doc in text.strip().split("\n---\n")]


def check(phase, files):
    path, = (ROOT / "notebooks").glob(f"0*-*/{phase}-*.ipynb")
    expected = Counter()
    for file in files:
        expected.update(documents(file.read_text()))
    actual = Counter()
    for cell in json.loads(path.read_text())["cells"]:
        source = "".join(cell["source"])
        if cell["cell_type"] == "code" and "<<'YAML'\n" in source:
            yaml = source.split("<<'YAML'\n", 1)[1].split("\nYAML", 1)[0]
            actual.update(documents(yaml))
    if actual != expected:
        for doc in (actual - expected) + (expected - actual):
            print("\n".join(doc.splitlines()[:5]))
        raise SystemExit(f"Check the inline manifests in {path.name}")
    print(f"{path.name} matches {sum(actual.values())} manifest documents")


if __name__ == "__main__":
    manifests = ROOT / "manifests"
    check("03", [manifests / f"{name}.yaml" for name in ("ingress", "gateway", "routes", "slashes")])
    check("07", (manifests / "annotations").glob("*.yaml"))
    check("07a", (manifests / "canary").glob("*.yaml"))
    check("08", (manifests / "solutions").glob("*.yaml"))
