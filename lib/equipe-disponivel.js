/**
 * 15/12/2026: disponibilidade do time humano (central de relacionamento) para o assistente do cliente.
 * Fora do horário: fim de semana, feriados nacionais (inclui Carnaval segunda e terça, Sexta-feira Santa e
 * Corpus Christi, como em js/nucleo/br-calendar.js), feriados extras (padrão: 09/07 SP e 14/04 Botucatu),
 * horário por dia da semana e ausências avulsas (ex.: confraternização). Horário de Brasília.
 * disponibilidade(agora, cal) -> { disponivel, motivo, voltaEm (AAAA-MM-DDTHH:MM), voltaTxt }
 */
const PADRAO = {
  horario: { 1: ["08:00", "18:00"], 2: ["08:00", "18:00"], 3: ["08:00", "18:00"], 4: ["08:00", "18:00"], 5: ["08:00", "18:00"], 6: null, 0: null },
  feriados: ["07-09|Revolução Constitucionalista (SP)", "04-14|Aniversário de Botucatu"],
  ausencias: []
};
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const pad = (n) => String(n).padStart(2, "0");

function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}
function feriados(ano, extras) {
  const m = {
    [ano + "-01-01"]: "Confraternização Universal", [ano + "-04-21"]: "Tiradentes", [ano + "-05-01"]: "Dia do Trabalho", [ano + "-09-07"]: "Independência",
    [ano + "-10-12"]: "Nossa Senhora Aparecida", [ano + "-11-02"]: "Finados", [ano + "-11-15"]: "Proclamação da República",
    [ano + "-11-20"]: "Consciência Negra", [ano + "-12-25"]: "Natal"
  };
  const p = pascoa(ano);
  const rel = (d, nome) => { const x = new Date(p); x.setUTCDate(x.getUTCDate() + d); m[x.toISOString().slice(0, 10)] = nome; };
  rel(-48, "Carnaval"); rel(-47, "Carnaval"); rel(-2, "Sexta-feira Santa"); rel(60, "Corpus Christi");
  (extras || []).forEach((s) => { const [md, nome] = String(s).split("|"); if (/^\d{2}-\d{2}$/.test(md)) m[ano + "-" + md] = nome || "Feriado"; else if (/^\d{4}-\d{2}-\d{2}$/.test(md)) m[md] = nome || "Feriado"; });
  return m;
}
/** Data e hora de Brasília: { iso: AAAA-MM-DD, hm: HH:MM, dow } */
function partesSP(d) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const g = (t) => (f.find((x) => x.type === t) || {}).value;
  const iso = `${g("year")}-${g("month")}-${g("day")}`;
  const h = g("hour") === "24" ? "00" : g("hour");
  return { iso, hm: `${h}:${g("minute")}`, dow: new Date(iso + "T12:00:00Z").getUTCDay() };
}
function normalizar(cal) {
  const c = cal && typeof cal === "object" ? cal : {};
  const horario = {};
  for (let d = 0; d <= 6; d++) {
    const v = c.horario && Object.prototype.hasOwnProperty.call(c.horario, d) ? c.horario[d] : PADRAO.horario[d];
    horario[d] = Array.isArray(v) && /^\d{2}:\d{2}$/.test(v[0]) && /^\d{2}:\d{2}$/.test(v[1]) && v[0] < v[1] ? [v[0], v[1]] : null;
  }
  const feriadosExtras = (Array.isArray(c.feriados) ? c.feriados : PADRAO.feriados).map((s) => String(s).slice(0, 80)).filter((s) => /^(\d{4}-)?\d{2}-\d{2}(\|.*)?$/.test(s)).slice(0, 40);
  const agoraSP = (() => { const q = partesSP(new Date()); return q.iso + "T" + q.hm; })();
  const ausencias = (Array.isArray(c.ausencias) ? c.ausencias : []).filter((a) => a && String(a.fim) > agoraSP && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(a.ini) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(a.fim) && a.ini < a.fim)
    .map((a) => ({ ini: a.ini, fim: a.fim, motivo: String(a.motivo || "Ausência do time").slice(0, 80) })).slice(0, 50);
  return { horario, feriados: feriadosExtras, ausencias };
}
const somaDia = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const txt = (iso, hm) => `${DIAS[new Date(iso + "T12:00:00Z").getUTCDay()]} ${iso.slice(8, 10)}/${iso.slice(5, 7)} às ${hm.replace(":00", "h").replace(":", "h")}`;

/** Fechado neste instante? Devolve o motivo ou "". */
function motivoFechado(iso, hm, c) {
  const aus = c.ausencias.find((a) => `${iso}T${hm}` >= a.ini && `${iso}T${hm}` < a.fim);
  if (aus) return { motivo: aus.motivo, ausencia: aus };
  const fer = feriados(Number(iso.slice(0, 4)), c.feriados)[iso];
  if (fer) return { motivo: "feriado: " + fer };
  const dow = new Date(iso + "T12:00:00Z").getUTCDay();
  const h = c.horario[dow];
  if (!h) return { motivo: dow === 0 || dow === 6 ? "fim de semana" : "dia sem atendimento" };
  if (hm < h[0] || hm >= h[1]) return { motivo: "fora do horário de atendimento (" + h[0].replace(":00", "h") + " às " + h[1].replace(":00", "h") + ")" };
  return null;
}

function disponibilidade(agora, cal) {
  const c = normalizar(cal);
  const p = partesSP(agora instanceof Date ? agora : new Date(agora || Date.now()));
  const f = motivoFechado(p.iso, p.hm, c);
  if (!f) return { disponivel: true, motivo: "", voltaEm: "", voltaTxt: "" };
  // próximo instante de abertura: procura dia a dia (até 60 dias) o 1º horário de abertura livre de ausência
  let iso = p.iso, hm = p.hm;
  for (let i = 0; i < 60 * 3; i++) {
    const dow = new Date(iso + "T12:00:00Z").getUTCDay();
    const h = c.horario[dow];
    const fer = feriados(Number(iso.slice(0, 4)), c.feriados)[iso];
    if (h && !fer) {
      let cand = hm < h[0] ? h[0] : hm;
      if (cand < h[1]) {
        const aus = c.ausencias.find((a) => `${iso}T${cand}` >= a.ini && `${iso}T${cand}` < a.fim);
        if (!aus) return { disponivel: false, motivo: f.motivo, voltaEm: `${iso}T${cand}`, voltaTxt: txt(iso, cand) };
        if (aus.fim.slice(0, 10) === iso) { hm = aus.fim.slice(11); continue; }
        iso = aus.fim.slice(0, 10); hm = aus.fim.slice(11); continue;
      }
    }
    iso = somaDia(iso, 1); hm = "00:00";
  }
  return { disponivel: false, motivo: f.motivo, voltaEm: "", voltaTxt: "" };
}

module.exports = { disponibilidade, normalizar, feriados, PADRAO };
