"""Gera lib/integra-telas.json a partir do menu do index.html: cada tela com o caminho no menu e a permissão
(data-module) que libera. Usado pelo "Pergunte ao Integra" (api/_lib/pergunte.js) para responder só com as telas
que a pessoa acessa. Rodar de novo quando o menu mudar:  python3 ferramentas/scripts/gerar-telas-integra.py"""
import json, os, re
from html.parser import HTMLParser

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

class Menu(HTMLParser):
    def __init__(self):
        super().__init__()
        self.pilha = []      # li abertos: {"modulo", "tab", "rotulo"}
        self.dentro = False  # dentro de .nav-links
        self.nivel = 0
        self.texto = None
        self.telas = []
    def handle_starttag(self, tag, at):
        a = dict(at)
        if tag == "ul" and "nav-links" in (a.get("class") or ""):
            self.dentro, self.nivel = True, 0
        if not self.dentro:
            return
        if tag == "ul":
            self.nivel += 1
        elif tag == "li":
            self.pilha.append({"modulo": a.get("data-module") or "", "tab": a.get("data-tab") or "", "rotulo": a.get("title") or ""})
        elif tag == "a" and self.pilha:
            m = re.search(r"switchTab\('([^']+)',\s*'([^']+)'\)", a.get("onclick") or "")
            if m:
                self.pilha[-1]["tab"] = self.pilha[-1]["tab"] or m.group(1)
                self.pilha[-1]["titulo"] = m.group(2)
            if a.get("title") and not self.pilha[-1]["rotulo"]:
                self.pilha[-1]["rotulo"] = a.get("title")
            self.texto = ""
    def handle_data(self, d):
        if self.texto is not None:
            self.texto += d
    def handle_endtag(self, tag):
        if not self.dentro:
            return
        if tag == "a" and self.texto is not None and self.pilha:
            t = " ".join(self.texto.split())
            if t and not self.pilha[-1]["rotulo"]:
                self.pilha[-1]["rotulo"] = t
            self.texto = None
        elif tag == "li" and self.pilha:
            li = self.pilha.pop()
            if li["tab"]:
                caminho = [p["rotulo"] for p in self.pilha if p["rotulo"]]
                self.telas.append({"tab": li["tab"], "titulo": li.get("titulo") or li["rotulo"], "menu": " › ".join(caminho + [li["rotulo"]]),
                                   "permissao": li["modulo"], "grupos": [p["modulo"] for p in self.pilha if p["modulo"]]})
        elif tag == "ul":
            self.nivel -= 1
            if self.nivel < 0:
                self.dentro = False

p = Menu()
p.feed(open(os.path.join(RAIZ, "index.html"), encoding="utf-8").read())
vistos, telas = set(), []
for t in p.telas:
    if t["tab"] in vistos:
        continue
    vistos.add(t["tab"])
    telas.append(t)
open(os.path.join(RAIZ, "lib", "integra-telas.json"), "w", encoding="utf-8").write(json.dumps(telas, ensure_ascii=False, indent=0) + "\n")
print(len(telas), "telas")
