from pathlib import Path
import yaml

DATA = Path(__file__).resolve().parent.parent / "data"

def load_catalog():
    return yaml.safe_load((DATA / "sensors.yaml").read_text())["satellites"]

def load_rules():
    return yaml.safe_load((DATA / "rules.yaml").read_text())
