/* ZIP simples no servidor (sem biblioteca): junta arquivos (nome + Buffer) num .zip comprimido (deflate).
   Usado no lembrete semanal do cartão para mandar os DANFEs numa pasta zipada (Dani, 16/12/2026). */
const zlib = require("zlib");

const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = TABELA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Data/hora no formato do ZIP (MS-DOS). */
function dataDos(d) {
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const dia = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { hora, dia };
}

/** arquivos: [{ nome, dados: Buffer }]. Nomes repetidos ganham " (2)", " (3)"... */
function zipar(arquivos) {
  const locais = [];
  const centrais = [];
  let pos = 0;
  const { hora, dia } = dataDos(new Date());
  const usados = new Map();
  arquivos.forEach((a) => {
    let nome = String(a.nome || "arquivo");
    const q = usados.get(nome) || 0;
    usados.set(nome, q + 1);
    if (q) nome = nome.replace(/(\.[^.]*)?$/, (ext) => " (" + (q + 1) + ")" + (ext || ""));
    const nomeBuf = Buffer.from(nome, "utf8");
    const dados = Buffer.isBuffer(a.dados) ? a.dados : Buffer.from(a.dados || "");
    const comp = zlib.deflateRawSync(dados);
    const crc = crc32(dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nome em UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(dia, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(hora, 12);
    central.writeUInt16LE(dia, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBuf.length, 28);
    central.writeUInt32LE(pos, 42);
    locais.push(local, nomeBuf, comp);
    centrais.push(central, nomeBuf);
    pos += local.length + nomeBuf.length + comp.length;
  });
  const dirCentral = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(arquivos.length, 8);
  fim.writeUInt16LE(arquivos.length, 10);
  fim.writeUInt32LE(dirCentral.length, 12);
  fim.writeUInt32LE(pos, 16);
  return Buffer.concat(locais.concat([dirCentral, fim]));
}

module.exports = { zipar, crc32 };
