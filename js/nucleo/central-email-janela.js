/* Central de e-mail: janela de envio das réguas (dia útil e horário, no fuso de São Paulo).
   Usado no navegador (envio automático e Fila do dia) e no servidor (central-email-enviar confere de novo).
   - Dia útil: sem sábado, domingo e feriado nacional (fixos + Carnaval, Sexta-feira Santa e Corpus Christi),
     a mesma lista de lib/br-calendar.js.
   - Prazo que cai em dia não útil vai no próximo dia útil: no dia útil, a régua de N dias pega quem está com
     N até N + (dias não úteis seguidos logo antes de hoje). */
(function (raiz) {
  const PADRAO = { ativa: true, de: "08:00", ate: "18:00" };

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function ymd(y, m, d) {
    return y + "-" + pad(m) + "-" + pad(d);
  }

  function pascoa(ano) {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(ano, mes - 1, dia);
  }

  const cache = {};
  function feriados(ano) {
    if (cache[ano]) return cache[ano];
    const s = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((x) => ano + "-" + x));
    const p = pascoa(ano);
    [-48, -47, -2, 60].forEach((n) => s.add(new Date(p + n * 86400000).toISOString().slice(0, 10)));
    cache[ano] = s;
    return s;
  }

  // "AAAA-MM-DD" é dia útil?
  function diaUtil(iso) {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z");
    if (isNaN(d)) return false;
    const sem = d.getUTCDay();
    if (sem === 0 || sem === 6) return false;
    return !feriados(d.getUTCFullYear()).has(String(iso).slice(0, 10));
  }

  function somarDias(iso, n) {
    const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  // Quantos dias não úteis seguidos vêm logo antes de iso (segunda depois do fim de semana = 2).
  function naoUteisAntes(iso) {
    let n = 0;
    while (n < 15 && !diaUtil(somarDias(iso, -(n + 1)))) n++;
    return n;
  }

  // Agora em São Paulo: { dia: "AAAA-MM-DD", minutos: minutos desde 0h }.
  function agoraSP(agora) {
    const p = {};
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(agora || new Date()).forEach((x) => { p[x.type] = x.value; });
    return { dia: p.year + "-" + p.month + "-" + p.day, minutos: (Number(p.hour) % 24) * 60 + Number(p.minute) };
  }

  function minutosDe(hhmm, padrao) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
    if (!m) return padrao;
    return Math.min(24 * 60, Number(m[1]) * 60 + Number(m[2]));
  }

  // Janela do template (sem campo = padrão: dias úteis, 8h às 18h).
  function janelaDe(t) {
    const j = (t && t.janela) || {};
    return {
      ativa: j.ativa !== false,
      de: /^\d{2}:\d{2}$/.test(j.de || "") ? j.de : PADRAO.de,
      ate: /^\d{2}:\d{2}$/.test(j.ate || "") ? j.ate : PADRAO.ate
    };
  }

  // O template pode disparar agora? { ok, motivo }.
  function podeEnviar(t, agora) {
    const j = janelaDe(t);
    if (!j.ativa) return { ok: true, motivo: "" };
    const a = agoraSP(agora);
    if (!diaUtil(a.dia)) return { ok: false, motivo: "Hoje não é dia útil: o envio fica para o próximo dia útil." };
    if (a.minutos < minutosDe(j.de, 480) || a.minutos >= minutosDe(j.ate, 1080)) {
      return { ok: false, motivo: "Fora do horário de envio (" + j.de + " às " + j.ate + ")." };
    }
    return { ok: true, motivo: "" };
  }

  // Quantos dias a mais a régua aceita hoje (prazos que caíram em dia não útil). Janela desligada = 0.
  function folgaHoje(t, agora) {
    if (!janelaDe(t).ativa) return 0;
    const dia = agoraSP(agora).dia;
    return diaUtil(dia) ? naoUteisAntes(dia) : 0;
  }

  function texto(t) {
    const j = janelaDe(t);
    return j.ativa ? "seg a sex (dias úteis), " + j.de + " às " + j.ate : "todos os dias, a qualquer hora";
  }

  const api = { PADRAO, diaUtil, naoUteisAntes, agoraSP, janelaDe, podeEnviar, folgaHoje, texto, somarDias };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz) raiz.CentralEmailJanela = api;
})(typeof window !== "undefined" ? window : null);
