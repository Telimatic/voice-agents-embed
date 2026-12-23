#!/usr/bin/env python3
"""Check an app's Dockerfile, .nvmrc and public values before anything is built.

The rules, and the fault that each one stops:

  base-image     every FROM is ${NODE_IMAGE}, an earlier stage or scratch, and every from= of a
                 COPY, ADD or RUN --mount is an earlier stage. ARG NODE_IMAGE has no default. So the
                 image runs the Node version that this part names, and no other image gets in.
  no-syntax-line no "# syntax=" line: it would download a build frontend that nobody pinned. BuildKit
                 also reads "// syntax=": each first word that is no instruction is refused.
  nvmrc          the major version in .nvmrc (for laptops) is the one of the base image.
  public-values  each line of the public values file is NEXT_PUBLIC_NAME=value. These values are in
                 every browser. Any other name could be a secret, and a build argument is readable
                 in the image, so it is refused.

Writes <out>/build-args (one NAME=value per line) and <out>/public-values.json (the label that
records what the build compiled in).

Usage: prepare.py --context DIR --dockerfile FILE --node-image REF [--public-values FILE] --out DIR
Exit 0: all good. 1: a rule is broken, one ::error line for each. 2: a usage error.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys

NODE_REFS = {"${NODE_IMAGE}", "$NODE_IMAGE"}
WORDS = {"ADD", "ARG", "CMD", "COPY", "ENTRYPOINT", "ENV", "EXPOSE", "FROM", "HEALTHCHECK", "LABEL", "MAINTAINER", "ONBUILD",
         "RUN", "SHELL", "STOPSIGNAL", "USER", "VOLUME", "WORKDIR"}


def instructions(text: str) -> list[str]:
    """The Dockerfile as one string per instruction: comments out, continued lines joined."""
    joined, held = [], ""
    for line in text.splitlines():
        if line.lstrip().startswith("#") or (held and not line.strip()):
            continue
        if line.rstrip().endswith("\\"):
            held += line.rstrip()[:-1] + " "
            continue
        if (held + line).strip():
            joined.append((held + line).strip())
        held = ""
    return joined + ([held.strip()] if held.strip() else [])


def dockerfile_problems(text: str) -> list[str]:
    problems, stages, count, uses_node, declares = [], set(), 0, False, False
    # A parser directive counts only above the first instruction; refusing it anywhere is simpler.
    if re.search(r"^\s*#\s*(syntax|escape)\s*=", text, re.M | re.I):
        problems.append("no-syntax-line: remove the '# syntax=' or '# escape=' line")
    if "<<" in text:
        problems.append("base-image: a heredoc (<<) is not read by this check; use a script file")
    for line in instructions(text):
        # BuildKit splits at any white space, so a tab counts as a space does.
        word, rest = (line.split(None, 1) + [""])[:2]
        word = word.upper()
        if word not in WORDS:
            problems.append(f"base-image: a line starts with {word}, which this check does not read")
        elif word == "ARG":
            for name in rest.split():
                if name == "NODE_IMAGE":
                    declares = True
                elif name.startswith("NODE_IMAGE="):
                    problems.append("base-image: ARG NODE_IMAGE has a default; write ARG NODE_IMAGE alone")
        elif word == "FROM":
            parts = [p for p in rest.split() if not p.startswith("--")]
            ref = parts[0] if parts else ""
            if ref in NODE_REFS:
                uses_node = True
            elif ref.lower() not in stages and ref != "scratch":
                problems.append(f"base-image: FROM {ref} names its own image; use FROM ${{NODE_IMAGE}}")
            stages.add(str(count))
            count += 1
            if len(parts) >= 3 and parts[1].upper() == "AS":
                stages.add(parts[2].lower())
        else:
            for ref in re.findall(r"(?:--|[,=])from=([^,\s]+)", rest, re.I):
                if ref.strip("\"'").lower() not in stages:
                    problems.append(f"base-image: {word} from={ref} is not an earlier stage")
    if not (declares and uses_node):
        problems.append("base-image: the Dockerfile needs ARG NODE_IMAGE and FROM ${NODE_IMAGE}")
    return problems


def node_major(node_image: str) -> str:
    match = re.search(r"/node:(\d+)\.", node_image)
    if not match or not re.search(r"@sha256:[0-9a-f]{64}$", node_image):
        sys.exit(f"prepare: the base image {node_image!r} needs a Node version and a sha256 digest")
    return match.group(1)


def nvmrc_problems(text: str, major: str) -> list[str]:
    match = re.fullmatch(r"v?(\d+)(\.\d+)*", text.strip())
    if match and match.group(1) == major:
        return []
    return [f"nvmrc: .nvmrc says {text.strip()!r} and the image has Node {major}"]


def public_values(text: str) -> tuple[dict[str, str], list[str]]:
    values, problems = {}, []
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        name, equals, value = line.partition("=")
        # The value is never printed: a line that is refused may hold a secret.
        if not equals or not re.fullmatch(r"NEXT_PUBLIC_[A-Z0-9_]+", name):
            problems.append(f"public-values: line {number} is not NEXT_PUBLIC_NAME=value")
        elif name in values:
            problems.append(f"public-values: line {number} names {name} again")
        elif value != value.strip() or value[:1] in ("'", '"'):
            problems.append(f"public-values: line {number} ({name}) has quotes or outer spaces; write the bare value")
        else:
            values[name] = value
    return values, problems


def read(path: str) -> str:
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--context", required=True)
    parser.add_argument("--dockerfile", required=True)
    parser.add_argument("--node-image", required=True)
    parser.add_argument("--public-values", default="")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)

    major = node_major(args.node_image)
    values: dict[str, str] = {}
    try:
        problems = dockerfile_problems(read(args.dockerfile))
        nvmrc = os.path.join(args.context, ".nvmrc")
        problems += nvmrc_problems(read(nvmrc), major) if os.path.exists(nvmrc) else ["nvmrc: .nvmrc is missing"]
        if args.public_values:
            values, more = public_values(read(args.public_values))
            problems += more
    except OSError as error:
        problems = [f"a file cannot be read: {error}"]
    if problems:
        for problem in problems:
            print(f"::error title=app-image::{problem}")
        return 1
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, "build-args"), "w", encoding="utf-8") as handle:
        handle.writelines(f"{name}={value}\n" for name, value in sorted(values.items()))
    with open(os.path.join(args.out, "public-values.json"), "w", encoding="utf-8") as handle:
        handle.write(json.dumps(values, sort_keys=True, separators=(",", ":")))
    print(f"app-image: the Dockerfile uses only the shared base image; {len(values)} public values")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
