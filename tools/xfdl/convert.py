# SPDX-License-Identifier: Apache-2.0
"""Convert one Desktop FDL 2.1 form to editable HTML. Python 3 standard library."""
import argparse
import hashlib
import html
import json
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as XML


def convert(source, destination, binding_path):
    with source.open("rb") as stream:
        raw = stream.read(1_048_577)
    if len(raw) > 1_048_576:
        raise ValueError("XFDL input exceeds 1 MiB")
    xml = raw.decode("utf-8-sig")
    if "<!DOCTYPE" in xml:
        raise ValueError("DTD declarations are unsupported")
    fdl = XML.fromstring(xml)
    forms = fdl.findall("Form")
    if fdl.tag != "FDL" or fdl.get("version") != "2.1" or len(forms) != 1:
        raise ValueError("Expected one Form in a Desktop FDL 2.1 document")
    form = forms[0]
    layouts = form.findall("./Layouts/Layout")
    if not layouts:
        raise ValueError("The form has no Layout")
    layout = layouts[0]
    manual = []
    controls = {}
    markup = []

    def note(path, item):
        manual.append({"path": path, "item": item})

    def attributes(node, path, accepted):
        for attribute in node.attrib:
            if attribute not in accepted:
                note(path, "@" + attribute)

    def children(node, path, accepted):
        for child in node:
            if child not in accepted:
                note(path, child.tag)

    q = html.escape
    attributes(fdl, "FDL", {"version"})
    children(fdl, "FDL", [form])
    attributes(form, "Form", {"id", "titletext"})
    layout_group = form.find("Layouts")
    children(form, "Form", [layout_group])
    attributes(layout_group, "Form/Layouts", set())
    children(layout_group, "Form/Layouts", [layout])
    attributes(layout, "Form/Layouts/Layout", set())
    for node in layout:
        key = node.get("id", "")
        path = "Layout/" + node.tag + ("#" + key if key else "")
        if node.tag not in {"Edit", "Static", "Button"}:
            note(path, "unsupported control")
            label = q(node.tag + (" " + node.get("id") if node.get("id") else ""))
            markup.append(f'<p role="note">수동 이전 필요 · {label}</p>')
            continue
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,63}", key) or key in controls:
            raise ValueError("Missing, duplicate or unsupported control id")
        controls[key] = node
        accepted = {"id"}
        if node.tag == "Edit":
            accepted.update({"accessibilitylabel", "maxlength", "value", "password"})
            maximum = node.get("maxlength")
            if maximum is not None and (not maximum.isascii() or not maximum.isdigit() or int(maximum) > 65535):
                raise ValueError("Unsupported Edit maxlength")
            limit = f' maxlength="{int(maximum)}"' if maximum is not None and int(maximum) > 0 else ""
            if maximum is not None and not limit:
                note(path, "@maxlength=0 requires review")
            label = node.get("accessibilitylabel") or key
            secret = node.get("password", "false").lower() == "true"
            if secret and node.get("value"):
                note(path, "@value omitted from password field")
            value = "" if secret else node.get("value", "")
            field_type = "password" if secret else "text"
            markup.append(f'<p><label for="{key}">{q(label)}</label> '
                          f'<input id="{key}" type="{field_type}" value="{q(value)}"{limit}></p>')
        elif node.tag == "Static":
            accepted.add("text")
            markup.append(f'<p id="{key}">{q(node.get("text", ""))}</p>')
        else:
            accepted.add("text")
            markup.append(f'<button id="{key}" type="button" disabled>{q(node.get("text", ""))}</button>')
        attributes(node, path, accepted)
        children(node, path, [])

    binding = None
    form_attrs = ""
    if binding_path:
        binding = json.loads(binding_path.read_text(encoding="utf-8-sig"))
        if not isinstance(binding, dict) or set(binding) != {"action", "boardId", "input", "button", "output", "handler"}:
            raise ValueError("Invalid public board action mapping")
        if not all(isinstance(value, str) for value in binding.values()) or binding["action"] != "public-board-count" or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", binding["boardId"]):
            raise ValueError("Unsupported public board action")
        for key, tag in (("input", "Edit"), ("button", "Button"), ("output", "Static")):
            if binding[key] not in controls or controls[binding[key]].tag != tag:
                raise ValueError(f"Unresolved {tag} in mapping")
        if not binding["handler"] or controls[binding["button"]].get("onclick") != binding["handler"]:
            raise ValueError("Button onclick does not match the reviewed action")
        if controls[binding["input"]].get("password", "false").lower() == "true":
            raise ValueError("A password field cannot be used for a public search")
        form_attrs = " ".join(f'data-{key}="{q(binding[key])}"' for key in ("action", "input", "button", "output"))
        form_attrs += f' data-board-id="{q(binding["boardId"])}"'
        button = binding["button"]
        output = binding["output"]
        markup = [item.replace(f'<button id="{button}" type="button" disabled>', f'<button id="{button}" type="submit">')
                      .replace(f'<p id="{output}">', f'<p id="{output}" role="status">') for item in markup]
    title = q(form.get("titletext") or form.get("id") or "Form")
    page = '\n'.join(['<!doctype html>', '<html lang="ko"><head><meta charset="utf-8">',
                     '<meta name="viewport" content="width=device-width, initial-scale=1">',
                     '<link rel="stylesheet" href="/preview/screen.css">',
                     f'<title>{title}</title><script type="module" src="/preview/screen.js"></script></head>',
                     f'<body><main><h1>{title}</h1><form {form_attrs}>', *markup, '</form></main></body></html>', ''])
    report = {"source": source.name, "sha256": hashlib.sha256(raw).hexdigest(), "controls": list(controls),
              "binding": binding, "manual": manual}
    destination.mkdir(parents=True, exist_ok=False)
    (destination / "screen.html").write_text(page, encoding="utf-8")
    (destination / "conversion.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path, help="new output directory")
    parser.add_argument("--binding", type=Path, help="reviewed public-board-count action mapping")
    args = parser.parse_args()
    try:
        convert(args.source, args.output, args.binding)
    except (OSError, ValueError, XML.ParseError) as error:
        sys.exit(str(error))
