// MÓDULO ASSISTENTE DE ANEXOS

const AnexosState = {
  contexto: 'Ambos', // 'Unidade', 'Cliente', 'Ambos'
  cc: '',
  ccConfirmado: '',
  unidades: [],
  selectedUnidade: null,
  idCliente: '',
  clienteNome: '',
  clienteBuscaId: '',
  clienteBuscaDoc: '',
  clienteBuscaNome: '',
  clienteBuscaTel: '',
  clienteBuscaEmail: '',
  dataDocumento: '',
  files: [], // Array de { id, file, base64, size, tagOriginal, tags: [], status: 'Processando'|'Pronto'|'Revisar'|'Erro', uploadProgress: 0, previewUrl, dateOverride: '', downloadedId: '' }
  tagsAtivas: [], // Agora guardaremos o objeto inteiro {name, destino}
  isUploading: false,
  activeContract: null, // Guardará { id, customerName }
  contractAttachments: [],
  importedContracts: new Set(),
  downloadedFilesIds: new Set(),
  /** Espelho de lotes: só clicáveis com contrato ativo; enviado por contractId (permite reenvio após distrato). */
  mapaUnidades: false,
  mapaLoading: false,
  mapaMeta: {}, // unitId -> { active, contractId, contractNumber, sentTags: string[], enterpriseId?, enterpriseName?, unitName? }
  mapaEnvios: {}, // key `${contractId}_${TAG}` -> record
  tituloReceber: null, // { id, number, balance, statusLabel }
  periodoMode: false,
  periodoStart: '',
  periodoEnd: '',
  periodoOpen: false,
  periodoMapa: [], // [{ enterpriseId, enterpriseName, units: [{id,name,...}] }]
  periodoSkippedIncorp: 0,
  unidadesLoading: false,
  periodoLoadPhase: '',
  tagMemory: [], // fingerprints aprendidos
  selectGen: 0,
  loadingUnidadeAnexos: false,
  enterprisesLoaded: false,
  enterprisesLoadStarted: false,
  tagsLoadStarted: false,
  _renderBusy: false,
  _renderQueued: false,
  _renderQueuedOpts: null,
  _mapaEnrichGen: 0,
  /** Aborta sync em massa de anexos do espelho (não misturar com clique em um lote). */
  _mapaSyncGen: 0,
  /** Cancela fetches da seleção anterior de unidade. */
  _selectAbort: null,
  _softRenderTimer: null,
  _thumbQueue: [],
  _thumbBusy: false
};

function anexosTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function anexosStoredToIso(stored) {
  if (!stored) return "";
  const t = String(stored).trim();
  if (/^\d{4}[-.]\d{2}[-.]\d{2}$/.test(t)) return t.replace(/\./g, "-");
  const br = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return "";
}

function anexosStoredToBr(stored) {
  const iso = anexosStoredToIso(stored);
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function anexosIsoToStored(iso) {
  if (!iso) return "";
  return String(iso).slice(0, 10).replace(/-/g, ".");
}

function anexosBrToIso(br) {
  const digits = String(br || "").replace(/\D/g, "");
  if (digits.length !== 8) return "";
  const d = digits.slice(0, 2);
  const m = digits.slice(2, 4);
  const y = digits.slice(4, 8);
  const iso = `${y}-${m}-${d}`;
  const dt = new Date(`${iso}T12:00:00`);
  if (isNaN(dt.getTime()) || dt.getDate() !== Number(d) || (dt.getMonth() + 1) !== Number(m) || dt.getFullYear() !== Number(y)) {
    return "";
  }
  if (iso > anexosTodayIso()) return "";
  return iso;
}

function anexosApplyBrDateMask(raw) {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function anexosDateFieldHtml({ textId, pickerId, stored, size = "normal" }) {
  const iso = anexosStoredToIso(stored);
  const br = anexosStoredToBr(stored);
  const max = anexosTodayIso();
  const h = size === "sm" ? "34px" : "40px";
  const font = size === "sm" ? "0.85rem" : "0.9rem";
  return `
    <div class="anexos-date-field" style="display:flex; align-items:stretch; gap:6px; width:100%; position:relative; height:${h};">
      <input type="text" id="${textId}" class="form-control anexos-ctrl" inputmode="numeric" autocomplete="off"
        placeholder="dd/mm/aaaa" maxlength="10" value="${br}"
        style="flex:1; min-width:0; height:${h}; font-size:${font}; letter-spacing:0.02em; box-sizing:border-box;"
        oninput="AnexosApp.onDateTextInput('${textId}', '${pickerId}', this)"
        onblur="AnexosApp.onDateTextBlur('${textId}', '${pickerId}', this)"
        onkeydown="if(event.key==='Enter'){ event.preventDefault(); this.blur(); }">
      <button type="button" class="btn btn-outline anexos-ctrl" title="Abrir calendário" aria-label="Abrir calendário"
        style="height:${h}; width:${h}; padding:0; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0; box-sizing:border-box;"
        onclick="AnexosApp.openDatePicker('${pickerId}')">
        <i data-lucide="calendar" style="width:16px;height:16px;"></i>
      </button>
      <button type="button" class="btn btn-outline anexos-ctrl" title="Usar data de hoje" aria-label="Hoje"
        style="height:${h}; padding:0 12px; font-size:0.75rem; font-weight:700; flex-shrink:0; white-space:nowrap; box-sizing:border-box;"
        onclick="AnexosApp.setDateToday('${textId}', '${pickerId}')">Hoje</button>
      <input type="date" id="${pickerId}" max="${max}" value="${iso}"
        style="position:absolute; opacity:0; width:1px; height:1px; pointer-events:none; border:0;"
        onchange="AnexosApp.onDatePicked('${textId}', '${pickerId}', this)">
    </div>
  `;
}

function anexosApiUrl(path) {
  const host = window.location.hostname;
  const isLocal = !host || host === 'localhost' || host === '127.0.0.1';
  const port = (window.location.port === '5500' || !window.location.port) ? '3000' : window.location.port;
  const origin = isLocal ? `http://localhost:${port}` : '';
  let p = String(path || '');
  if (!p.startsWith('/')) p = '/' + p;
  if (p.startsWith('/sienge-proxy')) p = '/api' + p;
  return origin + p;
}

function anexosPersonId(p) {
  if (!p) return '';
  if (p.customerId !== undefined && p.customerId !== null && p.customerId !== '') return String(p.customerId);
  if (p.id !== undefined && p.id !== null && p.id !== '') return String(p.id);
  return '';
}

function anexosNormName(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

function anexosLookupCustomerName(id) {
  if (!id) return '';
  const sid = String(id);
  const fromObj = (c) => {
    if (!c) return '';
    return String(c.name || c.nome || c.customerName || '').trim();
  };
  const st = window.AppState;
  if (st && st.customers) {
    const hit = st.customers[sid] || st.customers[id] || st.customers[Number(sid)];
    const n = fromObj(hit);
    if (n) return n;
  }
  if (st && Array.isArray(st.allCustomers)) {
    const hit = st.allCustomers.find(c => String(c.id) === sid);
    const n = fromObj(hit);
    if (n) return n;
  }
  return '';
}

function anexosPersonLabel(id, fallback) {
  return anexosLookupCustomerName(id) || String(fallback || '').trim() || (id ? `Cliente ${id}` : '');
}

async function anexosHydrateContractPeople() {
  const ac = AnexosState.activeContract;
  if (!ac) return;
  const ids = new Set();
  (Array.isArray(ac.customers) ? ac.customers : []).forEach(cust => {
    const id = anexosPersonId(cust);
    if (id) ids.add(id);
    const spouseObj = cust && cust.spouse && typeof cust.spouse === 'object' ? cust.spouse : null;
    if (spouseObj) {
      const sid = anexosPersonId(spouseObj);
      if (sid) ids.add(sid);
    }
  });
  if (ac.customerId) ids.add(String(ac.customerId));
  const svc = window.SiengeApiService;
  if (!svc || typeof svc.getCustomer !== 'function' || !ids.size) return;
  window.AppState = window.AppState || {};
  AppState.customers = AppState.customers || {};
  await Promise.all([...ids].map(async (id) => {
    if (anexosLookupCustomerName(id)) return;
    try {
      const c = await svc.getCustomer(id);
      if (c) AppState.customers[id] = c;
    } catch (e) {}
  }));
  const cadName = anexosLookupCustomerName(ac.customerId);
  if (cadName) ac.customerName = cadName;
}

function anexosContractPeople() {
  const ac = AnexosState.activeContract;
  const raw = (ac && Array.isArray(ac.customers)) ? ac.customers : [];
  const out = [];
  const push = (id, name, role) => {
    if (!id) return;
    const label = anexosPersonLabel(id, name);
    if (!label) return;
    out.push({ id: String(id), name: label, role });
  };
  raw.forEach(cust => {
    const spouseObj = cust && cust.spouse && typeof cust.spouse === 'object' ? cust.spouse : null;
    const isMain = cust.main === true || cust.main === 'true';
    const isSpouseFlag = cust.spouse === true || cust.spouse === 'true';
    const role = isMain ? 'Principal' : (isSpouseFlag ? 'Cônjuge' : 'Secundário / Rep.');
    const pid = anexosPersonId(cust);
    let rawName = cust.name || cust.customerName || '';
    const nestedSpouseName = spouseObj ? (spouseObj.name || spouseObj.customerName || spouseObj.spouseName) : '';
    if (nestedSpouseName && anexosNormName(rawName) === anexosNormName(nestedSpouseName)) rawName = '';
    push(pid, rawName, role);
    if (spouseObj) {
      const sid = anexosPersonId(spouseObj);
      if (sid && sid !== pid) {
        push(sid, nestedSpouseName, 'Cônjuge');
      }
    }
  });
  const byId = new Map();
  out.forEach(p => {
    const prev = byId.get(p.id);
    if (!prev || p.role === 'Principal') byId.set(p.id, p);
  });
  const people = [...byId.values()].sort((a, b) => {
    const rank = (r) => (r === 'Principal' ? 0 : r === 'Cônjuge' ? 1 : 2);
    return rank(a.role) - rank(b.role);
  });
  if (!people.length && ac && ac.customerId) {
    people.push({ id: String(ac.customerId), name: anexosPersonLabel(ac.customerId, ac.customerName), role: 'Principal' });
  }
  // Só Cliente (ou busca sem contrato): anexa no cliente da busca, sem exigir contrato
  if (!people.length && AnexosState.idCliente) {
    const cid = String(AnexosState.idCliente).replace(/\D/g, '') || String(AnexosState.idCliente).trim();
    if (cid) {
      people.push({
        id: cid,
        name: anexosPersonLabel(cid, AnexosState.clienteNome || AnexosState.clienteBuscaNome),
        role: 'Principal'
      });
    }
  }
  return people;
}

function anexosAssignClientTarget(file, opts) {
  if (!file) return;
  const autoDefault = !!(opts && opts.autoDefault);
  const mainTag = AnexosState.tagsAtivas.find(t => t.name === file.tags[0]);
  if (!mainTag || mainTag.destino !== 'Cliente') {
    file.targetCustomerIds = [];
    file.targetCustomerId = '';
    return;
  }
  if ((!file.targetCustomerIds || !file.targetCustomerIds.length) && file.targetCustomerId) {
    file.targetCustomerIds = [String(file.targetCustomerId)];
  }
  file.targetCustomerIds = Array.isArray(file.targetCustomerIds)
    ? file.targetCustomerIds.map(String).filter(Boolean)
    : [];
  const people = anexosContractPeople();
  // 17/12/2026: a leitura do documento diz quem é o titular: ele já vem marcado.
  if (autoDefault && !file.targetCustomerIds.length && Array.isArray(file._iaPessoas) && file._iaPessoas.length) {
    const ok = new Set(people.map((p) => String(p.id)));
    file.targetCustomerIds = file._iaPessoas.map(String).filter((id) => ok.has(id));
  }
  if (autoDefault && !file.targetCustomerIds.length && people.length) {
    if (people.length === 1) {
      file.targetCustomerIds = [people[0].id];
    } else {
      const main = people.find(p => p.role === 'Principal') || people[0];
      file.targetCustomerIds = main ? [main.id] : [];
    }
  }
  // Remove IDs que não estão mais no contrato
  if (people.length) {
    const allowed = new Set(people.map(p => String(p.id)));
    file.targetCustomerIds = file.targetCustomerIds.filter(id => allowed.has(String(id)));
  }
  file.targetCustomerId = file.targetCustomerIds[0] || '';
}

function anexosNormAttachmentKey(att) {
  const id = String(att.attachmentid || att.attachmentId || att.id || '').trim();
  let name = String(att.fileName || att.name || '').toLowerCase().trim();
  let desc = String(att.description || '').toLowerCase().trim();
  desc = desc
    .replace(/^\(cliente\s*\d+\)\s*/i, '')
    .replace(/^\(unidade[^)]*\)\s*/i, '')
    .trim();
  const size = Number(att.size || att.fileSize || att.length || 0) || 0;
  // Nome gerado pelo CRM: "17701 F-247 - TAG 31.08.2024.pdf" → chave pela tag+data
  const crmMatch = (desc || name).match(/-\s*([a-z0-9á-ú /()-]+?)\s+(\d{2}[./]\d{2}[./]\d{4})/i)
    || (desc || name).match(/(\d{2,4}[./]\d{2}[./]\d{2,4})\s*-\s*(.+)$/i);
  let semantic = '';
  if (crmMatch) {
    const a = String(crmMatch[1] || '').replace(/\s+/g, ' ').trim();
    const b = String(crmMatch[2] || '').replace(/\s+/g, ' ').trim().replace(/\//g, '.');
    semantic = `${a}|${b}`.toLowerCase();
  }
  const isSiengeAutoName = /^\d{14}_[a-z0-9]+\.[a-z0-9]+$/i.test(name);
  return { id, name, desc, semantic, size, isSiengeAutoName, isCustomerAttachment: !!att.isCustomerAttachment, isUnitAttachment: !!att.isUnitAttachment };
}

/** Evita listar o mesmo documento 2x (contrato + ficha cliente/unidade). */
function anexosDedupeAttachments(list) {
  const seenId = new Set();
  const seenName = new Set();
  const seenDesc = new Set();
  const seenSemantic = new Set();
  const seenSizeDesc = new Set();
  const out = [];
  const sorted = [...(list || [])].sort((a, b) => {
    const rank = (x) => (x.isCustomerAttachment || x.isUnitAttachment) ? 0 : 1;
    return rank(a) - rank(b);
  });
  const hasCrmSource = sorted.some(a => a.isCustomerAttachment || a.isUnitAttachment);
  for (const att of sorted) {
    const k = anexosNormAttachmentKey(att);
    // Se já temos anexos na ficha, ignora nomes automáticos do contrato (timestamp_hash)
    if (hasCrmSource && !k.isCustomerAttachment && !k.isUnitAttachment && k.isSiengeAutoName) {
      continue;
    }
    if (k.id && seenId.has(k.id)) continue;
    if (k.name && k.name.length > 3 && seenName.has(k.name)) continue;
    if (k.desc && k.desc.length > 5 && seenDesc.has(k.desc)) continue;
    if (k.semantic && seenSemantic.has(k.semantic)) continue;
    if (k.size > 0 && k.desc && seenSizeDesc.has(`${k.size}|${k.desc}`)) continue;
    if (k.id) seenId.add(k.id);
    if (k.name) seenName.add(k.name);
    if (k.desc) seenDesc.add(k.desc);
    if (k.semantic) seenSemantic.add(k.semantic);
    if (k.size > 0 && k.desc) seenSizeDesc.add(`${k.size}|${k.desc}`);
    out.push(att);
  }
  return out;
}

function anexosGuessTagFromDescription(desc) {
  let raw = String(desc || '')
    .replace(/^\(Cliente\s*\d+\)\s*/i, '')
    .replace(/^\(Unidade[^)]*\)\s*/i, '')
    .trim();
  if (!raw) return '';
  // "17701 F 265 - ANÁLISE DE CRÉDITO CLIENTE.pdf" ou "31.08.2024 - TAG"
  const m = raw.match(/^\d{4,5}\s+[A-Z0-9][-\s]?\d{0,4}\s*-\s*(.+)$/i)
    || raw.match(/\d{1,4}[./]\d{1,2}[./]\d{2,4}\s*-\s*(.+)$/i)
    || raw.match(/-\s*([A-ZÁÉÍÓÚÃÕÇ0-9][A-ZÁÉÍÓÚÃÕÇ0-9 /()-]{1,80})$/i);
  if (!m) return '';
  let tag = String(m[1] || '').trim().toUpperCase().replace(/\s+/g, ' ');
  tag = tag.replace(/\.(PDF|JPG|JPEG|PNG)$/i, '').trim();
  if (!tag || tag === 'DOC' || tag === 'ARQUIVO' || tag === 'SEM_TAG') return '';
  return tag;
}

/** Encaixa sugestão OCR/nome na TAG ativa do cadastro (com aliases). */
function anexosResolveActiveTag(suggested) {
  const s = String(suggested || '').trim().toUpperCase().replace(/\s+/g, ' ');
  if (!s || s === 'DOC') return '';
  const tags = (AnexosState.tagsAtivas || []).map(t => String(t.name || '').trim()).filter(Boolean);
  if (!tags.length) return s;

  const norm = (x) => String(x || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/\s+/g, ' ').trim();
  const sn = norm(s);

  const aliases = {
    'COMPROVANTE DE RESIDENCIA': ['COMPROVANTE DE ENDERECO', 'COMP ENDERECO', 'COMPROVANTE RESIDENCIA'],
    'COMPROVANTE DE ENDERECO': ['COMPROVANTE DE RESIDENCIA', 'COMP ENDERECO'],
    'ANALISE DE CREDITO': ['ANALISE DE CREDITO CLIENTE', 'ANALISE CREDITO'],
    'CERTIDAO DE CASAMENTO': ['CERTIDAO CASAMENTO'],
    'CERTIDAO DE NASCIMENTO': ['CERTIDAO NASCIMENTO'],
    'CESSAO DE DIREITOS': ['CESSAO', 'TERMO DE CESSAO']
  };

  let hit = tags.find(t => norm(t) === sn);
  if (hit) return hit;

  for (const t of tags) {
    const tn = norm(t);
    const al = aliases[tn] || [];
    if (al.some(a => sn === a || sn.includes(a) || a.includes(sn))) return t;
    if (sn.includes(tn) || tn.includes(sn)) return t;
  }
  // Só tags da lista ativa — nunca inventar DOC/avulso
  return '';
}

/** 18/12/2026: TAG pelo nome só com casamento exato (ou apelido exato), nunca por pedaço, e nunca com "(n)". */
function anexosTagExataDoNome(nome) {
  let s = String(nome || '').replace(/\.(pdf|jpe?g|png)$/i, '').trim();
  if (!s || /\(\s*\d+\s*\)\s*$/.test(s)) return '';
  const g = anexosGuessTagFromDescription(s);
  if (g) s = g;
  const norm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const sn = norm(s);
  const tags = (AnexosState.tagsAtivas || []).map((t) => String(t.name || '').trim()).filter(Boolean);
  const hit = tags.find((t) => norm(t) === sn);
  if (hit) return hit;
  const apelidos = { 'COMPROVANTE DE RESIDENCIA': 'COMPROVANTE DE ENDERECO', 'COMPROVANTE DE ENDERECO': 'COMPROVANTE DE RESIDENCIA' };
  return tags.find((t) => apelidos[norm(t)] === sn) || '';
}

/** 22/12/2026: tags de comprovante de endereço/residência (podem repetir para o mesmo cliente). */
function anexosTagEhComprovanteEndereco(tags) {
  const t = String((Array.isArray(tags) ? tags[0] : tags) || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  return /^COMPROVANTE DE (ENDERECO|RESIDENCIA)\b/.test(t);
}

function anexosAttId(att) {
  if (!att) return '';
  const raw = att.attachmentid ?? att.attachmentId ?? att.attachmentID ?? att.id ?? att.fileId ?? att.documentId;
  return String(raw == null ? '' : raw).trim();
}

/**
 * Anexos da ficha do cliente: só entram se forem pessoais (sem lote)
 * ou se a descrição citar o empreendimento/unidade atuais.
 * Evita puxar docs de outros lotes do mesmo cliente.
 */
function anexosAttachmentBelongsToUnit(att, ctx) {
  const text = `${att.fileName || ''} ${att.description || ''} ${att.name || ''}`.toUpperCase();
  const unitName = String((ctx && ctx.unitName) || '').toUpperCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  const enterpriseId = String((ctx && ctx.enterpriseId) || '').trim();
  const unitCompact = unitName.replace(/\s+/g, '');

  // Padrão CRM: "17701 F 265 - TAG ..."
  const unitRefs = text.match(/\b\d{4,5}\s+[A-Z0-9]\s*\d{1,4}\b/g)
    || text.match(/\b\d{4,5}\s+[A-Z]-?\d{1,4}\b/g)
    || [];
  if (unitRefs.length) {
    const ok = unitRefs.some((ref) => {
      const r = ref.replace(/\s+/g, '').replace(/-/g, '');
      const want = `${enterpriseId}${unitCompact}`.replace(/-/g, '');
      const want2 = unitCompact.replace(/-/g, '');
      return (want && r.includes(want2) && (!enterpriseId || r.startsWith(enterpriseId))) || r.includes(want2);
    });
    if (!ok) return false;
    return true;
  }

  if (unitName && text.includes(unitCompact)) return true;
  if (enterpriseId && unitName && text.includes(enterpriseId) && text.includes(unitName.split(/\s/)[0])) return true;

  // Documento pessoal (RG, CPF, etc.) sem referência a outro lote → ok
  if (/RG|CPF|CNH|CERTID[AÃ]O|COMPROVANTE DE ENDERE|ANALISE DE CREDITO|AN[AÁ]LISE DE CR[EÉ]DITO|PROCURAC|CASAMENTO|NASCIMENTO/.test(text)) {
    return true;
  }

  // Sem indicação de lote: incluir (doc genérico da ficha)
  if (!/\b\d{4,5}\b/.test(text) || !/[A-Z]-?\d{2,4}/.test(text)) return true;

  return false;
}

function anexosSafeFileName(name) {
  let s = String(name || 'arquivo');
  s = s.replace(/[\\/:*?"<>|]+/g, '-');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^\.+/, '');
  if (!s) s = 'arquivo';
  return s.slice(0, 180);
}

function anexosLatin1Bytes(str) {
  const u8 = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c > 255) {
      const a = str[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      c = a.charCodeAt(0);
      if (!(c <= 255)) c = 95;
    }
    u8[i] = c;
  }
  return u8;
}

async function anexosMultipartBody(fileBlob, filename) {
  const safeName = anexosSafeFileName(filename).replace(/"/g, "'");
  const mime = (fileBlob && fileBlob.type) || 'application/octet-stream';
  const boundary = '----CrmAnexos' + Date.now().toString(16);
  const head = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${mime}\r\n\r\n`;
  const tail = `\r\n--${boundary}--\r\n`;
  const fileBuf = new Uint8Array(await (fileBlob instanceof Blob ? fileBlob.arrayBuffer() : new Blob([fileBlob]).arrayBuffer()));
  const headB = anexosLatin1Bytes(head);
  const tailB = anexosLatin1Bytes(tail);
  const body = new Uint8Array(headB.length + fileBuf.length + tailB.length);
  body.set(headB, 0);
  body.set(fileBuf, headB.length);
  body.set(tailB, headB.length + fileBuf.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}`, fileName: safeName };
}

function anexosExtrairMensagemErroCorpo(corpo) {
  if (corpo == null) return "";
  if (typeof corpo === "string") {
    const texto = corpo.trim();
    if (!texto) return "";
    try {
      return anexosExtrairMensagemErroCorpo(JSON.parse(texto)) || texto.slice(0, 400);
    } catch (e) {
      return texto.slice(0, 400);
    }
  }
  if (typeof corpo !== "object") return String(corpo).slice(0, 400);
  const direto = corpo.error || corpo.clientMessage || corpo.developerMessage || corpo.message || corpo.detail || corpo.title;
  if (direto) return String(direto).trim().slice(0, 400);
  if (Array.isArray(corpo.errors) && corpo.errors.length) {
    return corpo.errors.map((item) => {
      if (item == null) return "";
      if (typeof item === "string") return item;
      return item.message || item.clientMessage || item.developerMessage || item.error || "";
    }).filter(Boolean).join("; ").slice(0, 400);
  }
  return "";
}

async function anexosMensagemErroHttp(res) {
  const status = res && res.status != null ? res.status : "?";
  let msg = "";
  try {
    const texto = await res.text();
    msg = anexosExtrairMensagemErroCorpo(texto);
  } catch (e) {
    msg = "";
  }
  return msg ? ("HTTP " + status + " - " + msg) : ("HTTP " + status);
}

/** 403 em texto puro ("Forbidden" + código gru1::…) vem da borda da Vercel, não do Sienge nem do proxy (que respondem JSON). */
function anexosBarradoNaVercel(texto) {
  const t = String(texto || "").trim();
  if (!t || t.charAt(0) === "{") return false;
  return /forbidden/i.test(t) || /[a-z]{3}\d::/i.test(t);
}

function anexosCodigoVercel(texto) {
  const m = String(texto || "").match(/[a-z]{3}\d::[a-z0-9-]+/i);
  return m ? "código " + m[0] : "sem código";
}

/** Envio direto ao proxy; se a Vercel barrar (403 em texto puro), reenvia pelo armazenamento temporário. */
async function anexosPostarDireto(apiUrl, file, multipart, auth) {
  const res = await fetch(apiUrl, {
    method: "POST",
    headers: { Authorization: auth, Accept: "application/json", "Content-Type": multipart.contentType },
    body: multipart.body
  });
  if (res.status !== 403) return res;
  const texto = await res.clone().text().catch(() => "");
  if (!anexosBarradoNaVercel(texto)) return res;
  console.warn("[anexos] Vercel barrou o envio direto (" + anexosCodigoVercel(texto) + "); reenviando pelo armazenamento.");
  return anexosEnviarPeloStorage(apiUrl, file, multipart.fileName);
}

function anexosMensagemErroXhr(xhr) {
  const status = xhr && xhr.status != null ? xhr.status : "?";
  const msg = anexosExtrairMensagemErroCorpo(xhr && xhr.responseText);
  return msg ? ("HTTP " + status + " - " + msg) : ("HTTP " + status);
}

// A Vercel recusa requisições acima de ~4,5 MB (HTTP 413). Acima deste tamanho o arquivo
// vai primeiro para o Firebase Storage e o servidor (/api/sienge-upload) leva ao Sienge.
const ANEXOS_LIMITE_PROXY = 4 * 1024 * 1024;

async function anexosEnviarPeloStorage(apiUrl, fileBlob, fileName, avisar) {
  const fc = window.firebaseCollections;
  if (!window.firebaseStorage || !fc || !fc.ref || !fc.uploadBytes || !fc.getDownloadURL) {
    throw new Error('Arquivo acima de 4 MB e o armazenamento temporário não está disponível.');
  }
  const m = String(apiUrl).match(/\/sienge-proxy\/((?:units|customers)\/\d+\/attachments\?description=[^&]*)$/);
  if (!m) throw new Error('Destino do anexo não reconhecido.');
  const ext = (String(fileName).match(/\.([a-z0-9]{2,5})$/i) || [, 'bin'])[1].toLowerCase();
  const caminho = `anexos_temp/${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const ref = fc.ref(window.firebaseStorage, caminho);
  const mime = (fileBlob && fileBlob.type) || 'application/octet-stream';
  if (avisar) avisar('Arquivo grande: preparando o envio...');
  await fc.uploadBytes(ref, fileBlob, { contentType: mime });
  try {
    const url = await fc.getDownloadURL(ref);
    if (avisar) avisar('Enviando para o Sienge, falta pouco...');
    const res = await fetch(anexosApiUrl('/api/sienge-upload'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ url, caminho: m[1], fileName, mime })
    });
    return res;
  } finally {
    try { if (fc.deleteObject) await fc.deleteObject(ref); } catch (e) {}
  }
}

function anexosContractIsActive(c) {
  const sit = String((c && (c.situation || c.status)) || '').toUpperCase();
  return sit !== 'CANCELED' && sit !== 'CANCELADO' && sit !== 'DISTRATADO' && sit !== '3';
}

function anexosParseUnitName(name) {
  const s = String(name || '').trim();
  const parts = s.split(/[-/]/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { block: parts[0], lot: parts.slice(1).join('-'), label: s };
  }
  return { block: '—', lot: s || '—', label: s || '—' };
}

function anexosEnvioKey(contractId, tag) {
  return `${String(contractId || '').trim()}_${String(tag || '').trim().toUpperCase()}`;
}

// anexos_mapa no Supabase: uma linha por envio (id = "<enterpriseId>_<chave>", chave = chave do antigo byKey).
// Devolve o mapa { chave: registro } no formato do antigo doc do empreendimento.
async function anexosListarMapaEnvios(cc) {
  const linhas = await window.DadosNucleo.tabela('anexos_mapa').listar({ filtros: [['enterprise_id', 'eq', cc]] });
  const byKey = {};
  linhas.forEach((l) => {
    const r = Object.assign({}, l);
    delete r.id;
    const chave = String(r.chave || r.key || '');
    if (!chave) return;
    delete r.chave;
    if (!r.key) r.key = chave;
    byKey[chave] = r;
  });
  return byKey;
}

async function anexosLoadMapaEnvios(enterpriseId) {
  const cc = String(enterpriseId || '').trim();
  if (!cc || !window.DadosNucleo) return {};
  try {
    return await anexosListarMapaEnvios(cc);
  } catch (e) {
    console.warn('[Anexos] leitura anexos_mapa', e);
    return {};
  }
}

/** CONTRATO, DISTRATO e CESSÃO são os termos que a notificação à prefeitura usa. */
function anexosTagTermo(tag) {
  const t = String(tag || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  if (t.startsWith('DISTRATO')) return 'DISTRATO';
  if (t.startsWith('CONTRATO')) return 'CONTRATO';
  if (t.startsWith('CESSAO')) return 'CESSAO';
  return '';
}

/**
 * O Sienge não devolve anexos de unidade pela API. Para a notificação à prefeitura,
 * o Integra guarda uma cópia do termo no Firebase Storage e anota o caminho no anexos_mapa.
 */
async function anexosGuardarCopiaTermo(record, file) {
  const fc = window.firebaseCollections;
  if (!file || !window.firebaseStorage || !fc || !fc.ref || !fc.uploadBytes) return '';
  const termo = anexosTagTermo(record.tag);
  if (!termo) return '';
  const cc = String(record.enterpriseId || '').replace(/[^\w-]/g, '');
  const cid = String(record.contractId || '').replace(/[^\w-]/g, '');
  const nome = String(record.fileName || file.name || 'termo.pdf');
  const ext = (nome.match(/\.([a-z0-9]{2,5})$/i) || [, 'pdf'])[1].toLowerCase();
  const caminho = `anexos_termos/${cc}/${cid}_${termo}_${Date.now()}.${ext}`;
  await fc.uploadBytes(fc.ref(window.firebaseStorage, caminho), file, {
    contentType: file.type || (ext === 'pdf' ? 'application/pdf' : 'application/octet-stream')
  });
  return caminho;
}

async function anexosSaveMapaEnvio(record) {
  const cc = String((record && record.enterpriseId) || '').trim();
  const contractId = String((record && record.contractId) || '').trim();
  const tag = String((record && record.tag) || '').trim().toUpperCase();
  if (!cc || !contractId || !tag || !window.DadosNucleo) return false;
  const key = anexosEnvioKey(contractId, tag);
  const arquivo = record._file || null;
  record = Object.assign({}, record);
  delete record._file;
  if (arquivo && anexosTagTermo(tag)) {
    try {
      record.storagePath = await anexosGuardarCopiaTermo(record, arquivo);
      record.copiaIntegra = record.storagePath ? 'ok' : 'sem-storage';
    } catch (e) {
      console.warn('[Anexos] cópia do termo no Integra', e);
      record.copiaIntegra = 'falhou';
    }
  }
  try {
    const prev = { byKey: await anexosListarMapaEnvios(cc) };
    const anterior = (prev.byKey && prev.byKey[key]) || {};
    // Mesmo termo enviado para cliente e unidade: o segundo registro mantém a cópia guardada no primeiro.
    if (!record.storagePath && anterior.storagePath && anexosTagTermo(tag)) {
      record.storagePath = anterior.storagePath;
      record.copiaIntegra = anterior.copiaIntegra || 'ok';
    }
    const novo = { ...record, tag, key, sentAt: record.sentAt || new Date().toISOString() };
    const byKey = { ...(prev.byKey || {}), [key]: novo };
    // Upsert de uma linha (o registro inteiro da chave é substituído, como antes no byKey).
    await window.DadosNucleo.tabela('anexos_mapa').gravar(cc + '_' + key, { ...novo, enterpriseId: cc, chave: key });
    AnexosState.mapaEnvios = byKey;
    return true;
  } catch (e) {
    console.warn('[Anexos] gravação anexos_mapa', e);
    return false;
  }
}

async function anexosLoadTagMemory() {
  if (!window.DadosNucleo) return [];
  try {
    const rows = await window.DadosNucleo.tabela('anexos_tag_memory').listar();
    AnexosState.tagMemory = rows;
    return rows;
  } catch (e) {
    console.warn('[Anexos] tag memory', e);
    return AnexosState.tagMemory || [];
  }
}

async function anexosSaveTagMemory(entry) {
  if (!entry || !window.DadosNucleo) return;
  try {
    const id = entry.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const payload = { ...entry, id, updatedAt: new Date().toISOString() };
    await window.DadosNucleo.tabela('anexos_tag_memory').gravar(id, payload, { merge: true });
    const list = AnexosState.tagMemory || [];
    const ix = list.findIndex((x) => x.id === id);
    if (ix >= 0) list[ix] = payload;
    else list.push(payload);
    AnexosState.tagMemory = list;
  } catch (e) {
    console.warn('[Anexos] save tag memory', e);
  }
}

function anexosFingerprintFromImageDataUrl(dataUrl, ocrText) {
  const phrases = String(ocrText || '')
    .toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 40);
  let colors = [];
  let aspect = 0;
  try {
    const img = document.createElement('img');
    // sync path only works if already loaded; we compute aspect from data url size later via canvas in caller
    aspect = 0;
  } catch (e) {}
  return {
    phrases,
    phraseKey: phrases.slice(0, 12).join(' '),
    colors,
    aspect,
    sample: String(dataUrl || '').slice(0, 120)
  };
}

async function anexosFingerprintFromCanvas(canvas, ocrText) {
  const phrases = String(ocrText || '')
    .toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .slice(0, 40);
  const aspect = canvas && canvas.width && canvas.height ? Number((canvas.width / canvas.height).toFixed(3)) : 0;
  const colors = [];
  try {
    const ctx = canvas.getContext('2d');
    const w = Math.min(canvas.width, 80);
    const h = Math.min(canvas.height, 80);
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    tmp.getContext('2d').drawImage(canvas, 0, 0, w, h);
    const data = tmp.getContext('2d').getImageData(0, 0, w, h).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 16) {
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1;
    }
    if (n) colors.push(`rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`);
  } catch (e) {}
  return { phrases, phraseKey: phrases.slice(0, 12).join(' '), colors, aspect };
}

function anexosTagEhCessao(tags) {
  return (tags || []).some((t) => /CESS[AÃ]O/i.test(String(t || "")));
}

function anexosTextoCessao(s) {
  return String(s || "")
    .toUpperCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function anexosNormParte(s) {
  return anexosTextoCessao(s)
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function anexosNomeDeQualificacao(trecho) {
  let n = anexosNormParte(trecho)
    .replace(/^(DE UM LADO|DE OUTRO LADO|E)\s+/, "")
    .trim();
  const corte = n.split(/\b(BRASILEIR\w*|INSCRIT\w*|PORTADOR\w*|CPF|CNPJ|RESIDENTE\w*|DOMICILIAD\w*|CASAD\w*|SOLTEIR\w*|DIVORCIAD\w*|VIUV\w*|SEPARAD\w*|EMPRESARI\w*|APOSENTAD\w*|NACIONALIDADE)\b/)[0].trim();
  n = corte.replace(/[,\s]+$/, "").trim();
  if (n.length < 5) return "";
  return n;
}

function anexosNomesDeTrecho(trecho) {
  const bruto = anexosTextoCessao(trecho);
  if (!bruto) return [];
  return [...new Set(bruto.split(/\s*;\s+(?:E\s+)?/).map(anexosNomeDeQualificacao).filter(Boolean))].sort();
}

function anexosPartesDeTexto(texto) {
  const n = anexosTextoCessao(texto);
  if (!n) return { ok: false, cedentes: [], cessionarios: [] };
  const um = n.match(/DE UM LADO (.+?) DE ORA EM DIANTE CHAMAD/);
  const outro = n.match(/DE OUTRO LADO,? (.+?) DE ORA EM DIANTE DENOMINAD/);
  const cedentes = anexosNomesDeTrecho(um ? um[1] : "");
  const cessionarios = anexosNomesDeTrecho(outro ? outro[1] : "");
  return { ok: cedentes.length > 0 && cessionarios.length > 0, cedentes, cessionarios };
}

function anexosPartesNormalizadas(cedentes, cessionarios) {
  const ced = [...new Set((cedentes || []).map(anexosNormParte).filter((x) => x.length >= 5))].sort();
  const ces = [...new Set((cessionarios || []).map(anexosNormParte).filter((x) => x.length >= 5))].sort();
  return { ok: ced.length > 0 && ces.length > 0, cedentes: ced, cessionarios: ces };
}

async function anexosTextoPdf(buf, maxPages) {
  const pdfjsLib = window["pdfjs-dist/build/pdf"];
  if (!pdfjsLib || !buf) return "";
  const pdf = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
  try {
    const total = pdf.numPages || 1;
    const limite = maxPages || 2;
    const idxs = [];
    for (let i = 1; i <= Math.min(total, limite); i++) idxs.push(i);
    if (total > limite) idxs.push(total);
    let texto = "";
    for (let p = 0; p < idxs.length; p++) {
      const page = await pdf.getPage(idxs[p]);
      const content = await page.getTextContent();
      texto += (content.items || []).map((it) => it.str || "").join(" ") + "\n";
    }
    return texto;
  } finally {
    try { pdf.destroy(); } catch (e) {}
  }
}

function anexosTagEhTcd(tags) {
  return (tags || []).some((t) => {
    const n = anexosFoldTag(t);
    return n === "TCD" || /\bTCD\b/.test(n);
  });
}

function anexosIsoValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const dt = new Date(iso + "T12:00:00");
  const [y, m, d] = iso.split("-").map(Number);
  if (isNaN(dt.getTime()) || dt.getFullYear() !== y || dt.getMonth() + 1 !== m || dt.getDate() !== d) return "";
  if (y < 1990 || y > new Date().getFullYear() + 5) return "";
  return iso;
}

function anexosIsoDePartes(d, m, y) {
  const iso = String(y) + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  return anexosIsoValida(iso);
}

/** Data do acordo no texto do TCD. Ignora data de nascimento. */
function anexosDataAcordoTcd(texto, nomeArquivo) {
  const fold = anexosTextoCessao(texto);
  const meses = {
    JANEIRO: 1, FEVEREIRO: 2, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6,
    JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12
  };
  const perto = (idx, re, janela) => {
    const a = Math.max(0, idx - janela);
    const b = Math.min(fold.length, idx + 40);
    return re.test(fold.slice(a, b));
  };
  const marca = /\b(ACORDO|FIRMAD\w*|CELEBRAD\w*|ASSINAD\w*|NESTA DATA|DATA DO|TERMO DE CONFISSAO)\b/;
  const nasc = /\b(NASC\w*|DATA DE NASCIMENTO)\b/;
  const candidatos = [];
  const guarda = (idx, iso) => {
    if (!iso || perto(idx, nasc, 40)) return;
    let score = 1;
    if (perto(idx, marca, 90)) score += 100;
    candidatos.push({ iso, score, idx });
  };
  const reNum = /\b(0?[1-9]|[12]\d|3[01])[\/.\-](0?[1-9]|1[0-2])[\/.\-](\d{4})\b/g;
  let m;
  while ((m = reNum.exec(fold))) guarda(m.index, anexosIsoDePartes(m[1], m[2], m[3]));
  const reExt = /\b(0?[1-9]|[12]\d|3[01])\s+DE\s+(JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\s+DE\s+(\d{4})\b/g;
  while ((m = reExt.exec(fold))) guarda(m.index, anexosIsoDePartes(m[1], meses[m[2]], m[3]));
  const reIso = /\b(\d{4})[.\-](\d{2})[.\-](\d{2})\b/g;
  while ((m = reIso.exec(fold))) guarda(m.index, anexosIsoDePartes(m[3], m[2], m[1]));
  candidatos.sort((a, b) => b.score - a.score || b.idx - a.idx);
  if (candidatos.length && candidatos[0].score > 1) return candidatos[0].iso;
  const doNome = anexosDataAcordoTcdNome(nomeArquivo);
  if (doNome) return doNome;
  return candidatos.length ? candidatos[0].iso : "";
}

function anexosDataAcordoTcdNome(nome) {
  const fold = anexosTextoCessao(nome);
  const m = fold.match(/\b(0?[1-9]|[12]\d|3[01])[\/.\-](0?[1-9]|1[0-2])[\/.\-](\d{4})\b/);
  return m ? anexosIsoDePartes(m[1], m[2], m[3]) : "";
}

function anexosRotuloTcd(iso, ordem) {
  const br = anexosStoredToBr(iso);
  return br + " - " + ordem + "\u00ba TCD";
}

function anexosTcdJaNaUnidade() {
  const rows = AnexosState.contractAttachments || [];
  const datas = [];
  rows.forEach((a) => {
    const nome = String((a && (a.name || a.fileName)) || "");
    const desc = String((a && a.description) || "");
    const blob = desc + " " + nome;
    if (!/\bTCD\b/i.test(blob)) return;
    const iso = anexosDataAcordoTcd(nome, nome) || anexosDataAcordoTcd(desc, desc);
    if (iso && datas.indexOf(iso) < 0) datas.push(iso);
  });
  return datas;
}

function anexosAplicarRotulosTcd(files) {
  const tcds = (files || []).filter((f) => f && anexosTagEhTcd(f.tags) && f._tcdData);
  const datas = tcds.map((f) => f._tcdData).concat(anexosTcdJaNaUnidade());
  const ordem = [...new Set(datas)].sort();
  tcds.forEach((f) => {
    const n = ordem.indexOf(f._tcdData) + 1;
    f._tcdRotulo = n > 0 ? anexosRotuloTcd(f._tcdData, n) : "";
  });
}

async function anexosPrepararTcd(fileObj) {
  if (!fileObj || fileObj._tcdLendo || fileObj._tcdPronto) return;
  if (!anexosTagEhTcd(fileObj.tags)) return;
  fileObj._tcdLendo = true;
  try {
    let hash = "";
    let buf = null;
    if (fileObj.file && fileObj.file.size > 0) {
      buf = new Uint8Array(await fileObj.file.arrayBuffer());
      if (window.AnexosApp && typeof AnexosApp.sha256Arquivo === "function") {
        hash = await AnexosApp.sha256Arquivo(buf);
      }
    }
    let data = "";
    if (buf && String(fileObj.ext || "").toLowerCase() === "pdf") {
      data = anexosDataAcordoTcd(await anexosTextoPdf(buf, 4), fileObj.originalName || "");
    }
    if (!data) data = anexosDataAcordoTcdNome(fileObj.originalName || "");
    fileObj._arquivoHash = hash;
    fileObj._tcdData = data;
  } catch (e) {
    fileObj._tcdData = anexosDataAcordoTcdNome(fileObj.originalName || "");
  } finally {
    fileObj._tcdLendo = false;
    fileObj._tcdPronto = true;
    anexosAplicarRotulosTcd(AnexosState.files);
    if (window.AnexosApp && typeof AnexosApp.renderFilesList === "function") AnexosApp.renderFilesList();
    if (window.AnexosApp && typeof AnexosApp.checkCanSend === "function") AnexosApp.checkCanSend();
  }
}

async function anexosImagemCessao(fileObj, buf) {
  const ext = String(fileObj && fileObj.ext || "").toLowerCase();
  if (["jpg", "jpeg", "png"].includes(ext) && fileObj.base64) return fileObj.base64;
  const pdfjsLib = window["pdfjs-dist/build/pdf"];
  if (!pdfjsLib || !buf) return "";
  const pdf = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
  try {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.4 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    try { pdf.destroy(); } catch (e) {}
  }
}

async function anexosPartesCessaoOcr(imagem) {
  if (!imagem) return { ok: false, cedentes: [], cessionarios: [] };
  const res = await fetch(anexosApiUrl("/api/ocr/classify"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image_data: imagem, modo: "cessao-partes" })
  });
  const data = await res.json().catch(() => ({}));
  return anexosPartesNormalizadas(data.cedentes, data.cessionarios);
}

async function anexosPrepararComparacaoCessao(fileObj) {
  if (!fileObj || fileObj._cessaoLendo || fileObj._cessaoPronto) return;
  if (!anexosTagEhCessao(fileObj.tags)) return;
  fileObj._cessaoLendo = true;
  try {
    let hash = "";
    let buf = null;
    if (fileObj.file && fileObj.file.size > 0) {
      buf = new Uint8Array(await fileObj.file.arrayBuffer());
      if (window.AnexosApp && typeof AnexosApp.sha256Arquivo === "function") {
        hash = await AnexosApp.sha256Arquivo(buf);
        fileObj._arquivoHash = hash;
      }
    }
    let partes = { ok: false, cedentes: [], cessionarios: [] };
    if (buf && String(fileObj.ext || "").toLowerCase() === "pdf") {
      partes = anexosPartesDeTexto(await anexosTextoPdf(buf));
    }
    if (!partes.ok) {
      const imagem = await anexosImagemCessao(fileObj, buf);
      partes = await anexosPartesCessaoOcr(imagem);
    }
    fileObj._cessaoPartes = partes;
    fileObj._arquivoHash = hash;
    if (partes.ok) fileObj._cessaoChave = "p:" + partes.cedentes.join("|") + ">" + partes.cessionarios.join("|");
    else if (hash) fileObj._cessaoChave = "h:" + hash;
    else fileObj._cessaoChave = "n:" + String(fileObj.originalName || "") + ":" + String(fileObj.size || "");
  } catch (e) {
    fileObj._cessaoChave = fileObj._arquivoHash
      ? "h:" + fileObj._arquivoHash
      : "n:" + String(fileObj.originalName || "") + ":" + String(fileObj.size || "");
  } finally {
    fileObj._cessaoLendo = false;
    fileObj._cessaoPronto = true;
    if (window.AnexosApp && typeof AnexosApp.checkCanSend === "function") AnexosApp.checkCanSend();
  }
}

function anexosMatchTagMemory(fp) {
  const mem = AnexosState.tagMemory || [];
  if (!fp || !mem.length) return '';
  const key = String(fp.phraseKey || '');
  // 17/12/2026: sem texto lido não há como comparar: cor e formato da página sozinhos casavam qualquer A4.
  if (!key.trim()) return '';
  let best = null;
  let bestScore = 0;
  mem.forEach((m) => {
    if (!m.tag) return;
    let score = 0;
    const mk = String(m.phraseKey || '');
    let hit = 0;
    if (key && mk) {
      const a = new Set(key.split(' '));
      const b = mk.split(' ');
      hit = b.filter((w) => a.has(w)).length;
      score += hit * 2;
    }
    if (hit < 3) return;
    if (m.rejected) score -= 6;
    if (m.confirmed) score += 3;
    if (Number(m.hits) > 0) score += Math.min(3, Number(m.hits));
    if (fp.aspect && m.aspect && Math.abs(Number(fp.aspect) - Number(m.aspect)) < 0.15) score += 2;
    if (fp.colors && m.colors && fp.colors[0] && m.colors[0] && fp.colors[0] === m.colors[0]) score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  });
  if (best && bestScore >= 4) return anexosResolveActiveTag(best.tag);
  return '';
}

function anexosMarkAutoTagged(fileObj, tag) {
  if (!fileObj || !tag) return;
  fileObj.autoTagged = true;
  fileObj.autoTag = tag;
  fileObj.tagFeedback = 'pending';
}

function anexosFileNeedsTagConfirm(f) {
  return !!(f && f.autoTagged && f.tagFeedback === 'pending' && f.tags && f.tags[0] && String(f.tags[0]) === String(f.autoTag));
}

function anexosTituloNumber(bill, fallback) {
  if (!bill && fallback) return String(fallback);
  if (!bill) return '';
  const raw = bill.billReceivableId || bill.receivableBillId || bill.id
    || bill.number || bill.documentNumber || fallback;
  return raw != null && String(raw).trim() && String(raw) !== '—' ? String(raw).trim() : '';
}

function anexosTituloSlotHtml() {
  const t = AnexosState.tituloReceber;
  const n = t && t.number && t.number !== '—' ? String(t.number) : '';
  if (n) {
    return `<span title="Título a receber"><i data-lucide="receipt" style="width:15px;height:15px;color:var(--color-primary);"></i> Título ${anexosEsc(n)}</span>`;
  }
  if (AnexosState.activeContract) {
    return `<span id="anexos-titulo-slot"><span class="loading-spinner anexos-btn-spinner" aria-hidden="true"></span> Título…</span>`;
  }
  return '';
}

function anexosFmtMoney(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function anexosMapaLoadingHtml(label) {
  return '<div class="anexos-mapa-empty anexos-mapa-loading">'
    + '<div class="loading-spinner anexos-mapa-spinner" aria-hidden="true"></div>'
    + '<span id="anexos-mapa-load-text">' + anexosEsc(label) + '</span>'
    + '</div>';
}

function anexosLoadPhaseLabel() {
  return AnexosState.periodoLoadPhase === 'anexos' ? 'Analisando anexos' : 'Buscando vendas';
}

function anexosSetLoadPhase(phase) {
  AnexosState.periodoLoadPhase = phase;
  const el = document.getElementById('anexos-mapa-load-text');
  if (el) el.textContent = anexosLoadPhaseLabel();
}

function anexosSetCcLoading(on) {
  const btn = document.getElementById('anexos-btn-buscar-cc');
  if (btn) {
    btn.classList.toggle('is-loading', !!on);
    btn.disabled = !!(on || AnexosState.periodoOpen);
  }
  const unit = document.getElementById('anexos-unidade');
  if (unit) unit.disabled = !!(on || AnexosState.periodoOpen || !(AnexosState.unidades || []).length);
}

function anexosPatchCcDisplay(id, name) {
  const input = document.getElementById('anexos-cc');
  if (input && id) input.value = name ? `${id} - ${name}` : String(id);
  const pin = document.getElementById('anexos-contract-cc-name');
  if (pin) pin.textContent = name || id || '';
}

function anexosBuscarBtnHtml(loading, idleText) {
  return '<span class="anexos-buscar-slot">'
    + '<span class="anexos-buscar-idle"><i data-lucide="search" style="width:16px;height:16px;"></i> ' + idleText + '</span>'
    + '<span class="anexos-buscar-busy">Buscando<span class="anexos-dots"></span></span>'
    + '</span>';
}

function anexosBuildMapaHtml() {
  if (AnexosState.periodoMode || AnexosState.periodoOpen) {
    if (AnexosState.mapaLoading) return anexosMapaLoadingHtml(anexosLoadPhaseLabel());
    if (AnexosState.periodoMode) return anexosBuildPeriodoMapaHtml();
    return '<div class="anexos-mapa-empty">Informe o período e clique em Buscar vendas.</div>';
  }
  const units = AnexosState.unidades || [];
  if (AnexosState.mapaLoading || AnexosState.unidadesLoading) {
    return anexosMapaLoadingHtml(AnexosState.unidadesLoading ? 'Buscando vendas' : 'Analisando anexos');
  }
  if (!units.length) {
    return '<div class="anexos-mapa-empty">Busque o empreendimento para carregar o espelho de lotes.</div>';
  }
  const groups = {};
  units.forEach((u) => {
    const parsed = anexosParseUnitName(u.name);
    if (!groups[parsed.block]) groups[parsed.block] = [];
    groups[parsed.block].push({ u, parsed });
  });
  const blocks = Object.keys(groups).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  let html = '<div class="anexos-mapa-legend">'
    + '<span class="anexos-mapa-pill is-pendente">Com contrato · pendente</span>'
    + '<span class="anexos-mapa-pill is-enviado">Enviado (contrato atual)</span>'
    + '<span class="anexos-mapa-pill is-off">Sem contrato ativo</span>'
    + '<span class="anexos-mapa-pill is-sel">Selecionado</span>'
    + '</div>';
  html += '<div class="anexos-mapa-wrap">';
  blocks.forEach((block) => {
    html += `<div class="anexos-mapa-quadra"><div class="anexos-mapa-quadra-title">Quadra ${anexosEsc(block)}</div><div class="anexos-mapa-grid">`;
    groups[block]
      .sort((a, b) => String(a.parsed.lot).localeCompare(String(b.parsed.lot), undefined, { numeric: true }))
      .forEach(({ u, parsed }) => {
        const meta = AnexosState.mapaMeta[String(u.id)] || {};
        const selected = String(AnexosState.selectedUnidade) === String(u.id);
        const active = !!meta.active;
        const sent = active && Array.isArray(meta.sentTags) && meta.sentTags.length > 0;
        let cls = 'anexos-mapa-tile';
        let title = u.name || '';
        if (!active) {
          cls += ' is-off';
          title += ' — sem contrato ativo';
        } else if (sent) {
          cls += ' is-enviado';
          title += ` — enviado (CV ${meta.contractNumber || meta.contractId})`;
        } else {
          cls += ' is-pendente';
          title += ` — pendente (CV ${meta.contractNumber || meta.contractId})`;
        }
        if (selected) cls += ' is-sel';
        const disabled = active ? '' : 'disabled';
        const onclick = active ? `AnexosApp.selecionarUnidade('${String(u.id).replace(/'/g, '')}')` : '';
        const statusLabel = !active ? 'Indisponível' : (sent ? 'Enviado' : 'Pendente');
        html += `<button type="button" class="${cls}" data-unit-id="${anexosEsc(u.id)}" title="${anexosEsc(title)}" ${disabled} onclick="${onclick}">`
          + `<span class="anexos-mapa-lot">${anexosEsc(parsed.lot)}</span>`
          + `<span class="anexos-mapa-name">${anexosEsc(parsed.label)}</span>`
          + `<span class="anexos-mapa-status">${statusLabel}</span>`
          + `</button>`;
      });
    html += '</div></div>';
  });
  html += '</div>';
  const clickable = units.filter((u) => (AnexosState.mapaMeta[String(u.id)] || {}).active).length;
  const enviados = units.filter((u) => {
    const m = AnexosState.mapaMeta[String(u.id)] || {};
    return m.active && m.sentTags && m.sentTags.length;
  }).length;
  html += `<div class="anexos-mapa-foot">${clickable} lotes com contrato ativo · ${enviados} com envio no contrato atual · clique para taguear</div>`;
  return html;
}

function anexosBuildPeriodoMapaHtml() {
  const groups = AnexosState.periodoMapa || [];
  if (!groups.length) {
    const skippedEmpty = Number(AnexosState.periodoSkippedIncorp) || 0;
    return `<div class="anexos-mapa-empty">Nenhuma venda pendente de anexo no período.${skippedEmpty ? ` ${skippedEmpty} lote(s) de incorporação foram ocultados (só lotes próprios entram).` : ''}</div>`;
  }
  let html = '<div class="anexos-mapa-legend">'
    + '<span class="anexos-mapa-pill is-pendente">Pendente de envio</span>'
    + '<span class="anexos-mapa-pill is-enviado">Já enviado</span>'
    + '<span class="anexos-mapa-pill is-sel">Selecionado</span>'
    + '</div>';
  html += '<div class="anexos-mapa-wrap">';
  groups.forEach((emp) => {
    html += `<div class="anexos-mapa-quadra"><div class="anexos-mapa-quadra-title">${anexosEsc(emp.enterpriseId)} — ${anexosEsc(emp.enterpriseName || '')}</div><div class="anexos-mapa-grid">`;
    (emp.units || []).forEach((u) => {
      const meta = AnexosState.mapaMeta[String(u.id)] || {};
      const selected = String(AnexosState.selectedUnidade) === String(u.id) && String(AnexosState.cc) === String(emp.enterpriseId);
      const sent = Array.isArray(meta.sentTags) && meta.sentTags.length > 0;
      let cls = 'anexos-mapa-tile ' + (sent ? 'is-enviado' : 'is-pendente');
      if (selected) cls += ' is-sel';
      const parsed = anexosParseUnitName(u.name);
      html += `<button type="button" class="${cls}" data-unit-id="${anexosEsc(u.id)}" data-enterprise-id="${anexosEsc(emp.enterpriseId)}" title="${anexosEsc(u.name)}" onclick="AnexosApp.selecionarUnidadePeriodo('${String(emp.enterpriseId).replace(/'/g, '')}','${String(u.id).replace(/'/g, '')}')">`
        + `<span class="anexos-mapa-lot">${anexosEsc(parsed.lot)}</span>`
        + `<span class="anexos-mapa-name">${anexosEsc(parsed.label)}</span>`
        + `<span class="anexos-mapa-status">${sent ? 'Enviado' : 'Pendente'}</span>`
        + `</button>`;
    });
    html += '</div></div>';
  });
  html += '</div>';
  const total = groups.reduce((n, g) => n + (g.units || []).length, 0);
  const skipped = Number(AnexosState.periodoSkippedIncorp) || 0;
  html += `<div class="anexos-mapa-foot">${groups.length} empreendimento(s) · ${total} unidade(s) no período${skipped ? ` · ${skipped} lote(s) de incorporação ocultados` : ''}</div>`;
  return html;
}

function anexosEsc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function anexosPdfPageThumb(src, maxEdge) {
  const pdfjsLib = window['pdfjs-dist/build/pdf'];
  if (!pdfjsLib || !src) return '';
  const isFile = typeof Blob !== 'undefined' && src instanceof Blob;
  const url = isFile ? URL.createObjectURL(src) : String(src);
  try {
    const pdf = await pdfjsLib.getDocument(url).promise;
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const edge = maxEdge || 280;
    const scale = edge / Math.max(base.width, base.height);
    const viewport = page.getViewport({ scale: Math.min(Math.max(scale, 0.2), 1.4) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.82);
  } finally {
    if (isFile) URL.revokeObjectURL(url);
  }
}

async function anexosEnsurePdfThumb(fileObj) {
  if (!fileObj || fileObj.thumbUrl) return (fileObj && fileObj.thumbUrl) || '';
  if (String(fileObj.ext || '').toLowerCase() !== 'pdf') return '';
  const src = (fileObj.file instanceof Blob && fileObj.file.size) ? fileObj.file : fileObj.previewUrl;
  if (!src) return '';
  try {
    fileObj.thumbUrl = await anexosPdfPageThumb(src, 280);
  } catch (e) {
    fileObj.thumbUrl = '';
  }
  return fileObj.thumbUrl || '';
}

/** Fila serial de thumbs PDF — paralelo com pdf.js congelava a aba. */
function anexosEnqueuePdfThumb(fileObj) {
  if (!fileObj || fileObj.thumbUrl || fileObj._thumbQueued || fileObj._thumbPending) return;
  if (String(fileObj.ext || '').toLowerCase() !== 'pdf') return;
  if (!(fileObj.file || fileObj.previewUrl)) return;
  fileObj._thumbQueued = true;
  AnexosState._thumbQueue = AnexosState._thumbQueue || [];
  AnexosState._thumbQueue.push(fileObj);
  anexosDrainThumbQueue();
}

async function anexosDrainThumbQueue() {
  if (AnexosState._thumbBusy) return;
  AnexosState._thumbBusy = true;
  try {
    while ((AnexosState._thumbQueue || []).length) {
      const f = AnexosState._thumbQueue.shift();
      if (!f || f.thumbUrl) continue;
      f._thumbPending = true;
      try {
        await anexosEnsurePdfThumb(f);
      } catch (e) {}
      f._thumbPending = false;
      f._thumbQueued = false;
      try {
        const row = document.querySelector(`.anexos-file-row [data-file-id="${f.id}"]`)
          || document.querySelector(`.anexos-file-row[data-file-id="${f.id}"]`);
        if (f.thumbUrl && row) {
          const thumb = row.querySelector('.anexos-file-thumb') || row.closest('.anexos-file-row')?.querySelector('.anexos-file-thumb');
          // fallback: re-render leve só se necessário
        }
        // Atualiza só se a lista ainda mostra este arquivo sem thumb
        const listEl = document.getElementById('anexos-files-list');
        if (listEl && f.thumbUrl && listEl.innerHTML.indexOf(f.id) !== -1 && !listEl.querySelector(`img[src="${f.thumbUrl}"]`)) {
          if (window.AnexosApp && typeof AnexosApp.renderFilesList === 'function') {
            AnexosApp.renderFilesList({ skipThumbEnqueue: true });
          }
        }
      } catch (e) {}
      await new Promise((r) => setTimeout(r, 40));
    }
  } finally {
    AnexosState._thumbBusy = false;
  }
}

function anexosThumbHtml(fileObj) {
  const id = anexosEsc(fileObj.id);
  const imgSrc = fileObj.thumbUrl || (['jpg', 'jpeg', 'png'].includes(String(fileObj.ext || '').toLowerCase()) ? fileObj.previewUrl : '');
  const click = `onclick="event.preventDefault();event.stopPropagation();AnexosApp.openFilePreview('${id}')"`;
  if (imgSrc) {
    return `<button type="button" ${click} title="Clique para visualizar" class="anexos-file-thumb" data-file-id="${id}" style="border:none;padding:0;cursor:pointer;background:transparent;">
      <img src="${imgSrc}" alt="Pré-visualização">
    </button>`;
  }
  return `<button type="button" ${click} title="Clique para visualizar" class="anexos-file-thumb anexos-file-thumb--empty" data-file-id="${id}" style="cursor:pointer;">
    <i data-lucide="file" style="width:28px;height:28px;color:#94a3b8"></i>
    <span style="font-size:0.62rem;color:#64748b;margin-top:2px;">Abrir</span>
  </button>`;
}

/** Usado pelo Compromissário: baixa CONTRATO/DISTRATO da unidade ou do contrato no Sienge (Assistente + IntegrA). */
async function anexosFetchTermoBlobForContract(contract) {
  if (!contract) return null;
  const op = String(contract._operationType || 'Venda').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  const termo = op === 'DISTRATO' ? 'DISTRATO' : (op.startsWith('CESS') ? 'CESSAO' : 'CONTRATO');
  const wantTag = termo === 'CESSAO' ? 'CESSÃO' : termo;
  const unit = (contract.salesContractUnits && contract.salesContractUnits[0]) || {};
  const unitId = unit.id || unit.unitId || contract.unitId;
  const enterpriseId = String(contract.enterpriseId || '').trim();
  const contractId = String(contract.id || '').trim();
  const auth = typeof getBasicAuthHeader === 'function' ? getBasicAuthHeader() : '';

  // 1) Cópia guardada pelo Integra no envio (o Sienge não devolve anexos de unidade).
  let preferredName = '';
  const envios = enterpriseId ? await anexosLoadMapaEnvios(enterpriseId) : {};
  const idsContrato = [contract.id, contract.contractId, contract.salesContractId, contract.receivableBillId]
    .map((v) => String(v == null ? '' : v).trim()).filter((v) => v && !v.startsWith('cessao-') && !v.startsWith('troca-'));
  const nomeUnidade = anexosNormName(String(contract._unitName || unit.name || contract.unitName || '').replace(/-/g, ' '));
  const doTermo = Object.values(envios || {})
    .filter((r) => r && anexosTagTermo(r.tag) === termo)
    .sort((a, b) => String(b.sentAt || '').localeCompare(String(a.sentAt || '')));
  const rec = doTermo.find((r) => idsContrato.includes(String(r.contractId || '').trim()))
    || (nomeUnidade ? doTermo.find((r) => anexosNormName(String(r.unitName || '').replace(/-/g, ' ')) === nomeUnidade) : null);
  if (rec && rec.fileName) preferredName = String(rec.fileName);
  if (rec && rec.storagePath) {
    try {
      const fc = window.firebaseCollections;
      const url = await fc.getDownloadURL(fc.ref(window.firebaseStorage, rec.storagePath));
      const r = await fetch(url);
      if (r.ok) {
        const blob = await r.blob();
        return new File([blob], preferredName || `${termo}-${rec.contractId || contractId}.pdf`, { type: blob.type || 'application/pdf' });
      }
    } catch (e) {
      console.warn('[Anexos] cópia do termo no Integra', rec.storagePath, e);
    }
  }

  const listPath = async (path) => {
    try {
      const res = await fetch(anexosApiUrl(`/sienge-proxy${path}`), {
        headers: { Authorization: auth, Accept: 'application/json' }
      });
      if (!res.ok) return [];
      const data = await res.json();
      const rows = data.results || data || [];
      return Array.isArray(rows) ? rows : [];
    } catch (e) {
      return [];
    }
  };

  const [unitRows, contractRows] = await Promise.all([
    unitId ? listPath(`/units/${encodeURIComponent(unitId)}/attachments`) : Promise.resolve([]),
    contractId && !contractId.startsWith('troca-')
      ? listPath(`/sales-contracts/${encodeURIComponent(contractId)}/attachments`)
      : Promise.resolve([])
  ]);

  const tagged = [];
  unitRows.forEach((a) => tagged.push(Object.assign({}, a, { _dlBase: `/units/${encodeURIComponent(unitId)}/attachments` })));
  contractRows.forEach((a) => tagged.push(Object.assign({}, a, { _dlBase: `/sales-contracts/${encodeURIComponent(contractId)}/attachments` })));
  if (!tagged.length) return null;

  const tagOf = (a) => {
    const desc = String(a.description || a.name || a.fileName || '').toUpperCase();
    if (desc.includes('DISTRATO')) return 'DISTRATO';
    if (desc.includes('CONTRATO')) return 'CONTRATO';
    return '';
  };
  let candidates = tagged.filter((a) => tagOf(a) === wantTag);
  if (!candidates.length) {
    candidates = tagged.filter((a) => String(a.description || a.name || '').toUpperCase().includes(wantTag));
  }
  if (!candidates.length) return null;

  if (preferredName) {
    const stem = preferredName.replace(/\.[^.]+$/, '');
    const hit = candidates.find((a) => String(a.name || a.fileName || '').includes(stem));
    if (hit) candidates = [hit, ...candidates.filter((x) => x !== hit)];
  }
  candidates.sort((a, b) => String(b.uploadDate || b.createdAt || b.description || '').localeCompare(String(a.uploadDate || a.createdAt || a.description || '')));
  const att = candidates[0];
  const attId = anexosAttId(att) || att.attachmentid || att.attachmentId || att.id;
  if (!attId) return null;
  // Contrato de venda: o download é GET .../attachments/{id} (o "/file" responde 404). Mantém as duas formas.
  let fileRes = null;
  for (const sufixo of ['', '/file']) {
    try {
      const r = await fetch(anexosApiUrl(`/sienge-proxy${att._dlBase}/${attId}${sufixo}`), {
        headers: { Authorization: auth }
      });
      const tipo = String(r.headers.get('content-type') || '');
      if (r.ok && !/json|text\/html/i.test(tipo)) { fileRes = r; break; }
    } catch (e) {}
  }
  if (!fileRes) return null;
  const blob = await fileRes.blob();
  const fileName = preferredName || att.name || att.fileName || `${wantTag}-${contractId}.pdf`;
  return new File([blob], fileName, { type: blob.type || 'application/pdf' });
}

window.anexosFindSiengeUnitId = anexosFindSiengeUnitId;
window.anexosFetchTermoBlobForContract = anexosFetchTermoBlobForContract;
window.anexosLoadMapaEnvios = anexosLoadMapaEnvios;
window.anexosSoftRender = anexosSoftRender;
window.anexosPatchMapaTilesFromMeta = anexosPatchMapaTilesFromMeta;

// --- RENDERIZAÇÃO DA INTERFACE ---

/** Lucide só no container do assistente — nunca no documento inteiro (mapa com 200+ ícones travava a aba). */
function anexosCreateIcons(scopeEl) {
  if (!window.lucide || typeof lucide.createIcons !== 'function') return;
  try {
    const root = scopeEl || document.getElementById(window.anexosTargetId || 'anexos-root');
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll('[data-lucide]')).filter((el) => {
      return !el.closest('.anexos-mapa-wrap') && !el.closest('.anexos-mapa-grid');
    });
    if (nodes.length) lucide.createIcons({ nodes });
  } catch (e) {
    try { lucide.createIcons(); } catch (e2) {}
  }
}

/** Atualiza só o estado de loading / botão Baixar — sem reconstruir o módulo. */
function anexosPatchLoadingUi() {
  if (window.anexosTargetId === 'anexos-cliente-root') return;
  const loading = !!AnexosState.loadingUnidadeAnexos;
  const cardBody = document.querySelector('.anexos-upload-card .card-body');
  let banner = document.querySelector('.anexos-unidade-loading');
  if (loading && cardBody && !banner) {
    banner = document.createElement('div');
    banner.className = 'anexos-unidade-loading';
    banner.style.cssText = 'margin:0 0 14px;padding:12px 14px;border:1px solid #bbf7d0;background:#ecfdf5;border-radius:8px;color:#065f46;font-weight:600;font-size:0.9rem;display:flex;align-items:center;gap:8px;';
    banner.innerHTML = '<i data-lucide="loader-circle" style="width:18px;height:18px;"></i> Carregando anexos da unidade…';
    cardBody.insertBefore(banner, cardBody.firstChild);
    anexosCreateIcons(banner);
  } else if (!loading && banner) {
    banner.remove();
  }

  const actions = document.getElementById('anexos-contract-actions');
  if (!actions || !AnexosState.activeContract) return;
  if (loading) {
    actions.innerHTML = '<span style="color:var(--color-primary);font-size:0.9rem;font-weight:600;">Verificando anexos…</span>';
    return;
  }
  const nAtt = (AnexosState.contractAttachments || []).length;
  const nFiles = (AnexosState.files || []).length;
  const imported = AnexosState.importedContracts.has(AnexosState.activeContract.id) && nFiles > 0;
  if (nAtt > 0 && imported) {
    actions.innerHTML = `<span class="anexos-imported-badge"><i data-lucide="check-circle" style="width:16px;"></i> ${nFiles} na lista · <button type="button" class="btn btn-outline anexos-ctrl" style="padding:2px 8px;font-size:0.75rem;margin-left:6px;" onclick="AnexosApp.importarAnexosDoContrato({ force: true, skipOcr: true })">Baixar de novo</button></span>`;
  } else if (nAtt > 0) {
    actions.innerHTML = `<button type="button" class="btn btn-outline anexos-ctrl" style="padding:0 14px;font-weight:600;border-color:var(--color-primary);color:var(--color-primary);display:inline-flex;align-items:center;gap:6px;" onclick="AnexosApp.importarAnexosDoContrato({ force: true, skipOcr: true })"><i data-lucide="download" style="width:16px;"></i> Baixar ${nAtt} Anexos</button>`;
  } else {
    actions.innerHTML = '<span style="color:var(--color-text-muted);font-size:0.9rem;">Nenhum anexo no contrato</span>';
  }
  anexosCreateIcons(actions);
}

/**
 * Soft render: debounced. Durante “Verificando anexos”, só faz patch leve
 * (full rebuild no meio do fetch congelava a aba com mapa grande + lucide).
 */
function anexosSoftRender(opts) {
  const forceFull = !!(opts && opts.forceFull);
  if (AnexosState.loadingUnidadeAnexos && !forceFull) {
    const hasContractUi = !!document.getElementById('anexos-contract-info');
    if (hasContractUi || !AnexosState.activeContract) {
      anexosPatchLoadingUi();
      if (AnexosState.selectedUnidade) anexosPatchMapaSelection(AnexosState.selectedUnidade);
      return;
    }
  }
  if (AnexosState._softRenderTimer) {
    clearTimeout(AnexosState._softRenderTimer);
    AnexosState._softRenderTimer = null;
  }
  const run = () => {
    AnexosState._softRenderTimer = null;
    const keepMap = !!(AnexosState.mapaUnidades || AnexosState.periodoMode || AnexosState.periodoOpen)
      && AnexosState.contexto !== 'Cliente';
    renderAnexosModule(keepMap ? { preserveMapa: true } : undefined);
  };
  if (forceFull) {
    run();
    return;
  }
  AnexosState._softRenderTimer = setTimeout(run, 50);
}

function anexosPatchMapaSelection(unitId) {
  const panel = document.getElementById('anexos-mapa-panel');
  if (!panel) return;
  panel.querySelectorAll('.anexos-mapa-tile.is-sel').forEach((el) => el.classList.remove('is-sel'));
  if (!unitId) return;
  const id = String(unitId);
  let btn = null;
  try {
    btn = panel.querySelector(`.anexos-mapa-tile[data-unit-id="${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`);
  } catch (e) {
    btn = Array.from(panel.querySelectorAll('.anexos-mapa-tile[data-unit-id]'))
      .find((el) => String(el.getAttribute('data-unit-id')) === id) || null;
  }
  if (btn) btn.classList.add('is-sel');
}

/** Atualiza status dos tiles sem reconstruir o HTML do mapa (evita freeze em 200+ lotes). */
function anexosPatchMapaTilesFromMeta() {
  const panel = document.getElementById('anexos-mapa-panel');
  if (!panel || !AnexosState.mapaUnidades) return;
  const tiles = panel.querySelectorAll('.anexos-mapa-tile[data-unit-id]');
  if (!tiles.length) return;
  let clickable = 0;
  let enviados = 0;
  tiles.forEach((btn) => {
    const uid = btn.getAttribute('data-unit-id');
    const meta = AnexosState.mapaMeta[String(uid)] || {};
    const active = !!meta.active;
    const sent = active && Array.isArray(meta.sentTags) && meta.sentTags.length > 0;
    btn.classList.remove('is-off', 'is-enviado', 'is-pendente');
    if (!active) {
      btn.classList.add('is-off');
      btn.disabled = true;
      btn.removeAttribute('onclick');
      const st = btn.querySelector('.anexos-mapa-status');
      if (st) st.textContent = 'Indisponível';
    } else {
      clickable += 1;
      if (sent) enviados += 1;
      btn.classList.add(sent ? 'is-enviado' : 'is-pendente');
      btn.disabled = false;
      btn.setAttribute('onclick', `AnexosApp.selecionarUnidade('${String(uid).replace(/'/g, '')}')`);
      const st = btn.querySelector('.anexos-mapa-status');
      if (st) st.textContent = sent ? 'Enviado' : 'Pendente';
    }
  });
  const foot = panel.querySelector('.anexos-mapa-foot');
  if (foot && !(AnexosState.periodoMode || AnexosState.periodoOpen)) {
    foot.textContent = `${clickable} lotes com contrato ativo · ${enviados} com envio no contrato atual · clique para taguear`;
  }
  anexosPatchMapaSelection(AnexosState.selectedUnidade);
}

function renderAnexosModule(opts) {
  if (AnexosState._renderBusy) {
    AnexosState._renderQueued = true;
    // Sem opts = render completo; preserveMapa só se ninguém pediu full rebuild
    if (!opts) AnexosState._renderQueuedOpts = null;
    else if (!AnexosState._renderQueuedOpts) AnexosState._renderQueuedOpts = opts;
    return;
  }
  AnexosState._renderBusy = true;
  AnexosState._renderQueued = false;
  if (opts == null) opts = AnexosState._renderQueuedOpts || null;
  AnexosState._renderQueuedOpts = null;
  try {
  const targetId = window.anexosTargetId || 'anexos-root';
  const root = document.getElementById(targetId);
  if (!root) return;

  const isModal = targetId === 'anexos-cliente-root';
  const preserveMapa = !!(opts && opts.preserveMapa)
    && AnexosState.contexto !== 'Cliente'
    && !!(AnexosState.mapaUnidades || AnexosState.periodoMode || AnexosState.periodoOpen);
  let savedMapa = null;
  if (preserveMapa) {
    const existing = document.getElementById('anexos-mapa-panel');
    if (existing && existing.querySelector('.anexos-mapa-wrap, .anexos-mapa-empty, .anexos-mapa-loading')) {
      savedMapa = existing;
    }
  }

  const ccDisplay = AnexosState.cc
    ? (AnexosState.ccName ? `${AnexosState.cc} - ${AnexosState.ccName}` : AnexosState.cc)
    : '';

  const mapaBodyHtml = savedMapa
    ? ''
    : ((AnexosState.mapaUnidades || AnexosState.periodoMode || AnexosState.periodoOpen) && AnexosState.contexto !== 'Cliente'
      ? anexosBuildMapaHtml()
      : '');

  root.innerHTML = `
    <div class="anexos-container">
      ${isModal ? '' : `
      <div class="anexos-id-card">
        <div class="anexos-id-toolbar">
          <div class="anexos-contexto-group" role="radiogroup" aria-label="Destino do documento">
            <label class="anexos-contexto-opt">
              <input type="radio" name="anexos-contexto" value="Unidade" onchange="AnexosApp.setContexto(this.value)" ${AnexosState.contexto === 'Unidade' ? 'checked' : ''}> Só Unidade
            </label>
            <label class="anexos-contexto-opt">
              <input type="radio" name="anexos-contexto" value="Cliente" onchange="AnexosApp.setContexto(this.value)" ${AnexosState.contexto === 'Cliente' ? 'checked' : ''}> Só Cliente
            </label>
            <label class="anexos-contexto-opt">
              <input type="radio" name="anexos-contexto" value="Ambos" onchange="AnexosApp.setContexto(this.value)" ${AnexosState.contexto === 'Ambos' ? 'checked' : ''}> Ambos
            </label>
          </div>
          <div class="anexos-toolbar-actions">
            <button type="button" class="btn btn-outline anexos-ctrl" onclick="AnexosApp.solicitarTag()">
              <i data-lucide="tag" style="width:16px;"></i> Solicitar Nova TAG
            </button>
            ${AnexosState.contexto !== 'Cliente' ? `
            <button type="button" class="btn btn-outline anexos-ctrl anexos-btn-periodo" onclick="AnexosApp.togglePeriodoPanel()">
              <i data-lucide="calendar-range" style="width:16px;"></i> Vendas do período
            </button>` : ''}
            <button type="button" class="btn btn-secondary anexos-ctrl" onclick="AnexosApp.resetAndRender()" style="background:#f97316;border:none;color:#fff;font-weight:600;padding:0 14px;display:inline-flex;align-items:center;gap:6px;">
              <i data-lucide="refresh-cw" style="width: 16px;"></i> Limpar Campos
            </button>
          </div>
        </div>

        ${AnexosState.periodoOpen && AnexosState.contexto !== 'Cliente' ? `
        <div class="anexos-periodo-bar">
          <label>Início <input type="date" id="anexos-periodo-ini" value="${AnexosState.periodoStart || ''}" onchange="AnexosState.periodoStart=this.value"></label>
          <label>Fim <input type="date" id="anexos-periodo-fim" value="${AnexosState.periodoEnd || ''}" onchange="AnexosState.periodoEnd=this.value"></label>
          <button type="button" class="btn btn-primary anexos-ctrl anexos-buscar-btn ${AnexosState.mapaLoading ? 'is-loading' : ''}" onclick="AnexosApp.buscarVendasPeriodo()" ${AnexosState.mapaLoading ? 'disabled' : ''}>
            ${anexosBuscarBtnHtml(AnexosState.mapaLoading, 'Buscar vendas')}
          </button>
          <button type="button" class="btn btn-outline anexos-ctrl" onclick="AnexosApp.fecharPeriodoMode()">Fechar período</button>
        </div>` : ''}

        <div class="anexos-filters-grid ${AnexosState.contexto === 'Cliente' ? 'is-cliente' : 'is-unidade'} ${AnexosState.periodoOpen ? 'is-periodo-locked' : ''}">
          ${AnexosState.contexto !== 'Cliente' ? `
            <div class="form-group anexos-field" style="margin:0;">
              <label for="anexos-cc">Centro de Custo (Empreendimento)</label>
              <div class="anexos-cc-combo">
                <div id="anexos-cc-slot" data-cc-display="${String(ccDisplay).replace(/"/g, '&quot;')}" style="flex:1;min-width:0;">
                  ${window.MlSelectUnico ? '' : `<input type="text" id="anexos-cc" class="form-control anexos-ctrl" placeholder="${AnexosState.periodoOpen ? 'Clique no lote do mapa abaixo…' : 'Digite ID, nome ou escolha na lista...'}"
                  value="${String(ccDisplay).replace(/"/g, '&quot;')}"
                  ${AnexosState.periodoOpen ? 'disabled' : ''}
                  onfocus="AnexosApp.openCostCenterList()"
                  oninput="AnexosApp.handleCostCenterAutocomplete(this.value)"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();AnexosApp.buscarUnidades();}"
                  autocomplete="off" style="width:100%;">`}
                </div>
                <button type="button" class="btn btn-primary anexos-ctrl anexos-buscar-btn anexos-buscar-btn-cc ${AnexosState.unidadesLoading ? 'is-loading' : ''}" id="anexos-btn-buscar-cc" onclick="AnexosApp.buscarUnidades()" ${AnexosState.periodoOpen || AnexosState.unidadesLoading ? 'disabled' : ''}>
                  ${anexosBuscarBtnHtml(AnexosState.unidadesLoading, 'Buscar')}
                </button>
                <div id="anexos-cc-suggestions" class="anexos-cc-suggestions" style="display:none;"></div>
              </div>
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>Selecione a Unidade</label>
              <select id="anexos-unidade" class="form-control anexos-ctrl" onchange="AnexosApp.selecionarUnidade(this.value)" ${AnexosState.periodoOpen || !AnexosState.unidades.length ? 'disabled' : ''}>
                <option value="">${AnexosState.periodoOpen ? 'Clique no lote do mapa abaixo…' : 'Selecione uma unidade...'}</option>
                ${AnexosState.unidades.map(u => `<option value="${u.id}" ${AnexosState.selectedUnidade == u.id ? 'selected' : ''}>${u.name}</option>`).join('')}
              </select>
              <div id="anexos-unidade-loading" style="display:none;font-size:12px;color:var(--color-primary);margin-top:4px;">Carregando unidades...</div>
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>Data Global do Documento</label>
              ${anexosDateFieldHtml({ textId: "anexos-data", pickerId: "anexos-data-picker", stored: AnexosState.dataDocumento })}
            </div>
          ` : `
            <div class="form-group anexos-field" style="margin:0;">
              <label>ID Cliente</label>
              <input type="text" id="anexos-cli-id" class="form-control anexos-ctrl" placeholder="Ex.: 12275"
                value="${anexosEsc(AnexosState.clienteBuscaId || AnexosState.idCliente || '')}"
                oninput="AnexosState.clienteBuscaId=this.value.replace(/[^0-9]/g,'')"
                onkeydown="if(event.key==='Enter'){event.preventDefault();AnexosApp.buscarCliente();}">
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>CPF/CNPJ</label>
              <input type="text" id="anexos-cli-doc" class="form-control anexos-ctrl" placeholder="000.000.000-00"
                value="${anexosEsc(AnexosState.clienteBuscaDoc || '')}"
                oninput="if(window.maskCpfCnpj)maskCpfCnpj(this);AnexosState.clienteBuscaDoc=this.value"
                onkeydown="if(event.key==='Enter'){event.preventDefault();AnexosApp.buscarCliente();}">
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>Data Global do Documento</label>
              ${anexosDateFieldHtml({ textId: "anexos-data", pickerId: "anexos-data-picker", stored: AnexosState.dataDocumento })}
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>Nome do Cliente</label>
              <input type="text" id="anexos-cli-nome" class="form-control anexos-ctrl" placeholder="Digite para buscar..." autocomplete="off"
                value="${anexosEsc(AnexosState.clienteBuscaNome || '')}"
                oninput="AnexosState.clienteBuscaNome=this.value;AnexosApp.sugerirCliente('nome', this.value)"
                onkeydown="if(event.key==='Enter'){event.preventDefault();AnexosApp.buscarCliente();}">
              <div id="anexos-dd-nome" class="anexos-cli-suggest"></div>
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>Telefone</label>
              <input type="text" id="anexos-cli-tel" class="form-control anexos-ctrl" placeholder="Digite para buscar..." autocomplete="off"
                value="${anexosEsc(AnexosState.clienteBuscaTel || '')}"
                oninput="AnexosApp.onClienteTelInput(this)"
                onkeydown="if(event.key==='Enter'){event.preventDefault();AnexosApp.buscarCliente();}">
              <div id="anexos-dd-tel" class="anexos-cli-suggest"></div>
            </div>
            <div class="form-group anexos-field" style="margin:0;">
              <label>E-mail</label>
              <div class="anexos-cli-search-actions">
                <input type="text" id="anexos-cli-email" class="form-control anexos-ctrl" placeholder="Digite para buscar..." autocomplete="off"
                  value="${anexosEsc(AnexosState.clienteBuscaEmail || '')}"
                  oninput="AnexosState.clienteBuscaEmail=this.value;AnexosApp.sugerirCliente('email', this.value)"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();AnexosApp.buscarCliente();}"
                  style="flex:1;min-width:0;">
                <button type="button" class="btn btn-primary anexos-ctrl anexos-buscar-btn" onclick="AnexosApp.buscarCliente()" style="flex-shrink:0;">
                  <i data-lucide="search" style="width:16px;"></i> Buscar
                </button>
              </div>
              <div id="anexos-dd-email" class="anexos-cli-suggest"></div>
            </div>
          `}
        </div>

        ${AnexosState.contexto !== 'Cliente' && !AnexosState.periodoOpen && AnexosState.ccConfirmado ? `
        <label class="moura-switch anexos-mapa-flag">
          <input type="checkbox" ${AnexosState.mapaUnidades ? 'checked' : ''} onchange="AnexosApp.setMapaUnidades(this.checked)">
          <span class="moura-switch-track" aria-hidden="true"></span>
          <span class="moura-switch-text">Mapa de unidades (espelho)</span>
        </label>` : ''}

        ${AnexosState.activeContract || AnexosState.idCliente ? `
        <div class="anexos-contract-info" id="anexos-contract-info">
          <div class="anexos-contract-meta">
            <span class="anexos-contract-label">Informações do contrato</span>
            <div class="anexos-contract-line">
              ${AnexosState.activeContract || AnexosState.idCliente ? `
                <span><i data-lucide="user" style="width:15px;height:15px;color:var(--color-primary);"></i>
                  ${AnexosState.idCliente ? AnexosState.idCliente + ' - ' : ''}${AnexosState.activeContract ? AnexosState.activeContract.customerName : (AnexosState.clienteNome || 'Cliente')}
                </span>` : ''}
              ${AnexosState.ccName || AnexosState.cc ? `
              <span><i data-lucide="map-pin" style="width:15px;height:15px;color:var(--color-primary);"></i>
                <span id="anexos-contract-cc-name">${anexosEsc(AnexosState.ccName || AnexosState.cc)}</span>
              </span>` : ''}
              ${AnexosState.activeContract ? `<span><i data-lucide="file-text" style="width:15px;height:15px;color:var(--color-primary);"></i> ${AnexosState.activeContract.contractNumber}</span>` : ''}
              ${AnexosState.activeContract && AnexosState.activeContract.contractDate ? `<span><i data-lucide="calendar" style="width:15px;height:15px;color:var(--color-primary);"></i> ${AnexosState.activeContract.contractDate}</span>` : ''}
              ${AnexosState.activeContract ? anexosTituloSlotHtml() : ''}
            </div>
          </div>
          <div class="anexos-contract-side" id="anexos-contract-actions">
            ${AnexosState.activeContract ? (
              AnexosState.loadingUnidadeAnexos
                ? `<span style="color:var(--color-primary);font-size:0.9rem;font-weight:600;">Verificando anexos…</span>`
                : (AnexosState.contractAttachments.length > 0
                ? (AnexosState.importedContracts.has(AnexosState.activeContract.id) && AnexosState.files.length
                  ? `<span class="anexos-imported-badge"><i data-lucide="check-circle" style="width:16px;"></i> ${AnexosState.files.length} na lista · <button type="button" class="btn btn-outline anexos-ctrl" style="padding:2px 8px;font-size:0.75rem;margin-left:6px;" onclick="AnexosApp.importarAnexosDoContrato({ force: true, skipOcr: true })">Baixar de novo</button></span>`
                  : `<button type="button" class="btn btn-outline anexos-ctrl" style="padding:0 14px;font-weight:600;border-color:var(--color-primary);color:var(--color-primary);display:inline-flex;align-items:center;gap:6px;" onclick="AnexosApp.importarAnexosDoContrato({ force: true, skipOcr: true })"><i data-lucide="download" style="width:16px;"></i> Baixar ${AnexosState.contractAttachments.length} Anexos</button>`)
                : `<span style="color:var(--color-text-muted);font-size:0.9rem;">Nenhum anexo no contrato</span>`)
            ) : ''}
          </div>
        </div>` : ''}

        ${(AnexosState.mapaUnidades || AnexosState.periodoMode || AnexosState.periodoOpen) && AnexosState.contexto !== 'Cliente' ? `
        <div class="anexos-mapa-panel" id="anexos-mapa-panel">
          ${AnexosState.periodoMode || AnexosState.periodoOpen ? '' : `
          <div class="anexos-mapa-head">
            <strong>Mapa de unidades</strong>
          </div>`}
          ${mapaBodyHtml}
        </div>` : ''}
      </div>
      `}
      ${isModal && AnexosState.loadingUnidadeAnexos ? `
      <div class="ml-load anexos-juridico-load">
        <div class="loading-spinner"></div>
        <div class="loading-status-text">Preparando o envio…</div>
        <div class="ml-load-track"><div class="loading-progress-bar"></div></div>
      </div>` : ''}
      ${isModal && !AnexosState.loadingUnidadeAnexos && AnexosState.activeContract ? `
      <div class="anexos-contract-info" id="anexos-contract-info" style="margin-bottom:16px;font-size:0.9rem;color:#64748b;">
        Contrato <strong style="color:var(--color-primary);">${anexosEsc(AnexosState.activeContract.contractNumber || AnexosState.activeContract.id)}</strong>
        ${AnexosState.activeContract.receivableBillId ? ` · Título ${anexosEsc(AnexosState.activeContract.receivableBillId)}` : ''}
        <div style="margin-top:4px;">Remova os que não serão enviados e escolha a tag de cada um. O nome passa a seguir o padrão do Jurídico.</div>
      </div>` : ''}
        
      <!-- ETAPA 3: Upload e Revisão -->
      <div class="card anexos-upload-card" style="margin-bottom: 20px; transition: opacity 0.3s ease;">
        <div class="card-body">
          ${AnexosState.loadingUnidadeAnexos && !isModal ? `
          <div class="anexos-unidade-loading" style="margin:0 0 14px;padding:12px 14px;border:1px solid #bbf7d0;background:#ecfdf5;border-radius:8px;color:#065f46;font-weight:600;font-size:0.9rem;display:flex;align-items:center;gap:8px;">
            <i data-lucide="loader-circle" style="width:18px;height:18px;"></i>
            Carregando anexos da unidade…
          </div>` : ''}
          <div id="anexos-dropzone" class="dropzone anexos-dropzone">
            <i data-lucide="upload-cloud" style="width: 48px; height: 48px; color: var(--color-primary); margin-bottom: 10px;"></i>
            <h4>Arraste os arquivos aqui ou clique para selecionar</h4>
            <p style="color: var(--color-text-muted); font-size: 0.9rem;">Aceito: PDF, JPG, PNG (Max 70MB). Identificação automática de OCR ativa.</p>
            <input type="file" id="anexos-file-input" multiple accept=".pdf,.jpg,.jpeg,.png" style="display: none;">
          </div>
          
          <div id="anexos-preparados-section" style="display: ${AnexosState.files.length > 0 ? 'block' : 'none'};">
            <div class="anexos-files-head">
              <h4 style="margin: 0;">Arquivos ${isModal ? 'Encontrados' : 'Preparados'} (${AnexosState.files.length})</h4>
            </div>
            <div id="anexos-files-list" class="anexos-files-list">
              <!-- Renderizado dinamicamente -->
            </div>
            
            <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 15px; border-top: 1px solid var(--color-border);">
              <button class="btn btn-outline" style="color: var(--color-danger); border-color: var(--color-danger);" onclick="AnexosApp.removerTodos()"><i data-lucide="trash-2" style="width:16px"></i> Remover Todos</button>
              <div style="display: flex; flex-direction: column; align-items: flex-end;">
                <style>
                  #anexos-btn-enviar {
                    font-size: 1.1rem; 
                    padding: 12px 40px; 
                    background: linear-gradient(135deg, #153123 0%, #204a35 100%); 
                    color: white; 
                    border: none; 
                    border-radius: 8px; 
                    box-shadow: 0 4px 15px rgba(21, 49, 35, 0.3); 
                    transition: all 0.3s ease; 
                    display: flex; 
                    align-items: center; 
                    gap: 10px; 
                    font-weight: 600;
                    cursor: pointer;
                  }
                  #anexos-btn-enviar:hover:not([disabled]) {
                    transform: translateY(-2px);
                    box-shadow: 0 6px 20px rgba(21, 49, 35, 0.4);
                  }
                  #anexos-btn-enviar:active:not([disabled]) {
                    transform: translateY(1px);
                  }
                  #anexos-btn-enviar[disabled] {
                    opacity: 0.5;
                    cursor: not-allowed;
                    filter: grayscale(100%);
                  }
                </style>
                <button id="anexos-btn-enviar" onclick="AnexosApp.confirmarEnvio()">
                  <i data-lucide="${isModal ? 'save' : 'send'}" style="width:20px"></i> ${isModal ? 'Enviar para Jurídico' : 'Enviar ' + AnexosState.files.length + ' para o Sienge'}
                </button>
                <small id="anexos-btn-enviar-hint" style="color: var(--color-warning); margin-top: 8px; display: none; font-weight: 500;">Altere as tags de "DOC" para habilitar o envio</small>
              </div>
            </div>
          </div>
        </div>
      </div>

    </div>

    <!-- Modal Upload -->
    <div id="anexos-upload-modal" class="modal-overlay" style="display: none;">
      <div class="modal-box" style="text-align: center; max-width: 500px;">
        <h3>Enviando para o Sienge</h3>
        <p id="upload-status-text" style="margin: 20px 0; font-size: 1.1rem;">Iniciando upload...</p>
        
        <div style="background: var(--color-background); border-radius: 10px; height: 25px; width: 100%; overflow: hidden; margin-bottom: 10px; border: 1px solid #ddd; box-shadow: inset 0 1px 3px rgba(0,0,0,0.1);">
          <div id="upload-progress-bar" style="height: 100%; width: 0%; background: linear-gradient(90deg, #153123 0%, #204a35 100%); transition: width 0.4s cubic-bezier(0.4, 0, 0.2, 1); border-radius: 10px 0 0 10px;"></div>
        </div>
        
        <div style="display: flex; justify-content: space-between; color: var(--color-text-muted); font-size: 0.95rem; margin-bottom: 20px; font-weight: 500;">
          <span id="upload-arquivo-atual"></span>
          <span id="upload-tempo-restante">--</span>
        </div>

        <div id="upload-summary" style="margin-bottom: 20px; text-align: left; max-height: 150px; overflow-y: auto; font-size: 0.9rem; color: var(--color-text);"></div>

        <button id="btn-cancelar-upload" class="btn btn-danger" onclick="AnexosApp.cancelarUpload()">Cancelar Envio</button>
        <button type="button" id="btn-fechar-upload" class="btn btn-fechar" style="display: none;" onclick="AnexosApp.fecharUploadModal()">Fechar</button>
      </div>
    </div>
  `;

  if (savedMapa) {
    const slot = document.getElementById('anexos-mapa-panel');
    if (slot && slot.parentNode) {
      slot.parentNode.replaceChild(savedMapa, slot);
      anexosPatchMapaSelection(AnexosState.selectedUnidade);
    }
  }

  AnexosApp.bindEvents();
  AnexosApp.montarCcSelect();
  anexosCreateIcons(root);
  AnexosApp.loadTagsAtivas();
  if (!AnexosState.enterprisesLoadStarted) {
    AnexosState.enterprisesLoadStarted = true;
    AnexosApp.loadEnterprisesInBackground();
  }
  if (!(AnexosState.tagMemory && AnexosState.tagMemory.length) && !AnexosState._tagMemoryLoading) {
    AnexosState._tagMemoryLoading = true;
    Promise.resolve(anexosLoadTagMemory()).finally(() => { AnexosState._tagMemoryLoading = false; });
  }
  if (AnexosState.files.length) AnexosApp.renderFilesList();
  anexosPatchLoadingUi();
  } finally {
    AnexosState._renderBusy = false;
    if (AnexosState._renderQueued) {
      AnexosState._renderQueued = false;
      const nextOpts = AnexosState._renderQueuedOpts;
      AnexosState._renderQueuedOpts = null;
      setTimeout(() => renderAnexosModule(nextOpts), 0);
    }
  }
}

// --- LOGICA DE NEGOCIO ---

function anexosHasFileContent(file) {
  return !!(file && (
    (file.file instanceof Blob && file.file.size > 0)
    || (file.base64 && /^data:/i.test(String(file.base64)))
  ));
}

const AnexosDB = {
  dbName: 'CRM_AnexosDB',
  storeName: 'customerAttachments',
  collectionName: 'anexos_juridicos',

  // Só o Storage continua no Firebase; os metadados estão no Supabase (tabela anexos_juridicos).
  firebase() {
    const fc = window.firebaseCollections;
    if (!window.firebaseStorage || !fc || !fc.ref || !fc.uploadBytes
      || !fc.getDownloadURL || !fc.deleteObject) {
      throw new Error('Armazenamento indisponível para sincronizar os anexos jurídicos.');
    }
    return fc;
  },

  // anexos_juridicos no Supabase: uma linha por anexo (id = o antigo id do doc no Firestore).
  tabela() {
    if (!window.DadosCobranca) throw new Error('Camada de dados indisponível para sincronizar os anexos jurídicos.');
    return window.DadosCobranca.tabela(this.collectionName);
  },
  
  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, 1);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: 'customerId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  },

  async loadLocal(customerId) {
    const db = await this.init();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly');
      const store = tx.objectStore(this.storeName);
      const request = store.get(String(customerId));
      request.onsuccess = () => resolve(request.result ? request.result.files || [] : []);
      request.onerror = () => reject(request.error);
    });
  },

  async removeLocal(customerId) {
    const db = await this.init();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite');
      const store = tx.objectStore(this.storeName);
      store.delete(String(customerId));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },

  firebaseDocId(customerId, fileId) {
    return encodeURIComponent(`${String(customerId)}_${String(fileId)}`);
  },

  async fileBlob(file) {
    if (file.file instanceof Blob && anexosHasFileContent(file)) return file.file;
    if (file.base64 && /^data:/i.test(String(file.base64))) {
      const response = await fetch(file.base64);
      if (!response.ok) throw new Error(`Não foi possível preparar o arquivo ${file.originalName || ''}.`);
      return response.blob();
    }
    throw new Error(`O arquivo ${file.originalName || ''} não possui conteúdo para sincronização.`);
  },

  async uploadOne(customerId, file, fc) {
    const fileId = String(file.id || `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
    const originalName = String(file.originalName || (file.file && file.file.name) || 'anexo');
    const blob = await this.fileBlob(file);
    const safeName = originalName.replace(/[^\w.-]/g, '_').slice(0, 100) || 'anexo';
    const storagePath = `${this.collectionName}/${encodeURIComponent(String(customerId))}/${encodeURIComponent(fileId)}_${safeName}`;
    const storageRef = fc.ref(window.firebaseStorage, storagePath);
    await fc.uploadBytes(storageRef, blob, { contentType: blob.type || 'application/octet-stream' });
    const payload = {
      customerId: String(customerId),
      fileId,
      originalName,
      ext: String(file.ext || originalName.split('.').pop() || 'pdf').toLowerCase(),
      size: Number(file.size) || blob.size,
      tags: Array.isArray(file.tags) ? file.tags : (file.tags ? [file.tags] : []),
      dateOverride: file.dateOverride || '',
      targetCustomerId: file.targetCustomerId || '',
      targetCustomerIds: Array.isArray(file.targetCustomerIds) ? file.targetCustomerIds.map(String) : [],
      storagePath,
      uploadedAt: file.uploadedAt || new Date().toISOString()
    };
    const docId = this.firebaseDocId(customerId, fileId);
    try {
      await this.tabela().gravar(docId, payload);
    } catch (e) {
      try {
        await fc.deleteObject(storageRef);
      } catch (cleanupError) {
        console.warn('[Anexos] Falha ao limpar arquivo após erro de gravação:', cleanupError);
      }
      throw e;
    }
    return { ...payload, id: fileId, _docId: docId };
  },

  async load(customerId, options) {
    const cid = String(customerId);
    const fc = this.firebase();
    const linhas = await this.tabela().listar({ filtros: [['customer_id', 'eq', cid]] });
    const cloudFiles = [];
    linhas.forEach((linha) => {
      const data = Object.assign({}, linha);
      const docId = String(data.id);
      delete data.id;
      cloudFiles.push({ ...data, id: String(data.fileId || docId), _docId: docId });
    });

    let localFiles = [];
    try {
      localFiles = await this.loadLocal(cid);
    } catch (e) {
      console.warn('[Anexos] Não foi possível consultar os anexos locais antigos:', e);
    }
    if (localFiles.length) {
      const existingIds = new Set(cloudFiles.map((file) => String(file.fileId || file.id)));
      const pending = localFiles.filter((file) => !existingIds.has(String(file.id)));
      for (const file of pending) {
        cloudFiles.push(await this.uploadOne(cid, file, fc));
      }
      if (pending.length || cloudFiles.length) {
        try {
          await this.removeLocal(cid);
        } catch (e) {
          console.warn('[Anexos] Não foi possível remover a cópia local já sincronizada:', e);
        }
      }
    }

    cloudFiles.sort((a, b) => String(a.uploadedAt || '').localeCompare(String(b.uploadedAt || '')));
    const includeFiles = !!(options && options.includeFiles);
    return Promise.all(cloudFiles.map(async (file) => {
      if (!file.storagePath) throw new Error(`O anexo ${file.originalName || file.id} não tem arquivo sincronizado.`);
      const storageRef = fc.ref(window.firebaseStorage, file.storagePath);
      const url = await fc.getDownloadURL(storageRef);
      let blob = null;
      if (includeFiles) {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Não foi possível baixar o anexo ${file.originalName || file.id}.`);
        blob = await response.blob();
      }
      return { ...file, file: blob, previewUrl: url, status: file.status || 'Pronto' };
    }));
  },

  async save(customerId, files) {
    const cid = String(customerId);
    const fc = this.firebase();
    const saved = [];
    try {
      for (const file of files || []) {
        if (file._docId && file.storagePath) continue;
        saved.push(await this.uploadOne(cid, file, fc));
      }
    } catch (e) {
      await Promise.all(saved.map(async (file) => {
        try {
          await this.tabela().excluir(file._docId);
          await fc.deleteObject(fc.ref(window.firebaseStorage, file.storagePath));
        } catch (cleanupError) {
          console.warn('[Anexos] Falha ao limpar um upload incompleto:', cleanupError);
        }
      }));
      throw e;
    }
  },

  async delete(customerId, file) {
    const fc = this.firebase();
    const docId = file._docId || this.firebaseDocId(customerId, file.fileId || file.id);
    if (file.storagePath) {
      await fc.deleteObject(fc.ref(window.firebaseStorage, file.storagePath));
    }
    await this.tabela().excluir(docId);
  }
};

function anexosContractHasUnit(c, unitId, nomeUnidade) {
  const units = (c && (c.salesContractUnits || c.units)) || [];
  if (!units.length) return true;
  const want = String(unitId || '');
  const nome = String(nomeUnidade || '').replace(/\s+/g, '').toUpperCase();
  return units.some(function(u) {
    if (!u) return false;
    if (u.id != null && String(u.id) === want) return true;
    if (u.unitId != null && String(u.unitId) === want) return true;
    if (nome && u.name && String(u.name).replace(/\s+/g, '').toUpperCase() === nome) return true;
    return false;
  });
}

async function anexosFetchJson(path, timeoutMs, externalSignal) {
  const ms = timeoutMs == null ? 18000 : Number(timeoutMs);
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    try { ctrl.abort(); } catch (e) {}
  }, Number.isFinite(ms) && ms > 0 ? ms : 18000);
  const onExternalAbort = () => {
    try { ctrl.abort(); } catch (e) {}
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      return null;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const res = await fetch(anexosApiUrl(path), {
      headers: { Authorization: getBasicAuthHeader(), Accept: 'application/json' },
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    try { return await res.json(); } catch (e) { return null; }
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      try { externalSignal.removeEventListener('abort', onExternalAbort); } catch (e) {}
    }
  }
}

async function anexosFetchJsonUrl(url, timeoutMs) {
  const ms = timeoutMs == null ? 8000 : Number(timeoutMs);
  const ctrl = new AbortController();
  const timer = setTimeout(function () {
    try { ctrl.abort(); } catch (e) {}
  }, Number.isFinite(ms) && ms > 0 ? ms : 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    try { return await res.json(); } catch (e) { return null; }
  } catch (e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function anexosResolveSalesContract(enterpriseId, unitId, nomeUnidade, meta, signal) {
  if (meta && meta.contractId) {
    const one = await anexosFetchJson(`/sienge-proxy/sales-contracts/${encodeURIComponent(meta.contractId)}`, 12000, signal);
    if (one && (one.id || one.contractNumber)) return one;
  }

  const q = await anexosFetchJson(`/sienge-proxy/sales-contracts?limit=100&offset=0&enterpriseId=${encodeURIComponent(enterpriseId)}&unitId=${encodeURIComponent(unitId)}`, 12000, signal);
  let list = (q && q.results) || [];
  list = list.filter(function(c) { return anexosContractHasUnit(c, unitId, nomeUnidade); });
  if (list.length) {
    list.sort(function(a, b) {
      return String(b.contractDate || b.issueDate || '').localeCompare(String(a.contractDate || a.issueDate || ''));
    });
    const active = list.filter(anexosContractIsActive);
    return (active[0] || list[0]);
  }

  if (!enterpriseId) return null;
  let offset = 0;
  let found = [];
  // Cap agressivo: paginar empreendimento inteiro no clique travava a aba
  while (offset < 400) {
    if (signal && signal.aborted) return null;
    const page = await anexosFetchJson(`/sienge-proxy/sales-contracts?limit=100&offset=${offset}&enterpriseId=${encodeURIComponent(enterpriseId)}`, 10000, signal);
    const results = (page && page.results) || [];
    results.forEach(function(c) {
      if (anexosContractHasUnit(c, unitId, nomeUnidade)) found.push(c);
    });
    if (found.length) break;
    if (results.length < 100) break;
    offset += results.length;
    await new Promise((r) => setTimeout(r, 0));
  }
  if (!found.length) return null;
  found.sort(function(a, b) {
    return String(b.contractDate || b.issueDate || '').localeCompare(String(a.contractDate || a.issueDate || ''));
  });
  const active = found.filter(anexosContractIsActive);
  return active[0] || found[0];
}

const AnexosApp = {
  
  resetAndRender() {
    AnexosState.contexto = 'Ambos';
    AnexosState.cc = '';
    AnexosState.ccConfirmado = '';
    AnexosState.ccNome = '';
    AnexosState.ccName = '';
    AnexosState.activeContract = null;
    AnexosState.contractAttachments = [];
    AnexosState.unidades = [];
    AnexosState.selectedUnidade = null;
    AnexosState.idCliente = '';
    AnexosState.clienteNome = '';
    AnexosState.clienteBuscaId = '';
    AnexosState.clienteBuscaDoc = '';
    AnexosState.clienteBuscaNome = '';
    AnexosState.clienteBuscaTel = '';
    AnexosState.clienteBuscaEmail = '';
    AnexosState.dataDocumento = '';
    AnexosState.files = [];
    AnexosState.isUploading = false;
    AnexosState.importedContracts.clear();
    AnexosState.downloadedFilesIds.clear();
    AnexosState.mapaUnidades = false;
    AnexosState.mapaLoading = false;
    AnexosState.mapaMeta = {};
    AnexosState.mapaEnvios = {};
    AnexosState.tituloReceber = null;
    AnexosState.periodoMode = false;
    AnexosState.periodoOpen = false;
    AnexosState.periodoMapa = [];
    AnexosState.periodoSkippedIncorp = 0;
    AnexosState.unidadesLoading = false;
    AnexosState.periodoLoadPhase = '';
    AnexosState.loadingUnidadeAnexos = false;
    AnexosState.selectGen += 1;
    renderAnexosModule();
  },

  closeFilePreview() {
    const el = document.getElementById('anexos-preview-modal');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  },

  ensurePreviewUrl(fileObj) {
    if (!fileObj) return '';
    if (fileObj.previewUrl) return fileObj.previewUrl;
    if (fileObj.file instanceof Blob && fileObj.file.size) {
      try {
        fileObj.previewUrl = URL.createObjectURL(fileObj.file);
        return fileObj.previewUrl;
      } catch (e) {}
    }
    if (fileObj.base64 && String(fileObj.base64).startsWith('data:')) {
      return fileObj.base64;
    }
    return fileObj.thumbUrl || '';
  },

  openFilePreview(fileId) {
    const id = String(fileId || '');
    const fileObj = (AnexosState.files || []).find(f => String(f.id) === id);
    if (!fileObj) {
      alert('Arquivo não encontrado na lista.');
      return;
    }
    const url = this.ensurePreviewUrl(fileObj);
    if (!url) {
      alert('Pré-visualização indisponível para este arquivo.');
      return;
    }
    const ext = String(fileObj.ext || '').toLowerCase();
    const name = fileObj.originalName || fileObj.file?.name || 'Anexo';
    const isImg = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext);
    const isPdf = ext === 'pdf';
    let body;
    if (isImg) {
      body = `<div style="overflow:auto;max-height:calc(90vh - 70px);text-align:center;background:#0f172a;padding:12px;">
        <img src="${url}" alt="${anexosEsc(name)}" style="max-width:100%;max-height:calc(90vh - 100px);object-fit:contain;">
      </div>`;
    } else if (isPdf) {
      body = `<iframe src="${url}#toolbar=1&navpanes=0" title="${anexosEsc(name)}" style="width:100%;height:calc(90vh - 70px);border:0;background:#525659;"></iframe>`;
    } else {
      body = `<div style="padding:40px;text-align:center;color:#64748b;">
        <p>Pré-visualização não disponível para .${anexosEsc(ext || '?')}.</p>
        <a href="${url}" download="${anexosEsc(name)}" class="btn btn-primary" style="display:inline-flex;margin-top:12px;">Baixar arquivo</a>
      </div>`;
    }
    this.closeFilePreview();
    const overlay = document.createElement('div');
    overlay.id = 'anexos-preview-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,0.55);display:flex;align-items:center;justify-content:center;padding:16px;';
    overlay.onclick = (e) => { if (e.target === overlay) this.closeFilePreview(); };
    overlay.innerHTML = `
      <div style="background:#fff;border-radius:12px;width:min(1100px,96vw);max-height:92vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,0.3);overflow:hidden;">
        <div style="padding:12px 14px;background:#105436;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div style="min-width:0;font-weight:700;font-size:0.92rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${anexosEsc(name)}</div>
          <div style="display:flex;gap:8px;flex-shrink:0;">
            <a href="${url}" target="_blank" rel="noopener" style="border:none;background:rgba(255,255,255,0.15);color:#fff;padding:6px 10px;border-radius:8px;text-decoration:none;font-size:0.78rem;font-weight:600;">Nova aba</a>
            <button type="button" class="btn btn-fechar" onclick="AnexosApp.closeFilePreview()">Fechar</button>
          </div>
        </div>
        ${body}
      </div>`;
    document.body.appendChild(overlay);
  },

  togglePeriodoPanel() {
    AnexosState.periodoOpen = !AnexosState.periodoOpen;
    if (AnexosState.periodoOpen && !AnexosState.periodoStart) {
      const d = new Date();
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      AnexosState.periodoStart = `${y}-${m}-01`;
      AnexosState.periodoEnd = anexosTodayIso();
    }
    renderAnexosModule();
  },

  fecharPeriodoMode() {
    AnexosState.periodoMode = false;
    AnexosState.periodoOpen = false;
    AnexosState.periodoMapa = [];
    AnexosState.periodoSkippedIncorp = 0;
    AnexosState.periodoLoadPhase = '';
    renderAnexosModule();
  },

  async buscarVendasPeriodo() {
    const ini = AnexosState.periodoStart || ((document.getElementById('anexos-periodo-ini') || {}).value || '');
    const fim = AnexosState.periodoEnd || ((document.getElementById('anexos-periodo-fim') || {}).value || '');
    if (!ini || !fim) {
      alert('Informe início e fim do período.');
      return;
    }
    AnexosState.periodoStart = ini;
    AnexosState.periodoEnd = fim;
    AnexosState.periodoMode = true;
    AnexosState.mapaUnidades = false;
    AnexosState.mapaLoading = true;
    AnexosState.periodoLoadPhase = 'vendas';
    AnexosState.periodoMapa = [];
    AnexosState.periodoSkippedIncorp = 0;
    renderAnexosModule();
    try {
      await anexosLoadTagMemory();
      const byEmp = {};
      let offset = 0;
      let hasMore = true;
      let skippedIncorp = 0;
      while (hasMore) {
        const url = anexosApiUrl(`/sienge-proxy/sales-contracts?limit=200&offset=${offset}&situation=2&initialIssueDate=${encodeURIComponent(ini)}&finalIssueDate=${encodeURIComponent(fim)}`);
        const res = await fetch(url, { headers: { Authorization: getBasicAuthHeader() } });
        if (!res.ok) break;
        const data = await res.json();
        const results = data.results || [];
        for (const c of results) {
          if (!anexosContractIsActive(c)) continue;
          const enterpriseId = String(c.enterpriseId || '').trim();
          if (!enterpriseId) continue;
          const units = c.salesContractUnits || c.units || [];
          const eligibleUnits = units.filter((su) => {
            const uid = String(su.id || su.unitId || '');
            const ok = typeof window.incorporacaoUnitUsesNormalFlow === 'function'
              ? window.incorporacaoUnitUsesNormalFlow(enterpriseId, su.name || '', uid)
              : true;
            if (!ok) skippedIncorp++;
            return ok;
          });
          if (!eligibleUnits.length) continue;
          if (!byEmp[enterpriseId]) {
            byEmp[enterpriseId] = {
              enterpriseId,
              enterpriseName: c.enterpriseName || '',
              units: [],
              _seen: new Set()
            };
          }
          if (AnexosState.periodoLoadPhase !== 'anexos') anexosSetLoadPhase('anexos');
          const envios = AnexosState._periodoEnviosCache && AnexosState._periodoEnviosCache[enterpriseId]
            ? AnexosState._periodoEnviosCache[enterpriseId]
            : await anexosLoadMapaEnvios(enterpriseId);
          if (!AnexosState._periodoEnviosCache) AnexosState._periodoEnviosCache = {};
          AnexosState._periodoEnviosCache[enterpriseId] = envios;

          eligibleUnits.forEach((su) => {
            const uid = String(su.id || su.unitId || '');
            if (!uid || byEmp[enterpriseId]._seen.has(uid)) return;
            byEmp[enterpriseId]._seen.add(uid);
            const key = anexosEnvioKey(c.id, 'CONTRATO');
            const sent = !!(envios[key]);
            AnexosState.mapaMeta[uid] = {
              active: true,
              contractId: c.id,
              contractNumber: c.contractNumber || c.number || c.id,
              sentTags: sent ? ['CONTRATO'] : [],
              enterpriseId,
              enterpriseName: c.enterpriseName || '',
              unitName: su.name || ''
            };
            // Só lista pendentes no espelho do período
            if (!sent) {
              byEmp[enterpriseId].units.push({ id: uid, name: su.name || uid, contractId: c.id });
            }
          });
        }
        if (results.length < 200) hasMore = false;
        else offset += results.length;
      }
      AnexosState.periodoSkippedIncorp = skippedIncorp;
      AnexosState.periodoMapa = Object.values(byEmp)
        .filter((e) => e.units.length)
        .map(({ _seen, ...rest }) => rest)
        .sort((a, b) => Number(a.enterpriseId) - Number(b.enterpriseId));
    } catch (e) {
      console.error('[Anexos] vendas período', e);
      alert('Falha ao buscar vendas do período: ' + (e.message || e));
    } finally {
      AnexosState.mapaLoading = false;
      AnexosState.periodoLoadPhase = '';
      renderAnexosModule();
    }
  },

  async selecionarUnidadePeriodo(enterpriseId, unitId) {
    AnexosState.cc = String(enterpriseId || '').trim();
    AnexosState.ccConfirmado = AnexosState.cc;
    const emp = (AnexosState.periodoMapa || []).find((e) => String(e.enterpriseId) === String(enterpriseId));
    AnexosState.ccName = emp ? emp.enterpriseName : AnexosState.ccName;
    // Garante unidade na lista local
    if (!(AnexosState.unidades || []).some((u) => String(u.id) === String(unitId))) {
      const hit = emp && (emp.units || []).find((u) => String(u.id) === String(unitId));
      AnexosState.unidades = [{ id: unitId, name: (hit && hit.name) || String(unitId), enterpriseId }];
    }
    await this.selecionarUnidade(unitId);
  },

  setMapaUnidades(on) {
    AnexosState.mapaUnidades = !!on;
    renderAnexosModule();
    if (AnexosState.mapaUnidades && AnexosState.cc && AnexosState.unidades.length) {
      this.enrichMapaMeta();
    }
  },

  applyMapaMetaFromEnvios() {
    const envios = AnexosState.mapaEnvios || {};
    Object.keys(AnexosState.mapaMeta || {}).forEach((uid) => {
      const meta = AnexosState.mapaMeta[uid];
      if (!meta || !meta.contractId) {
        if (meta) meta.sentTags = [];
        return;
      }
      const tags = [];
      Object.keys(envios).forEach((key) => {
        const rec = envios[key];
        if (!rec) return;
        if (String(rec.contractId) === String(meta.contractId)) {
          tags.push(String(rec.tag || '').toUpperCase());
        }
      });
      meta.sentTags = [...new Set(tags.filter(Boolean))];
    });
  },

  async enrichMapaMeta() {
    const cc = String(AnexosState.cc || '').trim();
    if (!cc || !AnexosState.unidades.length) return;
    const enrichGen = ++AnexosState._mapaEnrichGen;
    AnexosState.mapaLoading = true;
    renderAnexosModule();
    try {
      const byUnit = {};
      let offset = 0;
      let hasMore = true;
      while (hasMore) {
        if (enrichGen !== AnexosState._mapaEnrichGen) return;
        const url = anexosApiUrl(`/sienge-proxy/sales-contracts?limit=200&offset=${offset}&enterpriseId=${encodeURIComponent(cc)}`);
        const res = await fetch(url, { headers: { Authorization: getBasicAuthHeader() } });
        if (!res.ok) break;
        const data = await res.json();
        const results = data.results || [];
        results.forEach((c) => {
          const active = anexosContractIsActive(c);
          const dateKey = String(c.contractDate || c.issueDate || c.saleDate || '');
          const units = c.salesContractUnits || c.units || [];
          units.forEach((su) => {
            const uid = String(su.id || su.unitId || '');
            if (!uid) return;
            const prev = byUnit[uid];
            const info = {
              active,
              contractId: c.id,
              contractNumber: c.contractNumber || c.number || c.id,
              dateKey,
              unitName: su.name || ''
            };
            if (!prev) {
              byUnit[uid] = info;
              return;
            }
            if (active && !prev.active) byUnit[uid] = info;
            else if (active === prev.active && dateKey > prev.dateKey) byUnit[uid] = info;
          });
        });
        if (results.length < 200) hasMore = false;
        else offset += results.length;
        await new Promise((r) => setTimeout(r, 0));
      }
      if (enrichGen !== AnexosState._mapaEnrichGen) return;

      const meta = {};
      AnexosState.unidades.forEach((u) => {
        const hit = byUnit[String(u.id)];
        meta[String(u.id)] = hit
          ? { active: !!hit.active, contractId: hit.contractId, contractNumber: hit.contractNumber, sentTags: [], unitName: hit.unitName || u.name || '' }
          : { active: false, contractId: null, contractNumber: null, sentTags: [], unitName: u.name || '' };
      });
      AnexosState.mapaMeta = meta;
      AnexosState.mapaEnvios = await anexosLoadMapaEnvios(cc);
      this.applyMapaMetaFromEnvios();

      // Libera o mapa já; seed (17701) em background. NÃO varrer anexos de
      // dezenas de unidades aqui — isso competia com o clique em um lote.
      AnexosState.mapaLoading = false;
      await new Promise((r) => setTimeout(r, 0));
      if (enrichGen !== AnexosState._mapaEnrichGen) return;
      if (enrichGen === AnexosState._mapaEnrichGen) renderAnexosModule();

      const bgGen = enrichGen;
      (async () => {
        try {
          if (String(cc) === '17701') {
            await this.seedEnviadoEmpreendimento(cc, 'CONTRATO');
            if (bgGen !== AnexosState._mapaEnrichGen) return;
            this.applyMapaMetaFromEnvios();
            // Só atualiza classes dos tiles — não reconstrói 200+ botões
            anexosPatchMapaTilesFromMeta();
          }
        } catch (e) {
          console.warn('[Anexos] seed mapa em background', e);
        }
      })();
      return;
    } catch (e) {
      console.error('[Anexos] enrichMapaMeta', e);
    } finally {
      if (enrichGen === AnexosState._mapaEnrichGen) {
        AnexosState.mapaLoading = false;
      }
    }
  },

  /**
   * Opcional / manual: varre anexos de unidades ativas para marcar ENVIADO.
   * Não deve rodar no clique de um lote — trava a rede e busca “os demais”.
   */
  async syncEnviadoFromSiengeAttachments(enterpriseId) {
    const syncGen = ++AnexosState._mapaSyncGen;
    const auth = typeof getBasicAuthHeader === 'function' ? getBasicAuthHeader() : '';
    const activeIds = Object.keys(AnexosState.mapaMeta || {}).filter((uid) => {
      const m = AnexosState.mapaMeta[uid];
      return m && m.active && m.contractId && !(m.sentTags && m.sentTags.includes('CONTRATO'));
    });
    // Limite: evita centenas de requests que congelam a aba
    const maxScan = 40;
    const queue = activeIds.slice(0, maxScan);
    const concurrency = 3;
    let i = 0;
    const run = async () => {
      while (i < queue.length) {
        if (syncGen !== AnexosState._mapaSyncGen) return;
        const idx = i++;
        const uid = queue[idx];
        const meta = AnexosState.mapaMeta[uid];
        if (!meta) continue;
        try {
          const res = await fetch(anexosApiUrl(`/sienge-proxy/units/${uid}/attachments`), {
            headers: { Authorization: auth, Accept: 'application/json' }
          });
          if (!res.ok) continue;
          const data = await res.json();
          const rows = data.results || data || [];
          const hasContrato = (Array.isArray(rows) ? rows : []).some((a) => {
            const t = `${a.description || ''} ${a.name || ''} ${a.fileName || ''}`.toUpperCase();
            return t.includes('CONTRATO') && !t.includes('DISTRATO');
          });
          if (!hasContrato) continue;
          await anexosSaveMapaEnvio({
            enterpriseId,
            unitId: uid,
            unitName: meta.unitName || '',
            contractId: meta.contractId,
            contractNumber: meta.contractNumber,
            tag: 'CONTRATO',
            destination: 'Unidade',
            description: 'detectado-sienge',
            fileName: '',
            sentAt: new Date().toISOString(),
            source: 'sienge_sync'
          });
        } catch (e) { /* ignore unit */ }
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => run()));
  },

  async seedEnviadoEmpreendimento(enterpriseId, tag) {
    const t = String(tag || 'CONTRATO').toUpperCase();
    const seededKey = `anexos_seed_enviado_${enterpriseId}_${t}`;
    try {
      if (localStorage.getItem(seededKey) === '1') return;
    } catch (e) {}
    if (!window.DadosNucleo) return;
    const entries = Object.keys(AnexosState.mapaMeta || {});
    const byKey = { ...(AnexosState.mapaEnvios || {}) };
    const novos = [];
    let changed = false;
    const now = new Date().toISOString();
    entries.forEach((uid) => {
      const meta = AnexosState.mapaMeta[uid];
      if (!meta || !meta.active || !meta.contractId) return;
      const key = anexosEnvioKey(meta.contractId, t);
      if (byKey[key]) return;
      byKey[key] = {
        enterpriseId,
        unitId: uid,
        unitName: meta.unitName || '',
        contractId: meta.contractId,
        contractNumber: meta.contractNumber,
        tag: t,
        destination: 'Unidade',
        description: 'seed-implantacao-espelho',
        fileName: '',
        sentAt: now,
        source: 'seed_17701',
        key
      };
      novos.push(key);
      changed = true;
    });
    if (changed) {
      try {
        // Uma linha por envio: grava só as chaves novas (as demais já existem).
        const tab = window.DadosNucleo.tabela('anexos_mapa');
        const cc = String(enterpriseId);
        await Promise.all(novos.map((key) => tab.gravar(cc + '_' + key, { ...byKey[key], enterpriseId: cc, chave: key })));
        AnexosState.mapaEnvios = byKey;
      } catch (e) {
        console.warn('[Anexos] seed mapa batch', e);
      }
    }
    try { localStorage.setItem(seededKey, '1'); } catch (e) {}
  },

  async loadTituloReceber(contract) {
    const knownId = contract && (contract.receivableBillId || contract.billReceivableId);
    const patchTituloSlot = () => {
      const slot = document.getElementById('anexos-titulo-slot');
      if (!slot) return false;
      slot.outerHTML = anexosTituloSlotHtml();
      const next = document.getElementById('anexos-titulo-slot');
      anexosCreateIcons(next || document.getElementById('anexos-contract-info'));
      return true;
    };
    if (knownId) {
      AnexosState.tituloReceber = { id: knownId, number: String(knownId), balance: null, statusLabel: 'Ativo' };
      patchTituloSlot();
    } else {
      AnexosState.tituloReceber = null;
    }
    if (!contract) return;
    try {
      let bills = [];
      if (knownId && window.SiengeApiService && typeof SiengeApiService.getReceivableBill === 'function') {
        try {
          const one = await SiengeApiService.getReceivableBill(knownId);
          if (one) bills = [one];
        } catch (e) {}
      }
      if (!bills.length && contract.customerId) {
        if (window.SiengeApiService && typeof SiengeApiService.getReceivableBills === 'function') {
          const res = await SiengeApiService.getReceivableBills(contract.customerId);
          bills = (res && res.results) || res || [];
        } else {
          const res = await fetch(anexosApiUrl(`/sienge-proxy/accounts-receivable/receivable-bills?customerId=${encodeURIComponent(contract.customerId)}&limit=100&offset=0`), {
            headers: { Authorization: getBasicAuthHeader() }
          });
          if (res.ok) {
            const data = await res.json();
            bills = data.results || [];
          }
        }
      }
      if (!Array.isArray(bills)) bills = [];
      const unitId = String(contract.unitId || '');
      const unitName = String(contract.unitName || '').toUpperCase().replace(/\s+/g, '');
      const contractId = String(contract.id || '');
      const known = String(knownId || '');
      const billNum = (b) => String(b.billReceivableId || b.receivableBillId || b.id || '');
      const contractNumber = String(contract.contractNumber || '').toUpperCase();
      let bill = (known && bills.find((b) => billNum(b) === known))
        || bills.find((b) => String(b.salesContractId || b.contractId || '') === contractId)
        || bills.find((b) => {
          const u = b.units || b.salesContractUnits || [];
          return u.some((x) => String(x.id || x.unitId) === unitId);
        })
        || bills.find((b) => {
          const doc = String(b.documentNumber || b.number || '').toUpperCase();
          return contractNumber && doc && doc === contractNumber;
        })
        || bills.find((b) => {
          const blob = `${b.unitName || ''} ${b.notes || ''} ${b.documentNumber || ''}`.toUpperCase().replace(/\s+/g, '');
          return unitName && blob.includes(unitName);
        })
        || (known ? { billReceivableId: known } : bills[0]);
      const number = anexosTituloNumber(bill, known);
      if (!number) {
        AnexosState.tituloReceber = { id: '', number: '—', balance: null, statusLabel: 'Sem título' };
      } else {
        const bal = bill && (bill.balanceAmount ?? bill.outstandingBalance ?? bill.totalBalance ?? bill.value ?? bill.originalAmount);
        const sit = String((bill && (bill.situation || bill.status || bill.billStatus)) || '').toUpperCase();
        AnexosState.tituloReceber = {
          id: billNum(bill) || number,
          number,
          balance: bal,
          statusLabel: sit || 'Ativo'
        };
      }
    } catch (e) {
      console.warn('[Anexos] título a receber', e);
      if (!AnexosState.tituloReceber || !AnexosState.tituloReceber.number || AnexosState.tituloReceber.number === '—') {
        AnexosState.tituloReceber = { id: knownId || '', number: knownId ? String(knownId) : '—', balance: null, statusLabel: 'Indisponível' };
      }
    }
    // Nunca re-renderizar o módulo inteiro daqui (travava o mapa). Só atualiza o slot.
    if (!patchTituloSlot() && !AnexosState.loadingUnidadeAnexos) {
      renderAnexosModule();
    }
  },

  filterEnterprisesForAnexos(list) {
    // Mesma tipagem do relacionamento (loteamento/incorporação), sem depender do
    // cache local de “CCs com unidade” — ele escondia empreendimentos válidos.
    if (window.EstoqueComercialApp && typeof EstoqueComercialApp.filterEmpreendimentosLikeRelacionamento === "function") {
      return EstoqueComercialApp.filterEmpreendimentosLikeRelacionamento(list);
    }
    return list || [];
  },

  /** Ids dos centros de custo que têm unidade cadastrada (Supabase estoque_comercial). null se não deu para ler. */
  async ccsComUnidade() {
    try {
      const D = window.DadosEngenharia;
      if (!D || typeof D.listarUnidadesEstoque !== "function") return null;
      const units = await D.listarUnidadesEstoque({ colunas: "id, enterprise_id" });
      const ids = new Set();
      (units || []).forEach((u) => {
        const id = u && (u.enterpriseId || u.costCenterId || u.enterprise_id);
        if (id) ids.add(String(id));
      });
      return ids;
    } catch (e) {
      console.warn("[Anexos] centros de custo com unidade", e);
      return null;
    }
  },

  async loadEnterprisesInBackground() {
    if (AnexosState.enterprisesLoaded) return;
    if (AnexosState._enterprisesPromise) return AnexosState._enterprisesPromise;
    AnexosState._enterprisesPromise = (async () => {
      try {
        const svc = window.SiengeApiService;
        if (!svc) return;
        const [raw, comUnidade] = await Promise.all([
          typeof svc.getCostCenters === "function"
            ? svc.getCostCenters()
            : (typeof svc.getEnterprises === "function" ? svc.getEnterprises() : []),
          AnexosApp.ccsComUnidade()
        ]);
        let lista = AnexosApp.filterEnterprisesForAnexos(raw);
        // 17/12/2026: só centros de custo com unidade no cadastro (estoque_comercial). Sem a leitura, mostra todos.
        if (comUnidade && comUnidade.size) lista = (lista || []).filter((e) => comUnidade.has(String(e && e.id)));
        AnexosState.enterprises = lista;
        AnexosState.enterprisesLoaded = true;
      } catch(e) {
        console.error("Erro ao carregar empreendimentos:", e);
      }
    })();
    try { await AnexosState._enterprisesPromise; } finally { AnexosState._enterprisesPromise = null; }
  },

  /** Itens do Centro de Custo (MlSelectUnico): empreendimentos do Anexos + o CC atual, se não estiver na lista. */
  ccSelectItems() {
    const lista = AnexosApp.filterEnterprisesForAnexos(AnexosState.enterprises || []).slice()
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map(e => ({ id: String(e.id), label: String(e.name || '') }));
    const cur = String(AnexosState.cc || '');
    if (cur && !lista.some(i => i.id === cur)) lista.unshift({ id: cur, label: String(AnexosState.ccName || '') });
    return lista;
  },

  /** Centro de Custo no padrão MlSelectUnico. O campo de texto mantém o id "anexos-cc" (lido no resto do módulo). */
  montarCcSelect() {
    const slot = document.getElementById('anexos-cc-slot');
    if (!slot || !window.MlSelectUnico) return;
    const display = slot.getAttribute('data-cc-display') || '';
    slot.innerHTML = window.MlSelectUnico.html({
      id: 'anexos-cc-ml',
      items: AnexosApp.ccSelectItems(),
      selectedId: String(AnexosState.cc || ''),
      placeholder: AnexosState.periodoOpen ? 'Clique no lote do mapa abaixo…' : 'Digite ID, nome ou escolha na lista...'
    });
    window.MlSelectUnico.bind('anexos-cc-ml', {
      onSelect: (id) => {
        const cfg = window.MlSelectUnico._cfg['anexos-cc-ml'] || {};
        const it = (cfg.items || []).find(i => String(i.id) === String(id));
        AnexosApp.selectCostCenter(String(id), it ? it.label : '');
      }
    });
    const input = slot.querySelector('input');
    if (input) {
      input.id = 'anexos-cc';
      input.value = display;
      input.title = display;
      if (AnexosState.periodoOpen) input.disabled = true;
    }
    const seta = slot.querySelector('.ml-sel-seta');
    if (seta && AnexosState.periodoOpen) seta.disabled = true;
    if (!AnexosState.enterprisesLoaded) {
      AnexosApp.loadEnterprisesInBackground().then(() => {
        const cfg = window.MlSelectUnico._cfg['anexos-cc-ml'];
        if (cfg && document.getElementById('anexos-cc-ml')) cfg.items = AnexosApp.ccSelectItems();
      });
    }
  },

  handleCostCenterAutocomplete(val) {
    AnexosState.cc = String(val || '').split(' - ')[0].trim();
    if (!AnexosState.cc) {
      AnexosState.ccConfirmado = '';
      if (AnexosState.mapaUnidades) {
        AnexosState.mapaUnidades = false;
        renderAnexosModule();
        return;
      }
      const flag = document.querySelector('.anexos-mapa-flag');
      if (flag) flag.remove();
    }
    AnexosApp.renderCostCenterSuggestions(val, false);
  },

  openCostCenterList() {
    AnexosApp.loadEnterprisesInBackground().then(() => {
      const input = document.getElementById('anexos-cc');
      AnexosApp.renderCostCenterSuggestions(input ? input.value : '', true);
    });
  },

  toggleCostCenterList() {
    const box = document.getElementById('anexos-cc-suggestions');
    if (!box) return;
    if (box.style.display === 'block') {
      box.style.display = 'none';
      return;
    }
    AnexosApp.openCostCenterList();
  },

  renderCostCenterSuggestions(val, showAll) {
    const suggestionsDiv = document.getElementById('anexos-cc-suggestions');
    if (!suggestionsDiv) return;
    if (!AnexosState.enterprises) AnexosState.enterprises = [];

    const term = String(val || '').toLowerCase().trim();
    let filtered = AnexosApp.filterEnterprisesForAnexos(AnexosState.enterprises).slice();
    if (!showAll) {
      if (!term || term.length < 1) {
        suggestionsDiv.style.display = 'none';
        return;
      }
    }
    if (term) {
      filtered = filtered.filter(e => {
        const name = String(e.name || '').toLowerCase();
        const id = String(e.id || '');
        return name.includes(term) || id.includes(term) || `${id} - ${name}`.toLowerCase().includes(term);
      });
    }
    filtered = filtered
      .sort((a, b) => Number(a.id) - Number(b.id))
      .slice(0, showAll && !term ? 80 : 20);

    if (!filtered.length) {
      suggestionsDiv.innerHTML = `<div style="padding:12px;color:#64748b;font-size:0.85rem;">Nenhum empreendimento encontrado</div>`;
      suggestionsDiv.style.display = 'block';
      return;
    }

    suggestionsDiv.innerHTML = filtered.map(e => {
      const safeName = String(e.name || '').replace(/'/g, "\\'");
      return `
      <div class="suggestion-item" style="padding: 10px 12px; cursor: pointer; border-bottom: 1px solid #f1f5f9; display: flex; align-items: center; gap: 10px;"
           onmousedown="event.preventDefault(); AnexosApp.selectCostCenter('${e.id}', '${safeName}')">
        <div style="background: #eef8f2; color: var(--color-primary); padding: 4px 8px; border-radius: 4px; font-weight: bold; font-size: 0.8rem; flex-shrink:0;">${e.id}</div>
        <div style="font-weight: 500; font-size: 0.9rem;">${e.name}</div>
      </div>`;
    }).join('');
    suggestionsDiv.style.display = 'block';
  },

  selectCostCenter(id, name) {
    AnexosState.cc = String(id);
    AnexosState.ccName = name;
    const input = document.getElementById('anexos-cc');
    if (input) input.value = `${id} - ${name}`;
    const suggestionsDiv = document.getElementById('anexos-cc-suggestions');
    if (suggestionsDiv) suggestionsDiv.style.display = 'none';
    AnexosApp.buscarUnidades();
  },

  bindEvents() {
    const dropzone = document.getElementById('anexos-dropzone');
    const fileInput = document.getElementById('anexos-file-input');

    if (dropzone) {
      dropzone.addEventListener('click', () => fileInput.click());
      
      dropzone.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.style.background = 'var(--color-background-alt)';
      });

      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.style.background = 'var(--color-background-alt)';
      });
      
      dropzone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.style.background = 'transparent';
      });
      
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.style.background = 'transparent';
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          AnexosApp.handleFiles(Array.from(e.dataTransfer.files));
        }
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
          AnexosApp.handleFiles(Array.from(e.target.files));
        }
        // Limpar o input para permitir selecionar o mesmo arquivo novamente
        e.target.value = '';
      });
    }

    if (!window.anexosCcClickAwayBound) {
      window.anexosCcClickAwayBound = true;
      document.addEventListener('click', (e) => {
        const combo = e.target && e.target.closest && e.target.closest('.anexos-cc-combo');
        const box = document.getElementById('anexos-cc-suggestions');
        if (!combo && box) box.style.display = 'none';
      });
    }

        // Prevenir que o navegador abra o PDF caso o usurio erre o alvo do drag and drop
    
    // Criar overlay global de drag and drop e registrar listeners globais APENAS UMA VEZ
    if (!window.anexosGlobalDragBound) {
      window.anexosGlobalDragBound = true;
      
      if (!document.getElementById('global-drag-overlay')) {
        const overlay = document.createElement('div');
        overlay.id = 'global-drag-overlay';
        overlay.style.cssText = 'position:fixed; top:0; left:0; width:100vw; height:100vh; background:rgba(27, 130, 83, 0.95); color:white; display:none; justify-content:center; align-items:center; z-index:99999; flex-direction:column; border: 8px dashed rgba(255,255,255,0.4); pointer-events:none; transition: all 0.2s ease;';
        overlay.innerHTML = '<i data-lucide="upload-cloud" style="width: 120px; height: 120px; margin-bottom: 30px; color: #fff;"></i><h1 style="font-size: 3rem; margin:0;">Solte seus anexos aqui</h1><p style="font-size: 1.2rem; opacity: 0.8; margin-top: 10px;">Os arquivos sero vinculados  unidade selecionada.</p>';
        document.body.appendChild(overlay);
      }

      let dragCounter = 0;

      window.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        const tab = document.getElementById('tab-anexos');
        if (tab && tab.style.display !== 'none') {
          dragCounter++;
          const overlay = document.getElementById('global-drag-overlay');
          if (overlay) overlay.style.display = 'flex';
          if (typeof lucide !== 'undefined') lucide.createIcons();
        }
      }, false);

      window.addEventListener('dragleave', (e) => {
        e.preventDefault();
        const tab = document.getElementById('tab-anexos');
        if (tab && tab.style.display !== 'none') {
          dragCounter--;
          if (dragCounter <= 0) {
            dragCounter = 0;
            const overlay = document.getElementById('global-drag-overlay');
            if (overlay) overlay.style.display = 'none';
          }
        }
      }, false);

      window.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }, false);

      window.addEventListener('drop', (e) => {
        e.preventDefault();
        dragCounter = 0;
        const overlay = document.getElementById('global-drag-overlay');
        if (overlay) overlay.style.display = 'none';
        
        const tab = document.getElementById('tab-anexos');
        if (tab && tab.style.display !== 'none') {
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            AnexosApp.handleFiles(Array.from(e.dataTransfer.files));
          }
        }
      }, false);

      window.addEventListener('paste', (e) => {
        const tab = document.getElementById('tab-anexos');
        if (tab && tab.style.display !== 'none') {
          if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
            AnexosApp.handleFiles(Array.from(e.clipboardData.files));
          }
        }
      });
    }
  },

  setData() {
    const textEl = document.getElementById("anexos-data");
    const pickerEl = document.getElementById("anexos-data-picker");
    const iso = (pickerEl && pickerEl.value) || anexosBrToIso(textEl && textEl.value);
    AnexosState.dataDocumento = iso ? anexosIsoToStored(iso) : "";
    if (AnexosState.files.length) this.renderFilesList();
    else this.checkCanSend();
  },

  commitDateFields(textId, pickerId, iso) {
    const textEl = document.getElementById(textId);
    const pickerEl = document.getElementById(pickerId);
    const safeIso = iso || "";
    if (textEl) {
      textEl.value = safeIso ? anexosStoredToBr(safeIso) : "";
      textEl.style.borderColor = "";
    }
    if (pickerEl) pickerEl.value = safeIso;

    if (textId === "anexos-data") {
      AnexosState.dataDocumento = safeIso ? anexosIsoToStored(safeIso) : "";
      if (AnexosState.files.length) this.renderFilesList();
      else this.checkCanSend();
      return;
    }

    const m = String(textId || "").match(/^anexo-file-date-(.+)$/);
    if (m) {
      const file = AnexosState.files.find((f) => String(f.id) === String(m[1]));
      if (file) {
        file.dateOverride = safeIso ? anexosIsoToStored(safeIso) : "";
        this.renderFilesList();
      }
    }
  },

  onDateTextInput(textId, pickerId, el) {
    if (!el) return;
    const masked = anexosApplyBrDateMask(el.value);
    el.value = masked;
    if (masked.length === 10) {
      const iso = anexosBrToIso(masked);
      if (iso) {
        el.style.borderColor = "#86efac";
        this.commitDateFields(textId, pickerId, iso);
      } else {
        el.style.borderColor = "#fca5a5";
      }
    } else {
      el.style.borderColor = "";
    }
  },

  onDateTextBlur(textId, pickerId, el) {
    if (!el) return;
    const raw = String(el.value || "").trim();
    if (!raw) {
      this.commitDateFields(textId, pickerId, "");
      return;
    }
    const iso = anexosBrToIso(raw);
    if (!iso) {
      el.style.borderColor = "#fca5a5";
      alert("Data inválida. Use dd/mm/aaaa (não pode ser futura).");
      el.focus();
      return;
    }
    this.commitDateFields(textId, pickerId, iso);
  },

  onDatePicked(textId, pickerId, el) {
    const iso = el && el.value ? el.value : "";
    if (iso && iso > anexosTodayIso()) {
      alert("A data não pode ser futura.");
      if (el) el.value = anexosTodayIso();
      this.commitDateFields(textId, pickerId, anexosTodayIso());
      return;
    }
    this.commitDateFields(textId, pickerId, iso);
  },

  openDatePicker(pickerId) {
    const picker = document.getElementById(pickerId);
    if (!picker) return;
    try {
      if (typeof picker.showPicker === "function") picker.showPicker();
      else picker.click();
    } catch (e) {
      picker.focus();
      picker.click();
    }
  },

  setDateToday(textId, pickerId) {
    this.commitDateFields(textId, pickerId, anexosTodayIso());
  },

  setContexto(val) {
    AnexosState.contexto = val;
    if (val === 'Cliente' && typeof window.startCustomerBackgroundSync === 'function') {
      window.startCustomerBackgroundSync(false, true);
    }
    anexosSoftRender();
  },

  _normCli(str) {
    return str ? String(str).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') : '';
  },

  _cliCache() {
    return (window.GlobalCustomerCache && Array.isArray(window.GlobalCustomerCache.data))
      ? window.GlobalCustomerCache.data
      : [];
  },

  _formatCliDoc(doc) {
    const d = String(doc || '').replace(/\D/g, '');
    if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    return String(doc || '');
  },

  _maskPhoneValue(raw) {
    let v = String(raw || '').replace(/\D/g, '');
    if (!v) return '';
    if (v.length <= 10) {
      v = v.replace(/^(\d{2})(\d)/g, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
    } else {
      v = v.replace(/^(\d{2})(\d)/g, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
    }
    return v.substring(0, 15);
  },

  onClienteTelInput(el) {
    if (!el) return;
    const masked = this._maskPhoneValue(el.value);
    el.value = masked;
    AnexosState.clienteBuscaTel = masked;
    this.sugerirCliente('tel', masked);
  },

  _closeCliSuggest(exceptId) {
    ['anexos-dd-nome', 'anexos-dd-tel', 'anexos-dd-email'].forEach((id) => {
      if (exceptId && id === exceptId) return;
      const box = document.getElementById(id);
      if (box) {
        box.classList.remove('is-open');
        box.innerHTML = '';
      }
    });
  },

  sugerirCliente(type, query) {
    if (typeof window.startCustomerBackgroundSync === 'function') {
      window.startCustomerBackgroundSync(false, true);
    }
    const map = { nome: 'anexos-dd-nome', tel: 'anexos-dd-tel', email: 'anexos-dd-email' };
    const ddId = map[type];
    const box = ddId ? document.getElementById(ddId) : null;
    if (!box) return;
    this._closeCliSuggest(ddId);

    const q = String(query || '').trim();
    const qNorm = this._normCli(q);
    const qNum = q.replace(/\D/g, '');
    if ((type === 'nome' || type === 'email') && qNorm.length < 2) {
      box.classList.remove('is-open');
      box.innerHTML = '';
      return;
    }
    if (type === 'tel' && qNum.length < 4) {
      box.classList.remove('is-open');
      box.innerHTML = '';
      return;
    }

    clearTimeout(AnexosState._cliSuggestTimer);
    AnexosState._cliSuggestTimer = setTimeout(() => {
      const cache = this._cliCache();
      let matches = [];
      if (type === 'nome') {
        const terms = qNorm.split(/\s+/).filter(Boolean);
        matches = cache.filter((c) => {
          const name = this._normCli(c.name);
          return terms.every((t) => name.includes(t));
        });
      } else if (type === 'tel') {
        matches = cache.filter((c) => {
          const phones = c.phones || [];
          return phones.some((p) => {
            const full = String(p.areaCode || '') + String(p.number || p.phoneNumber || '');
            return full.replace(/\D/g, '').includes(qNum);
          });
        });
      } else if (type === 'email') {
        matches = cache.filter((c) => this._normCli(c.email).includes(qNorm));
      }

      matches.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'));
      const top = matches.slice(0, 80);
      if (!top.length) {
        const loading = window.GlobalCustomerCache && window.GlobalCustomerCache.status === 'loading';
        box.innerHTML = loading
          ? `<div class="anexos-cli-suggest-empty">Carregando base de clientes…</div>`
          : `<div class="anexos-cli-suggest-empty">Nenhum cliente encontrado.</div>`;
        box.classList.add('is-open');
        return;
      }

      box.innerHTML = top.map((c) => {
        const doc = this._formatCliDoc(c.cpf || c.cnpj || c.cpfCnpj || '');
        const label = `${c.id} - ${anexosEsc(c.name || '')}${doc ? ' - ' + anexosEsc(doc) : ''}`;
        return `<div class="anexos-cli-suggest-item" onmousedown="event.preventDefault();AnexosApp.selecionarClienteCache('${String(c.id).replace(/'/g, '')}')">${label}</div>`;
      }).join('');
      box.classList.add('is-open');
    }, 280);
  },

  selecionarClienteCache(customerId) {
    const c = this._cliCache().find((x) => String(x.id) === String(customerId));
    if (!c) return;
    this._aplicarCliente(c);
    this._closeCliSuggest();
    anexosSoftRender();
  },

  _aplicarCliente(c) {
    if (!c) return;
    const docRaw = c.cpf || c.cnpj || c.cpfCnpj || '';
    AnexosState.idCliente = String(c.id || '');
    AnexosState.clienteNome = c.name || '';
    AnexosState.clienteBuscaId = String(c.id || '');
    AnexosState.clienteBuscaDoc = this._formatCliDoc(docRaw);
    AnexosState.clienteBuscaNome = c.name || '';
    AnexosState.clienteBuscaEmail = c.email || AnexosState.clienteBuscaEmail || '';
    if (!AnexosState.clienteBuscaTel && Array.isArray(c.phones) && c.phones[0]) {
      const p = c.phones[0];
      const full = String(p.areaCode || '') + String(p.number || p.phoneNumber || '');
      AnexosState.clienteBuscaTel = this._maskPhoneValue(full);
    }
    AnexosState.activeContract = null;
  },

  async buscarCliente() {
    if (typeof window.startCustomerBackgroundSync === 'function') {
      window.startCustomerBackgroundSync(false, true);
    }

    const idEl = document.getElementById('anexos-cli-id');
    const docEl = document.getElementById('anexos-cli-doc');
    const nomeEl = document.getElementById('anexos-cli-nome');
    const telEl = document.getElementById('anexos-cli-tel');
    const emailEl = document.getElementById('anexos-cli-email');

    AnexosState.clienteBuscaId = idEl ? idEl.value.replace(/\D/g, '') : (AnexosState.clienteBuscaId || '');
    AnexosState.clienteBuscaDoc = docEl ? docEl.value : (AnexosState.clienteBuscaDoc || '');
    AnexosState.clienteBuscaNome = nomeEl ? nomeEl.value.trim() : (AnexosState.clienteBuscaNome || '');
    AnexosState.clienteBuscaTel = telEl ? telEl.value : (AnexosState.clienteBuscaTel || '');
    AnexosState.clienteBuscaEmail = emailEl ? emailEl.value.trim() : (AnexosState.clienteBuscaEmail || '');

    const idQ = AnexosState.clienteBuscaId;
    const docQ = String(AnexosState.clienteBuscaDoc || '').replace(/\D/g, '');
    const nomeQ = AnexosState.clienteBuscaNome;
    const telQ = String(AnexosState.clienteBuscaTel || '').replace(/\D/g, '');
    const emailQ = AnexosState.clienteBuscaEmail;

    if (!idQ && !docQ && !nomeQ && !telQ && !emailQ) {
      alert('Preencha ID, CPF/CNPJ, nome, telefone ou e-mail para buscar o cliente.');
      return;
    }

    const cache = this._cliCache();
    let match = null;

    if (idQ) {
      match = cache.find((c) => String(c.id) === String(idQ)) || null;
      if (!match) {
        // Aceita ID digitado mesmo fora do cache local
        AnexosState.idCliente = idQ;
        AnexosState.clienteNome = AnexosState.clienteNome || '';
        AnexosState.clienteBuscaId = idQ;
        try {
          if (window.SiengeApiService && typeof SiengeApiService.getCustomer === 'function') {
            const cData = await SiengeApiService.getCustomer(idQ);
            if (cData && (cData.id || cData.name)) {
              this._aplicarCliente({
                id: cData.id || idQ,
                name: cData.name || cData.nome || '',
                email: cData.email || '',
                cpf: cData.cpf || '',
                cnpj: cData.cnpj || '',
                cpfCnpj: cData.cpfCnpj || '',
                phones: cData.phones || []
              });
            }
          }
        } catch (e) { /* segue com o ID */ }
        this._closeCliSuggest();
        anexosSoftRender();
        return;
      }
    }

    if (!match && docQ.length >= 11) {
      match = cache.find((c) => {
        const d = String(c.cpf || c.cnpj || c.cpfCnpj || '').replace(/\D/g, '');
        return d && d === docQ;
      }) || null;
      if (!match) {
        try {
          const cRes = await fetch(anexosApiUrl(`/sienge-proxy/customers?cpfCnpj=${encodeURIComponent(docQ)}`), {
            headers: { Authorization: typeof getBasicAuthHeader !== 'undefined' ? getBasicAuthHeader() : '' }
          });
          if (cRes.ok) {
            const cData = await cRes.json();
            const hit = cData && cData.results && cData.results[0];
            if (hit) {
              this._aplicarCliente(hit);
              this._closeCliSuggest();
              anexosSoftRender();
              return;
            }
          }
        } catch (e) {
          console.warn('[Anexos] busca CPF/CNPJ', e);
        }
      }
    }

    if (!match && nomeQ) {
      const terms = this._normCli(nomeQ).split(/\s+/).filter(Boolean);
      match = cache.find((c) => {
        const name = this._normCli(c.name);
        return terms.every((t) => name.includes(t));
      }) || null;
    }
    if (!match && telQ.length >= 4) {
      match = cache.find((c) => {
        const phones = c.phones || [];
        return phones.some((p) => {
          const full = String(p.areaCode || '') + String(p.number || p.phoneNumber || '');
          return full.replace(/\D/g, '').includes(telQ);
        });
      }) || null;
    }
    if (!match && emailQ) {
      const em = this._normCli(emailQ);
      match = cache.find((c) => this._normCli(c.email).includes(em)) || null;
    }

    if (!match) {
      alert('Cliente não encontrado na base geral. Confira os dados ou aguarde a sincronização da base de clientes.');
      return;
    }

    this._aplicarCliente(match);
    this._closeCliSuggest();
    anexosSoftRender();
  },

  async selecionarUnidade(unitId) {
    const gen = ++AnexosState.selectGen;
    // Cancela qualquer sync em massa do espelho — o clique só cuida DESTE contrato
    AnexosState._mapaSyncGen += 1;
    try {
      if (AnexosState._selectAbort) AnexosState._selectAbort.abort();
    } catch (e) {}
    const abortCtrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    AnexosState._selectAbort = abortCtrl;
    const signal = abortCtrl ? abortCtrl.signal : null;
    const stillThis = () => gen === AnexosState.selectGen && String(AnexosState.selectedUnidade) === String(unitId || '');

    AnexosState.selectedUnidade = unitId || '';
    AnexosState.activeContract = null;
    AnexosState.contractAttachments = [];
    AnexosState.files = [];
    AnexosState.importedContracts.clear();
    AnexosState.downloadedFilesIds.clear();
    AnexosState.tituloReceber = null;
    AnexosState.loadingUnidadeAnexos = !!unitId;

    try { clearTimeout(AnexosState._loadingWatchdog); } catch (e) {}
    if (unitId) {
      AnexosState._loadingWatchdog = setTimeout(() => {
        if (gen === AnexosState.selectGen && AnexosState.loadingUnidadeAnexos) {
          console.warn('[Anexos] watchdog: liberando loading travado');
          AnexosState.loadingUnidadeAnexos = false;
          anexosSoftRender({ forceFull: true });
          anexosPatchMapaSelection(unitId);
        }
      }, 15000);
    }

    if (!unitId) {
      AnexosState.loadingUnidadeAnexos = false;
      anexosSoftRender({ forceFull: true });
      return;
    }
    // Com mapa ligado: não reconstrói centenas de quadrinhos (isso congelava a aba).
    anexosSoftRender({ forceFull: true });
    anexosPatchMapaSelection(unitId);

    try {
      const ccInput = document.getElementById('anexos-cc');
      const ccRaw = AnexosState.cc || (ccInput ? ccInput.value : '');
      const enterpriseId = String(ccRaw || '').split(' - ')[0].trim();
      const meta = AnexosState.mapaMeta[String(unitId)] || {};
      const matchUnit = (AnexosState.unidades || []).find(u => String(u.id) === String(unitId));
      const nomeUnidade = (matchUnit && matchUnit.name) || meta.unitName || '';

      if (!enterpriseId && !meta.contractId) {
        AnexosState.loadingUnidadeAnexos = false;
        anexosSoftRender({ forceFull: true });
        return;
      }

      const mainC = await anexosResolveSalesContract(enterpriseId, unitId, nomeUnidade, meta, signal);
      if (!stillThis()) return;

      if (!mainC) {
        const uAtt = await anexosFetchJson(`/sienge-proxy/units/${encodeURIComponent(unitId)}/attachments`, 12000, signal);
        if (!stillThis()) return;
        const unitResults = ((uAtt && uAtt.results) || []).map(a => ({
          ...a,
          isUnitAttachment: true,
          unitId,
          description: a.description ? `(Unidade) ${a.description}` : `(Unidade) Arquivo`
        }));
        AnexosState.contractAttachments = anexosDedupeAttachments(unitResults);
        AnexosState.loadingUnidadeAnexos = false;
        if (AnexosState.contractAttachments.length) {
          AnexosState.activeContract = {
            id: meta.contractId || ('unit-' + unitId),
            contractNumber: meta.contractNumber || unitId,
            customerName: '—',
            unitId,
            enterpriseId,
            unitName: nomeUnidade
          };
        }
        anexosSoftRender({ forceFull: true });
        anexosPatchMapaSelection(unitId);
        // Sem auto-download — evita freeze na aba
        return;
      }

      const mainCust = (mainC.salesContractCustomers || []).find(cust => cust.main === true)
        || (mainC.salesContractCustomers || [])[0]
        || {};
      let fmtDate = '';
      if (mainC.contractDate || mainC.saleDate) {
        const rawD = mainC.contractDate || mainC.saleDate;
        const parts = String(rawD).split('-');
        fmtDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : rawD;
      }

      let billId = mainC.receivableBillId || mainC.billReceivableId
        || (matchUnit && (matchUnit.receivableBillId || matchUnit.currentReceivableBillId))
        || null;
      if (!billId && unitId) {
        const uData = await anexosFetchJson(`/sienge-proxy/units/${encodeURIComponent(unitId)}`, 8000, signal);
        if (uData) billId = uData.receivableBillId || uData.currentReceivableBillId || uData.billReceivableId || null;
      }
      if (!stillThis()) return;

      AnexosState.activeContract = {
        id: mainC.id,
        contractNumber: mainC.contractNumber || mainC.number || mainC.id,
        customerName: mainCust.name || mainCust.customerName || mainC.customerName || 'Cliente',
        contractDate: fmtDate,
        customerId: mainCust.customerId || mainCust.id,
        customers: mainC.salesContractCustomers || [],
        unitId: unitId,
        enterpriseId: enterpriseId || meta.enterpriseId || '',
        unitName: nomeUnidade,
        receivableBillId: billId
      };

      if (AnexosState.contexto === 'Ambos' && !AnexosState.idCliente) {
        let doc = mainCust.cpf || mainCust.cnpj || mainCust.cpfCnpj;
        if (!doc && (mainCust.id || mainCust.customerId) && window.SiengeApiService) {
          try {
            const cData = await Promise.race([
              window.SiengeApiService.getCustomer(mainCust.id || mainCust.customerId),
              new Promise((resolve) => setTimeout(() => resolve(null), 4000))
            ]);
            if (cData) doc = cData.cpfCnpj || cData.cpf || cData.cnpj;
          } catch (e) {}
        }
        if (doc) {
          const cleanDoc = String(doc).replace(/\D/g, '');
          if (cleanDoc.length === 11) AnexosState.idCliente = cleanDoc.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
          else if (cleanDoc.length === 14) AnexosState.idCliente = cleanDoc.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
          else AnexosState.idCliente = doc;
        }
      }

      // Um único full render para mostrar o contrato; depois só patch leve
      anexosSoftRender({ forceFull: true });
      anexosPatchMapaSelection(unitId);
      Promise.resolve(anexosHydrateContractPeople()).then(() => {
        if (!stillThis()) return;
        const nameEl = document.querySelector('#anexos-contract-info .anexos-contract-line span');
        if (nameEl && AnexosState.activeContract) {
          anexosPatchLoadingUi();
        }
      }).catch(() => {});
      Promise.resolve(this.loadTituloReceber(AnexosState.activeContract)).catch(() => {});

      const mainCustId = mainCust.customerId || mainCust.id;
      let attData = null;
      let uAttData = null;
      try {
        [attData, uAttData] = await Promise.all([
          anexosFetchJson(`/sienge-proxy/sales-contracts/${mainC.id}/attachments`, 12000, signal),
          anexosFetchJson(`/sienge-proxy/units/${encodeURIComponent(unitId)}/attachments`, 12000, signal)
        ]);
      } catch (e) {
        console.warn('[Anexos] falha ao listar anexos', e);
      }
      if (!stillThis()) return;

      let allAttachments = [];
      if (attData) {
        allAttachments = allAttachments.concat((attData.results || []).map(a => ({
          ...a,
          _sourceContractId: mainC.id
        })));
      }
      if (uAttData) {
        allAttachments = allAttachments.concat((uAttData.results || []).map(a => ({
          ...a,
          isUnitAttachment: true,
          unitId,
          description: a.description ? `(Unidade) ${a.description}` : `(Unidade) Arquivo`
        })));
      }

      AnexosState.contractAttachments = anexosDedupeAttachments(allAttachments);
      AnexosState.loadingUnidadeAnexos = false;
      anexosPatchLoadingUi();
      anexosPatchMapaSelection(unitId);
      // Sem auto-download no clique — evita freeze; usuário usa “Baixar N Anexos”

      if (mainCustId && AnexosState.contexto !== 'Unidade') {
        this._enrichAttachmentsFromClienteOnly({
          gen: gen,
          unitId: unitId,
          mainCustId: mainCustId,
          enterpriseId: enterpriseId,
          nomeUnidade: nomeUnidade
        });
      }
    } catch (e) {
      console.error('Erro ao buscar contrato vigente:', e);
      if (stillThis()) {
        AnexosState.loadingUnidadeAnexos = false;
        anexosSoftRender({ forceFull: true });
      }
    } finally {
      try { clearTimeout(AnexosState._loadingWatchdog); } catch (e) {}
      if (stillThis() && AnexosState.loadingUnidadeAnexos) {
        AnexosState.loadingUnidadeAnexos = false;
        anexosPatchLoadingUi();
      }
    }
  },

  /** Anexos do cliente titular deste contrato (filtrados pela unidade). */
  async _enrichAttachmentsFromClienteOnly(ctx) {
    const stillThis = () => ctx.gen === AnexosState.selectGen && String(AnexosState.selectedUnidade) === String(ctx.unitId || '');
    try {
      if (!ctx.mainCustId || AnexosState.contexto === 'Unidade') return;
      const cAttData = await anexosFetchJson(`/sienge-proxy/customers/${ctx.mainCustId}/attachments`);
      if (!stillThis()) return;
      if (!cAttData || !Array.isArray(cAttData.results) || !cAttData.results.length) return;
      const extra = cAttData.results
        .filter(a => anexosAttachmentBelongsToUnit(a, {
          enterpriseId: ctx.enterpriseId,
          unitName: ctx.nomeUnidade,
          unitId: ctx.unitId
        }))
        .map(a => ({
          ...a,
          isCustomerAttachment: true,
          customerId: ctx.mainCustId,
          description: a.description ? `(Cliente ${ctx.mainCustId}) ${a.description}` : `(Cliente ${ctx.mainCustId}) Arquivo`
        }));
      if (!extra.length) return;
      AnexosState.contractAttachments = anexosDedupeAttachments(
        (AnexosState.contractAttachments || []).concat(extra)
      );
      anexosPatchLoadingUi();
      anexosPatchMapaSelection(ctx.unitId);
      // Só atualiza contagem do botão Baixar — sem reiniciar download
    } catch (e) {
      console.warn('[Anexos] anexos cliente', e);
    }
  },

  async _enrichAttachmentsFromClienteAndHistorico(ctx) {
    await this._enrichAttachmentsFromClienteOnly(ctx);
    if (!(ctx.gen === AnexosState.selectGen && String(AnexosState.selectedUnidade) === String(ctx.unitId || ''))) return;
    await this._enrichAttachmentsFromHistorico(ctx);
  },

  async _enrichAttachmentsFromHistorico(ctx) {
    const stillThis = () => ctx.gen === AnexosState.selectGen && String(AnexosState.selectedUnidade) === String(ctx.unitId || '');
    try {
      const numContrato = ctx.mainC.contractNumber || ctx.mainC.number || ctx.mainC.id;
      if (!ctx.enterpriseId || !ctx.nomeUnidade || !numContrato) return;
      const historicCustomers = await anexosFetchJsonUrl(anexosApiUrl(
        `/api/sienge/historico-cessao?unidade=${encodeURIComponent(ctx.nomeUnidade)}&empreendimento=${encodeURIComponent(ctx.enterpriseId)}&contrato=${encodeURIComponent(numContrato)}`
      ), 8000);
      if (!stillThis() || !Array.isArray(historicCustomers) || !historicCustomers.length) return;

      const extra = [];
      for (const hc of historicCustomers) {
        const custId = hc && hc.customerId;
        if (!custId || String(custId) === String(ctx.mainCustId)) continue;
        const cAttData = await anexosFetchJson(`/sienge-proxy/customers/${custId}/attachments`);
        if (!stillThis()) return;
        if (!cAttData || !Array.isArray(cAttData.results)) continue;
        cAttData.results
          .filter(a => anexosAttachmentBelongsToUnit(a, {
            enterpriseId: ctx.enterpriseId,
            unitName: ctx.nomeUnidade,
            unitId: ctx.unitId
          }))
          .forEach(a => {
            extra.push({
              ...a,
              isCustomerAttachment: true,
              customerId: custId,
              description: a.description ? `(Cliente ${custId}) ${a.description}` : `(Cliente ${custId}) Arquivo`
            });
          });
        await new Promise((r) => setTimeout(r, 0));
      }
      if (!extra.length || !stillThis()) return;
      AnexosState.contractAttachments = anexosDedupeAttachments(
        (AnexosState.contractAttachments || []).concat(extra)
      );
      anexosPatchLoadingUi();
      anexosPatchMapaSelection(ctx.unitId);
    } catch (e) {
      console.warn('[Anexos] histórico cessão', e);
    }
  },

  /**
   * Lê a 1ª página (PDF) ou a imagem e classifica a TAG via /api/ocr/classify.
   * Retorna o nome da tag ativa (ou string vazia se DOC/falha).
   */
  async runOcrOnFileObj(fileObj) {
    if (!fileObj || !fileObj.file || !(fileObj.file.size > 0)) return '';
    const ext = String(fileObj.ext || '').toLowerCase();
    if (!['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) return '';

    if (!(AnexosState.tagMemory || []).length) {
      await anexosLoadTagMemory();
    }

    let ocrImageB64 = fileObj.base64;
    if (!ocrImageB64) {
      ocrImageB64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => resolve(e.target.result);
        reader.onerror = reject;
        reader.readAsDataURL(fileObj.file);
      });
      fileObj.base64 = ocrImageB64;
    }

    let fingerprintCanvas = null;
    if (ext === 'pdf' && window['pdfjs-dist/build/pdf']) {
      fileObj.status = 'Convertendo PDF para OCR...';
      this.renderFilesList();
      const pdfjsLib = window['pdfjs-dist/build/pdf'];
      const pdfUrl = URL.createObjectURL(fileObj.file);
      try {
        const pdfDoc = await pdfjsLib.getDocument(pdfUrl).promise;
        const page = await pdfDoc.getPage(1);
        const scale = 1.5;
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        await page.render({ canvasContext: context, viewport }).promise;
        ocrImageB64 = canvas.toDataURL('image/jpeg', 0.8);
        fingerprintCanvas = canvas;
        if (!fileObj.thumbUrl) {
          const edge = 280;
          const s = edge / Math.max(canvas.width, canvas.height);
          if (s >= 1) {
            fileObj.thumbUrl = canvas.toDataURL('image/jpeg', 0.82);
          } else {
            const mini = document.createElement('canvas');
            mini.width = Math.max(1, Math.round(canvas.width * s));
            mini.height = Math.max(1, Math.round(canvas.height * s));
            const mctx = mini.getContext('2d');
            mctx.fillStyle = '#ffffff';
            mctx.fillRect(0, 0, mini.width, mini.height);
            mctx.drawImage(canvas, 0, 0, mini.width, mini.height);
            fileObj.thumbUrl = mini.toDataURL('image/jpeg', 0.82);
          }
        }
      } finally {
        URL.revokeObjectURL(pdfUrl);
      }
    } else if (['jpg', 'jpeg', 'png'].includes(ext)) {
      try {
        fingerprintCanvas = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            c.getContext('2d').drawImage(img, 0, 0);
            resolve(c);
          };
          img.onerror = reject;
          img.src = ocrImageB64;
        });
      } catch (e) {}
    }

    fileObj.status = 'Lendo documento (OCR)...';
    this.renderFilesList();

    // 18/12/2026: foto de celular inteira passava do limite da leitura (vinha vazia e caía na memória).
    // Vai reduzida a no máximo 1600 px, em JPEG.
    let envioB64 = ocrImageB64;
    try {
      const src = fingerprintCanvas;
      if (src && src.width && src.height) {
        const k = Math.min(1, 1600 / Math.max(src.width, src.height));
        const c2 = document.createElement('canvas');
        c2.width = Math.max(1, Math.round(src.width * k));
        c2.height = Math.max(1, Math.round(src.height * k));
        const x2 = c2.getContext('2d');
        x2.fillStyle = '#ffffff';
        x2.fillRect(0, 0, c2.width, c2.height);
        x2.drawImage(src, 0, 0, c2.width, c2.height);
        envioB64 = c2.toDataURL('image/jpeg', 0.8);
      }
    } catch (e) { envioB64 = ocrImageB64; }

    const tagNames = (AnexosState.tagsAtivas || []).map((t) => t.name).filter(Boolean);
    // 17/12/2026: leitura de verdade (Claude) da 1ª página: TAG, quem é o titular e a data. O /api/ocr/classify
    // não existia; sem texto, a memória casava tudo com a última TAG confirmada.
    const pessoasCtr = anexosContractPeople().map((p) => ({ id: p.id, nome: p.name, papel: p.role }));
    const res = await fetch(anexosApiUrl('/api/anexos-classificar'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_data: envioB64, tags: tagNames, pessoas: pessoasCtr, nome_arquivo: fileObj.originalName || '' })
    });
    const ocrData = await res.json().catch(() => ({}));
    if (!res.ok) console.warn('[Anexos] leitura do documento', ocrData.error || res.status);
    fileObj._iaLeu = !!(res.ok && ocrData.ok);
    fileObj._iaErro = res.ok ? '' : String(ocrData.error || ('erro ' + res.status)).slice(0, 120);
    fileObj._iaResumo = String(ocrData.resumo || '');
    fileObj._iaCerteza = String(ocrData.certeza || '');
    fileObj._iaPessoas = Array.isArray(ocrData.pessoas) ? ocrData.pessoas.map(String) : [];
    fileObj._iaNome = String(ocrData.nome || '');
    if (ocrData.data && /^\d{4}-\d{2}-\d{2}$/.test(ocrData.data) && !fileObj.dateOverride && typeof anexosIsoToStored === 'function') {
      fileObj.dateOverride = anexosIsoToStored(ocrData.data);
    }
    const rawTag = String(ocrData.tag || '').trim();
    const ocrText = String(ocrData.text || ocrData.raw || '');
    const fp = fingerprintCanvas
      ? await anexosFingerprintFromCanvas(fingerprintCanvas, ocrText || rawTag)
      : anexosFingerprintFromImageDataUrl(ocrImageB64, ocrText || rawTag);
    fileObj._fingerprint = fp;

    // 18/12/2026: a leitura manda. Leitura com certeza baixa não vale; a memória de TAGs só entra quando a
    // leitura falhou de vez, e mesmo assim como sugestão (status Revisar), nunca como "Pronto".
    const resolved = fileObj._iaCerteza === 'baixa' ? '' : anexosResolveActiveTag(rawTag);
    if (!resolved || resolved.toUpperCase() === 'DOC') {
      const fromMemory = fileObj._iaLeu ? '' : anexosMatchTagMemory(fp);
      if (fromMemory) { fileObj._sugestaoMemoria = true; return fromMemory; }
      // Memória para aprendizado futuro (sem tag ainda)
      fileObj._pendingMemory = { ...fp, tag: '', pending: true };
      return '';
    }
    return resolved;
  },

  async applyTagFromOcrOrName(fileObj, nameHint, opts) {
    const skipOcr = !!(opts && opts.skipOcr);
    // 18/12/2026: o nome do arquivo só vale se casar exato com uma TAG e não for um nome numerado "(2)", "(3)"
    // (sinal de nome gerado por uma classificação anterior, que pode estar errada).
    const fromName = anexosTagExataDoNome(nameHint || '') || anexosTagExataDoNome(anexosGuessTagFromDescription(fileObj.originalName || ''));
    const ext = String(fileObj.ext || '').toLowerCase();
    const legivel = ['pdf', 'jpg', 'jpeg', 'png'].includes(ext);
    const usar = (tag, pronto) => {
      fileObj.tags = [tag];
      fileObj.status = pronto ? 'Pronto' : 'Revisar';
      anexosMarkAutoTagged(fileObj, tag);
      anexosAssignClientTarget(fileObj, { autoDefault: true });
      return tag;
    };

    // Anexos baixados do Sienge: sem leitura em massa (trava a aba); o botão "Ler documento" lê um a um.
    if (skipOcr || !legivel) {
      if (fromName) return usar(fromName, true);
      fileObj.tags = [];
      fileObj.status = 'Revisar';
      return '';
    }

    // Envio pelo computador/celular: lê sempre (TAG e titular), mesmo quando o nome parece certo.
    let ocrTag = '';
    try {
      ocrTag = await this.runOcrOnFileObj(fileObj);
    } catch (err) {
      console.error('Erro no OCR:', err);
      fileObj._iaErro = String((err && err.message) || err).slice(0, 120);
    }
    if (ocrTag && !fileObj._sugestaoMemoria) return usar(ocrTag, true);
    if (fromName) return usar(fromName, true);
    if (ocrTag) return usar(ocrTag, false);

    // Sem identificação: deixa Revisar e grava rascunho de memória
    if (fileObj._pendingMemory) {
      anexosSaveTagMemory({ ...fileObj._pendingMemory, originalName: fileObj.originalName || '' });
    }
    fileObj.tags = [];
    fileObj.status = 'Revisar';
    return '';
  },

  // 18/12/2026: "Ler documento" no cartão de um anexo (os baixados do Sienge não são lidos em massa).
  async lerDocumento(fileId) {
    const fileObj = (AnexosState.files || []).find((f) => String(f.id) === String(fileId));
    if (!fileObj || !fileObj.file || fileObj._lendo) return;
    fileObj._lendo = true;
    fileObj.tags = [];
    fileObj.targetCustomerIds = [];
    fileObj.targetCustomerId = '';
    fileObj._sugestaoMemoria = false;
    try { await this.applyTagFromOcrOrName(fileObj, '', {}); } finally { fileObj._lendo = false; }
    this.renderFilesList();
    this.checkCanSend();
  },

  importarAnexosDoContrato(opts) {
    if (!AnexosState.activeContract) {
      if (!(opts && opts.auto)) alert('Selecione uma unidade/contrato primeiro.');
      return;
    }
    if (!AnexosState.contractAttachments.length) {
      if (!(opts && opts.auto)) alert('Nenhum anexo encontrado neste contrato.');
      return;
    }
    const auto = !!(opts && opts.auto);
    const force = !!(opts && opts.force);
    // OCR em massa congela a aba — só roda se pedir explicitamente { ocr: true }
    const skipOcr = !(opts && opts.ocr);
    
    const isModal = window.anexosTargetId === 'anexos-cliente-root';

    if (!force && !isModal && AnexosState.importedContracts.has(AnexosState.activeContract.id) && AnexosState.files.length) {
      if (!auto) alert("Os anexos deste contrato já foram importados nesta sessão.");
      return;
    }

    const attachmentsToImport = AnexosState.contractAttachments.filter(att => {
        const attId = anexosAttId(att);
        if (!attId) return true; // tenta mesmo sem id (usa fallback de nome)
        return !AnexosState.files.some(f => String(f.downloadedId) === attId);
    });

    if (attachmentsToImport.length === 0) {
        if (!auto) {
          if (AnexosState.files.length) alert("Todos os anexos deste contrato já estão na lista.");
          else alert("Não foi possível identificar os IDs dos anexos no Sienge. Tente novamente ou recarregue a unidade.");
        }
        return;
    }

    const novos = attachmentsToImport.map((att, i) => {
      const fName = att.fileName || att.description || 'Anexo Sienge.pdf';
      const extMatch = fName.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'pdf';
      const guessedTag = anexosResolveActiveTag(anexosGuessTagFromDescription(att.description || fName));
      const attId = anexosAttId(att) || (`tmp_${i}_${String(fName).slice(0, 40)}`);
      
      const fileObj = {
        id: 'imported_' + Math.random().toString(36).substr(2, 9),
        originalName: fName,
        file: { name: fName, size: 0, type: ext === 'pdf' ? 'application/pdf' : 'image/jpeg' },
        base64: null,
        ext: ext,
        size: 0,
        tagOriginal: guessedTag || '',
        tags: guessedTag ? [guessedTag] : [],
        status: 'Na fila...',
        uploadProgress: 0,
        previewUrl: null,
        dateOverride: '',
        downloadedId: attId,
        _importAtt: att
      };
      return fileObj;
    });

    AnexosState.files = force
      ? [...AnexosState.files.filter((f) => !novos.some((n) => String(n.downloadedId) === String(f.downloadedId))), ...novos]
      : [...AnexosState.files, ...novos];
    AnexosState.importedContracts.add(AnexosState.activeContract.id);
    this.renderFilesList();
    this.checkCanSend();
    try {
      const host = document.getElementById('anexos-contract-actions');
      if (host && AnexosState.activeContract) {
        const nAtt = AnexosState.contractAttachments.length;
        const nFiles = AnexosState.files.length;
        if (nAtt > 0 && nFiles > 0) {
          host.innerHTML = `<span class="anexos-imported-badge"><i data-lucide="check-circle" style="width:16px;"></i> ${nFiles} na lista · <button type="button" class="btn btn-outline anexos-ctrl" style="padding:2px 8px;font-size:0.75rem;margin-left:6px;" onclick="AnexosApp.importarAnexosDoContrato({ force: true, skipOcr: true })">Baixar de novo</button></span>`;
        } else         if (nAtt > 0) {
          host.innerHTML = `<button type="button" class="btn btn-outline anexos-ctrl" style="padding:0 14px;font-weight:600;border-color:var(--color-primary);color:var(--color-primary);display:inline-flex;align-items:center;gap:6px;" onclick="AnexosApp.importarAnexosDoContrato({ force: true, skipOcr: true })"><i data-lucide="download" style="width:16px;"></i> Baixar ${nAtt} Anexos</button>`;
        }
        anexosCreateIcons(host);
      }
      // Esconde faixa "Carregando anexos..." se ainda estiver no DOM
      document.querySelectorAll('.anexos-unidade-loading').forEach((el) => { el.style.display = 'none'; });
    } catch (e) {}

    // Download com 1 arquivo por vez; OCR só se pedido (auto = sem OCR para não travar)
    const queue = novos.slice();
    const concurrency = 1;
    let listDirty = false;
    let listTimer = null;
    const scheduleListRender = () => {
      listDirty = true;
      if (listTimer) return;
      listTimer = setTimeout(() => {
        listTimer = null;
        if (!listDirty) return;
        listDirty = false;
        AnexosApp.renderFilesList();
      }, 120);
    };
    const runOne = async (fileObj) => {
      const att = fileObj._importAtt;
      delete fileObj._importAtt;
      try {
        fileObj.status = 'Baixando arquivo...';
        scheduleListRender();
        const attId = anexosAttId(att) || fileObj.downloadedId;
        const contractId = att._sourceContractId || (AnexosState.activeContract && AnexosState.activeContract.id);
        const bases = [];
        if (att.isCustomerAttachment) {
          bases.push(anexosApiUrl(`/sienge-proxy/customers/${att.customerId}/attachments/${attId}`));
        } else if (att.isUnitAttachment) {
          bases.push(anexosApiUrl(`/sienge-proxy/units/${att.unitId || AnexosState.selectedUnidade}/attachments/${attId}`));
        } else {
          bases.push(anexosApiUrl(`/sienge-proxy/sales-contracts/${contractId}/attachments/${attId}`));
        }
        fileObj._downloadUnitId = AnexosState.selectedUnidade;
        fileObj._downloadContractId = contractId;
        let res = null;
        let lastErr = '';
        for (const base of bases) {
          for (const url of [base + '/file', base]) {
            try {
              res = await fetch(url, { headers: { 'Authorization': getBasicAuthHeader() } });
              if (res.ok) break;
              lastErr = `${res.status}`;
              res = null;
            } catch (e) {
              lastErr = e.message || 'fetch';
              res = null;
            }
          }
          if (res && res.ok) break;
        }
        if (String(fileObj._downloadUnitId) !== String(AnexosState.selectedUnidade)) {
          AnexosState.files = AnexosState.files.filter(f => f.id !== fileObj.id);
          scheduleListRender();
          return;
        }
        if (res && res.ok) {
          const blob = await res.blob();
          // Evita gravar JSON de erro como PDF
          const ctype = String(res.headers.get('content-type') || blob.type || '');
          if (/json|text\/html/i.test(ctype) && blob.size < 5000) {
            fileObj.status = 'Erro: resposta inválida do Sienge';
            scheduleListRender();
            return;
          }
          fileObj.size = blob.size;
          fileObj.file = new File([blob], fileObj.originalName, { type: blob.type || (fileObj.ext === 'pdf' ? 'application/pdf' : 'image/jpeg') });
          if (['jpg', 'jpeg', 'png', 'pdf'].includes(fileObj.ext)) {
            fileObj.previewUrl = URL.createObjectURL(blob);
          }
          fileObj.status = skipOcr ? 'Identificando TAG…' : 'Identificando TAG (OCR)...';
          scheduleListRender();
          await AnexosApp.applyTagFromOcrOrName(fileObj, fileObj.tagOriginal || fileObj.originalName, { skipOcr });
          scheduleListRender();
          AnexosApp.checkCanSend();
        } else {
          fileObj.status = lastErr === '403'
            ? 'Erro: sem permissão no Sienge para baixar'
            : `Erro: ${lastErr || 'download'}`;
          scheduleListRender();
        }
      } catch (e) {
        fileObj.status = `Exceção: ${(e.message || '').substring(0, 40)}`;
        scheduleListRender();
      }
      await new Promise((r) => setTimeout(r, 0));
    };
    let qi = 0;
    const workers = Array.from({ length: concurrency }, async () => {
      while (qi < queue.length) {
        if (String(AnexosState.selectedUnidade) !== String(queue[0] && queue[0]._downloadUnitId || AnexosState.selectedUnidade)
            && AnexosState.selectGen) {
          // se o usuário mudou de lote, os itens já se limpam no selecionarUnidade
        }
        const idx = qi++;
        await runOne(queue[idx]);
      }
    });
    Promise.all(workers).then(() => {
      AnexosApp.renderFilesList();
      AnexosApp.checkCanSend();
      anexosPatchLoadingUi();
      // 16/12/2026: depois de baixar tudo, lê os sem TAG um por vez (OCR) e pergunta "Acertei a tag?".
      if (skipOcr) AnexosApp.ocrPendentesEmSegundoPlano();
    }).catch(() => {});
  },

  /**
   * 16/12/2026: classifica sozinho os arquivos que ficaram sem TAG (importados do contrato sem OCR).
   * Um arquivo por vez, com pausa entre eles, para não travar a aba. Para se o usuário trocar de lote.
   * Se o usuário escolher a TAG enquanto o OCR roda, a escolha dele vale. Acertando, aparece "Acertei a tag?".
   */
  ocrPendentesEmSegundoPlano() {
    if (this._ocrFilaRodando) return;
    this._ocrFilaRodando = true;
    const unidade = String(AnexosState.selectedUnidade || '');
    const semTag = (x) => x && x.file && x.file.size > 0 && !(x.tags && x.tags.length) && !x._ocrTentado
      && ['pdf', 'jpg', 'jpeg', 'png'].includes(String(x.ext || '').toLowerCase())
      && /^Revisar$|^Identificando TAG/.test(String(x.status || ''));
    const rodar = async () => {
      try {
        for (;;) {
          if (String(AnexosState.selectedUnidade || '') !== unidade) break;
          const f = AnexosState.files.find(semTag);
          if (!f) break;
          f._ocrTentado = true;
          let tag = '';
          try { tag = await this.runOcrOnFileObj(f); } catch (e) { console.warn('[Anexos] OCR em segundo plano', e); }
          if (!AnexosState.files.includes(f)) continue;
          if (f.tags && f.tags.length) {
            this.evalFileStatus(f);
          } else if (tag) {
            f.tags = [tag];
            f.status = 'Pronto';
            anexosMarkAutoTagged(f, tag);
            anexosAssignClientTarget(f, { autoDefault: true });
          } else {
            if (f._pendingMemory) anexosSaveTagMemory({ ...f._pendingMemory, originalName: f.originalName || '' });
            f.status = 'Revisar';
          }
          this.renderFilesList();
          this.checkCanSend();
          await new Promise((r) => setTimeout(r, 150));
        }
      } finally {
        this._ocrFilaRodando = false;
      }
    };
    setTimeout(rodar, 300);
  },

  tagDestino(tag) {
    const raw = String(tag && (tag.destino || tag.type || "") || "");
    return raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().indexOf("client") >= 0 ? "Cliente" : "Unidade";
  },

  tagIsActive(status) {
    const s = String(status == null || status === "" ? "ativa" : status)
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    return s !== "inativa" && s !== "inativo" && s !== "false" && s !== "0";
  },

  normalizeTag(raw, id) {
    const data = raw || {};
    const name = String(data.name || data.nome || data.tag || "").trim();
    if (!name) return null;
    return {
      id: id || data.id || "",
      name: name,
      destino: this.tagDestino(data),
      status: this.tagIsActive(data.status) ? "Ativa" : "Inativa",
      // 28/12/2026: TAG que pode repetir no mesmo lote/cliente (marcada pelo administrador principal).
      permite_repetir: data.permite_repetir === true
    };
  },

  async loadTagsAtivas(force) {
    const fresh = AnexosState.tagsLoadedAt && (Date.now() - AnexosState.tagsLoadedAt) < 8000;
    if (!force && fresh) return AnexosState.tagsAtivas;
    if (this._tagsLoading) return this._tagsLoading;
    this._tagsLoading = this.fetchTagsAtivas();
    try { return await this._tagsLoading; }
    finally { this._tagsLoading = null; }
  },

  async fetchTagsAtivas() {
    const signature = () => (AnexosState.tagsAtivas || []).map((t) => t.name + "|" + t.destino).join("\n");
    const before = signature();
    try {
      if (!window.DadosNucleo) {
        throw new Error("Banco de dados não está inicializado.");
      }
      // tags no Supabase (tabela tags).
      const lista = await window.DadosNucleo.tabela("tags").listar();
      const tags = [];
      const seen = new Set();
      lista.forEach((item) => {
        const dados = Object.assign({}, item);
        delete dados.id;
        const row = this.normalizeTag(dados, item.id);
        if (!row || row.status !== "Ativa") return;
        const key = row.name.toUpperCase() + "|" + row.destino;
        if (seen.has(key)) return;
        seen.add(key);
        tags.push(row);
      });
      tags.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
      AnexosState.tagsAtivas = tags;
      AnexosState.tagsLoadedAt = Date.now();
    } catch (e) {
      console.error("Erro ao buscar tags do Firebase:", e);
      AnexosState.tagsLoadedAt = 0;
      if (!(AnexosState.tagsAtivas || []).length) {
        AnexosState.tagsAtivas = [
          { name: "RG", destino: "Unidade", status: "Ativa" },
          { name: "CPF", destino: "Unidade", status: "Ativa" },
          { name: "CNH", destino: "Unidade", status: "Ativa" },
          { name: "CONTRATO", destino: "Unidade", status: "Ativa" },
          { name: "DISTRATO", destino: "Unidade", status: "Ativa" },
          { name: "COMPROVANTE DE RESIDÊNCIA", destino: "Unidade", status: "Ativa" },
          { name: "ADITAMENTO", destino: "Unidade", status: "Ativa" },
          { name: "CESSÃO DE DIREITOS", destino: "Unidade", status: "Ativa" }
        ];
      }
    }
    if (signature() !== before && typeof this.renderFilesList === "function") this.renderFilesList();
    return AnexosState.tagsAtivas;
  },

  async buscarUnidades() {
    const ccInput = document.getElementById('anexos-cc');
    let cc = ccInput ? ccInput.value.trim() : AnexosState.cc;
    // Aceita "17701", "17701 - NOME" ou só o nome (resolve pelo cadastro)
    if (cc.includes(' - ')) cc = cc.split(' - ')[0].trim();
    if (!/^\d+$/.test(cc) && AnexosState.enterprises && AnexosState.enterprises.length) {
      const term = String(ccInput ? ccInput.value : cc).toLowerCase().trim();
      const hit = AnexosState.enterprises.find(e =>
        String(e.id) === cc ||
        String(e.name || '').toLowerCase() === term ||
        String(e.name || '').toLowerCase().includes(term)
      );
      if (hit) {
        cc = String(hit.id);
        AnexosState.ccName = hit.name;
        if (ccInput) ccInput.value = `${hit.id} - ${hit.name}`;
      }
    }
    if (!cc) {
      alert("Por favor, informe o Centro de Custo.");
      return;
    }
    AnexosState.cc = cc;
    AnexosState.ccConfirmado = cc;
    AnexosState.unidadesLoading = true;
    const suggestionsDiv = document.getElementById('anexos-cc-suggestions');
    if (suggestionsDiv) suggestionsDiv.style.display = 'none';
    anexosSetCcLoading(true);
    
    try {
      if (window.SiengeApiService) {
        const ccData = await window.SiengeApiService.getCostCenter(cc);
        if (ccData && ccData.name) {
          AnexosState.ccName = ccData.name;
          anexosPatchCcDisplay(cc, ccData.name);
        }
      }
    } catch(e) {}
    
    let allUnits = [];
    let offset = 0;
    const limit = 200;
    let hasMore = true;

    try {
      // Loop de paginação
      while (hasMore) {
        const url = `/api/sienge-proxy/units?limit=${limit}&offset=${offset}&enterpriseId=${encodeURIComponent(cc)}&additionalData=NONE`;
        // O Sienge limita a conta inteira a 200 consultas por minuto (todos os usuários juntos).
        // Estourou (429) ou ficou instável (5xx/rede): espera até o minuto virar e tenta de novo (~1 min no total).
        const esperas = [2000, 4000, 8000, 15000, 30000];
        let res = null;
        for (let tentativa = 0; tentativa <= esperas.length; tentativa++) {
          if (tentativa > 0) {
            const ms = esperas[tentativa - 1];
            const aviso = document.getElementById('anexos-unidade-loading');
            if (aviso) {
              aviso.style.display = 'block';
              aviso.textContent = `Sienge ocupado (limite de consultas por minuto). Tentando de novo em ${Math.round(ms / 1000)}s…`;
            }
            await new Promise((r) => setTimeout(r, ms));
            if (aviso) aviso.textContent = 'Carregando unidades...';
          }
          try {
            res = await fetch(url, { headers: { 'Authorization': getBasicAuthHeader() } });
          } catch (errRede) {
            res = null;
            continue;
          }
          if (res.ok || (res.status !== 429 && res.status < 500)) break;
        }
        if (!res) throw new Error("Sem conexão com o servidor");
        if (!res.ok) throw new Error("Falha Sienge HTTP " + res.status);
        
        const data = await res.json();
        const results = data.results || [];
        allUnits = allUnits.concat(results);
        
        if (results.length < limit) {
          hasMore = false;
        } else {
          offset += limit;
        }
        await new Promise((r) => setTimeout(r, 0));
      }

      // Filtrar unidades com status T = Transferido apenas se não estiver na Ficha do Cliente
      if (AnexosState.contexto !== 'Cliente') {
          allUnits = allUnits.filter(u => u.commercialStock !== 'T');
      }

      // Ordenar unidades em ordem crescente pelo nome (A a Z)
      allUnits.sort((a, b) => {
        if (!a.name) return 1;
        if (!b.name) return -1;
        return a.name.toString().localeCompare(b.name.toString(), undefined, { numeric: true, sensitivity: 'base' });
      });

      AnexosState.unidades = allUnits;
      AnexosState.mapaMeta = {};
      if (window.EstoqueComercialApp && typeof EstoqueComercialApp.markCcUnits === "function") {
        // Busca concluída: grava presença real. Sem unidades → some do autocomplete
        // (CCs de obra/departamento sem vínculo). Com unidades → entra no inventário.
        EstoqueComercialApp.markCcUnits(cc, allUnits.length > 0);
      }
      if (!allUnits.length) {
        // Mantém o CC na tela desta busca; o denylist só afeta o autocomplete.
      }
      if (AnexosState.mapaUnidades) {
        await this.enrichMapaMeta();
        return;
      }
      
    } catch (e) {
      console.error("Erro ao buscar unidades:", e);
      const msgErr = String((e && e.message) || "");
      if (/HTTP 429|HTTP 5\d\d|conexão/i.test(msgErr)) {
        alert("O Sienge está no limite de consultas por minuto da conta (todos os usuários do Integra juntos) e não respondeu depois de 1 minuto tentando (" + msgErr + "). Aguarde um pouco e clique em Buscar de novo.");
      } else {
        alert("Falha ao buscar unidades. O CC está correto?" + (msgErr ? "\n(" + msgErr + ")" : ""));
      }
    } finally {
      AnexosState.unidadesLoading = false;
      const loadEl = document.getElementById('anexos-unidade-loading');
      if (loadEl) loadEl.style.display = 'none';
      if (!AnexosState.mapaLoading) renderAnexosModule();
    }
  },

  lerQrIntegra(text) {
    const t = String(text || "").trim();
    if (t.indexOf("INTEGRA|") === 0) {
      const p = t.split("|");
      if (!p[1]) return null;
      return { codigo: p[1], tipo: p[2] || "", titulo: p[3] || "", unidade: p[4] || "", cliente: p[5] || "" };
    }
    if (t.indexOf("INTEGRA:") === 0) {
      const codigo = t.slice(8).trim();
      return codigo ? { codigo } : null;
    }
    return null;
  },

  async carregarJsQr() {
    if (typeof window.jsQR === "function") return window.jsQR;
    if (this._jsQr) return this._jsQr;
    this._jsQr = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js";
      s.onload = () => (typeof window.jsQR === "function" ? resolve(window.jsQR) : reject(new Error("leitor")));
      s.onerror = () => reject(new Error("leitor"));
      document.head.appendChild(s);
    });
    this._jsQr.catch(() => { this._jsQr = null; });
    return this._jsQr;
  },

  async sha256Arquivo(buf) {
    const data = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dig = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(dig)).map((b) => b.toString(16).padStart(2, "0")).join("");
  },

  async lerCodigoPdf(buf) {
    const pdfjsLib = window["pdfjs-dist/build/pdf"];
    if (!pdfjsLib) return null;
    const pdf = await pdfjsLib.getDocument({ data: buf.slice(0) }).promise;
    let lido = null;
    try {
      const meta = await pdf.getMetadata();
      const subject = meta && meta.info && meta.info.Subject;
      lido = this.lerQrIntegra(subject);
    } catch (e) {}
    try {
      const jsQR = await this.carregarJsQr();
      const page = await pdf.getPage(pdf.numPages);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      const img = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height);
      const doQr = code && this.lerQrIntegra(code.data);
      if (doQr) lido = doQr;
    } catch (e) {}
    try { pdf.destroy(); } catch (e) {}
    return lido;
  },

  async provaAutenticacao(codigo) {
    // documentos_autenticados no Supabase (id = código).
    if (!window.DadosNucleo) return null;
    const doc = await window.DadosNucleo.tabela("documentos_autenticados").obter(codigo);
    if (!doc) return null;
    delete doc.id;
    return doc;
  },

  enfileirarAuth(fileObj) {
    if (!fileObj || fileObj.ext !== "pdf") return;
    fileObj.autenticacao = { estado: "conferindo" };
    this._authQueue = (this._authQueue || Promise.resolve()).then(() => this.checarAutenticacao(fileObj)).catch(() => {});
  },

  /** Lança o acordo no Sienge com o OK do operador (antes subia sozinho ao anexar o termo assinado). */
  async lancarReparcelamento(fileId) {
    const f = (AnexosState.files || []).find((x) => String(x.id) === String(fileId));
    const rp = f && f.reparcelamento;
    if (!rp || rp.estado !== "pronto" || rp.enviando) return;
    const conf = await window.conferirReparcelamentoPorCodigo(rp.codigo);
    if (!conf || !conf.ok) {
      f.reparcelamento = { estado: (conf && conf.motivo) || "erro", detalhe: (conf && conf.detalhe) || "" };
      this.renderFilesList();
      return;
    }
    if (!window.confirm("Lançar este acordo no Sienge (reparcelamento)?\n\n" + conf.resumo + "\n\nConfira antes: depois de lançado, só dá para desfazer no Sienge.")) return;
    rp.enviando = true;
    this.renderFilesList();
    const r = await window.subirReparcelamentoPorCodigo(rp.codigo);
    f.reparcelamento = r && r.ok
      ? { estado: "enviado" }
      : { estado: (r && r.motivo) || "erro", detalhe: (r && r.detalhe) || "" };
    this.renderFilesList();
  },

  async checarAutenticacao(fileObj) {
    if (!fileObj || fileObj.ext !== "pdf" || !fileObj.file) return;
    try {
      const buf = new Uint8Array(await fileObj.file.arrayBuffer());
      const hash = await this.sha256Arquivo(buf);
      const lido = await this.lerCodigoPdf(buf);
      if (!lido || !lido.codigo) {
        fileObj.autenticacao = null;
        this.renderFilesList();
        return;
      }
      const prova = await this.provaAutenticacao(lido.codigo);
      if (!prova || !prova.hash) {
        fileObj.autenticacao = Object.assign({ estado: "sem-prova" }, lido);
      } else if (String(prova.hash) === hash) {
        fileObj.autenticacao = {
          estado: "original",
          codigo: lido.codigo,
          tipo: prova.tipoNome || lido.tipo || "Cessão de direitos",
          titulo: prova.titulo || lido.titulo || "",
          unidade: prova.unidade || lido.unidade || "",
          cliente: prova.cliente || lido.cliente || ""
        };
      } else {
        fileObj.autenticacao = {
          estado: "alterado",
          codigo: lido.codigo,
          tipo: prova.tipoNome || lido.tipo || "Cessão de direitos",
          titulo: prova.titulo || lido.titulo || "",
          unidade: prova.unidade || lido.unidade || "",
          cliente: prova.cliente || lido.cliente || ""
        };
      }
      const ehAcordo = prova && (/acordo/i.test(String(lido.tipo || "")) || prova.tipo === "acordo");
      if (ehAcordo && typeof window.subirReparcelamentoPorCodigo === "function") {
        if (fileObj.autenticacao && fileObj.autenticacao.estado === "original") {
          fileObj.reparcelamento = { estado: "aguarda", detalhe: "QR do acordo lido. O reparcelamento sobe quando entrar o documento assinado." };
        } else if (typeof window.conferirReparcelamentoPorCodigo === "function") {
          // 09/12/2026: não lança mais sozinho. Confere e espera o OK do operador ("Lançar no Sienge").
          const r = await window.conferirReparcelamentoPorCodigo(lido.codigo);
          fileObj.reparcelamento = r && r.ok
            ? { estado: "pronto", codigo: lido.codigo, resumo: r.resumo }
            : { estado: (r && r.motivo) || "erro", detalhe: (r && r.detalhe) || "" };
        }
      }
    } catch (e) {
      fileObj.autenticacao = { estado: "erro", detalhe: e && e.message ? e.message : "" };
    }
    this.renderFilesList();
  },

  async handleFiles(filesArray) {
    const isModal = window.anexosTargetId === 'anexos-cliente-root';

    if (!isModal) {
      if (AnexosState.contexto !== 'Cliente' && !AnexosState.selectedUnidade) {
        alert("Selecione a Unidade antes de adicionar anexos.");
        return;
      }
      if (AnexosState.contexto === 'Cliente' && !AnexosState.idCliente) {
        alert("Preencha o ID ou CPF/CNPJ do Cliente antes de adicionar anexos.");
        return;
      }
    }

    const validFiles = filesArray.filter(f => {
      if (f.size > 70 * 1024 * 1024) {
        alert(`O Sienge não permite arquivos maiores que 70MB. O arquivo ${f.name} foi recusado.`);
        return false;
      }
      return true;
    });

    for (const file of validFiles) {
      const fileId = Date.now() + Math.random().toString().substr(2, 5);
      const ext = file.name.split('.').pop().toLowerCase();
      
      const fileObj = {
        id: fileId,
        originalName: file.name,
        ext: ext,
        size: file.size,
        file: file,
        base64: null,
        tags: [],
        status: 'Processando OCR...'
      };
      
      AnexosState.files.push(fileObj);
      this.renderFilesList();
      
      // Converte para Base64
      const reader = new FileReader();
      reader.onload = async (e) => {
        const b64 = e.target.result;
        fileObj.base64 = b64;
        
        if (['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) {
          fileObj.previewUrl = URL.createObjectURL(file);
        }
        if (ext === 'pdf') this.enfileirarAuth(fileObj);

        try {
          await AnexosApp.applyTagFromOcrOrName(fileObj, file.name);
        } catch (err) {
          console.error("Erro no OCR:", err);
          fileObj.tags = [];
          fileObj.status = 'Revisar';
        }

        this.renderFilesList();
        this.checkCanSend();
      };
      reader.readAsDataURL(file);
    }
  },

  renderFilesList(opts) {
    const listEl = document.getElementById('anexos-files-list');
    if (!listEl) return;
    const skipThumbEnqueue = !!(opts && opts.skipThumbEnqueue);
    
    const isModal = window.anexosTargetId === 'anexos-cliente-root';
    const preparadosSection = document.getElementById('anexos-preparados-section');

    if (AnexosState.files.length === 0) {
      if (preparadosSection) preparadosSection.style.display = 'none';
      return;
    }

    if (preparadosSection) {
      preparadosSection.style.display = 'block';
      const headerTitle = preparadosSection.querySelector('h4');
      if (headerTitle) headerTitle.innerText = `Arquivos ${isModal ? 'Encontrados' : 'Preparados'} (${AnexosState.files.length})`;
    }

    listEl.innerHTML = AnexosState.files.map((f, index) => {
      
      let badgeClass = "badge-secondary";
      if (f.status === 'Pronto') badgeClass = "badge-success";
      if (f.status === 'Revisar') badgeClass = "badge-warning";
      if (f.status.includes('Erro')) badgeClass = "badge-danger";

      if (!skipThumbEnqueue && f.ext === 'pdf' && !f.thumbUrl && !f._thumbPending && !f._thumbQueued && (f.file || f.previewUrl)) {
        anexosEnqueuePdfThumb(f);
      }
      const previewHtml = anexosThumbHtml(f);

      const tagLabel = f._tcdRotulo || f.tags.join('-') || 'SEM_TAG';
      let duplicateSuffix = '';
      if (!f._tcdRotulo) {
        const duplicatesBefore = AnexosState.files.slice(0, index).filter(x => x.tags.join('-') === f.tags.join('-')).length;
        if (duplicatesBefore > 0) duplicateSuffix = `(${duplicatesBefore})`;
      }
      
      const ccStr = AnexosState.cc || document.getElementById('anexos-cc')?.value || '';
      const unitSelect = document.getElementById('anexos-unidade');
      const unitNameStr = unitSelect && unitSelect.selectedIndex >= 0 ? unitSelect.options[unitSelect.selectedIndex].text.replace(/-/g, ' ') : '';
      
      const idStr = AnexosState.idCliente ? `[${AnexosState.idCliente}]` : '';
      const prefix = AnexosState.contexto === 'Cliente' ? idStr : `${ccStr} ${unitNameStr}`;
      
      let dataFormatadaView = f.dateOverride || AnexosState.dataDocumento;
      let dataSuffixView = '';
      if (dataFormatadaView && dataFormatadaView.includes('.')) {
        const parts = dataFormatadaView.split('.');
        if (parts.length === 3) dataSuffixView = ` ${parts[2]}.${parts[1]}.${parts[0]}`;
      } else if (dataFormatadaView && dataFormatadaView.includes('-')) {
        const parts = dataFormatadaView.split('-');
        if (parts.length === 3) dataSuffixView = ` ${parts[2]}.${parts[1]}.${parts[0]}`;
      }
      const extVisual = f.ext === 'jpeg' ? 'jpg' : f.ext;
      
      const nomeFinal = `${prefix} - ${tagLabel}${duplicateSuffix}${dataSuffixView}.${extVisual}`;
      
      const chipsHtml = f.tags.map(t => {
        const vis = anexosTagEhTcd([t]) && f._tcdRotulo ? f._tcdRotulo : t;
        return `<span style="display: inline-flex; align-items: center; gap: 5px; background: #e2e8f0; color: #334155; padding: 3px 10px; border-radius: 16px; font-size: 0.8rem; font-weight: 500;">
          ${vis}
          <span onclick="AnexosApp.removeTag('${f.id}', '${t}')" style="cursor: pointer; font-size: 1.1rem; line-height: 1; opacity: 0.6; margin-left: 2px; padding: 0 2px; border-radius: 50%; background: #cbd5e1; color: #475569;" title="Remover tag">&times;</span>
        </span>`;
      }).join('');

      const allowedDestino = AnexosState.contexto === 'Ambos' ? null : AnexosState.contexto;
      const escTag = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
      const availableOpts = AnexosState.tagsAtivas
        .filter(t => !f.tags.includes(t.name) && (!allowedDestino || AnexosApp.tagDestino(t) === allowedDestino))
        .map(t => `<option value="${escTag(t.name)}">${escTag(t.name)}</option>`)
        .join('');

      return `
        <div class="anexos-file-row">
          ${previewHtml}
          
          <div class="anexos-file-row-main">
            <div>
              <strong style="font-size: 1.05rem; color: var(--color-text); word-break: break-all;">${nomeFinal}</strong>
              <div style="font-size: 0.85rem; color: var(--color-text-muted); margin-top: 2px;">
                <span title="Nome original do arquivo importado">Original: ${f.originalName || f.file.name}</span> &bull; 
                <span>Tamanho: ${(f.size / 1024 / 1024).toFixed(2)} MB</span>
              </div>
            </div>
            
            <div style="margin-top: 4px; display: flex; flex-direction: column; gap: 5px;">
              <div class="form-control" style="display: inline-flex; align-items: center; padding: 4px 6px; gap: 5px; flex-wrap: wrap; height: auto; min-height: 38px; width: 100%;">
                ${chipsHtml}
                ${f.tags.length === 0 ? `
                  ${AnexosState.tagsAtivas.length === 0 ? `
                    <div style="color: #d32f2f; font-size: 0.8rem; padding: 4px 8px; background: #ffebee; border-radius: 4px; border: 1px solid #ffcdd2;">
                      ⚠️ TAGs não disponíveis (verifique conexão com servidor)
                    </div>
                  ` : `
                    <select id="anexo-tag-add-${f.id}" style="border: 1px dashed #ccc; outline: none; background: #f9f9f9; font-size: 0.8rem; padding: 2px 4px; flex-grow: 0; min-width: 100px; color: var(--color-text-muted); border-radius: 4px; cursor: pointer; height: 26px; margin-left: 2px;" onchange="AnexosApp.addTag('${f.id}', this.value); this.value='';">
                      <option value="">Selecionar TAG...</option>
                      ${availableOpts}
                    </select>
                  `}
                ` : ''}
              </div>
              ${anexosFileNeedsTagConfirm(f) ? `
              <div class="anexos-tag-quiz">
                <span class="anexos-auto-tag-badge"><i data-lucide="sparkles" style="width:13px;height:13px;"></i> Tagueado automaticamente</span>
                <span class="anexos-tag-quiz-q">Acertei a tag?</span>
                <div class="anexos-tag-quiz-actions">
                  <button type="button" class="btn btn-primary anexos-tag-quiz-yes" onclick="AnexosApp.confirmAutoTag('${f.id}', true)">Sim</button>
                  <button type="button" class="btn btn-secondary anexos-tag-quiz-no" onclick="AnexosApp.confirmAutoTag('${f.id}', false)">Não</button>
                </div>
              </div>
              ` : (f.autoTagged && f.tagFeedback === 'yes' ? `
              <div class="anexos-tag-quiz anexos-tag-quiz--ok">
                <span class="anexos-auto-tag-badge anexos-auto-tag-badge--ok"><i data-lucide="check-circle" style="width:13px;height:13px;"></i> Tagueado automaticamente</span>
              </div>
              ` : '')}
              ${(() => {
                let mainTag = AnexosState.tagsAtivas.find(t => t.name === f.tags[0]);
                let isClienteDest = mainTag && mainTag.destino === 'Cliente';
                if (!isClienteDest) return '';
                anexosAssignClientTarget(f, { autoDefault: true });
                const people = anexosContractPeople();
                const selected = new Set((f.targetCustomerIds || []).map(String));
                const hasSel = selected.size > 0;
                if (!people.length) {
                  return `
                  <div style="display:flex;align-items:center;gap:8px;background:#fef2f2;padding:6px 8px;border-radius:4px;border:1px solid #fecaca;width:100%;font-size:0.78rem;color:#991b1b;">
                    <i data-lucide="user-x" style="width:14px;"></i>
                    ${AnexosState.contexto === 'Cliente'
                      ? 'Busque e confirme o cliente antes de vincular este documento.'
                      : 'Nenhum cliente no contrato para vincular este documento.'}
                  </div>`;
                }
                const checks = people.map(p => {
                  const checked = selected.has(String(p.id)) ? 'checked' : '';
                  return `<label style="display:flex;align-items:center;gap:6px;font-size:0.78rem;cursor:pointer;padding:2px 0;color:var(--color-text);">
                    <input type="checkbox" ${checked} onchange="AnexosApp.toggleTargetCustomer('${f.id}', '${p.id}', this.checked)" style="width:14px;height:14px;accent-color:var(--color-primary);">
                    <span><strong>${p.name}</strong> <span style="color:var(--color-text-muted);">(${p.role}) · ID ${p.id}</span></span>
                  </label>`;
                }).join('');
                return `
                  <div style="display: flex; flex-direction: column; gap: 6px; background: rgba(0,0,0,0.02); padding: 8px; border-radius: 4px; border: 1px solid ${hasSel ? 'var(--color-border)' : 'var(--color-danger)'}; width: 100%;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                      <div style="display:flex;align-items:center;gap:6px;font-size:0.75rem;font-weight:600;color:${hasSel ? 'var(--color-text)' : 'var(--color-danger)'};">
                        <i data-lucide="users" style="width:14px;color:${hasSel ? 'var(--color-primary)' : 'var(--color-danger)'};"></i>
                        Clientes que receberão o anexo ${hasSel ? `(${selected.size})` : '(obrigatório)'}
                      </div>
                      <div style="display:flex;gap:8px;">
                        <button type="button" class="btn btn-outline" style="padding:2px 8px;font-size:0.7rem;height:auto;" onclick="AnexosApp.setAllTargetCustomers('${f.id}', true)">Marcar todos</button>
                        <button type="button" class="btn btn-outline" style="padding:2px 8px;font-size:0.7rem;height:auto;" onclick="AnexosApp.setAllTargetCustomers('${f.id}', false)">Desmarcar</button>
                      </div>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:2px;max-height:140px;overflow-y:auto;">
                      ${checks}
                    </div>
                  </div>
                `;
              })()}
            </div>
          </div>
          
          <div class="anexos-file-row-side">
            ${(() => {
              const a = f.autenticacao;
              if (!a) return "";
              const linha = [a.tipo, a.titulo ? "Título " + a.titulo : "", a.unidade, a.cliente].filter(Boolean).map(escTag).join(" · ");
              const rp = f.reparcelamento;
              const repTxt = !rp ? ""
                : (rp.estado === "enviado" ? "Reparcelamento enviado ao Sienge"
                  : (rp.estado === "ja-enviado" ? "Reparcelamento já estava no Sienge"
                    : (rp.estado === "sinal-pendente" ? (rp.detalhe || "O sinal ainda não aparece como pago.")
                    : (rp.estado === "aguarda" ? (rp.detalhe || "QR do acordo lido. O reparcelamento sobe quando entrar o documento assinado.")
                      : (rp.estado === "substituido" ? "Esta proposta foi substituída. O reparcelamento não foi enviado."
                        : (rp.detalhe || "O reparcelamento não foi enviado."))))));
              const rep = rp && rp.estado === "pronto"
                ? `<div style="font-size:0.72rem;color:#0f172a;text-align:right;max-width:260px;">Termo assinado. Confira e lance o acordo no Sienge.</div>
                   <button type="button" class="btn btn-primary" style="padding:4px 10px;font-size:0.75rem;height:auto;" onclick="AnexosApp.lancarReparcelamento('${f.id}')" ${rp.enviando ? "disabled" : ""}>${rp.enviando ? "Lançando…" : "Lançar no Sienge"}</button>`
                : (repTxt ? `<div style="font-size:0.72rem;color:#0f172a;text-align:right;max-width:240px;">${escTag(repTxt)}</div>` : "");
              if (a.estado === "conferindo") return `<span class="badge" style="background:#e2e8f0;color:#334155;white-space:nowrap;">Conferindo autenticidade</span>`;
              if (a.estado === "original") return `<span class="badge badge-success" style="white-space:nowrap;">Original do Integra</span>${linha ? `<div style="font-size:0.72rem;color:#105436;text-align:right;max-width:240px;">${linha}</div>` : ""}${rep}`;
              if (a.estado === "alterado") return `<span class="badge badge-danger" style="white-space:nowrap;">Arquivo alterado</span>${linha ? `<div style="font-size:0.72rem;color:#991b1b;text-align:right;max-width:240px;">${linha}</div>` : ""}${rep}`;
              if (a.estado === "sem-prova") return `<span class="badge badge-warning" style="white-space:nowrap;">QR do Integra sem prova salva</span>`;
              return `<span class="badge badge-warning" style="white-space:nowrap;">Não foi possível conferir o QR</span>`;
            })()}
            <span class="badge ${badgeClass}" style="white-space: nowrap; display: inline-block;">${f.status}</span>
            ${f._anterior && f._anterior.decisao !== 'nada' && !f.sentOk ? `<div class="anexos-aviso-anterior" style="font-size:0.74rem;text-align:right;max-width:300px;border-radius:6px;padding:4px 8px;${f._anterior.decisao === 'bloquear' ? 'background:#fee2e2;color:#991b1b;' : (f._anterior.decisao === 'informar' ? 'background:#ecfdf5;color:#065f46;' : 'background:#fef3c7;color:#92400e;')}">${escTag(anexosTextoAnterior(f._anterior))}</div>` : ''}
            ${(f._iaResumo || f._iaNome || f._iaErro) ? `<div style="font-size:0.72rem;color:${f._iaErro ? '#b45309' : '#475569'};text-align:right;max-width:260px;" title="O que a leitura do documento encontrou">${f._iaErro ? 'Não consegui ler: ' + escTag(f._iaErro) : 'Lido: ' + escTag(f._iaResumo || '') + (f._iaNome ? ' · titular: ' + escTag(f._iaNome) : '')}${f._sugestaoMemoria ? ' · TAG sugerida pela memória, confira' : ''}</div>` : ''}
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
              ${!f.sentOk && f.file && ['pdf', 'jpg', 'jpeg', 'png'].includes(String(f.ext || '').toLowerCase()) && f.status !== 'Processando' ? `<button type="button" class="btn btn-outline" style="padding:2px 8px;font-size:0.72rem;height:auto;" onclick="AnexosApp.lerDocumento('${f.id}')" title="Ler o documento e sugerir a TAG e o cliente titular" ${f._lendo ? 'disabled' : ''}><i data-lucide="scan-text" style="width:13px;"></i> ${f._lendo ? 'Lendo…' : 'Ler documento'}</button>` : ''}
              ${isModal ? '' : `
              <div class="anexos-file-date">
                <label style="font-size: 0.8rem; color: var(--color-text-muted); margin: 0; white-space: nowrap; align-self:flex-start;">Data Documento</label>
                ${anexosDateFieldHtml({
                  textId: `anexo-file-date-${f.id}`,
                  pickerId: `anexo-file-picker-${f.id}`,
                  stored: f.dateOverride || AnexosState.dataDocumento,
                  size: "sm"
                })}
              </div>
              `}
              ${f.status === 'Processando' ? '' : `
                <button class="btn btn-outline" style="border: none; color: var(--color-danger); padding: 5px; margin-left: 2px;" onclick="AnexosApp.removerFile('${f.id}')" title="Remover">
                  <i data-lucide="trash-2" style="width:18px;"></i>
                </button>
              `}
            </div>
          </div>
        </div>
      `;
    }).join('');

    anexosCreateIcons(listEl);
    this.checkCanSend();
  },

  confirmAutoTag(fileId, ok) {
    const file = AnexosState.files.find(f => f.id === fileId);
    if (!file || file.tagFeedback !== 'pending') return;

    const fp = file._fingerprint || file._pendingMemory || {};
    if (ok) {
      file.tagFeedback = 'yes';
      anexosSaveTagMemory({
        ...fp,
        tag: file.autoTag || (file.tags && file.tags[0]) || '',
        pending: false,
        confirmed: true,
        rejected: false,
        hits: Number(fp.hits || 0) + 1,
        originalName: file.originalName || '',
        learnedAt: new Date().toISOString()
      });
    } else {
      file.tagFeedback = 'no';
      file.autoTagged = false;
      file.tags = [];
      this.evalFileStatus(file);
      anexosSaveTagMemory({
        ...fp,
        tag: file.autoTag || '',
        pending: false,
        confirmed: false,
        rejected: true,
        originalName: file.originalName || '',
        learnedAt: new Date().toISOString()
      });
    }
    this.renderFilesList();
  },

  addTag(fileId, tag) {
    if (!tag) return;
    const resolved = anexosResolveActiveTag(tag) || tag;
    if (!(AnexosState.tagsAtivas || []).some((t) => String(t.name) === String(resolved))) {
      alert('Escolha uma TAG da lista ativa.');
      return;
    }
    const file = AnexosState.files.find(f => f.id === fileId);
    if (!file) return;

    if (!file.tags.includes(resolved)) {
      file.tags = [resolved];
      file._tcdPronto = false;
      file._tcdData = "";
      file._tcdRotulo = "";
      file._arquivoHash = "";
      if (file.autoTagged && file.tagFeedback === 'pending' && String(resolved) !== String(file.autoTag || '')) {
        file.tagFeedback = 'changed';
      }
      anexosAssignClientTarget(file, { autoDefault: true });
      this.evalFileStatus(file);
      this.renderFilesList();
    }
    // Aprende fingerprint → tag para o próximo documento parecido
    const fp = file._fingerprint || file._pendingMemory;
    if (fp) {
      anexosSaveTagMemory({
        ...fp,
        tag: resolved,
        pending: false,
        originalName: file.originalName || '',
        learnedAt: new Date().toISOString()
      });
    }
  },

  removeTag(fileId, tag) {
    const file = AnexosState.files.find(f => f.id === fileId);
    if (!file) return;

    file.tags = file.tags.filter(t => t !== tag);
    file._tcdPronto = false;
    file._tcdData = "";
    file._tcdRotulo = "";
    file._arquivoHash = "";
    file._anteriorPronto = false;
    file._anterior = null;
    if (file.tagFeedback === 'pending') file.tagFeedback = 'changed';
    this.evalFileStatus(file);
    this.renderFilesList();
  },

  evalFileStatus(file) {
    if (file.tags.length === 0 || file.tags.includes('DOC')) {
      file.status = 'Revisar';
    } else {
      file.status = 'Pronto';
    }
  },

  removerFile(id) {
    AnexosState.files = AnexosState.files.filter(f => f.id !== id);
    this.renderFilesList();
  },

  setTargetCustomer(id, customerId) {
    const file = AnexosState.files.find(f => f.id === id);
    if (file) {
      file.targetCustomerId = customerId ? String(customerId) : '';
      file.targetCustomerIds = customerId ? [String(customerId)] : [];
      this.renderFilesList();
    }
  },

  toggleTargetCustomer(id, customerId, checked) {
    const file = AnexosState.files.find(f => f.id === id);
    if (!file) return;
    const cid = String(customerId);
    let ids = Array.isArray(file.targetCustomerIds) ? file.targetCustomerIds.map(String) : [];
    if (checked) {
      if (!ids.includes(cid)) ids.push(cid);
    } else {
      ids = ids.filter(x => x !== cid);
    }
    file.targetCustomerIds = ids;
    file.targetCustomerId = ids[0] || '';
    this.renderFilesList();
  },

  setAllTargetCustomers(id, markAll) {
    const file = AnexosState.files.find(f => f.id === id);
    if (!file) return;
    if (markAll) {
      file.targetCustomerIds = anexosContractPeople().map(p => String(p.id));
    } else {
      file.targetCustomerIds = [];
    }
    file.targetCustomerId = file.targetCustomerIds[0] || '';
    this.renderFilesList();
  },

  setFileDate(id, val) {
    const file = AnexosState.files.find(f => f.id === id);
    if (file) {
      const iso = anexosStoredToIso(val) || (String(val || "").includes("/") ? anexosBrToIso(val) : "");
      file.dateOverride = iso ? anexosIsoToStored(iso) : (val ? String(val).replace(/-/g, ".") : "");
      this.checkCanSend();
    }
  },

  removerTodos() {
    if (confirm("Todos os anexos serão removidos apenas dessa tela. Caso você já tenha feito upload no Sienge, a exclusão deverá ser feita diretamente na unidade no sistema. Deseja remover todos?")) {
      AnexosState.files = [];
      AnexosState.importedContracts.clear();
      AnexosState.downloadedFilesIds.clear();
      renderAnexosModule();
    }
  },

  solicitarTag() {
    const modalHtml = `
      <div id="modal-solicitar-tag" class="modal-overlay active">
        <div class="modal-box" style="max-width: 560px; max-height: 92vh; overflow: auto;">
          <h3>Solicitar Nova TAG</h3>
          <div class="form-group" style="margin-top: 15px;">
            <label>Nome da TAG (Use maiúsculas)</label>
            <input type="text" id="req-tag-name" class="form-control" placeholder="Ex: ESCRITURA" style="text-transform: uppercase;" oninput="AnexosApp.verSemelhantesTag()">
            <div id="req-tag-similares"></div>
          </div>
          <div class="form-group">
            <label>Onde essa TAG será usada?</label>
            <div style="display: flex; gap: 20px; margin-top: 8px;">
              <label style="font-weight:normal; display:flex; align-items:center; gap:5px; cursor:pointer;">
                <input type="radio" name="req-tag-type" value="Unidade" checked onchange="AnexosApp.verSemelhantesTag()"> Documentos da Unidade
              </label>
              <label style="font-weight:normal; display:flex; align-items:center; gap:5px; cursor:pointer;">
                <input type="radio" name="req-tag-type" value="Cliente" onchange="AnexosApp.verSemelhantesTag()"> Documentos do Cliente
              </label>
            </div>
          </div>
          <div class="form-group">
            <label>Motivo</label>
            <textarea id="req-tag-reason" class="form-control" rows="3" placeholder="Por que precisamos dessa tag?"></textarea>
          </div>
          ${(typeof window.crmAdminPrincipal === 'function' && window.crmAdminPrincipal()) ? `<div class="form-group"><label style="font-weight:normal; display:flex; align-items:flex-start; gap:6px; cursor:pointer; margin-top:4px;"><input type="checkbox" id="req-tag-repetir" style="margin-top:3px;"> <span><b>Pode repetir</b> no mesmo lote/cliente (ex.: vários documentos de um processo)</span></label></div>` : ''}
          <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 20px;">
            <button class="btn btn-cancel" onclick="document.getElementById('modal-solicitar-tag').remove()">Cancelar</button>
            <button class="btn btn-primary" onclick="AnexosApp.enviarSolicitacaoTag()">Enviar Solicitação</button>
          </div>
          <div id="req-tag-todas" style="margin-top: 16px;"></div>
        </div>
      </div>
    `;
    const antigo = document.getElementById('modal-solicitar-tag');
    if (antigo) antigo.remove();
    document.body.insertAdjacentHTML('beforeend', modalHtml);
    this._reqTagsTodas = null;
    if (typeof window.crmTagsTodas === 'function') {
      window.crmTagsTodas().then((tags) => {
        this._reqTagsTodas = tags;
        this.verSemelhantesTag();
        const box = document.getElementById('req-tag-todas');
        if (box && typeof window.crmTagListaTodasHtml === 'function') box.innerHTML = window.crmTagListaTodasHtml(tags);
      }).catch(() => {});
    }
  },

  /** Mostra, enquanto a pessoa digita, as TAGs que já existem com nome parecido. */
  verSemelhantesTag() {
    clearTimeout(this._reqTagTimer);
    this._reqTagTimer = setTimeout(() => {
      const box = document.getElementById('req-tag-similares');
      const input = document.getElementById('req-tag-name');
      if (!box || !input) return;
      const nome = input.value.trim();
      if (nome.length < 3 || !this._reqTagsTodas || typeof window.crmTagsSemelhantes !== 'function') { box.innerHTML = ''; return; }
      const typeEl = document.querySelector('input[name="req-tag-type"]:checked');
      const destino = typeEl ? typeEl.value : 'Unidade';
      const lista = window.crmTagsSemelhantes(nome, this._reqTagsTodas);
      box.innerHTML = window.crmTagSemelhantesHtml(lista, destino);
      if (window.lucide) lucide.createIcons();
    }, 250);
  },

  async enviarSolicitacaoTag() {
    const nome = document.getElementById('req-tag-name').value.trim().toUpperCase();
    const motivo = document.getElementById('req-tag-reason').value.trim();
    const typeEl = document.querySelector('input[name="req-tag-type"]:checked');
    const type = typeEl ? typeEl.value : 'Unidade';

    if (!nome || !motivo) return alert("Preencha todos os campos.");
    // Motivo tipo "." não ajuda quem aprova a decidir: pede uma frase curta.
    if (motivo.replace(/[^0-9A-Za-zÀ-ÿ]/g, '').length < 10) {
      const campo = document.getElementById('req-tag-reason');
      if (campo) campo.focus();
      return alert("Explique em uma frase para que serve a TAG (pelo menos 10 letras). Isso ajuda quem aprova a decidir.");
    }
    if (!window.DadosEngenharia) return alert("Sistema ainda carregando. Tente de novo em alguns segundos.");

    const u = (window.AppState && AppState.currentUser) || {};
    const email = String(u.email || '').trim().toLowerCase();
    const nomeUsuario = typeof window.crmNomeReal === 'function' ? window.crmNomeReal() : (u.name || '');
    // tag_solicitacoes no Supabase (window.DadosEngenharia).
    const tabSolic = window.DadosEngenharia.tabela('tag_solicitacoes');
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
    // Sem resposta do banco, a chamada pode ficar pendurada; corta em 15 s e avisa.
    const comPrazo = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('SEM_RESPOSTA')), 15000))]);
    const btn = document.querySelector('#modal-solicitar-tag .btn-primary');
    const btnTxt = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }

    try {
      const tags = typeof window.crmTagsTodas === 'function' ? await comPrazo(window.crmTagsTodas()) : [];
      const igual = tags.find((t) => t.destino === type && norm(t.name) === norm(nome));
      if (igual) {
        return alert(`A TAG "${igual.name}" já existe para ${type}` + (igual.status === 'Inativa' ? ', mas está inativa. Peça ao administrador para reativar.' : '. Use essa TAG.'));
      }
      const pend = await comPrazo(tabSolic.listar({ filtros: [['status', 'eq', 'Pendente']] }));
      let jaPedida = null;
      pend.forEach((s) => { if (!jaPedida && s.type === type && norm(s.tag_name) === norm(nome)) jaPedida = s; });
      if (jaPedida) return alert(`A TAG "${nome}" já foi solicitada e está aguardando aprovação.`);

      const parecidas = typeof window.crmTagsSemelhantes === 'function' ? window.crmTagsSemelhantes(nome, tags) : [];
      // 28/12/2026 (pedido do Israel): o ADMINISTRADOR PRINCIPAL cria a TAG na hora, sem pedir aprovação.
      // A solicitação fica registrada como já aprovada, para o histórico.
      if (typeof window.crmAdminPrincipal === 'function' && window.crmAdminPrincipal()) {
        const agora = new Date().toISOString();
        const sol = await comPrazo(tabSolic.criar({
          tag_name: nome, reason: motivo, type: type, status: 'Aprovada',
          solicitado_por_email: email, solicitado_por_nome: nomeUsuario, criado_em: agora,
          tag_criada: nome, destino_final: type,
          decidido_por_email: email, decidido_por_nome: nomeUsuario, decidido_em: agora,
          email_aprovacao_em: agora, aviso_visto: true, parecidas: []
        }));
        const solId = typeof sol === 'string' || typeof sol === 'number' ? sol : (sol && sol.id) || null;
        await comPrazo(window.DadosNucleo.tabela('tags').criar({
          name: nome, destino: type, status: 'Ativa', created_by: email, ...(solId ? { solicitacao_id: solId } : {}),
          ...(((document.getElementById('req-tag-repetir') || {}).checked) ? { permite_repetir: true } : {})
        }));
        if (typeof this.loadTagsAtivas === 'function') this.loadTagsAtivas(true);
        const telaTags = document.getElementById('tab-config-tags');
        if (telaTags && telaTags.classList.contains('active') && window.ConfigTagsApp) ConfigTagsApp.loadTags();
        document.getElementById('modal-solicitar-tag').remove();
        alert(`TAG "${nome}" criada e já disponível.`);
        return;
      }
      await comPrazo(tabSolic.criar({
        tag_name: nome,
        reason: motivo,
        type: type,
        status: 'Pendente',
        solicitado_por_email: email,
        solicitado_por_nome: nomeUsuario,
        criado_em: new Date().toISOString(),
        parecidas: parecidas.map((s) => ({ name: s.tag.name, destino: s.tag.destino, motivo: s.motivo, grau: Math.round(s.score * 100) }))
      }));
      document.getElementById('modal-solicitar-tag').remove();
      alert("Solicitação enviada. O administrador e o back office vão avaliar, e você recebe um aviso aqui quando houver resposta.");
    } catch (e) {
      console.error('[Tags] solicitação', e);
      const msg = String((e && (e.code || e.message)) || e);
      if (msg === 'SEM_RESPOSTA' || /resource-exhausted|quota/i.test(msg)) {
        alert("O banco de dados do CRM não está respondendo. A solicitação não foi enviada. Tente de novo mais tarde.");
      } else {
        alert("Falha ao enviar solicitação: " + (e && e.message ? e.message : e));
      }
    } finally {
      if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = btnTxt; }
    }
  },

  checkCanSend() {
    const btn = document.getElementById('anexos-btn-enviar');
    const hint = document.getElementById('anexos-btn-enviar-hint');
    if (!btn) return;
    
    const isModal = window.anexosTargetId === 'anexos-cliente-root';
    
    // Verifica duplicidades
    const seenKeys = new Set();
    const tcdDocs = new Set();
    const tcdDatas = new Set();
    let hasDuplicates = false;
    let hasCessaoIgual = false;
    let cessaoPendente = false;
    let tcdPendente = false;
    let hasTcdIgual = false;
    let hasTcdMesmaData = false;
    let hasTcdSemData = false;
    let hasTcdNaUnidade = false;
    let hasMissingTarget = false;
    let comprovanteRepetido = false;
    const prontos = AnexosState.files.filter(f => f.status === 'Pronto' || f.status === 'Enviado' || isModal);
    const cessoes = prontos.filter(f => anexosTagEhCessao(f.tags));
    const comparaCessao = cessoes.length > 1;
    const tcds = prontos.filter(f => anexosTagEhTcd(f.tags));
    const comparaTcd = tcds.length > 1;
    const datasNaUnidade = anexosTcdJaNaUnidade();
    
    AnexosState.files.forEach(f => {
      if (f.status === 'Pronto' || f.status === 'Enviado' || isModal) {
        if (anexosTagEhCessao(f.tags) && comparaCessao) {
          if (!f._cessaoPronto) {
            anexosPrepararComparacaoCessao(f);
            cessaoPendente = true;
            return;
          }
          const uniqueKey = "cessao__" + (f._cessaoChave || ("n:" + f.id));
          if (seenKeys.has(uniqueKey)) {
            hasDuplicates = true;
            hasCessaoIgual = true;
          }
          seenKeys.add(uniqueKey);
          return;
        }
        if (anexosTagEhTcd(f.tags)) {
          if (!f._tcdPronto) {
            anexosPrepararTcd(f);
            tcdPendente = true;
            return;
          }
          if (comparaTcd) {
            const docKey = f._arquivoHash ? ("h:" + f._arquivoHash) : ("n:" + f.id);
            if (tcdDocs.has(docKey)) {
              hasDuplicates = true;
              hasTcdIgual = true;
            }
            tcdDocs.add(docKey);
            if (!f._tcdData) hasTcdSemData = true;
            else if (tcdDatas.has(f._tcdData)) {
              hasDuplicates = true;
              hasTcdMesmaData = true;
            } else tcdDatas.add(f._tcdData);
          }
          if (f._tcdData && datasNaUnidade.indexOf(f._tcdData) >= 0) hasTcdNaUnidade = true;
          return;
        }
        let mainTag = AnexosState.tagsAtivas.find(t => t.name === f.tags[0]);
        let isClienteDest = mainTag && mainTag.destino === 'Cliente';
        // 28/12/2026: TAG marcada "pode repetir" não entra na trava de mesma TAG para a mesma pessoa/unidade.
        const podeRepetir = (f.tags || []).length > 0 && (f.tags || []).every((nm) => {
          const t = AnexosState.tagsAtivas.find((x) => x.name === nm);
          return !!(t && t.permite_repetir);
        });
        if (podeRepetir) {
          if (isClienteDest) {
            anexosAssignClientTarget(f, { autoDefault: true });
            const ids0 = (f.targetCustomerIds && f.targetCustomerIds.length) ? f.targetCustomerIds : (f.targetCustomerId ? [f.targetCustomerId] : []);
            if (!ids0.length) hasMissingTarget = true;
          }
          return;
        }
        
        if (isClienteDest) {
          anexosAssignClientTarget(f, { autoDefault: true });
          const ids = (f.targetCustomerIds && f.targetCustomerIds.length)
            ? f.targetCustomerIds
            : (f.targetCustomerId ? [f.targetCustomerId] : []);
          if (!ids.length) hasMissingTarget = true;
          ids.forEach(cid => {
            const uniqueKey = `${f.tags.join('-')}__${cid}`;
            // 22/12/2026: comprovante de endereço/residência pode repetir (atualização de endereço do cliente).
            if (anexosTagEhComprovanteEndereco(f.tags)) {
              if (seenKeys.has(uniqueKey)) comprovanteRepetido = true;
              seenKeys.add(uniqueKey);
              return;
            }
            if (seenKeys.has(uniqueKey)) hasDuplicates = true;
            seenKeys.add(uniqueKey);
          });
        } else {
          let uniqueKey = `${f.tags.join('-')}__unidade`;
          if (seenKeys.has(uniqueKey)) hasDuplicates = true;
          seenKeys.add(uniqueKey);
        }
      }
    });

    // 23/12/2026: documento enviado antes (arquivo, texto e assinatura).
    let anteriorPendente = false, anteriorBloqueia = false, anteriorAvisos = 0;
    if (!isModal) AnexosState.files.forEach((f) => {
      if (f.status !== 'Pronto' || f.sentOk) return;
      if (!f._anteriorPronto) { anexosConferirAnterior(f); anteriorPendente = true; return; }
      const a = f._anterior;
      if (a && a.decisao === 'bloquear') anteriorBloqueia = true;
      else if (a && a.decisao === 'avisar') anteriorAvisos++;
    });
    const needsTagConfirm = !isModal && AnexosState.files.some(anexosFileNeedsTagConfirm);
    const hasMissingLegalFileContent = isModal && AnexosState.files.some((f) => !anexosHasFileContent(f));

    if (!tcdPendente) anexosAplicarRotulosTcd(AnexosState.files);

    const canSend = AnexosState.files.length > 0 && 
                    !hasDuplicates && 
                    !anteriorPendente &&
                    !anteriorBloqueia &&
                    !cessaoPendente &&
                    !tcdPendente &&
                    !hasTcdSemData &&
                    !hasTcdNaUnidade &&
                    !hasMissingTarget &&
                    !needsTagConfirm &&
                    !hasMissingLegalFileContent &&
                    AnexosState.files.every(f => {
                      if (isModal) return true;
                      const hasDate = f.dateOverride || AnexosState.dataDocumento;
                      const isReady = f.status === 'Pronto' || (f.status === 'Enviado' && f.sentOk);
                      return hasDate && isReady;
                    });
    
    if (canSend) {
      btn.removeAttribute('disabled');
      btn.innerHTML = `<i data-lucide="${isModal ? 'save' : 'send'}" style="width:20px"></i> ${isModal ? 'Enviar para Jurídico' : 'Enviar ' + AnexosState.files.filter(f => f.status === 'Pronto').length + ' para o Sienge'}`;
      if (hint) {
        if (anteriorAvisos) {
          hint.innerText = anteriorAvisos + ' arquivo(s) parecem já ter sido enviados antes. Confira se o anterior foi excluído no Sienge (aviso em cada arquivo).';
          hint.style.display = 'block';
        } else if (comprovanteRepetido) {
          hint.innerText = 'Já há um comprovante de endereço deste cliente: o novo entra como atualização de endereço.';
          hint.style.display = 'block';
        } else hint.style.display = 'none';
      }
      lucide.createIcons();
    } else {
      btn.setAttribute('disabled', 'true');
      btn.innerHTML = `<i data-lucide="${isModal ? 'save' : 'send'}" style="width:20px"></i> ${isModal ? 'Enviar para Jurídico' : 'Enviar para o Sienge'}`;
      
      const missingDates = AnexosState.files.some(f => !(f.dateOverride || AnexosState.dataDocumento));
      if (hint && AnexosState.files.length > 0) {
        if (hasMissingLegalFileContent) {
          hint.innerText = 'Aguarde o download dos arquivos antes de enviar para o Jurídico.';
        } else if (missingDates && !isModal) {
          hint.innerText = 'Preencha a data em todos os arquivos para enviar';
        } else if (hasMissingTarget) {
          hint.innerText = 'Selecione ao menos um cliente alvo para os documentos de Pessoa/Cliente';
        } else if (anteriorPendente) {
          hint.innerText = 'Conferindo documentos enviados antes (arquivo, texto e assinatura)...';
        } else if (anteriorBloqueia) {
          hint.innerText = 'O mesmo documento já está nos anexos do Sienge. Veja o aviso no arquivo.';
        } else if (cessaoPendente) {
          hint.innerText = 'Conferindo cedentes e cessionários das cessões...';
        } else if (tcdPendente) {
          hint.innerText = 'Lendo as datas dos acordos nos TCD...';
        } else if (hasTcdSemData) {
          hint.innerText = 'Não encontrei a data do acordo em todos os TCD.';
        } else if (hasTcdNaUnidade) {
          hint.innerText = 'Já existe um TCD desta data de acordo na unidade.';
        } else if (hasDuplicates) {
          hint.innerText = hasCessaoIgual
            ? 'Erro: Já existe uma cessão com os mesmos cedentes e cessionários.'
            : (hasTcdIgual
              ? 'Erro: há TCD iguais. Cada arquivo precisa ser um termo diferente.'
              : (hasTcdMesmaData
                ? 'Erro: os TCD precisam ter datas de acordo distintas.'
                : 'Erro: Você não pode usar a mesma TAG para a mesma pessoa/unidade.'));
        } else if (needsTagConfirm) {
          hint.innerText = 'Confirme se a tag automática está correta (Acertei a tag?)';
        } else if (!isModal) {
          hint.innerText = 'Altere as tags de "DOC" para habilitar o envio';
        }
        if (hint.innerText) hint.style.display = 'block';
      } else if (hint) {
        hint.style.display = 'none';
      }
      lucide.createIcons();
    }
  },

  confirmarEnvio() {
    const isModal = window.anexosTargetId === 'anexos-cliente-root';
    const filesToSend = isModal ? AnexosState.files : [...AnexosState.files.filter(f => f.status === 'Pronto' && !f.sentOk)];
    if (filesToSend.length === 0) return;
    if (isModal && filesToSend.some((f) => !anexosHasFileContent(f))) {
      alert('Aguarde o download dos arquivos antes de enviar para o Jurídico.');
      return;
    }
    if (!isModal && AnexosState.files.some(anexosFileNeedsTagConfirm)) {
      alert('Confirme se a tag automática está correta antes de enviar para o Sienge.');
      return;
    }

    if (isModal) {
      anexosAplicarRotulosTcd(filesToSend);
      filesToSend.forEach((f) => { if (f._tcdRotulo) f.tags = [f._tcdRotulo]; });
      // Grava no mesmo cliente que a aba Anexos Jurídico lê (o da ficha aberta).
      const fichaId = (typeof AppState !== 'undefined' && AppState.selectedCustomerId) ? String(AppState.selectedCustomerId) : '';
      const chaveJuridico = AnexosState.juridicoCustomerId || fichaId || String(AnexosState.idCliente || '');
      AnexosDB.save(chaveJuridico, filesToSend).then(() => {
        if (window.closeAnexosClienteModal) window.closeAnexosClienteModal();
        const btnAba = document.getElementById('btn-anexos-juridico');
        if (btnAba && btnAba.style.display !== 'none' && typeof switchCustomerTab === 'function') {
          switchCustomerTab('tab-anexos-juridico');
        }
        AnexosApp.renderAnexosJuridicoTab();
        alert(filesToSend.length + " documento(s) enviado(s) para a aba Anexos Jurídico.");
      }).catch(err => {
        console.error("Erro ao sincronizar anexos jurídicos:", err);
        alert("Erro ao sincronizar anexos jurídicos: " + ((err && err.message) || err));
      });
      return;
    }

    let selectedUnitName = '';
    const unitSelect = document.getElementById('anexos-unidade');
    if (unitSelect && unitSelect.selectedIndex >= 0) {
        selectedUnitName = unitSelect.options[unitSelect.selectedIndex].text;
    } else if (AnexosState.selectedUnidade) {
        const matchUnit = AnexosState.unidades.find(u => u.id == AnexosState.selectedUnidade);
        if (matchUnit) selectedUnitName = matchUnit.name;
    }
    const idCliente = AnexosState.idCliente;
    
    let msg = `Você irá enviar ${filesToSend.length} anexos.`;
    if (AnexosState.contexto === 'Unidade') msg += `\nDestino: Unidade ${selectedUnitName}`;
    else if (AnexosState.contexto === 'Cliente') msg += `\nDestino: Cliente ${idCliente}`;
    else msg += `\nOs destinos (Unidade ou Cliente) serão definidos automaticamente pelas TAGs selecionadas.`;

    // 23/12/2026: documentos enviados antes: a pessoa confirma que conferiu a exclusão do anterior no Sienge.
    const avisos = filesToSend.filter((f) => f._anterior && f._anterior.decisao === 'avisar').map((f) => '• ' + anexosTextoAnterior(f._anterior));
    if (avisos.length) msg += `\n\nAtenção, documento(s) enviado(s) antes:\n${avisos.join('\n')}\n\nConfirme que o anterior foi excluído no Sienge (ou que não é duplicado).`;
    const perguntar = typeof window.mouraConfirm === 'function' ? window.mouraConfirm : (m) => Promise.resolve(confirm(m));
    Promise.resolve(perguntar(msg + `\nDeseja continuar?`)).then((ok) => { if (ok) this.iniciarUploadSequencial(); });
  },

  cancelarUpload() {
    if (confirm("Deseja cancelar o envio e limpar os dados preenchidos?")) {
      AnexosState.isUploading = false;
      const modal = document.getElementById('anexos-upload-modal');
      modal.classList.remove('active');
      setTimeout(() => modal.style.display = 'none', 300);
      AnexosApp.resetAndRender();
    }
  },

  fecharUploadModal() {
    const modal = document.getElementById('anexos-upload-modal');
    modal.classList.remove('active');
    setTimeout(() => modal.style.display = 'none', 300);
    // No mapa: mantém empreendimento/lotes para seguir tagueando o próximo
    if (AnexosState.mapaUnidades && AnexosState.cc && AnexosState.unidades.length) {
      AnexosState.files = [];
      AnexosState.isUploading = false;
      AnexosState.importedContracts.clear();
      AnexosState.downloadedFilesIds.clear();
      this.applyMapaMetaFromEnvios();
      renderAnexosModule();
      return;
    }
    AnexosApp.resetAndRender();
  },

  async iniciarUploadSequencial() {
    AnexosState.isUploading = true;
    const modal = document.getElementById('anexos-upload-modal');
    
    // Reset UI modal elements
    const summaryEl = document.getElementById('upload-summary');
    if (summaryEl) summaryEl.innerHTML = '';
    const btnCancel = document.getElementById('btn-cancelar-upload');
    const btnClose = document.getElementById('btn-fechar-upload');
    if (btnCancel) btnCancel.style.display = 'inline-block';
    if (btnClose) btnClose.style.display = 'none';

    modal.style.display = 'flex';
    setTimeout(() => modal.classList.add('active'), 10);
    
    const unitId = AnexosState.selectedUnidade;
    const cc = AnexosState.cc;

    const filesToSend = [...AnexosState.files.filter(f => f.status === 'Pronto' && !f.sentOk)];
    anexosAplicarRotulosTcd(filesToSend);

    // Expande arquivos de Cliente em um envio por ID selecionado
    const uploadJobs = [];
    filesToSend.forEach(fileObj => {
      const mainTag = AnexosState.tagsAtivas.find(t => t.name === fileObj.tags[0]);
      const destinoAPI = mainTag ? mainTag.destino : 'Unidade';
      if (destinoAPI === 'Cliente') {
        anexosAssignClientTarget(fileObj, { autoDefault: true });
        const ids = (fileObj.targetCustomerIds && fileObj.targetCustomerIds.length)
          ? fileObj.targetCustomerIds.map(String)
          : (fileObj.targetCustomerId ? [String(fileObj.targetCustomerId)] : []);
        if (!ids.length) {
          fileObj.sentOk = false;
          fileObj.status = 'Erro: selecione ao menos um cliente';
          return;
        }
        ids.forEach(cid => uploadJobs.push({ fileObj, destinoAPI, targetCustId: cid }));
      } else {
        uploadJobs.push({ fileObj, destinoAPI, targetCustId: null });
      }
    });
    
    // Não usamos mais finalCustomerId global. Cada arquivo de Cliente usa seus targetCustomerIds.
    const needsCustomerAPI = uploadJobs.some(j => j.destinoAPI === 'Cliente');

    let finalCustomerId = AnexosState.activeContract ? AnexosState.activeContract.customerId : null;
    if (needsCustomerAPI && !finalCustomerId && AnexosState.idCliente) {
      const docClean = AnexosState.idCliente.replace(/\D/g, '');
      if (docClean.length >= 11) {
        document.getElementById('upload-status-text').innerText = "Resolvendo CPF/CNPJ do cliente...";
        try {
          const cRes = await fetch(anexosApiUrl(`/sienge-proxy/customers?cpfCnpj=${docClean}`), {
            headers: { 'Authorization': typeof getBasicAuthHeader !== 'undefined' ? getBasicAuthHeader() : '' }
          });
          if (cRes.ok) {
            const cData = await cRes.json();
            if (cData.results && cData.results.length > 0) {
              finalCustomerId = cData.results[0].id;
            } else {
              alert("Erro: Cliente não encontrado no Sienge com este CPF/CNPJ.");
              this.cancelarUpload();
              return;
            }
          }
        } catch (e) {
          console.error("Erro ao resolver cliente", e);
        }
      } else {
        finalCustomerId = docClean;
      }
    }

    const totalFiles = uploadJobs.length || filesToSend.length;
    let sentFiles = 0;
    const sentFileIds = new Set();
    const failedFileIds = new Set();

    for (let i = 0; i < uploadJobs.length; i++) {
      if (!AnexosState.isUploading) break; // Cancelado
      
      const { fileObj, destinoAPI } = uploadJobs[i];
      let targetCustId = uploadJobs[i].targetCustId || finalCustomerId;

      document.getElementById('upload-arquivo-atual').innerText = `Enviando arquivo ${sentFiles + 1} de ${totalFiles}`;
      if (sentFiles === 0) {
        document.getElementById('upload-status-text').innerText = "Processando o primeiro documento...";
        document.getElementById('upload-progress-bar').style.width = '0%';
      }

      // Montar nomes
      const tagLabel = fileObj._tcdRotulo || fileObj.tags.join('-') || 'DOC';
      let duplicateSuffix = '';
      if (!fileObj._tcdRotulo) {
        const originalIndex = AnexosState.files.findIndex(f => f.id === fileObj.id);
        const duplicatesBefore = AnexosState.files.slice(0, originalIndex).filter(x => x.tags.join('-') === fileObj.tags.join('-')).length;
        if (duplicatesBefore > 0) duplicateSuffix = `(${duplicatesBefore})`;
      }
      
      let unitNameStr = '';
      const unitSelect = document.getElementById('anexos-unidade');
      if (unitSelect && unitSelect.options.length > 0 && unitSelect.selectedIndex >= 0) {
          unitNameStr = unitSelect.options[unitSelect.selectedIndex].text;
      } else if (AnexosState.selectedUnidade) {
          const matchUnit = AnexosState.unidades.find(u => u.id == AnexosState.selectedUnidade);
          if (matchUnit) unitNameStr = matchUnit.name;
      }
      const unitName = unitNameStr.replace(/-/g, ' ');
      
      // Determinar data a ser usada (Específica do arquivo ou Global)
      let dataFormatada = fileObj.dateOverride || AnexosState.dataDocumento;
      if (dataFormatada && dataFormatada.includes('-')) {
        dataFormatada = dataFormatada.split('-').join('.');
      }

      let dataSuffix = '';
      if (!fileObj._tcdRotulo && dataFormatada && dataFormatada.includes('.')) {
        const parts = dataFormatada.split('.');
        if (parts.length === 3) dataSuffix = ` ${parts[2]}.${parts[1]}.${parts[0]}`;
      }
      
      const idClienteStr = targetCustId
        ? `[${targetCustId}]`
        : (AnexosState.idCliente ? `[${AnexosState.idCliente}]` : '');
      const prefix = destinoAPI === 'Cliente' ? idClienteStr : `${cc} ${unitName}`;
      const extFinal = fileObj.ext === 'jpeg' ? 'jpg' : fileObj.ext;
      const nomeFinalArquivo = anexosSafeFileName(`${prefix} - ${tagLabel}${duplicateSuffix}${dataSuffix}.${extFinal}`);
      const descricaoSienge = fileObj._tcdRotulo
        ? fileObj._tcdRotulo
        : `${dataFormatada} - ${String(tagLabel).replace(/[\\/]+/g, ' ')}`.replace(/\s+/g, ' ').trim();
      
      let apiUrl = '';
      
      if (destinoAPI === 'Cliente' && targetCustId) {
        apiUrl = anexosApiUrl(`/sienge-proxy/customers/${targetCustId}/attachments?description=${encodeURIComponent(descricaoSienge)}`);
      } else {
        apiUrl = anexosApiUrl(`/sienge-proxy/units/${AnexosState.selectedUnidade}/attachments?description=${encodeURIComponent(descricaoSienge)}`);
      }

      let reservouUnidade = false;
      try {
        // Se o arquivo foi importado do contrato, buscar o binário real antes de enviar
        let fileBlob = fileObj.file;
        if (fileObj.downloadedId && (!fileBlob || !fileBlob.size)) {
           document.getElementById('upload-status-text').innerText = "Baixando arquivo do contrato...";
           let dlUrl = anexosApiUrl(`/sienge-proxy/sales-contracts/${AnexosState.activeContract.id}/attachments/${fileObj.downloadedId}/file`);
           const srcAtt = (AnexosState.contractAttachments || []).find(a =>
             String(a.attachmentid || a.attachmentId || a.id) === String(fileObj.downloadedId)
           );
           if (srcAtt && srcAtt.isCustomerAttachment) {
             dlUrl = anexosApiUrl(`/sienge-proxy/customers/${srcAtt.customerId}/attachments/${fileObj.downloadedId}/file`);
           } else if (srcAtt && srcAtt.isUnitAttachment) {
             dlUrl = anexosApiUrl(`/sienge-proxy/units/${srcAtt.unitId || AnexosState.selectedUnidade}/attachments/${fileObj.downloadedId}/file`);
           }
           // Anexo do contrato de venda: o download é .../attachments/{id}; o "/file" responde 404.
           let dRes = null;
           for (const u of [dlUrl.replace(/\/file$/, ''), dlUrl]) {
             try {
               const r = await fetch(u, { headers: { 'Authorization': getBasicAuthHeader() } });
               const tipo = String(r.headers.get('content-type') || '');
               if (r.ok && !/json|text\/html/i.test(tipo)) { dRes = r; break; }
             } catch (e) {}
           }
           if (dRes) {
             fileBlob = await dRes.blob();
           } else {
             throw new Error("Falha ao baixar arquivo importado do contrato.");
           }
        }

        let jaNaUnidade = false;
        if (destinoAPI !== "Cliente") {
          const reserva = await anexosReservarEnvioUnidade(AnexosState.selectedUnidade, nomeFinalArquivo, {
            costCenterId: cc,
            contractId: AnexosState.activeContract && AnexosState.activeContract.id,
            tag: tagLabel
          });
          if (reserva !== "enviar") jaNaUnidade = true;
          else reservouUnidade = true;
        }
        if (jaNaUnidade) {
          sentFiles++;
          const summaryEl = document.getElementById("upload-summary");
          if (summaryEl) summaryEl.innerHTML += `<div style="color: var(--color-text-muted); margin-bottom: 4px;">Já estava na unidade. Não enviei outra cópia de <strong>${nomeFinalArquivo}</strong>.</div>`;
        } else {
        document.getElementById('upload-status-text').innerText = destinoAPI === 'Cliente'
          ? `Enviando para cliente ${targetCustId}...`
          : "Enviando arquivo...";
        const multipart = await anexosMultipartBody(fileBlob, nomeFinalArquivo);
        await new Promise((resolve, reject) => {
          // Arquivo grande: mesmo fluxo de resposta, mas o envio passa pelo Firebase Storage.
          const grande = multipart.body.length > ANEXOS_LIMITE_PROXY;
          const xhr = grande ? {
            status: 0,
            upload: {},
            open() {},
            setRequestHeader() {},
            send() {
              const st = document.getElementById('upload-status-text');
              anexosEnviarPeloStorage(apiUrl, fileBlob, multipart.fileName, (t) => { if (st) st.innerText = t; })
                .then(async (res) => {
                  if (!res.ok) {
                    let msg = '';
                    try { const j = await res.json(); msg = j.error || j.clientMessage || j.developerMessage || ''; } catch (e) {}
                    reject(new Error(`HTTP ${res.status}${msg ? ' - ' + msg : ''}`));
                    return;
                  }
                  this.status = res.status;
                  this.onload();
                })
                .catch(reject);
            }
          } : new XMLHttpRequest();
          xhr.open('POST', apiUrl);
          xhr.setRequestHeader('Authorization', getBasicAuthHeader());
          xhr.setRequestHeader('Accept', 'application/json');
          xhr.setRequestHeader('Content-Type', multipart.contentType);
          
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
              const percent = Math.round((e.loaded / e.total) * 100);
              document.getElementById('upload-progress-bar').style.width = `${percent}%`;
              document.getElementById('upload-status-text').innerText = `Enviando para o Sienge, falta pouco... ${percent}%`;
            }
          };

          const tratarResposta = (alvo) => {
            if (alvo.status >= 200 && alvo.status < 300) {
              sentFiles++;
              const summaryEl = document.getElementById('upload-summary');
              let custName = '';
              if (destinoAPI === 'Cliente') {
                 custName = 'Cliente';
                 const matchedCust = anexosContractPeople().find(c => String(c.id) === String(targetCustId));
                 if (matchedCust) custName = matchedCust.name;
                 // 29/12/2026: diz qual documento foi enviado (antes só o destino, igual para todos).
                 const summaryMsg = `✅ <strong>${anexosEscDoc(multipart.fileName)}</strong> enviado p/ Cliente: ${custName} (ID: ${targetCustId})`;
                 if (summaryEl) summaryEl.innerHTML += `<div style="color: var(--color-success); margin-bottom: 4px; font-weight: 500;">${summaryMsg}</div>`;
                 console.log(`[SUCESSO] Anexo '${multipart.fileName}' enviado para o Cliente ID: ${targetCustId}`);
                 AnexosState.lastUploadedCustomerId = targetCustId;
              } else {
                 const summaryMsg = `✓ <strong>${anexosEscDoc(multipart.fileName)}</strong> enviado p/ Unidade ${unitName.trim()}`;
                 if (summaryEl) summaryEl.innerHTML += `<div style="color: var(--color-success); margin-bottom: 4px; font-weight: 500;">${summaryMsg}</div>`;
              }
              if (typeof window.logCrmAudit === 'function') {
                window.logCrmAudit({
                  action: 'ANEXO_ENVIADO',
                  module: 'GED / Anexos',
                  status: 'ok',
                  customerId: targetCustId || AnexosState.idCliente || '',
                  customerLabel: destinoAPI === 'Cliente'
                    ? ((targetCustId || '') + (custName ? ' — ' + custName : ''))
                    : (unitNameStr || ('Unidade ' + (AnexosState.selectedUnidade || ''))),
                  enterpriseId: cc,
                  enterpriseName: AnexosState.ccName || '',
                  unitId: AnexosState.selectedUnidade,
                  unitName: unitNameStr,
                  summary: `${tagLabel} · ${nomeFinalArquivo} → ${destinoAPI === 'Cliente' ? 'Cliente' : 'Unidade'}`,
                  details: {
                    tag: tagLabel,
                    fileName: nomeFinalArquivo,
                    destino: destinoAPI,
                    unitId: AnexosState.selectedUnidade,
                    unitName: unitNameStr,
                    enterpriseId: cc,
                    enterpriseName: AnexosState.ccName || '',
                    costCenterId: cc,
                    contractId: AnexosState.activeContract && AnexosState.activeContract.id,
                    contractNumber: AnexosState.activeContract && AnexosState.activeContract.contractNumber,
                    httpStatus: alvo.status
                  }
                });
              }
              resolve();
            } else {
              reject(new Error(anexosMensagemErroXhr(alvo)));
            }
          };
          // 23/12/2026: 403 em texto puro com código gru1::… é a Vercel barrando o envio antes do Integra
          // (o arquivo no corpo da requisição foi tomado como suspeito). Reenvia pelo armazenamento temporário,
          // que manda só o link do arquivo; o /api/sienge-upload leva ao Sienge.
          xhr.onload = () => {
            if (!grande && xhr.status === 403 && anexosBarradoNaVercel(xhr.responseText)) {
              const st = document.getElementById('upload-status-text');
              if (st) st.innerText = 'A Vercel barrou o envio direto. Reenviando por outro caminho...';
              anexosEnviarPeloStorage(apiUrl, fileBlob, multipart.fileName, (t) => { if (st) st.innerText = t; })
                .then(async (res) => {
                  if (res.ok) { tratarResposta({ status: res.status }); return; }
                  let msg = '';
                  try { const j = await res.json(); msg = j.error || j.clientMessage || j.developerMessage || ''; } catch (e) {}
                  reject(new Error(`A Vercel barrou o envio (${anexosCodigoVercel(xhr.responseText)}) e o reenvio pelo armazenamento falhou: HTTP ${res.status}${msg ? ' - ' + msg : ''}`));
                })
                .catch((e) => reject(new Error(`A Vercel barrou o envio (${anexosCodigoVercel(xhr.responseText)}) e o reenvio pelo armazenamento falhou: ${(e && e.message) || e}`)));
              return;
            }
            tratarResposta(xhr);
          };

          xhr.onerror = () => reject(new Error("Erro de Rede"));
          xhr.send(multipart.body);
        });

        // Ledger por contractId: permite reenvio após distrato (novo CV).
        // Contrato, distrato e cessão também entram quando vão só para o cliente: a notificação à prefeitura precisa deles.
        const tagU = fileObj._tcdRotulo ? "TCD" : String(tagLabel || '').toUpperCase().split('-')[0].trim();
        const ehTermo = !fileObj._tcdRotulo && !!anexosTagTermo(tagU || tagLabel);
        if ((destinoAPI !== 'Cliente' || (ehTermo && !fileObj._copiaTermoFeita)) && AnexosState.activeContract && AnexosState.activeContract.id) {
          await anexosSaveMapaEnvio({
            enterpriseId: cc,
            unitId: AnexosState.selectedUnidade,
            unitName: unitNameStr,
            contractId: AnexosState.activeContract.id,
            contractNumber: AnexosState.activeContract.contractNumber,
            tag: tagU || tagLabel,
            destination: destinoAPI === 'Cliente' ? 'Cliente' : 'Unidade',
            description: descricaoSienge,
            fileName: nomeFinalArquivo,
            sentAt: new Date().toISOString(),
            sentBy: (window.AppState && ((AppState.user && (AppState.user.email || AppState.user.name)) || (AppState.currentUser && (AppState.currentUser.name || AppState.currentUser.email)))) || '',
            hash: (fileObj._imp && fileObj._imp.hash) || fileObj._arquivoHash || '',
            amostra: (fileObj._imp && fileObj._imp.amostra) || [],
            assinado: fileObj._imp ? fileObj._imp.assinado : null,
            _file: (ehTermo && !fileObj._copiaTermoFeita) ? fileBlob : null
          });
          if (ehTermo) fileObj._copiaTermoFeita = true;
          const uid = String(AnexosState.selectedUnidade);
          if (AnexosState.mapaMeta[uid]) {
            const prev = AnexosState.mapaMeta[uid].sentTags || [];
            AnexosState.mapaMeta[uid].sentTags = [...new Set([...prev, String(tagU || tagLabel).toUpperCase()])];
          }
        }
        }

      } catch (err) {
        if (reservouUnidade) anexosSoltarEnvioUnidade(AnexosState.selectedUnidade, nomeFinalArquivo);
        failedFileIds.add(fileObj.id);
        fileObj.status = 'Erro: ' + err.message;
        const summaryEl = document.getElementById('upload-summary');
        if (summaryEl) {
          summaryEl.innerHTML += `<div style="color: var(--color-danger); margin-bottom: 4px; font-weight: 500;">✗ Falha (${destinoAPI === 'Cliente' ? 'cliente ' + targetCustId : 'unidade'}): ${err.message}</div>`;
        }
        if (typeof window.logCrmAudit === 'function') {
          window.logCrmAudit({
            action: 'ANEXO_ERRO',
            module: 'GED / Anexos',
            status: 'erro',
            customerId: targetCustId || AnexosState.idCliente || '',
            enterpriseId: cc,
            enterpriseName: AnexosState.ccName || '',
            unitId: AnexosState.selectedUnidade,
            unitName: unitNameStr || '',
            summary: `Falha ${tagLabel || 'anexo'} · ${err.message}`,
            details: {
              tag: tagLabel,
              fileName: nomeFinalArquivo,
              destino: destinoAPI,
              unitId: AnexosState.selectedUnidade,
              unitName: unitNameStr || '',
              enterpriseId: cc,
              enterpriseName: AnexosState.ccName || '',
              costCenterId: cc,
              contractId: AnexosState.activeContract && AnexosState.activeContract.id,
              error: String(err.message || err)
            }
          });
        }
      }

      // Atualizar progresso geral
      const overallPercent = Math.round((sentFiles / Math.max(totalFiles, 1)) * 100);
      document.getElementById('upload-progress-bar').style.width = `${overallPercent}%`;
      document.getElementById('upload-status-text').innerText = `${sentFiles} de ${totalFiles} envios concluídos (${overallPercent}%)`;
      
      // Só remove o arquivo da tela quando todos os destinos dele tiverem rodado sem falha
      const remainingForFile = uploadJobs.slice(i + 1).some(j => j.fileObj.id === fileObj.id);
      if (!remainingForFile && !failedFileIds.has(fileObj.id)) {
        fileObj.sentOk = true;
        fileObj.status = 'Enviado';
        sentFileIds.add(fileObj.id);
        AnexosState.files = AnexosState.files.filter(f => f.id !== fileObj.id);
        this.renderFilesList();
      }

      // Delay entre uploads
      if (i < uploadJobs.length - 1) {
        await new Promise(r => setTimeout(r, 250));
      }
    }

    if (AnexosState.isUploading) {
      document.getElementById('upload-status-text').innerText = failedFileIds.size
        ? `Upload finalizado com ${failedFileIds.size} arquivo(s) em erro.`
        : "Upload Concluído! Todos os arquivos foram enviados.";
      document.getElementById('upload-progress-bar').style.background = failedFileIds.size
        ? "linear-gradient(90deg, #b45309 0%, #f59e0b 100%)"
        : "linear-gradient(90deg, #1e8e3e 0%, #34a853 100%)";
      
      const btnCancel = document.getElementById('btn-cancelar-upload');
      const btnClose = document.getElementById('btn-fechar-upload');
      if (btnCancel) btnCancel.style.display = 'none';
      if (btnClose) btnClose.style.display = 'inline-block';
    }
  },

  tagDoAnexoJuridico(f) {
    if (!f) return "DOC";
    const lista = Array.isArray(f.tags) ? f.tags : (f.tags ? [f.tags] : []);
    const nomes = lista.map((t) => (typeof getTagName === "function" ? getTagName(t) : t)).filter(Boolean);
    return nomes.join(", ") || "DOC";
  },

  podeApagarAnexoJuridico() {
    const u = window.AppState && AppState.currentUser;
    if (!u) return false;
    if (typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal()) return true;
    if (typeof window.crmVerComoAdmin === "function" && window.crmVerComoAdmin()) return true;
    if (typeof window.isCrmAdministrator === "function" && window.isCrmAdministrator(u)) return true;
    const rec = typeof window.findCrmRegisteredUser === "function" ? window.findCrmRegisteredUser(u) : null;
    return typeof window.isCobrancaBackOfficeUser === "function" && window.isCobrancaBackOfficeUser(rec || u);
  },

  ordenarAnexosJuridico() {
    this._jurOrdem = this._jurOrdem === "desc" ? "asc" : "desc";
    this.renderAnexosJuridicoTab();
  },

  verAnexoJuridico(index) {
    const item = this._jurUrls && this._jurUrls[index];
    if (!item || !item.url) return;
    window.open(item.url, "_blank", "noopener");
  },

  baixarAnexoJuridico(index) {
    const item = this._jurUrls && this._jurUrls[index];
    if (!item || !item.url) return;
    const a = document.createElement("a");
    a.href = item.url;
    a.download = item.nome || "anexo";
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  async apagarAnexoJuridico(index) {
    if (!this.podeApagarAnexoJuridico()) return;
    const customerId = typeof AppState !== "undefined" ? AppState.selectedCustomerId : null;
    if (!customerId) return;
    const files = await AnexosDB.load(customerId);
    if (!files || !files[index]) return;
    const tag = this.tagDoAnexoJuridico(files[index]);
    const msg = "Apagar o anexo " + tag + "?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    try {
      await AnexosDB.delete(customerId, files[index]);
      this.renderAnexosJuridicoTab();
    } catch (e) {
      console.error("Erro ao excluir anexo jurídico:", e);
      alert("Não foi possível excluir o anexo: " + ((e && e.message) || e));
    }
  },

  async renderAnexosJuridicoTab() {
    const listEl = document.getElementById("anexos-juridico-list");
    if (!listEl) return;
    listEl.innerHTML = '<div style="text-align: center; padding: 20px; color: var(--color-text-muted);">Carregando documentos...</div>';
    const customerId = typeof AppState !== "undefined" ? AppState.selectedCustomerId : null;
    if (!customerId) {
      listEl.innerHTML = '<div style="text-align: center; padding: 20px; color: var(--color-text-muted);">Selecione um cliente para ver os documentos.</div>';
      return;
    }
    try {
      const files = await AnexosDB.load(customerId);
      const podeApagar = this.podeApagarAnexoJuridico();
      const dir = this._jurOrdem === "desc" ? -1 : 1;
      const itens = (files || []).map((f, i) => ({ f, i, tag: this.tagDoAnexoJuridico(f) }));
      itens.sort((a, b) => String(a.tag).localeCompare(String(b.tag), "pt-BR") * dir);
      this._jurUrls = {};
      const linhas = itens.map((item) => {
        const f = item.f;
        let url = f.previewUrl;
        if (!url && f.file) {
          try { url = URL.createObjectURL(f.file); } catch (e) { url = ""; }
        }
        const ext = String(f.ext || (f.originalName || "").split(".").pop() || "pdf").replace(/[^\w]/g, "") || "pdf";
        const nome = item.tag.replace(/[\\/]+/g, " ") + "." + ext;
        this._jurUrls[item.i] = { url: url || "", nome: nome };
        const acoes = url ? `
          <button type="button" class="tvig-ico" title="Visualizar" onclick="AnexosApp.verAnexoJuridico(${item.i})">
            <i data-lucide="eye" style="width:15px;height:15px;"></i>
          </button>
          <button type="button" class="tvig-ico" title="Baixar" onclick="AnexosApp.baixarAnexoJuridico(${item.i})">
            <i data-lucide="download" style="width:15px;height:15px;"></i>
          </button>` : "";
        const apagar = podeApagar ? `
          <button type="button" class="tvig-ico is-danger" title="Excluir" onclick="AnexosApp.apagarAnexoJuridico(${item.i})">
            <i data-lucide="trash-2" style="width:15px;height:15px;"></i>
          </button>` : "";
        return `
          <tr>
            <td class="cc-nome" title="${this.esc ? this.esc(item.tag) : String(item.tag).replace(/"/g, "&quot;")}">${String(item.tag).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</td>
            <td class="is-right" style="overflow:visible;white-space:nowrap;">${acoes}${apagar}</td>
          </tr>`;
      }).join("");
      listEl.innerHTML = `
        <div class="cc-scroll">
          <table class="cc-table">
            <colgroup><col><col style="width:148px"></colgroup>
            <thead>
              <tr>
                <th onclick="AnexosApp.ordenarAnexosJuridico()" style="cursor:pointer;user-select:none;">Tag <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>
                <th class="is-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              ${linhas || '<tr><td colspan="2" style="text-align:center;padding:28px;color:#64748b;">Nenhum documento arquivado.</td></tr>'}
            </tbody>
          </table>
        </div>`;
      if (window.lucide) window.lucide.createIcons();
    } catch (e) {
      console.error("Erro ao carregar anexos jurídicos", e);
      const message = anexosEsc((e && e.message) || e);
      listEl.innerHTML = `<div style="text-align: center; padding: 20px; color: var(--color-danger);">Erro ao carregar os documentos: ${message}</div>`;
    }
  }
};

window.AnexosApp = AnexosApp;
window.AnexosState = AnexosState;

window.anexosUploadCustomerAttachment = async function(customerId, file, tagLabel) {
  const id = String(customerId || "").trim();
  if (!id) throw new Error("Cliente sem ID.");
  if (!file) throw new Error("Arquivo não informado.");
  const tag = String(tagLabel || "DADOS BANCARIOS PARA DISTRATO").replace(/[\\/]+/g, " ").trim();
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const dataIsoDot = `${y}.${m}.${d}`;
  const dataSuffix = ` ${d}.${m}.${y}`;
  const extRaw = (file.name && file.name.includes(".")) ? file.name.split(".").pop() : (file.type === "application/pdf" ? "pdf" : "jpg");
  const extFinal = String(extRaw || "jpg").toLowerCase() === "jpeg" ? "jpg" : String(extRaw || "jpg").toLowerCase();
  const nomeFinalArquivo = anexosSafeFileName(`[${id}] - ${tag}${dataSuffix}.${extFinal}`);
  const descricaoSienge = `${dataIsoDot} - ${tag}`.replace(/\s+/g, " ").trim();
  const apiUrl = anexosApiUrl(`/sienge-proxy/customers/${id}/attachments?description=${encodeURIComponent(descricaoSienge)}`);
  const multipart = await anexosMultipartBody(file, nomeFinalArquivo);
  const auth = (typeof getBasicAuthHeader === "function") ? getBasicAuthHeader() : "";
  const res = multipart.body.length > ANEXOS_LIMITE_PROXY
    ? await anexosEnviarPeloStorage(apiUrl, file, multipart.fileName)
    : await anexosPostarDireto(apiUrl, file, multipart, auth);
  if (!res.ok) {
    const erroHttp = await anexosMensagemErroHttp(res);
    if (typeof window.logCrmAudit === "function") {
      window.logCrmAudit({
        action: "ANEXO_ERRO",
        module: "GED / Anexos",
        status: "erro",
        customerId: id,
        summary: "Falha no anexo de distrato · " + erroHttp,
        details: { tag: tag, fileName: nomeFinalArquivo, destino: "Cliente", context: "distrato", httpStatus: res.status, apiMessage: erroHttp }
      });
    }
    throw new Error(erroHttp);
  }
  if (typeof window.logCrmAudit === "function") {
    window.logCrmAudit({
      action: "ANEXO_ENVIADO",
      module: "GED / Anexos",
      status: "ok",
      customerId: id,
      summary: tag + " · " + nomeFinalArquivo + " → Cliente",
      details: { tag: tag, fileName: nomeFinalArquivo, destino: "Cliente", context: "distrato" }
    });
  }
  return true;
};

function anexosFoldTag(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

window.anexosResolveTagName = async function(preferred) {
  const wants = (Array.isArray(preferred) ? preferred : [preferred])
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  if (!wants.length) return "DOC";
  // 21/12/2026: nome fixo ("=NOME"): sobe exatamente assim, sem procurar parecido na lista de tags do Sienge.
  if (wants[0].charAt(0) === "=") return wants[0].slice(1).trim() || "DOC";
  try {
    if ((!AnexosState.tagsAtivas || !AnexosState.tagsAtivas.length) && window.AnexosApp && typeof AnexosApp.loadTagsAtivas === "function") {
      await AnexosApp.loadTagsAtivas();
    }
  } catch (e) {}
  const tags = AnexosState.tagsAtivas || [];
  for (let i = 0; i < wants.length; i++) {
    const want = anexosFoldTag(wants[i]);
    const hit = tags.find((t) => anexosFoldTag(t.name) === want);
    if (hit && hit.name) return String(hit.name).trim();
  }
  for (let i = 0; i < wants.length; i++) {
    const want = anexosFoldTag(wants[i]);
    const hit = tags.find((t) => {
      const n = anexosFoldTag(t.name);
      return n && want && (n.indexOf(want) >= 0 || want.indexOf(n) >= 0);
    });
    if (hit && hit.name) return String(hit.name).trim();
  }
  return wants[0];
};

/* 21/12/2026: nome do anexo da certidão da prefeitura na unidade. Antes as dicas "CND..." casavam por aproximação
   com outra tag do Sienge ("CND ADMINISTRADORA"). Negativa sobe como CND IPTU (tag do Sienge); positiva (ou positiva com efeito
   de negativa) como CPD IPTU. Sem a leitura do arquivo, lê o PDF (FollowupCndApp.classificarArquivo). */
window.tagCndPrefeitura = async function(file, classe) {
  let c = classe || null;
  if (!c && file && window.FollowupCndApp && typeof FollowupCndApp.classificarArquivo === "function") {
    try { c = await FollowupCndApp.classificarArquivo(file); } catch (e) { c = null; }
  }
  const t = c && c.tipo;
  return [t === "cpd" || t === "cpen" ? "=CPD IPTU" : "=CND IPTU"];
};

async function anexosFindSiengeUnitId(sale, costCenterId, unitName) {
  const contractObj = {
    ...(sale || {}),
    costCenterId: costCenterId || (sale && sale.costCenterId),
    enterpriseId: costCenterId || (sale && (sale.enterpriseId || sale.costCenterId)),
    unitName: unitName || (sale && (sale.unitName || sale.unityName || sale.units))
  };
  if (window.ConstrucaoApp && typeof ConstrucaoApp.findSiengeUnitId === "function") {
    return ConstrucaoApp.findSiengeUnitId(contractObj);
  }
  if (sale && sale.unitId && /^\d+$/.test(String(sale.unitId))) return String(sale.unitId);
  const cc = String(costCenterId || "").trim();
  const name = String(unitName || "").trim();
  if (window.SiengeApiService && typeof SiengeApiService.getUnitDetails === "function" && cc && name) {
    const det = await SiengeApiService.getUnitDetails(cc, name);
    const results = (det && det.results) || [];
    const fold = (s) => String(s || "").replace(/[\s-]+/g, "").toUpperCase();
    const want = fold(name);
    const hit = results.find((u) => {
      const n = fold(u && u.name);
      return n && want && (n === want || n.indexOf(want) >= 0 || want.indexOf(n) >= 0);
    }) || (results.length === 1 ? results[0] : null);
    if (hit && hit.id) return String(hit.id);
  }
  throw new Error("Unidade não encontrada no Sienge.");
}

/* Um clique com o mesmo arquivo várias vezes na lista, ou um segundo envio no mesmo dia,
   postava de novo no Sienge. A auditoria às vezes só ficava com um dos envios. */
const anexosEnvioUnidade = new Set();

function anexosChaveEnvioUnidade(unitId, fileName) {
  return String(unitId || "") + "|" + anexosFoldTag(fileName);
}

async function anexosUnidadeTemArquivo(unitId, fileName) {
  const alvo = anexosFoldTag(fileName);
  if (!unitId || !alvo) return null;
  try {
    const auth = (typeof getBasicAuthHeader === "function") ? getBasicAuthHeader() : "";
    const res = await fetch(anexosApiUrl("/sienge-proxy/units/" + encodeURIComponent(unitId) + "/attachments?limit=200&offset=0"), {
      headers: { Authorization: auth, Accept: "application/json" },
      cache: "no-store"
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rows = Array.isArray(data) ? data : (data.results || data.data || data.attachments || []);
    if (!Array.isArray(rows)) return null;
    if (!rows.length) return "vazio";
    return rows.some((a) => anexosFoldTag(a && (a.name || a.fileName || a.filename)) === alvo) ? "sim" : "nao";
  } catch (e) {
    return null;
  }
}

async function anexosMapaTemArquivo(cc, contractId, tag, fileName) {
  const id = String(contractId || "").trim();
  const nome = anexosFoldTag(fileName);
  if (!cc || !id || !nome) return false;
  let byKey = AnexosState.mapaEnvios;
  if (!byKey || typeof byKey !== "object" || !Object.keys(byKey).length) {
    try { byKey = await anexosLoadMapaEnvios(cc); } catch (e) { byKey = null; }
  }
  if (!byKey) return false;
  const tagChave = String(tag || "").toUpperCase().split("-")[0].trim() || String(tag || "");
  const rec = byKey[anexosEnvioKey(id, tagChave)];
  return !!(rec && rec.fileName && anexosFoldTag(rec.fileName) === nome);
}

/* 23/12/2026: documento enviado antes, reconhecido pelo arquivo, pelo texto e pela assinatura (js/cobranca/anexos-duplicidade.js).
   TIME e SUPERVISOR RELACIONAMENTO (podem excluir anexos da unidade no Sienge) só recebem o alerta para conferir se o
   anterior foi excluído; para os demais, o mesmo documento que ainda está no Sienge bloqueia. Só lê o Sienge. */
function anexosPerfilAtual() {
  const u = (window.AppState && AppState.currentUser) || {};
  const rec = typeof window.findCrmRegisteredUser === 'function' ? window.findCrmRegisteredUser(u) : null;
  return String((rec && (rec.profile_name || rec.perfil)) || u.profile_name || u.perfil || u.profile || '');
}
function anexosEhRelacionamento() {
  return !!(window.AnexosDup && window.AnexosDup.ehRelacionamento(anexosPerfilAtual()));
}
async function anexosImpressaoDeBytes(buf, ext, textoExtra) {
  const D = window.AnexosDup;
  if (!D || !buf) return null;
  const pdf = String(ext || '').toLowerCase() === 'pdf';
  let hash = '';
  try { hash = await AnexosApp.sha256Arquivo(buf); } catch (e) {}
  let texto = String(textoExtra || '');
  if (pdf) { try { texto = (await anexosTextoPdf(buf, 6)) || texto; } catch (e) {} }
  let bytesLatin1 = '';
  if (pdf) {
    // o campo de assinatura costuma estar no fim do PDF; lê o começo e o fim
    const pedaco = (a, b) => { let t = ''; for (let i = a; i < b; i++) t += String.fromCharCode(buf[i]); return t; };
    const n = buf.length;
    bytesLatin1 = pedaco(0, Math.min(n, 200000)) + (n > 200000 ? pedaco(Math.max(200000, n - 400000), n) : '');
  }
  return { hash, amostra: D.amostraTexto(texto), assinado: D.assinado({ pdf, texto, bytesLatin1 }) };
}
async function anexosImpressaoArquivo(f) {
  if (f._imp !== undefined) return f._imp;
  if (!f.file || !f.file.size) { f._imp = null; return null; }
  const buf = new Uint8Array(await f.file.arrayBuffer());
  f._imp = await anexosImpressaoDeBytes(buf, f.ext, f._iaResumo || '');
  return f._imp;
}
async function anexosImpressaoDoSienge(att) {
  const id = anexosAttId(att);
  if (!id) return null;
  AnexosState._impSienge = AnexosState._impSienge || {};
  if (AnexosState._impSienge[id] !== undefined) return AnexosState._impSienge[id];
  let url = '';
  if (att.isCustomerAttachment && att.customerId) url = `/sienge-proxy/customers/${encodeURIComponent(att.customerId)}/attachments/${encodeURIComponent(id)}/file`;
  else if (att.isUnitAttachment) url = `/sienge-proxy/units/${encodeURIComponent(att.unitId || AnexosState.selectedUnidade)}/attachments/${encodeURIComponent(id)}/file`;
  else if (AnexosState.activeContract && AnexosState.activeContract.id) url = `/sienge-proxy/sales-contracts/${encodeURIComponent(AnexosState.activeContract.id)}/attachments/${encodeURIComponent(id)}`;
  let imp = null;
  try {
    const r = await fetch(anexosApiUrl(url), { headers: { Authorization: typeof getBasicAuthHeader === 'function' ? getBasicAuthHeader() : '' } });
    const tipo = String(r.headers.get('content-type') || '');
    if (r.ok && !/json|text\/html/i.test(tipo)) {
      const nome = String(att.name || att.fileName || att.filename || '');
      const ext = (nome.match(/\.([a-z0-9]{2,4})$/i) || [])[1] || (/pdf/i.test(tipo) ? 'pdf' : '');
      imp = await anexosImpressaoDeBytes(new Uint8Array(await r.arrayBuffer()), ext, '');
    }
  } catch (e) { imp = null; }
  AnexosState._impSienge[id] = imp;
  return imp;
}
function anexosTagChave(f) {
  return String((f && f.tags && f.tags[0]) || '').toUpperCase().split('-')[0].trim();
}
function anexosNoSiengeComTag(tagChave) {
  const alvo = anexosFoldTag(tagChave);
  if (!alvo) return [];
  return (AnexosState.contractAttachments || []).filter((a) => {
    const blob = anexosFoldTag(String(a.name || a.fileName || a.filename || '') + ' ' + String(a.description || ''));
    return blob.indexOf(alvo) >= 0;
  });
}
const ANEXOS_PESO_RESULTADO = { 'igual': 5, 'mesmo-texto': 4, 'versao-sem-assinatura': 3, 'diferente': 2, 'sem-leitura': 1, 'versao-assinada': 0 };
async function anexosConferirAnterior(f) {
  if (!f || f._anteriorLendo || f._anteriorPronto) return;
  if (anexosTagEhTcd(f.tags) || anexosTagEhCessao(f.tags)) { f._anteriorPronto = true; return; }
  const tagChave = anexosTagChave(f);
  if (!tagChave || tagChave === 'DOC') { f._anteriorPronto = true; return; }
  f._anteriorLendo = true;
  try {
    const novo = await anexosImpressaoArquivo(f);
    const achados = [];
    // 1) enviado antes pelo Integra (contrato + TAG), ainda no Sienge ou não
    const contrato = AnexosState.activeContract && AnexosState.activeContract.id;
    let byKey = AnexosState.mapaEnvios;
    if ((!byKey || !Object.keys(byKey).length) && AnexosState.cc) { try { byKey = await anexosLoadMapaEnvios(AnexosState.cc); } catch (e) { byKey = {}; } }
    const rec = contrato && byKey ? byKey[anexosEnvioKey(contrato, tagChave)] : null;
    const noSienge = anexosNoSiengeComTag(tagChave);
    if (rec) {
      const nome = anexosFoldTag(rec.fileName);
      const ainda = noSienge.some((a) => anexosFoldTag(a.name || a.fileName || a.filename) === nome);
      achados.push({ onde: 'integra', quando: rec.sentAt, por: rec.sentBy || '', nome: rec.fileName || '', aindaNoSienge: ainda,
        resultado: rec.hash || (rec.amostra && rec.amostra.length) ? AnexosDup.comparar(novo, rec) : 'sem-leitura' });
    }
    // 2) o que ainda está no Sienge com a mesma TAG (no máximo 3 lidos)
    for (const att of noSienge.slice(0, 3)) {
      const imp = await anexosImpressaoDoSienge(att);
      achados.push({ onde: 'sienge', quando: att.createdAt || att.date || att.uploadDate || '', por: '', nome: String(att.name || att.fileName || ''), aindaNoSienge: true,
        resultado: imp ? AnexosDup.comparar(novo, imp) : 'sem-leitura' });
    }
    // Conteúdo diferente só avisa quando é o envio anterior da mesma TAG no contrato e o destino é a unidade.
    // Nos anexos do Sienge (ex.: RG do cônjuge) e no comprovante de endereço, só conta o mesmo documento.
    const tagObj = (AnexosState.tagsAtivas || []).find((t) => t.name === f.tags[0]);
    const doCliente = !!(tagObj && tagObj.destino === 'Cliente');
    const mesmo = (a) => a.resultado === 'igual' || a.resultado === 'mesmo-texto' || a.resultado === 'versao-assinada' || a.resultado === 'versao-sem-assinatura';
    const lista = achados.filter((a) => mesmo(a) || (a.onde === 'integra' && !doCliente && !anexosTagEhComprovanteEndereco(f.tags)));
    lista.sort((a, b) => (ANEXOS_PESO_RESULTADO[b.resultado] || 0) - (ANEXOS_PESO_RESULTADO[a.resultado] || 0) || (b.aindaNoSienge ? 1 : 0) - (a.aindaNoSienge ? 1 : 0));
    f._anterior = lista[0] || null;
    if (f._anterior) {
      f._anterior.tag = tagChave;
      f._anterior.decisao = AnexosDup.decisao({ resultado: f._anterior.resultado, relacionamento: anexosEhRelacionamento(), aindaNoSienge: f._anterior.aindaNoSienge });
    }
  } catch (e) {
    console.warn('[Anexos] conferência de documento enviado antes', e);
    f._anterior = null;
  } finally {
    f._anteriorLendo = false;
    f._anteriorPronto = true;
    if (window.AnexosApp) { try { AnexosApp.renderFilesList(); AnexosApp.checkCanSend(); } catch (e) {} }
  }
}
function anexosTextoAnterior(a) {
  if (!a) return '';
  const br = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  const como = { 'igual': 'arquivo igual', 'mesmo-texto': 'mesmo conteúdo (texto igual)', 'versao-sem-assinatura': 'mesmo texto, mas o anterior estava assinado e este não',
    'diferente': 'mesma TAG, conteúdo diferente', 'sem-leitura': 'mesma TAG (não consegui ler o conteúdo)', 'versao-assinada': 'versão assinada do documento enviado antes' }[a.resultado] || a.resultado;
  const quem = a.onde === 'integra'
    ? 'Enviado antes pelo Integra' + (a.quando ? ' em ' + br(a.quando) : '') + (a.por ? ' por ' + a.por : '')
    : 'Está nos anexos do Sienge' + (a.quando ? ' desde ' + br(a.quando) : '');
  const situacao = a.onde === 'integra' ? (a.aindaNoSienge ? ' · ainda aparece no Sienge' : ' · não aparece mais no Sienge (excluído?)') : '';
  if (a.decisao === 'informar') return `${a.tag}: ${como}. ${quem}.`;
  if (a.decisao === 'bloquear') return `${a.tag}: ${como}. ${quem}${situacao}. O mesmo documento já está no Sienge: não envie de novo.`;
  return `Identifiquei um documento enviado antes · ${a.tag}: ${como}. ${quem}${situacao}. Confira se o anterior foi excluído no Sienge para não ficar duplicado.`;
}

/* "enviar" reserva o nome. "ja" não pode postar, e quem chamou não solta a reserva. */
async function anexosReservarEnvioUnidade(unitId, fileName, ctx) {
  const chave = anexosChaveEnvioUnidade(unitId, fileName);
  if (anexosEnvioUnidade.has(chave)) return "ja";
  anexosEnvioUnidade.add(chave);
  const o = ctx || {};
  const tem = await anexosUnidadeTemArquivo(unitId, fileName);
  if (tem === "sim") return "ja";
  if (tem === "nao" || tem === "vazio") return "enviar"; // 23/12/2026: unidade vazia (anexo excluído no Sienge) envia
  const noMapa = await anexosMapaTemArquivo(o.costCenterId, o.contractId, o.tag, fileName);
  if (noMapa) return "ja";
  return "enviar";
}

function anexosSoltarEnvioUnidade(unitId, fileName) {
  anexosEnvioUnidade.delete(anexosChaveEnvioUnidade(unitId, fileName));
}

/* 17/12/2026: abre no Integra um arquivo que está na unidade do Sienge (ex.: Financiamento › Documentos gerados e anexados),
   sem precisar entrar no Sienge. Acha o anexo pelo nome do arquivo na lista da unidade e baixa pelo proxy (só leitura).
   opts: { unitId?, sale?, costCenterId?, unitName?, fileName, janela? } → abre numa aba nova. */
window.anexosAbrirArquivoDaUnidade = async function(opts) {
  const o = opts || {};
  const janela = o.janela || window.open("", "_blank");
  const fechar = (msg) => { try { if (janela) janela.close(); } catch (e) {} if (msg) alert(msg); return false; };
  try {
    if (janela) { try { janela.document.write('<p style="font-family:sans-serif;padding:24px;color:#105436">Abrindo o arquivo da unidade…</p>'); } catch (e) {} }
    let unitId = String(o.unitId || "").trim();
    if (!unitId) {
      const cc = String(o.costCenterId || "").trim(), un = String(o.unitName || "").replace(/^Quadra-Lote:\s*/i, "").trim();
      if (!cc || !un) return fechar("Não identifiquei a unidade deste arquivo.");
      unitId = String(await anexosFindSiengeUnitId(o.sale || {}, cc, un) || "");
    }
    if (!unitId) return fechar("Não achei a unidade no Sienge.");
    const auth = (typeof getBasicAuthHeader === "function") ? getBasicAuthHeader() : "";
    const lr = await fetch(anexosApiUrl("/sienge-proxy/units/" + encodeURIComponent(unitId) + "/attachments?limit=200&offset=0"), { headers: { Authorization: auth, Accept: "application/json" }, cache: "no-store" });
    if (!lr.ok) return fechar("Não consegui ler os anexos da unidade no Sienge (" + lr.status + ").");
    const data = await lr.json();
    const rows = Array.isArray(data) ? data : (data.results || data.data || data.attachments || []);
    const nomeDe = (a) => anexosFoldTag(a && (a.name || a.fileName || a.filename));
    const alvo = anexosFoldTag(o.fileName);
    const semExt = (x) => x.replace(/\.[a-z0-9]{2,4}$/, "");
    const att = (rows || []).find((a) => nomeDe(a) === alvo)
      || (rows || []).find((a) => semExt(nomeDe(a)) === semExt(alvo))
      || (rows || []).find((a) => alvo && (nomeDe(a).includes(semExt(alvo)) || semExt(alvo).includes(semExt(nomeDe(a))) && semExt(nomeDe(a)).length > 10));
    const attId = anexosAttId(att);
    if (!attId) return fechar("O arquivo não está mais na unidade do Sienge.");
    const base = anexosApiUrl("/sienge-proxy/units/" + encodeURIComponent(unitId) + "/attachments/" + encodeURIComponent(attId));
    let res = null;
    for (const url of [base + "/file", base]) {
      try { const r = await fetch(url, { headers: { Authorization: auth } }); if (r.ok) { res = r; break; } } catch (e) {}
    }
    if (!res) return fechar("Não consegui baixar o arquivo do Sienge.");
    const blob = await res.blob();
    const ctype = String(res.headers.get("content-type") || blob.type || "");
    if (/json|text\/html/i.test(ctype) && blob.size < 5000) return fechar("O Sienge não devolveu o arquivo.");
    const nome = String((att && (att.name || att.fileName)) || o.fileName || "arquivo");
    const tipo = /\.pdf$/i.test(nome) ? "application/pdf" : /\.(jpe?g)$/i.test(nome) ? "image/jpeg" : /\.png$/i.test(nome) ? "image/png" : (blob.type || "application/octet-stream");
    const url = URL.createObjectURL(new Blob([blob], { type: tipo }));
    if (janela) janela.location.href = url; else window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    return true;
  } catch (e) {
    return fechar((e && e.message) || "Não foi possível abrir o arquivo.");
  }
};

/* 21/12/2026: nome padrão do arquivo na unidade (Assistente de Anexos): "CC UNIDADE - TAG dd.mm.aaaa.ext".
   Usado no envio ao Sienge e no botão "Baixar PDF" da janela de documento. */
window.anexosNomePadraoArquivo = function(o) {
  const x = o || {};
  const cc = String(x.costCenterId || "").trim();
  const unidade = String(x.unitName || "").replace(/^Quadra-Lote:\s*/i, "").replace(/-/g, " ").trim();
  const tag = String(x.tag || "DOC").replace(/[\\/]+/g, " ").trim();
  const iso = String(x.dateIso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  const hoje = new Date();
  const data = iso ? `${iso[3]}.${iso[2]}.${iso[1]}` : `${String(hoje.getDate()).padStart(2, "0")}.${String(hoje.getMonth() + 1).padStart(2, "0")}.${hoje.getFullYear()}`;
  const ext = String(x.ext || "pdf").toLowerCase();
  const base = [cc, unidade].filter(Boolean).join(" ");
  return anexosSafeFileName(`${base ? base + " - " : ""}${tag} ${data}.${ext}`);
};

window.anexosUploadUnitAttachment = async function(opts) {
  const o = opts || {};
  const file = o.file;
  if (!file) throw new Error("Arquivo não informado.");
  const context = o.context || "unidade";
  const tag = String(o.tagLabel || "DOC").replace(/[\\/]+/g, " ").trim();
  const dateIso = String(o.dateIso || "").trim();
  let cc = String(o.costCenterId || "").trim();
  let unitName = String(o.unitName || "").replace(/^Quadra-Lote:\s*/i, "").trim();
  const sale = o.sale || {};
  if ((!cc || !unitName) && window.ConstrucaoApp) {
    if (!cc && typeof ConstrucaoApp.extractCostCenterId === "function") cc = ConstrucaoApp.extractCostCenterId(sale) || cc;
    if (!unitName && typeof ConstrucaoApp.extractUnitName === "function") unitName = ConstrucaoApp.extractUnitName(sale) || unitName;
  }
  if (!cc) throw new Error("Centro de custo da unidade não identificado.");
  if (!unitName) throw new Error("Nome da unidade não identificado.");
  let documentDate = new Date();
  if (dateIso) {
    const dateMatch = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dateMatch) throw new Error("Data do documento inválida.");
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    documentDate = new Date(0);
    documentDate.setHours(12, 0, 0, 0);
    documentDate.setFullYear(year, month - 1, day);
    if (documentDate.getFullYear() !== year || documentDate.getMonth() !== month - 1 || documentDate.getDate() !== day) {
      throw new Error("Data do documento inválida.");
    }
  }
  const siengeUnitId = await anexosFindSiengeUnitId(sale, cc, unitName);
  const y = documentDate.getFullYear();
  const m = String(documentDate.getMonth() + 1).padStart(2, "0");
  const d = String(documentDate.getDate()).padStart(2, "0");
  const dataIsoDot = `${y}.${m}.${d}`;
  const dataSuffix = ` ${d}.${m}.${y}`;
  const extRaw = (file.name && file.name.includes(".")) ? file.name.split(".").pop() : (file.type === "application/pdf" ? "pdf" : "pdf");
  const extFinal = String(extRaw || "pdf").toLowerCase() === "jpeg" ? "jpg" : String(extRaw || "pdf").toLowerCase();
  // 21/12/2026: nome no padrão do Assistente de Anexos (sem o nome original/cliente). Vários arquivos da mesma tag no
  // mesmo envio ganham " (2)", " (3)" para não serem tomados como repetidos.
  const seq = Number(o.sequencia) || 0;
  const tagArquivo = seq >= 2 ? `${tag} (${seq})` : tag;
  const nomeFinalArquivo = window.anexosNomePadraoArquivo({ costCenterId: cc, unitName: unitName, tag: tagArquivo, dateIso: `${y}-${m}-${d}`, ext: extFinal });
  const descricaoSienge = `${dataIsoDot} - ${tag}`.replace(/\s+/g, " ").trim();
  const apiUrl = anexosApiUrl(`/sienge-proxy/units/${encodeURIComponent(siengeUnitId)}/attachments?description=${encodeURIComponent(descricaoSienge)}`);
  const reserva = await anexosReservarEnvioUnidade(siengeUnitId, nomeFinalArquivo, {
    costCenterId: cc,
    contractId: sale.id || sale.contractId || sale.receivableBillId,
    tag: tag
  });
  if (reserva !== "enviar") {
    return { ok: true, already: true, fileName: nomeFinalArquivo, description: descricaoSienge, unitId: siengeUnitId, tag: tag, dateIso: `${y}-${m}-${d}` };
  }
  const auth = (typeof getBasicAuthHeader === "function") ? getBasicAuthHeader() : "";
  let res;
  try {
    const multipart = await anexosMultipartBody(file, nomeFinalArquivo);
    res = multipart.body.length > ANEXOS_LIMITE_PROXY
      ? await anexosEnviarPeloStorage(apiUrl, file, multipart.fileName)
      : await anexosPostarDireto(apiUrl, file, multipart, auth);
  } catch (eRede) {
    anexosSoltarEnvioUnidade(siengeUnitId, nomeFinalArquivo);
    throw eRede;
  }
  if (!res.ok) {
    anexosSoltarEnvioUnidade(siengeUnitId, nomeFinalArquivo);
    const erroHttp = await anexosMensagemErroHttp(res);
    if (typeof window.logCrmAudit === "function") {
      window.logCrmAudit({
        action: "ANEXO_ERRO",
        module: "GED / Anexos",
        status: "erro",
        customerId: sale.customerId || "",
        enterpriseId: cc,
        unitId: siengeUnitId,
        unitName: unitName,
        summary: "Falha no anexo da unidade · " + erroHttp,
        details: { tag: tag, fileName: nomeFinalArquivo, destino: "Unidade", context: context, httpStatus: res.status, apiMessage: erroHttp }
      });
    }
    throw new Error(erroHttp);
  }
  if (typeof window.logCrmAudit === "function") {
    const rotuloCliente = (window.AuditService && typeof AuditService.customerLabel === "function" && sale.customerId)
      ? AuditService.customerLabel(sale.customerId) : "";
    window.logCrmAudit({
      action: "ANEXO_ENVIADO",
      module: "GED / Anexos",
      status: "ok",
      customerId: sale.customerId || "",
      customerLabel: [rotuloCliente, unitName].filter(Boolean).join(" · "),
      enterpriseId: cc,
      unitId: siengeUnitId,
      unitName: unitName,
      summary: tag + " · " + nomeFinalArquivo + " → Unidade",
      details: { tag: tag, fileName: nomeFinalArquivo, description: descricaoSienge, destino: "Unidade", context: context, unitId: siengeUnitId }
    });
  }
  if (sale && (sale.id || sale.contractId || sale.receivableBillId) && typeof anexosSaveMapaEnvio === "function") {
    await anexosSaveMapaEnvio({
      enterpriseId: cc,
      unitId: siengeUnitId,
      unitName: unitName,
      contractId: sale.id || sale.contractId || sale.receivableBillId,
      contractNumber: sale.contractNumber,
      tag: String(tag).toUpperCase().split("-")[0].trim() || tag,
      destination: "Unidade",
      description: descricaoSienge,
      fileName: nomeFinalArquivo,
      sentAt: new Date().toISOString(),
      sentBy: (window.AppState && AppState.user && (AppState.user.email || AppState.user.name)) || "",
      _file: file
    });
  }
  return { ok: true, fileName: nomeFinalArquivo, description: descricaoSienge, unitId: siengeUnitId, tag: tag, dateIso: `${y}-${m}-${d}` };
};

// Travar saida da página se tiver uploads pendentes
document.addEventListener("tabChanged", function (e) {
  if (e.detail === "anexos" && window.AnexosApp && typeof AnexosApp.loadTagsAtivas === "function") {
    AnexosApp.loadTagsAtivas(true);
  }
});

window.addEventListener('beforeunload', (e) => {
  if (AnexosState.files.length > 0) {
    e.preventDefault();
    e.returnValue = 'Você tem anexos não enviados. Se sair, eles serão perdidos. Deseja continuar?';
  }
});

// 29/12/2026: nome do documento no resumo do envio (texto seguro em HTML).
function anexosEscDoc(t) {
  return String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
