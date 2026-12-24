const { tabela } = require('../../lib/dados-servidor');

// Configuração Sienge
const SIENGE_DOMAIN = "mouraleite";
// Usuário e senha da API do Sienge ficam nas variáveis da Vercel, nunca no código.
const SIENGE_USER = process.env.SIENGE_API_USER || "";
const SIENGE_PASS = process.env.SIENGE_API_PASSWORD || "";
const SIENGE_AUTH = "Basic " + Buffer.from(`${SIENGE_USER}:${SIENGE_PASS}`).toString('base64');
const SIENGE_API_BASE = `https://api.sienge.com.br/${SIENGE_DOMAIN}/public/api/v1`;

// Banco: tabela sienge_customers no Supabase (service role), com o mesmo mapa das telas.
const clientes = () => tabela('sienge_customers');

// Helper para formatar data (YYYY-MM-DD)
function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function shiftDate(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return formatDate(date);
}

/* Cadastros novos: 60 dias. O buraco de 09/10 a 25/10 (códigos 15977 a 15990,
   inclusive a cliente 15990) ficou de fora porque a janela era só o dia anterior
   e não era refeita. */
function janelaCadastros() {
    return { startDate: shiftDate(-60), endDate: shiftDate(1) };
}

/* Alterações de cadastro já existente: janela curta, para o job caber no tempo. */
function janelaAlteracoes() {
    const today = new Date();
    const endDate = shiftDate(1);
    const startDateObj = new Date(today);
    const dayOfWeek = startDateObj.getDay();
    if (dayOfWeek === 1) startDateObj.setDate(startDateObj.getDate() - 2);
    else if (dayOfWeek === 3) startDateObj.setDate(startDateObj.getDate() - 4);
    else startDateObj.setDate(startDateObj.getDate() - 1);
    return { startDate: formatDate(startDateObj), endDate };
}

async function fetchFromSienge(endpoint) {
    const url = `${SIENGE_API_BASE}${endpoint}`;
    const response = await fetch(url, {
        headers: {
            'Authorization': SIENGE_AUTH
        }
    });
    if (!response.ok) {
        throw new Error(`Erro na API do Sienge (${response.status}): ${await response.text()}`);
    }
    return response.json();
}

async function buscarTodos(filtro) {
    const todos = [];
    const limit = 200;
    let offset = 0;
    for (let page = 0; page < 30; page++) {
        const data = await fetchFromSienge(`${filtro}&limit=${limit}&offset=${offset}`);
        const results = data.results || [];
        todos.push.apply(todos, results);
        offset += limit;
        const total = data.resultSetMetadata && Number(data.resultSetMetadata.count);
        if (!results.length || results.length < limit || (Number.isFinite(total) && offset >= total)) break;
    }
    return todos;
}

async function gravarClientes(customers, ate) {
    let gravados = 0;
    for (let i = 0; i < customers.length; i++) {
        if (ate && Date.now() > ate) break; // 24/12/2026: prazo da função (a Vercel corta em 60 s)
        const customer = customers[i];
        if (!customer || customer.id == null || customer.id === "") continue;
        try {
            await clientes().gravar(String(customer.id), customer, { merge: true });
            gravados++;
        } catch (e) {
            console.warn("[SYNC] cliente " + customer.id + " não gravou:", e.message);
        }
    }
    return gravados;
}

/* Varredura em partes (30/11/2026): as janelas acima só pegam cadastros dos últimos 60 dias e alterações dos
   últimos dias. Quem ficou de fora antes (a base tinha 15.315 clientes com códigos até 16.226; a cliente
   HEVELLYN DA SILVA OLIVEIRA não aparecia na busca) nunca entrava. A cada chamada, percorre um trecho da lista
   inteira do Sienge (até ~30 s), grava só quem falta e guarda onde parou em configuracoes
   "sync/sienge_customers_varredura"; ao chegar ao fim, recomeça do início. */
async function varrerFaltantes(prazoMs) {
    const { supabaseAdmin } = require('../../lib/supabase-admin');
    const sb = supabaseAdmin();
    const CHAVE = 'sync/sienge_customers_varredura';
    const limit = 200;
    let offset = 0;
    try {
        const r = await sb.from('configuracoes').select('valor').eq('chave', CHAVE).maybeSingle();
        offset = Math.max(0, Number(r.data && r.data.valor && r.data.valor.offset) || 0);
    } catch (e) { offset = 0; }
    const inicio = offset;
    let lidos = 0;
    let gravados = 0;
    let voltas = 0;
    const limite = Date.now() + prazoMs;
    while (Date.now() < limite) {
        const data = await fetchFromSienge(`/customers?limit=${limit}&offset=${offset}`);
        const results = data.results || [];
        lidos += results.length;
        const ids = results.map((c) => c && c.id).filter((id) => id != null && id !== '').map(String);
        if (ids.length) {
            const ja = await sb.from('sienge_customers').select('id').in('id', ids);
            const existe = new Set(((ja && ja.data) || []).map((x) => String(x.id)));
            const faltam = results.filter((c) => c && c.id != null && !existe.has(String(c.id)));
            gravados += await gravarClientes(faltam);
        }
        offset += limit;
        const total = data.resultSetMetadata && Number(data.resultSetMetadata.count);
        if (!results.length || results.length < limit || (Number.isFinite(total) && offset >= total)) {
            offset = 0;
            voltas += 1;
            break;
        }
    }
    try {
        await sb.from('configuracoes').upsert({ chave: CHAVE, valor: { offset, em: new Date().toISOString() } }, { onConflict: 'chave' });
    } catch (e) {
        console.warn('[SYNC] não gravou o ponto da varredura:', e.message);
    }
    return { de: inicio, ate: offset, lidos, gravados, completouVolta: voltas > 0 };
}

/* 24/12/2026: só grava os cadastros dos últimos 60 dias que ainda não estão na base (antes regravava todos, um a um,
   todo dia, e a função passava de 60 s sem chegar às alterações). Mudanças em cadastros já gravados vêm pela janela
   de alterações logo abaixo. */
async function soFaltantes(lista) {
    const { supabaseAdmin } = require('../../lib/supabase-admin');
    const sb = supabaseAdmin();
    const ids = lista.map((c) => c && c.id).filter((id) => id != null && id !== '').map(String);
    const existe = new Set();
    for (let i = 0; i < ids.length; i += 500) {
        const r = await sb.from('sienge_customers').select('id').in('id', ids.slice(i, i + 500));
        if (r.error) throw new Error(r.error.message);
        (r.data || []).forEach((x) => existe.add(String(x.id)));
    }
    return lista.filter((c) => c && c.id != null && !existe.has(String(c.id)));
}

module.exports = async function handler(req, res) {
    const ate = Date.now() + 50000;
    try {
        const cadastros = janelaCadastros();
        const alteracoes = janelaAlteracoes();

        console.log(`[SYNC] Cadastros de ${cadastros.startDate} a ${cadastros.endDate}.`);
        const novos = await buscarTodos(`/customers?createdAfter=${cadastros.startDate}&createdBefore=${cadastros.endDate}`);
        let paraGravar = novos;
        try { paraGravar = await soFaltantes(novos); } catch (e) { console.warn('[SYNC] não conferi quem já existe; grava todos:', e.message); }
        const clientesNovos = await gravarClientes(paraGravar, ate);

        console.log(`[SYNC] Alterações de ${alteracoes.startDate} a ${alteracoes.endDate}.`);
        const mudancas = await buscarTodos(`/customers?modifiedAfter=${alteracoes.startDate}&modifiedBefore=${alteracoes.endDate}`);
        const clientesAtualizados = await gravarClientes(mudancas, ate);

        let varredura = null;
        try {
            const sobra = Math.min(25000, ate - Date.now() - 5000);
            if (sobra > 3000) varredura = await varrerFaltantes(sobra);
        } catch (e) {
            console.warn('[SYNC] varredura de faltantes falhou:', e.message);
        }

        const msg = `Sincronização concluída. Cadastros no período: ${novos.length}, gravados: ${clientesNovos}. Alterações: ${mudancas.length}, gravadas: ${clientesAtualizados}.`
            + (varredura ? ` Varredura: ${varredura.lidos} lidos (posição ${varredura.de} a ${varredura.ate}), ${varredura.gravados} que faltavam gravados.` : '');
        console.log(`[SYNC] ${msg}`);

        return res.status(200).json({
            success: true,
            message: msg,
            novos: clientesNovos,
            atualizados: clientesAtualizados,
            varredura,
            periodoCadastros: cadastros,
            periodoAlteracoes: alteracoes
        });

    } catch (error) {
        console.error('[SYNC ERROR]', error);
        return res.status(500).json({ error: error.message });
    }
};
