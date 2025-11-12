#!/usr/bin/env python3
# scripts/rebuild_index.py
from pathlib import Path
import sys

# ensure repo root is on path when invoking from scripts dir
repo_root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(repo_root))

from main import build_vector_index

if __name__ == "__main__":
    print("Rebuilding vector index...")
    build_vector_index()
    print("Index build finished.")