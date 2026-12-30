const test = require("node:test");
const assert = require("node:assert");
const zlib = require("zlib");
const zip = require("../../lib/zip-simples");
const S = require("../../api/_lib/selos-sienge");

const AGORA = new Date("2026-12-30T18:00:00Z");

test("zip: monta e lê de volta, inclusive deflate", () => {
  const z = zip.montar([{ nome: "a.zip", dados: Buffer.from("um") }, { nome: "b.pdf", dados: Buffer.from("%PDF-dois") }]);
  const lidos = zip.lerArquivos(z);
  assert.deepStrictEqual(lidos.map((f) => [f.nome, f.dados.toString()]), [["a.zip", "um"], ["b.pdf", "%PDF-dois"]]);
  // um zip com deflate montado à mão: troca o método e o conteúdo do primeiro arquivo
  const cru = Buffer.from("%PDF laudo laudo laudo laudo");
  const comp = zlib.deflateRawSync(cru);
  const nome = Buffer.from("laudo.pdf");
  const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(zip.crc32(cru), 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(cru.length, 22); h.writeUInt16LE(nome.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(cru.length, 24); c.writeUInt16LE(nome.length, 28); c.writeUInt32LE(0, 42);
  const off = 30 + nome.length + comp.length;
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + nome.length, 12); e.writeUInt32LE(off, 16);
  const lido = zip.lerArquivos(Buffer.concat([h, nome, comp, c, nome, e]));
  assert.strictEqual(lido[0].dados.toString(), cru.toString());
});

test("seleção: e-mail entregue de suspensão sem selo no Sienge; NEX só pelo WhatsApp", () => {
  const base = { evento: "suspensao", canal: "wesend", wesendEmailId: "w1", titulo: "1001", entregaEm: "2026-12-30T12:00:00Z", primeiraAbertura: "2026-12-30T13:00:00Z" };
  assert.strictEqual(S.precisaEmail(base, AGORA.getTime()), true);
  // entregue e não lido: só depois de 3 dias úteis (30/12 → 05/01, com o feriado de 01/01)
  const so = Object.assign({}, base, { primeiraAbertura: undefined });
  assert.strictEqual(S.precisaEmail(so, AGORA.getTime()), false);
  assert.strictEqual(S.precisaEmail(so, new Date("2027-01-04T15:00:00Z").getTime()), false);
  assert.strictEqual(S.precisaEmail(so, new Date("2027-01-05T15:00:00Z").getTime()), true);
  assert.strictEqual(S.precisaEmail(Object.assign({}, base, { laudoSiengeEm: "x" })), false);
  assert.strictEqual(S.precisaEmail(Object.assign({}, base, { evento: undefined, nex: true })), false);
  const w = { canal: "wesend", nex: true, titulo: "1002", whats: { selos: 2, lidoEm: "2026-12-30T10:00:00Z" } };
  assert.strictEqual(S.precisaWhats(w, AGORA.getTime()), true);
  assert.strictEqual(S.precisaWhats(Object.assign({}, w, { whats: { selos: 2, entregueEm: "2026-12-30T10:00:00Z" } }), AGORA.getTime()), false);
  assert.strictEqual(S.precisaWhats(Object.assign({}, w, { whats: { selos: 0, lidoEm: "x" } }), AGORA.getTime()), false);
});

test("trava: espera 2 h entre tentativas e para em 5 falhas", () => {
  const t = AGORA.getTime();
  assert.strictEqual(S.podeTentar({}, "email", t), true);
  assert.strictEqual(S.podeTentar({ selosSienge: { email: { em: "2026-12-30T17:00:00Z" } } }, "email", t), false);
  assert.strictEqual(S.podeTentar({ selosSienge: { email: { em: "2026-12-30T15:00:00Z", falhas: 4 } } }, "email", t), true);
  assert.strictEqual(S.podeTentar({ selosSienge: { email: { em: "2026-12-30T10:00:00Z", falhas: 5 } } }, "email", t), false);
});

test("nomes no padrão da unidade", () => {
  const n = S.nomes("1001", "D-29", "SELO E-MAIL WESEND CEC-SUSPENSAO", "pdf", AGORA);
  assert.strictEqual(n.arquivo, "1001 D 29 - SELO E-MAIL WESEND CEC-SUSPENSAO 30.12.2026.pdf");
  assert.strictEqual(n.descricao, "2026.12.30 - SELO E-MAIL WESEND CEC-SUSPENSAO");
});

test("rodada: sobe e-mail e WhatsApp, grava os campos e registra falha", async () => {
  const linhas = [
    { id: "env1", titulo: "1001", customer_id: "9", extra: { evento: "suspensao", canal: "wesend", wesendEmailId: "w1", entregaEm: "2026-12-30T12:00:00Z", primeiraAbertura: "2026-12-30T12:10:00Z", whats: { selos: 2, lidoEm: "2026-12-30T12:05:00Z" } } },
    { id: "env2", titulo: "1002", customer_id: "8", extra: { evento: "cec", canal: "wesend", wesendEmailId: "w2", entregaEm: "2026-12-30T12:00:00Z", primeiraAbertura: "2026-12-30T12:10:00Z" } }
  ];
  const gravados = {}, posts = [];
  const sb = {
    from: (t) => ({ select: () => ({ gte: () => ({ limit: async () => ({ data: linhas }) }), eq: () => ({ limit: async () => ({ data: [] }) }) }) }),
    storage: { from: () => ({
      list: async () => ({ data: [{ name: "c1-enviado.zip" }, { name: "c2-lido.zip" }] }),
      download: async (p) => ({ data: { arrayBuffer: async () => Buffer.from("zip " + p) } })
    }) }
  };
  const laudoZip = zip.montar([{ nome: "x.txt", dados: Buffer.from("x") }, { nome: "Laudo.pdf", dados: Buffer.from("%PDF laudo") }]);
  const deps = {
    sb, agora: AGORA, avisar: async () => {},
    lerEnvio: async (id) => Object.assign({}, linhas.find((l) => l.id === id).extra, gravados[id] || {}),
    gravarCampos: async (id, obj) => { gravados[id] = Object.assign(gravados[id] || {}, obj); return true; },
    rotuloUnidade: async (t) => (t === "1001" ? "1001 - D-29" : "1002 - C-31"),
    wesendLaudo: async (id) => { if (id === "w2") throw new Error("WeSend fora"); return { buffer: laudoZip }; },
    acharUnidade: async () => 555,
    sienge: async (caminho, o) => { const f = o.body.get("file"); posts.push({ caminho, nome: f.name, tam: f.size }); return {}; }
  };
  const r = await S.rodar({ deps, prazoMs: 10000 });
  assert.strictEqual(r.candidatos, 3);
  assert.strictEqual(r.enviados.length, 2);
  assert.strictEqual(r.erros.length, 1);
  assert.ok(gravados.env1.laudoSiengeEm && gravados.env1.whatsSiengeEm);
  assert.match(gravados.env1.laudoSiengeArquivo, /SELO E-MAIL WESEND CEC-SUSPENSAO 30\.12\.2026\.zip$/);
  assert.match(gravados.env1.whatsSiengeArquivo, /SELO WHATSAPP WESEND CEC-SUSPENSAO 30\.12\.2026\.zip$/);
  assert.strictEqual(gravados.env2.selosSienge.email.falhas, 1);
  assert.ok(posts.every((p) => /^\/units\/555\/attachments\?description=2026\.12\.30/.test(p.caminho)));
});

test("sem recebimento: nada entregue em nenhum canal depois de 3 dias úteis", () => {
  const e = { evento: "cec", canal: "wesend", titulo: "1003", enviadoEm: "2026-12-30T12:00:00Z", whats: { enviadoEm: "2026-12-30T12:01:00Z" } };
  assert.strictEqual(S.semRecebimento(e, new Date("2027-01-04T15:00:00Z").getTime()), false);
  assert.strictEqual(S.semRecebimento(e, new Date("2027-01-05T15:00:00Z").getTime()), true);
  assert.strictEqual(S.semRecebimento(Object.assign({}, e, { whats: { entregueEm: "x" } }), new Date("2027-01-05T15:00:00Z").getTime()), false);
  assert.strictEqual(S.semRecebimento(Object.assign({}, e, { entregaEm: "x" }), new Date("2027-01-05T15:00:00Z").getTime()), false);
  assert.strictEqual(S.semRecebimento(Object.assign({}, e, { teste: true }), new Date("2027-01-05T15:00:00Z").getTime()), false);
  assert.strictEqual(S.semRecebimento(Object.assign({}, e, { alertaSemRecebimentoEm: "x" }), new Date("2027-01-05T15:00:00Z").getTime()), false);
});
