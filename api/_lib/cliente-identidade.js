/*
 * Área do cliente (10/12/2026): identidade.
 * - Primeiro acesso: selfie segurando o documento, aprovada à mão pela equipe (cliente_verificacao + foto no bucket
 *   privado "arquivos"). Enquanto não aprova, a sessão só envia a foto e consulta o andamento.
 * - Entrada com a digital/rosto do celular: chaves de acesso (WebAuthn, @simplewebauthn/server). O servidor guarda
 *   só a chave pública; a digital nunca sai do aparelho.
 * - Sem as tabelas (migration não aplicada): a verificação não bloqueia ninguém e a digital fica indisponível.
 * Usado por api/_lib/cliente.js, que passa as funções comuns em ctx (evita dependência circular).
 */
"use strict";

const crypto = require("crypto");

const PASTA = "cliente-verificacao";
const MAX_FOTO = 2.5 * 1024 * 1024; // bytes da imagem (o app manda ~200 KB)
const RETENCAO_DIAS = 90;
const DESAFIO_MS = 5 * 60 * 1000;
const erro = (msg, http) => Object.assign(new Error(msg), { http });
const semTabela = (e) => /relation .* does not exist|could not find the table|schema cache/i.test(String((e && e.message) || e || ""));

function criar(ctx) {
  const { supabaseAdmin, sendMail, graphMailConfigured, sha, so, registrar, clientesDoCpf, emailAtual, EMAIL_RELACIONAMENTO } = ctx;
  const db = () => supabaseAdmin();

  /* ---------------- verificação (selfie + documento) ---------------- */

  // "aprovado" | "pendente" | "recusado" | "enviar" | "desligado" (tabela ainda não existe)
  async function statusVerificacao(cpf) {
    const r = await db().from("cliente_verificacao").select("id, status, motivo, criado_em").eq("cpf", cpf).order("criado_em", { ascending: false }).limit(5);
    if (r.error) { if (semTabela(r.error)) return { status: "desligado" }; throw r.error; }
    const L = r.data || [];
    if (L.some((x) => x.status === "aprovado")) return { status: "aprovado" };
    const u = L[0];
    if (!u) return { status: "enviar" };
    return u.status === "pendente" ? { status: "pendente", desde: u.criado_em } : { status: "recusado", motivo: u.motivo || "" };
  }

  // Sessão do cliente (não a prévia da equipe) sem verificação aprovada: bloqueia as ações de dados.
  async function exigirVerificacao(s) {
    if (s.visto_por) return null;
    const v = await statusVerificacao(s.cpf);
    if (v.status === "aprovado" || v.status === "desligado") return null;
    return v;
  }

  async function enviarVerificacao(s, corpo, ip) {
    if (s.visto_por) throw erro("Visualização da equipe: o cliente envia a foto pelo celular dele.", 403);
    if (corpo.consentiu !== true) throw erro("Marque a autorização para usar a foto na conferência da sua identidade.", 400);
    const v = await statusVerificacao(s.cpf);
    if (v.status === "desligado") throw erro("A conferência de identidade ainda não está disponível.", 503);
    if (v.status === "aprovado") return { status: "aprovado" };
    if (v.status === "pendente") return { status: "pendente" };
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.foto || ""));
    if (!m) throw erro("Foto inválida. Tire a foto de novo.", 400);
    const buf = Buffer.from(m[1], "base64");
    if (buf.length < 8000 || buf.length > MAX_FOTO || buf[0] !== 0xff || buf[1] !== 0xd8) throw erro("Foto inválida. Tire a foto de novo.", 400);
    const r24 = await db().from("cliente_verificacao").select("id", { count: "exact", head: true }).eq("cpf", s.cpf).gte("criado_em", new Date(Date.now() - 864e5).toISOString());
    if ((r24.count || 0) >= 3) throw erro("Você já enviou 3 fotos hoje. Aguarde a conferência da equipe.", 429);
    const id = crypto.randomUUID();
    const caminho = PASTA + "/" + sha(s.cpf).slice(0, 20) + "/" + id + ".jpg";
    const up = await db().storage.from("arquivos").upload(caminho, buf, { contentType: "image/jpeg", upsert: false });
    if (up.error) throw up.error;
    const ins = await db().from("cliente_verificacao").insert({ id, cpf: s.cpf, customer_ids: s.customer_ids, nome: s.nome || "", status: "pendente", foto_caminho: caminho });
    if (ins.error) { await db().storage.from("arquivos").remove([caminho]).catch(() => {}); throw ins.error; }
    await registrar(s.cpf, "verificacao_enviada", null, { id }, ip, s);
    if (graphMailConfigured()) {
      // Sem foto e sem CPF no e-mail: a equipe confere pelo app.
      sendMail({
        to: EMAIL_RELACIONAMENTO,
        subject: "Área do cliente · primeiro acesso para conferir · " + (s.nome || "cliente"),
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a"><p><b>Nova foto de primeiro acesso para conferir.</b></p>
          <p>Cliente: <b>${String(s.nome || "").replace(/[<>&"]/g, "")}</b> (código Sienge ${s.customer_ids.join(", ")})</p>
          <p>Confira no app: Cobrança › Verificações de primeiro acesso.</p></div>`
      }).catch((e) => console.warn("[cliente] e-mail verificação: " + e.message));
    }
    return { status: "pendente" };
  }

  // Equipe: lista de pendentes (com link de 5 minutos para a foto) e decisão.
  async function listarPendentes() {
    const r = await db().from("cliente_verificacao").select("id, cpf, customer_ids, nome, foto_caminho, criado_em").eq("status", "pendente").order("criado_em", { ascending: true }).limit(30);
    if (r.error) { if (semTabela(r.error)) return { desligado: true, itens: [] }; throw r.error; }
    const itens = [];
    for (const v of r.data || []) {
      let foto = "";
      if (v.foto_caminho) {
        const u = await db().storage.from("arquivos").createSignedUrl(v.foto_caminho, 300);
        foto = (u && u.data && u.data.signedUrl) || "";
      }
      // Para comparar com a foto: nome do cadastro do Sienge e as unidades.
      const est = await db().from("estoque_comercial").select("enterprise_name, name").in("customer_id", (v.customer_ids || []).map(Number).filter(Boolean)).limit(6);
      const unidades = ((est && est.data) || []).map((x) => String(x.enterprise_name || "").trim() + " · " + String(x.name || "").trim());
      itens.push({ id: v.id, nome: v.nome, cpf: "***." + String(v.cpf).slice(3, 6) + "." + String(v.cpf).slice(6, 9) + "-**", unidades, foto, criado_em: v.criado_em });
    }
    return { itens };
  }

  async function decidir(email, corpo) {
    const id = String(corpo.id || "");
    const aprovar = corpo.aprovar === true;
    const motivo = String(corpo.motivo || "").trim().slice(0, 300);
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro("Verificação inválida.", 400);
    if (!aprovar && motivo.length < 5) throw erro("Diga ao cliente o motivo (ex.: documento ilegível).", 400);
    const r = await db().from("cliente_verificacao").select("id, cpf, nome, status").eq("id", id).maybeSingle();
    if (r.error) throw r.error;
    if (!r.data) throw erro("Verificação não encontrada.", 404);
    if (r.data.status !== "pendente") throw erro("Esta verificação já foi decidida.", 409);
    const up = await db().from("cliente_verificacao").update({ status: aprovar ? "aprovado" : "recusado", motivo: aprovar ? null : motivo, decidido_em: new Date().toISOString(), decidido_por: email }).eq("id", id).eq("status", "pendente");
    if (up.error) throw up.error;
    await registrar(r.data.cpf, aprovar ? "verificacao_aprovada" : "verificacao_recusada", null, { id, por: email }, null);
    if (graphMailConfigured()) {
      try {
        const para = await emailAtual(await clientesDoCpf(r.data.cpf));
        if (para) {
          const nome = String(r.data.nome || "").split(" ")[0];
          const ola = nome ? "Olá, " + nome.charAt(0) + nome.slice(1).toLowerCase() + "." : "Olá.";
          await sendMail({
            to: para,
            subject: aprovar ? "Seu acesso à Área do cliente foi liberado" : "Área do cliente: precisamos de outra foto",
            html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f172a"><p>${ola}</p>
              ${aprovar ? "<p>Conferimos a sua foto e o seu acesso à Área do cliente da Moura Leite está liberado.</p>"
                : `<p>Não conseguimos confirmar a sua identidade com a foto enviada.</p><p>Motivo: ${motivo.replace(/[<>&"]/g, "")}</p><p>Entre de novo na Área do cliente e envie outra foto segurando o documento ao lado do rosto.</p>`}
              <p>Moura Leite Loteamentos</p></div>`
          });
        }
      } catch (e) { console.warn("[cliente] e-mail decisão verificação: " + e.message); }
    }
    return { ok: true };
  }

  // Retenção: apaga as fotos com mais de RETENCAO_DIAS dias (a linha fica, sem o caminho).
  async function limparFotosAntigas() {
    const ate = new Date(Date.now() - RETENCAO_DIAS * 864e5).toISOString();
    const r = await db().from("cliente_verificacao").select("id, foto_caminho").not("foto_caminho", "is", null).lt("criado_em", ate).limit(200);
    if (r.error) { if (semTabela(r.error)) return 0; throw r.error; }
    const L = r.data || [];
    if (!L.length) return 0;
    await db().storage.from("arquivos").remove(L.map((x) => x.foto_caminho));
    await db().from("cliente_verificacao").update({ foto_caminho: null }).in("id", L.map((x) => x.id));
    return L.length;
  }

  /* ---------------- chaves de acesso (digital / rosto) ---------------- */

  // Origem do pedido: o rpID é o host da página (produção ou teste local).
  function origemDe(req) {
    const h = req.headers || {};
    const origem = String(h.origin || "");
    let u;
    try { u = new URL(origem); } catch (e) { throw erro("Origem inválida.", 400); }
    const host = String(h["x-forwarded-host"] || h.host || "").split(",")[0].trim().split(":")[0];
    if (u.hostname !== host) throw erro("Origem inválida.", 400);
    if (u.protocol !== "https:" && u.hostname !== "localhost") throw erro("A digital só funciona em conexão segura.", 400);
    return { origem: u.origin, rpID: u.hostname };
  }
  const wa = () => require("@simplewebauthn/server");

  async function guardarDesafio(tipo, cpf, desafio) {
    const ins = await db().from("cliente_passkey_desafios").insert({ tipo, cpf: cpf || null, desafio, expira_em: new Date(Date.now() + DESAFIO_MS).toISOString() }).select("id").single();
    if (ins.error) { if (semTabela(ins.error)) throw erro("A entrada com a digital ainda não está disponível.", 503); throw ins.error; }
    return ins.data.id;
  }
  async function usarDesafio(id, tipo) {
    if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) throw erro("Pedido expirado. Tente de novo.", 400);
    const r = await db().from("cliente_passkey_desafios").select("id, tipo, cpf, desafio, expira_em, usado").eq("id", id).maybeSingle();
    if (r.error) throw r.error;
    const d = r.data;
    if (!d || d.tipo !== tipo || d.usado || Date.parse(d.expira_em) < Date.now()) throw erro("Pedido expirado. Tente de novo.", 400);
    const u = await db().from("cliente_passkey_desafios").update({ usado: true }).eq("id", id).eq("usado", false).select("id");
    if (u.error || !(u.data || []).length) throw erro("Pedido expirado. Tente de novo.", 400);
    return d;
  }

  async function opcoesRegistro(req, s) {
    if (s.visto_por) throw erro("Visualização da equipe: a digital é cadastrada pelo cliente no celular dele.", 403);
    // Com a selfie ligada (Configurações gerais do app), a digital espera a identidade confirmada.
    if ((await require("./cliente-config").lerConfig()).seguranca.selfie) {
      const v = await statusVerificacao(s.cpf);
      if (v.status !== "aprovado" && v.status !== "desligado") throw erro("A digital fica disponível depois que a equipe confirmar a sua identidade.", 403);
    }
    const { rpID } = origemDe(req);
    const ja = await db().from("cliente_passkeys").select("credential_id, transports").eq("cpf", s.cpf);
    if (ja.error) { if (semTabela(ja.error)) throw erro("A entrada com a digital ainda não está disponível.", 503); throw ja.error; }
    const opcoes = await wa().generateRegistrationOptions({
      rpName: "Moura Leite Loteamentos", rpID,
      userName: (s.nome || "Cliente Moura Leite").slice(0, 60), userDisplayName: (s.nome || "Cliente").slice(0, 60),
      userID: Buffer.from(sha("pk:" + s.cpf).slice(0, 32), "hex"),
      attestationType: "none",
      excludeCredentials: (ja.data || []).map((c) => ({ id: c.credential_id, transports: c.transports || [] })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      preferredAuthenticatorType: "localDevice"
    });
    const desafioId = await guardarDesafio("registro", s.cpf, opcoes.challenge);
    return { opcoes, desafioId };
  }

  async function registrarPasskey(req, s, corpo, ip) {
    if (s.visto_por) throw erro("Visualização da equipe.", 403);
    // 11/12/2026: consentimento LGPD (dado biométrico, art. 11 da Lei 13.709/2018) obrigatório antes do cadastro.
    if (corpo.consentiu !== true) throw erro("Marque o consentimento para usar a biometria.", 400);
    const metodo = corpo.metodo === "facial" ? "facial" : "digital";
    const termo = /^lgpd-biometria-v\d+$/.test(String(corpo.termo || "")) ? String(corpo.termo) : "lgpd-biometria-v1";
    const d = await usarDesafio(corpo.desafioId, "registro");
    if (d.cpf !== s.cpf) throw erro("Pedido expirado. Tente de novo.", 400);
    const { origem, rpID } = origemDe(req);
    let v;
    try {
      v = await wa().verifyRegistrationResponse({ response: corpo.resposta, expectedChallenge: d.desafio, expectedOrigin: origem, expectedRPID: rpID, requireUserVerification: true });
    } catch (e) { throw erro("Não foi possível confirmar a digital: " + String(e.message || e).slice(0, 120), 400); }
    if (!v.verified) throw erro("Não foi possível confirmar a digital.", 400);
    const c = v.registrationInfo.credential;
    const ua = String((req.headers || {})["user-agent"] || "");
    const aparelho = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Aparelho";
    const ins = await db().from("cliente_passkeys").insert({ cpf: s.cpf, credential_id: c.id, public_key: Buffer.from(c.publicKey).toString("base64url"), counter: c.counter || 0, transports: c.transports || [], aparelho });
    if (ins.error) throw ins.error;
    await registrar(s.cpf, "biometria_consentimento", null, { termo, metodo, aparelho, em: new Date().toISOString() }, ip, s);
    await registrar(s.cpf, "passkey_cadastrada", null, { aparelho, metodo }, ip, s);
    return { ok: true, aparelho };
  }

  async function opcoesEntrada(req) {
    const { rpID } = origemDe(req);
    const opcoes = await wa().generateAuthenticationOptions({ rpID, userVerification: "required" });
    const desafioId = await guardarDesafio("entrada", null, opcoes.challenge);
    return { opcoes, desafioId };
  }

  // Confere a assinatura e devolve o CPF dono da chave (a sessão é criada por quem chama).
  async function conferirEntrada(req, corpo) {
    const d = await usarDesafio(corpo.desafioId, "entrada");
    const resp = corpo.resposta || {};
    const credId = String(resp.id || "");
    if (!credId) throw erro("Digital não reconhecida.", 401);
    const r = await db().from("cliente_passkeys").select("id, cpf, credential_id, public_key, counter, transports").eq("credential_id", credId).maybeSingle();
    if (r.error) throw r.error;
    if (!r.data) throw erro("Esta digital não está cadastrada. Entre com o código por e-mail e cadastre de novo.", 401);
    const { origem, rpID } = origemDe(req);
    let v;
    try {
      v = await wa().verifyAuthenticationResponse({
        response: resp, expectedChallenge: d.desafio, expectedOrigin: origem, expectedRPID: rpID, requireUserVerification: true,
        credential: { id: r.data.credential_id, publicKey: new Uint8Array(Buffer.from(r.data.public_key, "base64url")), counter: Number(r.data.counter) || 0, transports: r.data.transports || [] }
      });
    } catch (e) { throw erro("Digital não reconhecida.", 401); }
    if (!v.verified) throw erro("Digital não reconhecida.", 401);
    await db().from("cliente_passkeys").update({ counter: v.authenticationInfo.newCounter, ultimo_uso: new Date().toISOString() }).eq("id", r.data.id);
    return r.data.cpf;
  }

  async function listarPasskeys(s) {
    const r = await db().from("cliente_passkeys").select("id, aparelho, criado_em, ultimo_uso").eq("cpf", s.cpf).order("criado_em", { ascending: false });
    if (r.error) { if (semTabela(r.error)) return { desligado: true, itens: [] }; throw r.error; }
    return { itens: r.data || [] };
  }
  async function removerPasskey(s, corpo, ip) {
    if (s.visto_por) throw erro("Visualização da equipe.", 403);
    const id = String(corpo.id || "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro("Aparelho inválido.", 400);
    const r = await db().from("cliente_passkeys").delete().eq("id", id).eq("cpf", s.cpf);
    if (r.error) throw r.error;
    await registrar(s.cpf, "passkey_removida", null, { id }, ip, s);
    return { ok: true };
  }

  return { statusVerificacao, exigirVerificacao, enviarVerificacao, listarPendentes, decidir, limparFotosAntigas, opcoesRegistro, registrarPasskey, opcoesEntrada, conferirEntrada, listarPasskeys, removerPasskey };
}

module.exports = { criar };
