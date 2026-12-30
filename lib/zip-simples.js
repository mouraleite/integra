/* 30/12/2026: zip mínimo para o servidor (sem dependência nova).
   - lerArquivos(buf): lista os arquivos de um zip (sem compressão ou "deflate"), com o conteúdo.
   - montar([{ nome, dados }]): monta um zip sem compressão ("store"), com CRC32.
   Usado para tirar o PDF do laudo da WeSend e para juntar os carimbos do WhatsApp num só arquivo. */
const zlib = require("zlib");

let TABELA = null;
function crc32(buf) {
  if (!TABELA) {
    TABELA = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      TABELA[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABELA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function ehZip(buf) {
  return Buffer.isBuffer(buf) && buf.length > 22 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
}

function lerArquivos(buf) {
  if (!ehZip(buf)) return [];
  // Fim do diretório central: assinatura 0x06054b50, procurada de trás para frente (pode haver comentário).
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  }
  if (fim < 0) return [];
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const out = [];
  for (let n = 0; n < total && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const metodo = buf.readUInt16LE(p + 10);
    const tamComp = buf.readUInt32LE(p + 20);
    const lenNome = buf.readUInt16LE(p + 28), lenExtra = buf.readUInt16LE(p + 30), lenCom = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.slice(p + 46, p + 46 + lenNome).toString("utf8");
    p += 46 + lenNome + lenExtra + lenCom;
    if (/\/$/.test(nome) || buf.readUInt32LE(local) !== 0x04034b50) continue;
    const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const bruto = buf.slice(ini, ini + tamComp);
    let dados = null;
    try { dados = metodo === 0 ? Buffer.from(bruto) : (metodo === 8 ? zlib.inflateRawSync(bruto) : null); } catch (e) { dados = null; }
    if (dados) out.push({ nome, dados });
  }
  return out;
}

function montar(arquivos) {
  const partes = [], central = [];
  let offset = 0;
  for (const a of arquivos || []) {
    const nome = Buffer.from(String(a.nome || "arquivo"), "utf8");
    const dados = Buffer.isBuffer(a.dados) ? a.dados : Buffer.from(a.dados || "");
    const crc = crc32(dados);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(dados.length, 18); h.writeUInt32LE(dados.length, 22); h.writeUInt16LE(nome.length, 26); h.writeUInt16LE(0, 28);
    partes.push(h, nome, dados);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(dados.length, 20); c.writeUInt32LE(dados.length, 24);
    c.writeUInt16LE(nome.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nome);
    offset += 30 + nome.length + dados.length;
  }
  const tamCentral = central.reduce((t, b) => t + b.length, 0);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length / 2, 8); e.writeUInt16LE(central.length / 2, 10);
  e.writeUInt32LE(tamCentral, 12); e.writeUInt32LE(offset, 16);
  return Buffer.concat(partes.concat(central, [e]));
}

module.exports = { lerArquivos, montar, crc32, ehZip };
