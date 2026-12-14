"""Stand-in without WinDivert: local capture mode is not included."""
from pathlib import Path


def executable_path() -> Path:
    raise RuntimeError("Local capture mode is not included in this engine.")
