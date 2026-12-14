// Lógica para a aba de Construção e Histórico de Vistorias

window.ConstrucaoApp = {
    stages: ['Sem construção', 'Terraplanagem', 'Alicerce', 'Apenas muro', 'Altura de laje', 'Telhado', 'Casa pronta sem acabamento', 'Casa pronta'],
    currentChecks: [],
    
    init() {
        this.loadStages();
    },

    // Estágios no Supabase: configuracoes, chave "config_stages/construction" (doc inteiro).
    async loadStages() {
        if (!window.DadosNucleo) return;
        try {
            const snapshot = await window.DadosNucleo.lerConfig("construction", "config_stages");
            if (snapshot.exists()) {
                const data = snapshot.data();
                if (data.stages && data.stages.length > 0) {
                    this.stages = data.stages;
                }
            }
        } catch (e) {
            console.error("[Construção] Erro ao carregar estágios:", e);
        }
    },

    async saveStages(newStages) {
        if (!window.DadosNucleo) return;
        try {
            await window.DadosNucleo.gravarConfig("construction", { stages: newStages }, {}, "config_stages");
            this.stages = newStages;
            alert("Estágios atualizados com sucesso!");
        } catch (e) {
            console.error("[Construção] Erro ao salvar estágios:", e);
            alert("Erro ao salvar estágios.");
        }
    },

    proxyUrl(path) {
        if (typeof anexosApiUrl === "function") return anexosApiUrl(path);
        const host = window.location.hostname;
        const isLocal = !host || host === "localhost" || host === "127.0.0.1";
        const port = (window.location.port === "5500" || !window.location.port) ? "3000" : window.location.port;
        const origin = isLocal ? `http://localhost:${port}` : "";
        let p = String(path || "");
        if (!p.startsWith("/")) p = "/" + p;
        if (p.startsWith("/sienge-proxy")) p = "/api" + p;
        return origin + p;
    },

    normUnitKey(s) {
        return String(s || "")
            .replace(/^Quadra-Lote:\s*/i, "")
            .replace(/[\s-]+/g, "")
            .toUpperCase();
    },

    isBlankUnit(n) {
        const s = String(n || "").replace(/^Quadra-Lote:\s*/i, "").trim();
        return !s || /^n\/d$/i.test(s) || /^unidade\s*n\/d$/i.test(s) || s === "-" || s === "—";
    },

    parseUnitFromId(unitId) {
        const raw = String(unitId || "").trim();
        if (!raw) return { cc: "", unit: "" };
        const parts = raw.split("-").filter(Boolean);
        if (parts[0] === "U" && parts.length >= 3) {
            return { cc: parts[1] || "", unit: parts.slice(2).join("-") };
        }
        if (parts.length >= 2 && /^\d{4,5}$/.test(parts[0])) {
            return { cc: parts[0], unit: parts.slice(1).join("-") };
        }
        return { cc: "", unit: "" };
    },

    readFichaUnitFallback() {
        const el = document.getElementById("det-block-lot-span") || document.getElementById("det-block-lot");
        const raw = el ? String(el.textContent || "").replace(/\s+/g, " ").trim() : "";
        if (!raw || /^n\/d$/i.test(raw) || raw === "—") return { cc: "", unit: "" };
        const m = raw.match(/^(\d{4,5})\s*[-–]\s*(.+)$/);
        if (m) return { cc: m[1], unit: m[2].trim() };
        return { cc: "", unit: raw };
    },

    extractUnitName(c) {
        if (!c) c = {};
        let n = c.unitName || c.unityName || c.units || c.unit || c.unitIdentifier || c.unidade || "";
        if (this.isBlankUnit(n) && c.property && c.property.unitName) n = c.property.unitName;
        if (this.isBlankUnit(n) && c.block && c.lot) n = String(c.block) + "-" + String(c.lot);
        if (this.isBlankUnit(n) && c.unitId) {
            const parsed = this.parseUnitFromId(c.unitId);
            if (parsed.unit) n = parsed.unit;
        }
        if (typeof AppState !== "undefined" && AppState.units && c.unitId && AppState.units[c.unitId]) {
            const u = AppState.units[c.unitId];
            if (this.isBlankUnit(n) && u.name && !this.isBlankUnit(u.name)) n = u.name;
            if (this.isBlankUnit(n) && u.block && u.lot && u.block !== "N/D") n = u.block + "-" + u.lot;
        }
        if (this.isBlankUnit(n)) {
            const fb = this.readFichaUnitFallback();
            if (fb.unit) n = fb.unit;
        }
        n = String(n).replace(/^Quadra-Lote:\s*/i, "").replace(/^unidade\s+/i, "").trim();
        return this.isBlankUnit(n) ? "" : n;
    },

    extractCostCenterId(c) {
        if (!c) c = {};
        let cc = c.enterpriseId || c.costCenterId || (c.property && c.property.costCenterId) || "";
        if (!cc && c.unitId) {
            const parsed = this.parseUnitFromId(c.unitId);
            if (parsed.cc) cc = parsed.cc;
        }
        if (!cc && typeof AppState !== "undefined") cc = AppState.currentCostCenterId || "";
        if (!cc) {
            const fb = this.readFichaUnitFallback();
            if (fb.cc) cc = fb.cc;
        }
        return String(cc || "").trim();
    },

    formatLotLabel(unitName, costCenterId) {
        const unit = this.isBlankUnit(unitName) ? "" : String(unitName).trim();
        const cc = String(costCenterId || "").trim();
        if (cc && unit) return cc + " · " + unit;
        return unit || cc || "";
    },

    // 11/12/2026: só junta a venda com o contrato aberto nos Anexos quando são o mesmo contrato
    // (cliente com 2 contratos: AppState.sales[0] é de outra unidade e misturava id de uma com nome da outra).
    juntarContrato(saleObj) {
        const ac = window.AnexosState && window.AnexosState.activeContract;
        if (!ac) return { ...(saleObj || {}) };
        if (!saleObj) return { ...ac };
        const ids = (o) => [o.id, o.saleId, o.contractId, o.receivableBillId].filter((x) => x != null && x !== "").map(String);
        const iA = ids(ac), iS = ids(saleObj);
        const mesmo = !iA.length || !iS.length || iA.some((x) => iS.includes(x));
        return mesmo ? { ...saleObj, ...ac } : { ...ac };
    },

    getActiveContractContext() {
        let customerId = typeof AppState !== "undefined" ? AppState.selectedCustomerId : null;
        let saleId = typeof AppState !== "undefined" ? AppState.selectedSaleId : null;
        if (!customerId && window.activeCustomerId) customerId = window.activeCustomerId;
        if (!customerId && window.AnexosState) customerId = window.AnexosState.idCliente;
        if (!saleId && window.AnexosState && window.AnexosState.activeContract) {
            saleId = window.AnexosState.activeContract.id;
        }
        let saleObj = null;
        if (typeof AppState !== "undefined" && AppState.sales) {
            saleObj = AppState.sales.find(s => String(s.id) === String(saleId) || String(s.receivableBillId) === String(saleId));
            if (!saleObj && window.AnexosState && window.AnexosState.activeContract) {
                saleObj = AppState.sales.find(s => String(s.saleId || s.contractId || s.id) === String(window.AnexosState.activeContract.id));
            }
            if (!saleObj && AppState.sales.length > 0) saleObj = AppState.sales[0];
        }
        let contractObj = window.ConstrucaoApp.juntarContrato(saleObj);
        const unitName = this.extractUnitName(contractObj);
        const costCenterId = this.extractCostCenterId(contractObj);
        const titulo = String(
            contractObj.receivableBillId
            || (typeof AppState !== "undefined" && AppState.currentReceivableBillId)
            || saleId
            || ""
        ).trim();
        return { customerId, saleId, saleObj, contractObj, unitName, costCenterId, titulo };
    },

    unitMatches(siengeName, wantName) {
        const a = this.normUnitKey(siengeName);
        const b = this.normUnitKey(wantName);
        return a && b && (a === b || a.includes(b) || b.includes(a));
    },

    // 11/12/2026: cliente com dois contratos teve fotos da 14305 B-5-10 gravadas na 13100 C-13 (id numérico de um
    // contrato + nome de outro). Agora o id só vale se a unidade no Sienge for a mesma do empreendimento + unidade
    // usados no nome do arquivo; se não conferir, busca pelo nome no empreendimento (só nome exato).
    async siengeUnitRaw(id) {
        const authHeader = typeof getBasicAuthHeader === "function" ? getBasicAuthHeader() : "";
        const r = await fetch(this.proxyUrl(`/sienge-proxy/units/${encodeURIComponent(id)}`), { headers: { Authorization: authHeader } });
        if (!r.ok) throw new Error("Sienge HTTP " + r.status);
        return r.json();
    },

    async findSiengeUnitId(contractObj) {
        const cc = this.extractCostCenterId(contractObj);
        const unitName = this.extractUnitName(contractObj);
        const quer = this.normUnitKey(unitName);
        const confere = (u) => !!u && this.normUnitKey(u.name) === quer && (!cc || u.enterpriseId == null || String(u.enterpriseId) === String(cc));
        const candidatos = [];
        const rawId = contractObj.siengeUnitId || contractObj.unitNumericId || (contractObj.property && contractObj.property.id);
        if (rawId != null && /^\d+$/.test(String(rawId))) candidatos.push(String(rawId));
        if (contractObj.unitId && /^\d+$/.test(String(contractObj.unitId))) candidatos.push(String(contractObj.unitId));
        if (!cc || !unitName) {
            if (candidatos.length) return candidatos[0];
            if (window.SiengeApiService && typeof SiengeApiService.getUnit === "function" && contractObj.unitId) {
                try {
                    const u = await SiengeApiService.getUnit(contractObj.unitId);
                    if (u && u.id && /^\d+$/.test(String(u.id))) return String(u.id);
                } catch (e) {}
            }
            throw new Error("Não foi possível identificar o centro de custo ou a unidade do contrato para anexar no Sienge.");
        }
        for (const id of [...new Set(candidatos)]) {
            try { if (confere(await this.siengeUnitRaw(id))) return id; } catch (e) {}
        }
        if (window.SiengeApiService && typeof SiengeApiService.getUnitDetails === "function") {
            try {
                const det = await SiengeApiService.getUnitDetails(cc, unitName);
                const hit = (det && det.results || []).find(u => confere(u));
                if (hit && hit.id && /^\d+$/.test(String(hit.id))) return String(hit.id);
            } catch (e) {}
        }
        const authHeader = typeof getBasicAuthHeader === "function" ? getBasicAuthHeader() : "";
        let offset = 0;
        while (offset < 2000) {
            const uRes = await fetch(this.proxyUrl(`/sienge-proxy/units?limit=200&offset=${offset}&enterpriseId=${encodeURIComponent(cc)}&additionalData=NONE`), {
                headers: { Authorization: authHeader }
            });
            if (!uRes.ok) throw new Error("Falha ao buscar unidades no Sienge (HTTP " + uRes.status + ").");
            const uData = await uRes.json();
            const uResults = uData.results || [];
            const match = uResults.find(u => confere(u));
            if (match && match.id) return String(match.id);
            if (uResults.length < 200) break;
            offset += 200;
        }
        throw new Error('Unidade "' + unitName + '" não encontrada no empreendimento ' + cc + " no Sienge.");
    },

    async postUnitAttachment(siengeUnitId, fileBlob, fileName, descricao) {
        const apiUrl = this.proxyUrl(`/sienge-proxy/units/${siengeUnitId}/attachments?description=${encodeURIComponent(descricao)}`);
        const authHeader = typeof getBasicAuthHeader === "function" ? getBasicAuthHeader() : "";
        if (typeof anexosMultipartBody === "function") {
            const multipart = await anexosMultipartBody(fileBlob, fileName);
            return new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open("POST", apiUrl);
                if (authHeader) xhr.setRequestHeader("Authorization", authHeader);
                xhr.setRequestHeader("Accept", "application/json");
                xhr.setRequestHeader("Content-Type", multipart.contentType);
                xhr.onload = () => {
                    if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
                    else reject(new Error("Sienge HTTP " + xhr.status + ": " + (xhr.responseText || "").slice(0, 240)));
                };
                xhr.onerror = () => reject(new Error("Erro de rede ao enviar a foto ao Sienge."));
                xhr.send(multipart.body);
            });
        }
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", apiUrl);
            if (authHeader) xhr.setRequestHeader("Authorization", authHeader);
            xhr.setRequestHeader("Accept", "application/json");
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
                else reject(new Error("Sienge HTTP " + xhr.status + ": " + (xhr.responseText || "").slice(0, 240)));
            };
            xhr.onerror = () => reject(new Error("Erro de rede ao enviar a foto ao Sienge."));
            const formData = new FormData();
            formData.append("file", fileBlob, fileName);
            xhr.send(formData);
        });
    },

    getResponsibleOperator(contract) {
        if (!contract) return "Não atribuído";
        
        let city = "";
        const ccId = String(contract.costCenterId || "");
        if (ccId === "14201" || (contract.costCenterName && contract.costCenterName.toUpperCase().includes("ARAÇARI"))) {
            city = "ARAÇARIGUAMA";
        } else if (contract.costCenterName && contract.costCenterName.includes('-')) {
            city = contract.costCenterName.split('-')[0].trim().toUpperCase();
        }

        const usersStr = localStorage.getItem('crm_users');
        if (!usersStr) return "Não atribuído";
        try {
            const users = JSON.parse(usersStr);
            for (const user of users) {
                if (user.check_construction) {
                    const hasCompany = user.const_companies && user.const_companies.includes(String(contract.companyId));
                    const hasCity = city && user.const_cities && user.const_cities.includes(city);
                    if (hasCompany || hasCity) {
                        return user.name;
                    }
                }
            }
        } catch(e) {}
        
        return "Não atribuído";
    },

    digitsPhone(value) {
        return String(value || '').replace(/\D/g, '');
    },

    isLinkVistoria(check) {
        if (!check) return false;
        const resp = String(check.responsible || '');
        const digits = this.digitsPhone(resp);
        if (resp === 'Vistoriador App' || digits === '15998118246' || digits.endsWith('998118246')) return true;
        if (check.detailsText && String(check.detailsText).includes('Respostas do Cliente:')) return true;
        if (check.observations && String(check.observations).includes('Respostas do Cliente:')) return true;
        if (check.respostasFormulario) return true;
        if (check.vistoriaId) return true;
        if (check.fotoFrente || check.fotoMeioFundo || check.fotoFundoFrente) return true;
        return false;
    },

    formatCheckDate(check) {
        const raw = check && (check.date || check.createdAt || check.enviadoEm || check.updatedAt);
        if (!raw) return '-';
        let d;
        if (raw && typeof raw.toDate === 'function') d = raw.toDate();
        else if (raw && typeof raw === 'object' && raw.seconds) d = new Date(raw.seconds * 1000);
        else if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) d = new Date(raw + 'T00:00:00');
        else d = new Date(raw);
        if (!d || Number.isNaN(d.getTime())) return '-';
        return d.toLocaleDateString('pt-BR');
    },

    resolveResponsibleName(check) {
        const raw = String((check && check.responsible) || '').trim();
        let users = [];
        try { users = JSON.parse(localStorage.getItem('crm_users') || '[]'); } catch (e) { users = []; }
        const digits = this.digitsPhone(raw);
        if (digits.length >= 10) {
            const byPhone = users.find(u => {
                const ud = this.digitsPhone(u.phone);
                return ud && (ud.endsWith(digits.slice(-8)) || digits.endsWith(ud.slice(-8)));
            });
            if (byPhone && byPhone.name && digits !== '15998118246' && !digits.endsWith('998118246')) {
                return byPhone.name;
            }
        }
        const looksLikePhoneOrApp = !raw || raw === 'Vistoriador App' || raw === '-' || digits.length >= 10;
        if (looksLikePhoneOrApp) {
            const city = String(check.cidade || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
            const cityUsers = users.filter(u => u.check_construction && Array.isArray(u.const_cities) &&
                u.const_cities.some(c => String(c).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() === city));
            const preferred = cityUsers.find(u => !this.digitsPhone(u.phone).endsWith('998118246')) || cityUsers[0];
            if (preferred && preferred.name) return preferred.name;
            const op = this.getResponsibleOperator({
                costCenterId: check.costCenterId,
                costCenterName: check.empreendimento || check.costCenterName,
                companyId: check.companyId
            });
            if (op && op !== 'Não atribuído') return op;
        }
        return raw || '-';
    },

    collectPhotoUrls(check, allDocs) {
        const urls = [];
        const add = (u) => { if (u && typeof u === 'string' && !urls.includes(u)) urls.push(u); };
        (check.fileUrls || []).forEach(add);
        add(check.fotoFrente);
        add(check.fotoMeioFundo);
        add(check.fotoFundoFrente);
        add(check.fileUrl);
        const keys = new Set([String(check.contractId || ''), ...((check.contractKeys || []).map(String))].filter(Boolean));
        (allDocs || []).forEach(other => {
            if (!other || other.id === check.id) return;
            const otherKeys = [String(other.contractId || ''), ...((other.contractKeys || []).map(String))];
            if (!otherKeys.some(k => k && keys.has(k))) return;
            add(other.fotoFrente);
            add(other.fotoMeioFundo);
            add(other.fotoFundoFrente);
            (other.fileUrls || []).forEach(add);
            add(other.fileUrl);
        });
        return urls;
    },

    findLinkedVistoriaId(check, allDocs) {
        if (check.vistoriaId) return check.vistoriaId;
        if (check._collection === 'vistorias') return check.id;
        const keys = new Set([String(check.contractId || ''), ...((check.contractKeys || []).map(String))].filter(Boolean));
        const candidates = (allDocs || []).filter(o => {
            if (!o || o._collection !== 'vistorias') return false;
            const otherKeys = [String(o.contractId || ''), ...((o.contractKeys || []).map(String))];
            return otherKeys.some(k => k && keys.has(k));
        });
        const withPhotos = candidates.find(o => o.fotoFrente || o.status === 'concluida' || o.status === 'aguardando_validacao');
        return (withPhotos || candidates[0] || {}).id || null;
    },

    resolveVistoriaObservation(check) {
        const clean = (v) => {
            const s = String(v == null ? '' : v).trim();
            if (!s || s === '-' || /^nenhuma informa/i.test(s)) return '';
            if (/respostas do cliente/i.test(s)) return '';
            return s;
        };
        const fromForm = (doc) => {
            if (!doc) return '';
            const rf = doc.respostasFormulario || {};
            return clean(rf.observacoes || rf.observacao || rf.obs);
        };
        const fromDetails = (text) => {
            if (!text) return '';
            const m = String(text).match(/-\s*Observa[cç][oõ]es(?:\s+Adicionais)?:\s*([\s\S]*?)(?=\n-\s|\n*$)/i);
            return m ? clean(m[1]) : '';
        };
        const allDocs = this.allMatchedDocs || [];
        const linkedId = this.findLinkedVistoriaId(check, allDocs);
        const linked = linkedId ? allDocs.find(d => d.id === linkedId) : null;
        return fromForm(check)
            || fromForm(linked)
            || clean(check.observations)
            || clean(check.observacoes)
            || fromDetails(check.detailsText)
            || fromDetails(linked && linked.detailsText)
            || '';
    },

    async fetchStoragePhotos(check, allDocs) {
        const vId = this.findLinkedVistoriaId(check, allDocs);
        if (!vId || !window.firebaseStorage || !window.firebaseCollections) return [];
        try {
            let listAllFn = window.firebaseCollections.listAll;
            let getUrlFn = window.firebaseCollections.getDownloadURL;
            let refFn = window.firebaseCollections.ref;
            if (!listAllFn || !getUrlFn || !refFn) {
                const storageMod = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js");
                listAllFn = storageMod.listAll;
                getUrlFn = storageMod.getDownloadURL;
                refFn = storageMod.ref;
            }
            const folder = refFn(window.firebaseStorage, `vistorias/${vId}`);
            const listed = await listAllFn(folder);
            const urls = await Promise.all((listed.items || []).map(item => getUrlFn(item)));
            return urls.filter(Boolean);
        } catch (e) {
            console.warn('[Construção] Não foi possível listar fotos no Storage:', e);
            return [];
        }
    },

    async uploadFile(file, customerId) {
        if (!window.firebaseStorage || !window.firebaseCollections) throw new Error("Armazenamento de arquivos não inicializado");
        
        // As functions do storage não foram expostas em firebaseCollections, vamos checar firebase-config.js
        // No firebase-config.js temos storageBucket importado, mas `uploadBytes` e `getDownloadURL` estão sendo exportados?
        // Vou carregar os imports dinamicamente caso as functions nao existam no window global
        let uploadBytesFunc = window.firebaseCollections.uploadBytes;
        let getDownloadURLFunc = window.firebaseCollections.getDownloadURL;
        let refFunc = window.firebaseCollections.ref;
        
        if (!uploadBytesFunc) {
            const storageMod = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js");
            uploadBytesFunc = storageMod.uploadBytes;
            getDownloadURLFunc = storageMod.getDownloadURL;
            refFunc = storageMod.ref;
        }

        const fileName = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}`;
        const storageRef = refFunc(window.firebaseStorage, `construcoes/${customerId}/${fileName}`);
        
        await uploadBytesFunc(storageRef, file);
        const url = await getDownloadURLFunc(storageRef);
        return { url, name: file.name };
    },

    vistoriaArquivos: [],

    escHtml(value) {
        return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        }[ch]));
    },

    arquivoVistoriaAceito(file) {
        if (!file) return false;
        const tipo = String(file.type || "");
        const nome = String(file.name || "");
        return /^image\//.test(tipo) || tipo === "application/pdf" || /\.pdf$/i.test(nome);
    },

    nomeArquivoVistoria(file) {
        const bruto = String((file && file.name) || "").trim();
        const generico = !bruto || /^(image|blob|arquivo)(\.\w+)?$/i.test(bruto);
        const tipo = String((file && file.type) || "");
        let ext = "jpg";
        if (tipo === "application/pdf" || /\.pdf$/i.test(bruto)) ext = "pdf";
        else if (/^image\//.test(tipo)) ext = tipo.split("/")[1].replace("jpeg", "jpg").split("+")[0] || "jpg";
        else {
            const m = bruto.match(/\.([a-z0-9]{1,5})$/i);
            if (m) ext = m[1].toLowerCase();
        }
        if (!generico) return bruto;
        const seq = this.vistoriaArquivos.filter(item => /^Foto colada /i.test(item.name || "")).length + 1;
        return "Foto colada " + seq + "." + ext;
    },

    limparPreviewsVistoria() {
        (this.vistoriaArquivos || []).forEach((item) => {
            if (item.preview) URL.revokeObjectURL(item.preview);
        });
        this.vistoriaArquivos = [];
    },

    addVistoriaArquivos(lista) {
        const arquivos = Array.from(lista || []).filter(file => this.arquivoVistoriaAceito(file));
        arquivos.forEach((file) => {
            const repetido = this.vistoriaArquivos.some(item =>
                item.file && item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified
            );
            if (repetido) return;
            const imagem = /^image\//.test(file.type || "") || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name || "");
            this.vistoriaArquivos.push({
                id: "novo-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
                file: file,
                url: "",
                name: this.nomeArquivoVistoria(file),
                preview: imagem ? URL.createObjectURL(file) : ""
            });
        });
        this.renderVistoriaArquivos();
    },

    renderVistoriaArquivos() {
        const lista = document.getElementById("vistoria-arquivos-lista");
        const vazio = document.getElementById("vistoria-arquivos-vazio");
        if (!lista) return;
        const itens = this.vistoriaArquivos || [];
        if (vazio) vazio.style.display = "block";
        lista.innerHTML = itens.map((item) => {
            const nome = this.escHtml(item.name || "Arquivo");
            const src = item.preview || item.url || "";
            const ehPdf = /\.pdf$/i.test(item.name || "") || (item.file && item.file.type === "application/pdf");
            const corpo = (!ehPdf && src)
                ? `<img src="${this.escHtml(src)}" alt="" style="width:100%; height:72px; object-fit:cover; display:block; background:#e2e8f0;">`
                : `<div style="height:72px; display:flex; align-items:center; justify-content:center; background:#f1f5f9; color:#475569;"><i data-lucide="file-text" style="width:22px; height:22px;"></i></div>`;
            return `<div style="width:108px; border:1px solid #e2e8f0; border-radius:8px; overflow:hidden; background:#fff;">
                ${corpo}
                <div style="display:flex; align-items:center; gap:2px; padding:2px 2px 2px 6px;">
                    <span title="${nome}" style="flex:1; min-width:0; font-size:0.68rem; color:#334155; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${nome}</span>
                    <button type="button" class="tvig-ico is-danger" title="Excluir" onclick="window.ConstrucaoApp.removerVistoriaArquivo('${item.id}')">
                        <i data-lucide="trash-2" style="width:15px; height:15px;"></i>
                    </button>
                </div>
            </div>`;
        }).join("");
        if (window.lucide) window.lucide.createIcons();
    },

    removerVistoriaArquivo(id) {
        const item = (this.vistoriaArquivos || []).find(entry => entry.id === id);
        if (item && item.preview) URL.revokeObjectURL(item.preview);
        this.vistoriaArquivos = (this.vistoriaArquivos || []).filter(entry => entry.id !== id);
        this.renderVistoriaArquivos();
    },

    arquivosDoClipboard(evento) {
        const dt = evento && evento.clipboardData;
        if (!dt) return [];
        const saida = [];
        if (dt.files && dt.files.length) {
            for (let i = 0; i < dt.files.length; i++) saida.push(dt.files[i]);
        }
        if (!saida.length && dt.items) {
            for (let i = 0; i < dt.items.length; i++) {
                if (dt.items[i].kind === "file") {
                    const file = dt.items[i].getAsFile();
                    if (file) saida.push(file);
                }
            }
        }
        return saida.filter(file => this.arquivoVistoriaAceito(file));
    }
};

window.loadConstrucoes = async function() {
    const container = document.getElementById('construcao-results');
    const loading = document.getElementById('construcao-loading');
    
    if (!container || !loading) return;
    
    container.style.display = 'none';
    loading.style.display = 'block';

    let customerId = typeof AppState !== 'undefined' ? AppState.selectedCustomerId : null;
    let saleId = typeof AppState !== 'undefined' ? AppState.selectedSaleId : null;

    if (!customerId && window.activeCustomerId) customerId = window.activeCustomerId;
    if (!customerId && window.AnexosState) customerId = window.AnexosState.idCliente;

    if (!saleId && window.AnexosState && window.AnexosState.activeContract) {
        saleId = window.AnexosState.activeContract.id;
    }
    if (!saleId && typeof AppState !== 'undefined' && AppState.sales && AppState.sales.length > 0) {
        saleId = AppState.sales[0].id;
    }
    
    if (!customerId || !saleId) {
        loading.innerHTML = 'Selecione um cliente e contrato primeiro.';
        return;
    }
    
    let contractNumber = saleId;
    let enterpriseId = "N/D";
    let unitId = "N/D";
    
    if (window.AnexosState && window.AnexosState.activeContract && (String(window.AnexosState.activeContract.id) === String(saleId) || String(window.AnexosState.activeContract.receivableBillId) === String(saleId))) {
        contractNumber = window.AnexosState.activeContract.contractNumber || window.AnexosState.activeContract.id || saleId;
        enterpriseId = window.AnexosState.activeContract.enterpriseId || window.AnexosState.activeContract.costCenterId || enterpriseId;
        unitId = window.AnexosState.activeContract.unitId || unitId;
    } else if (typeof AppState !== 'undefined' && AppState.sales) {
        const saleObj = AppState.sales.find(s => String(s.id) === String(saleId) || String(s.receivableBillId) === String(saleId));
        if (saleObj) {
            contractNumber = saleObj.contractNumber || saleObj.id || saleId;
            enterpriseId = saleObj.enterpriseId || saleObj.costCenterId || enterpriseId;
            unitId = saleObj.unitId || unitId;
        }
    }
        
    console.log('[Construção] Iniciando loadConstrucoes para cliente:', customerId, 'venda:', saleId);
    try {
        // Supabase: customer_id/titulo são texto, então a consulta numérica de antes não é mais necessária.
        const DE = window.DadosEngenharia;
        const querySpecs = [
            { coll: "construction_checks", col: "customer_id", id: String(customerId) },
            { coll: "vistorias", col: "customer_id", id: String(customerId) }
        ];
        const billId = (typeof AppState !== "undefined" && AppState.currentReceivableBillId) || saleId;
        window._construcaoBillId = String(billId || "");
        if (billId) {
            querySpecs.push({ coll: "vistorias", col: "titulo_key", id: String(billId) });
            querySpecs.push({ coll: "vistorias", col: "titulo", id: String(billId) });
        }

        loading.innerHTML = 'Carregando dados do servidor (pode demorar alguns segundos)...';
        const snaps = await Promise.all(querySpecs.map(q =>
            DE.tabela(q.coll).listar({ filtros: [[q.col, "eq", q.id]] })
                .then(lista => ({ lista, coll: q.coll }))
                .catch(err => {
                    console.warn("[Construção] consulta ignorada:", q.coll, q.col, err);
                    return { lista: [], coll: q.coll };
                })
        ));

        const snapshot = [];
        const seenIds = new Set();
        snaps.forEach(({ lista, coll }) => {
            lista.forEach(item => {
                const id = String(item.id);
                if (seenIds.has(id)) return;
                seenIds.add(id);
                const dados = Object.assign({}, item);
                delete dados.id; // como o d.data() do Firestore (o id vem à parte)
                snapshot.push({ id, _collection: coll, data: () => dados });
            });
        });
        
        const results = [];
        
        const validIds = new Set([String(contractNumber), String(saleId)]);
        if (window.AnexosState && window.AnexosState.activeContract) {
            if (window.AnexosState.activeContract.receivableBillId) validIds.add(String(window.AnexosState.activeContract.receivableBillId));
            if (window.AnexosState.activeContract.id) validIds.add(String(window.AnexosState.activeContract.id));
            if (window.AnexosState.activeContract.contractNumber) validIds.add(String(window.AnexosState.activeContract.contractNumber));
            if (window.AnexosState.activeContract.saleCode) validIds.add(String(window.AnexosState.activeContract.saleCode));
        }
        if (typeof AppState !== 'undefined' && AppState.sales) {
            const saleObj = AppState.sales.find(s => String(s.id) === String(saleId) || String(s.receivableBillId) === String(saleId));
            if (saleObj) {
                if (saleObj.receivableBillId) validIds.add(String(saleObj.receivableBillId));
                if (saleObj.contractNumber) validIds.add(String(saleObj.contractNumber));
                if (saleObj.saleCode) validIds.add(String(saleObj.saleCode));
            }
        }
        if (typeof AppState !== 'undefined' && AppState.currentReceivableBillId) {
            validIds.add(String(AppState.currentReceivableBillId));
        }
        
        console.log('[Construção] IDs válidos para matching:', Array.from(validIds));
        console.log('[Construção] Documentos retornados pelo Firebase (sem filtro):', snapshot.length);

        snapshot.forEach(doc => {
            const data = doc.data();
            let matches = false;
            
            if (validIds.has(String(data.contractId))) matches = true;
            if (!matches && (validIds.has(String(data.tituloKey || "")) || validIds.has(String(data.titulo || "")))) {
                matches = true;
            }
            
            if (!matches && data.contractKeys && Array.isArray(data.contractKeys)) {
                for (let k of data.contractKeys) {
                    if (validIds.has(String(k))) {
                        matches = true;
                        break;
                    }
                }
            }
            
            if (matches) {
                results.push({
                    id: doc.id,
                    _collection: doc._collection,
                    _source: doc._collection === 'vistorias' ? 'vistoria' : 'check',
                    ...data
                });
            }
        });

        try {
            if (typeof window.ensureFilaSignalsIndex === "function") await window.ensureFilaSignalsIndex();
            if (typeof window.relCollectAlbum === "function") {
                const ctxAlbum = window.ConstrucaoApp.getActiveContractContext();
                const daFila = (window.clientList || []).find(function(c) {
                    return c && String(c.customerId) === String(ctxAlbum.customerId)
                        && (String(c.saleId) === String(ctxAlbum.titulo) || String(c.saleId) === String(ctxAlbum.saleId));
                });
                const clienteAlbum = daFila || {
                    customerId: ctxAlbum.customerId,
                    saleId: ctxAlbum.titulo || ctxAlbum.saleId,
                    costCenterId: ctxAlbum.costCenterId,
                    unitName: ctxAlbum.unitName,
                    billIds: [ctxAlbum.titulo, ctxAlbum.saleId].filter(Boolean)
                };
                const album = window.relCollectAlbum(clienteAlbum);
                const ja = new Set(results.map(function(r) { return r.id; }));
                (album.vistorias || []).concat(album.checks || []).forEach(function(docAlbum) {
                    if (!docAlbum || ja.has(docAlbum.id)) return;
                    ja.add(docAlbum.id);
                    results.push(Object.assign({
                        _source: docAlbum._collection === "vistorias" ? "vistoria" : "check"
                    }, docAlbum));
                });
            }
        } catch (albumErr) {
            console.warn("[Construção] Não foi possível completar com a foto da fila:", albumErr);
        }

        const sameContract = (a, b) => {
            const keysA = new Set([String(a.contractId || ''), ...((a.contractKeys || []).map(String))].filter(k => k && k !== 'undefined' && k !== 'null'));
            const keysB = new Set([String(b.contractId || ''), ...((b.contractKeys || []).map(String))].filter(k => k && k !== 'undefined' && k !== 'null'));
            for (const k of keysA) { if (keysB.has(k)) return true; }
            return false;
        };
        const hasInspectionContent = (data) => !!(
            data.date || data.stage || data.fileUrl || data.fotoFrente ||
            (data.fileUrls && data.fileUrls.length) || data.respostasFormulario ||
            (data.detailsText && String(data.detailsText).includes('Respostas')) ||
            (data.observations && data.observations !== '-' && String(data.observations).trim())
        );
        const pendingStatus = new Set(['aguardando_fotos', 'aguardando_validacao']);
        window.ConstrucaoApp.allMatchedDocs = results.slice();
        const display = results.filter(data => {
            if (pendingStatus.has(data.status)) return false;
            if (!hasInspectionContent(data)) return false;
            if (data._collection === 'vistorias' && data.status === 'concluida') {
                const hasShownCheck = results.some(o => o._collection === 'construction_checks' && sameContract(o, data) && hasInspectionContent(o) && !pendingStatus.has(o.status));
                if (hasShownCheck) return false;
            }
            return true;
        });

        try {
            const ctxFix = window.ConstrucaoApp.getActiveContractContext();
            const unitFix = ctxFix.unitName;
            const ccFix = ctxFix.costCenterId;
            if (unitFix && window.DadosEngenharia) {
                const pendingBroken = results.filter(d =>
                    d._collection === 'vistorias'
                    && pendingStatus.has(d.status)
                    && window.ConstrucaoApp.isBlankUnit(d.unidade)
                );
                await Promise.all(pendingBroken.map(async d => {
                    const patch = { unidade: unitFix, updatedAt: new Date().toISOString() };
                    if (ccFix) patch.costCenterId = ccFix;
                    if (ctxFix.titulo) {
                        patch.titulo = ctxFix.titulo;
                        patch.tituloKey = ctxFix.titulo;
                    }
                    await window.DadosEngenharia.tabela('vistorias').gravar(d.id, patch, { merge: true });
                    d.unidade = unitFix;
                    if (ccFix) d.costCenterId = ccFix;
                }));
            }
        } catch (repairErr) {
            console.warn("[Construção] Não foi possível completar a unidade do link pendente:", repairErr);
        }

        for (const check of display) {
            const ownUrls = [];
            const pushOwn = (u) => { if (u && ownUrls.indexOf(u) < 0) ownUrls.push(u); };
            if (Array.isArray(check.fileUrls)) check.fileUrls.forEach(pushOwn);
            pushOwn(check.fileUrl);
            check._ownFileUrls = ownUrls;
            check._ownFileNames = Array.isArray(check.fileNames) && check.fileNames.length
                ? check.fileNames.slice()
                : (check.fileName ? [check.fileName] : []);
            const urls = window.ConstrucaoApp.collectPhotoUrls(check, results);
            if (urls.length < 3) {
                const extra = await window.ConstrucaoApp.fetchStoragePhotos(check, results);
                extra.forEach(u => { if (u && !urls.includes(u)) urls.push(u); });
            }
            check.fileUrls = urls;
            if (!check.fileUrl && urls[0]) check.fileUrl = urls[0];
        }

        console.log('[Construção] Vistorias processadas (com filtro aplicado):', display.length);

        display.sort((a, b) => {
            const ta = new Date(a.createdAt || a.date || 0).getTime() || 0;
            const tb = new Date(b.createdAt || b.date || 0).getTime() || 0;
            return tb - ta;
        });
        window.ConstrucaoApp.currentChecks = display;

        renderConstrucaoHistory(display);
    } catch(e) {
        console.error("Erro ao carregar vistorias:", e);
        loading.innerHTML = `
            <div style="color:red; text-align:center; font-weight:bold; margin-bottom: 10px;">Erro ao carregar histórico: ${e.message}</div>
            <button onclick="console.log('${e.message}'); alert('Erro detalhado: ' + '${e.message}'.replace(/'/g, ''));" style="padding:5px 10px; cursor:pointer;">Ver Detalhes do Erro</button>
        `;
    }
};

function renderConstrucaoHistory(checks) {
    const container = document.getElementById('construcao-results');
    const loading = document.getElementById('construcao-loading');
    
    loading.style.display = 'none';
    container.style.display = 'block';
        if (checks.length === 0) {
          container.innerHTML = '<div style="display: flex; justify-content: center; align-items: center; min-height: 100px; padding: 20px; color: #666; background: #f8f9fa; border-radius: 8px;">Nenhuma vistoria registrada para este contrato.</div>';
          window.construcaoClassifBloco(container);
          return;
      }

    let html = `
    <table class="ficha-hist-table">
        <thead>
            <tr>
                <th>DATA</th>
                <th>RESPONSÁVEL</th>
                <th>ESTÁGIO</th>
                <th style="width: 35%;">OBSERVAÇÕES</th>
                <th style="text-align: right;">AÇÕES</th>
            </tr>
        </thead>
        <tbody>
    `;

    checks.forEach(check => {
        const dateStr = window.ConstrucaoApp.formatCheckDate(check);
        const photoUrls = (check.fileUrls && check.fileUrls.length) ? check.fileUrls : window.ConstrucaoApp.collectPhotoUrls(check, window.ConstrucaoApp.allMatchedDocs || []);
        let fileLink = '-';
        if (photoUrls.length) {
            const countBadge = photoUrls.length > 1
                ? `<span style="position:absolute; top:-6px; right:-6px; background:#166534; color:#fff; border-radius:10px; min-width:16px; height:16px; font-size:0.65rem; font-weight:700; display:flex; align-items:center; justify-content:center; padding:0 4px;">${photoUrls.length}</span>`
                : '';
            fileLink = `<button onclick="window.showVistoriaInfo('${check.id}')" class="btn btn-outline btn-sm" style="padding: 4px 8px; font-size: 0.75rem; margin-right: 4px; position:relative;" title="${photoUrls.length} foto${photoUrls.length > 1 ? 's' : ''}"><i data-lucide="image" style="width:14px; height:14px;"></i>${countBadge}</button>`;
        }

        const isPendingLink = check.status === 'aguardando_fotos' || check.status === 'aguardando_validacao';
        const isAppVistoria = window.ConstrucaoApp.isLinkVistoria(check) || isPendingLink;
        let obsBtn = '';
        if (isAppVistoria && !isPendingLink) {
            obsBtn = `<button onclick="window.showVistoriaInfo('${check.id}')" class="btn btn-outline btn-sm" style="padding: 4px 8px; font-size: 0.75rem; margin-right: 4px; color: #3b82f6; border-color: #bfdbfe;" title="Ver Detalhes"><i data-lucide="info" style="width:14px; height:14px;"></i></button>`;
        }

        const allDocs = window.ConstrucaoApp.allMatchedDocs || [];
        const linkedId = window.ConstrucaoApp.findLinkedVistoriaId(check, allDocs);
        const linked = allDocs.find(d => d.id === linkedId);
        const respName = window.ConstrucaoApp.resolveResponsibleName({
            ...check,
            responsible: check.requestedBy || check.responsible,
            cidade: check.cidade || (linked && linked.cidade),
            costCenterId: check.costCenterId || (linked && linked.costCenterId),
            empreendimento: check.empreendimento || (linked && linked.empreendimento)
        });
        const deleteBtn = isAppVistoria
            ? ''
            : `<button onclick="window.deleteNovaVistoria('${check.id}')" class="btn btn-outline btn-sm" style="padding: 4px 8px; font-size: 0.75rem; color: #dc2626; border-color: #fecaca;" title="Excluir"><i data-lucide="trash" style="width:14px; height:14px;"></i></button>`;
        const editBtn = isAppVistoria
            ? ''
            : `<button onclick="window.editNovaVistoria('${check.id}')" class="btn btn-outline btn-sm" style="padding: 4px 8px; font-size: 0.75rem; margin-right: 4px;" title="Editar"><i data-lucide="edit" style="width:14px; height:14px;"></i></button>`;
        const lotLabel = window.ConstrucaoApp.formatLotLabel(check.unidade, check.costCenterId);
        const stageLabel = isPendingLink
            ? (check.status === 'aguardando_validacao' ? 'Aguardando validação' : 'Link enviado')
            : (check.stage || (check.respostasFormulario && check.respostasFormulario.estagioObra) || check.estagioObra || '-');
        const stageStyle = isPendingLink
            ? (check.status === 'aguardando_validacao'
                ? 'background:#ede9fe;color:#6d28d9'
                : 'background:#fef3c7;color:#92400e')
            : 'background:#dcfce7;color:#166534';
        const pendingObs = isPendingLink
            ? `Vistoria encaminhada${lotLabel ? ' para o lote ' + lotLabel : ''}${check.titulo || check.tituloKey ? ' · Título ' + (check.titulo || check.tituloKey) : ''}. ${check.status === 'aguardando_validacao' ? 'Fotos recebidas, aguardando validação.' : 'Aguardando fotos do vistoriador.'}`
            : '';

        html += `
        <tr>
            <td style="font-weight: 500; white-space: nowrap;">${dateStr}</td>
            <td>${(window.shortOperatorName ? window.shortOperatorName(respName) : respName)}</td>
            <td>
                <span style="${stageStyle}; padding: 4px 8px; border-radius: 4px; font-weight: 600; font-size: 0.8rem;">
                    ${stageLabel}
                </span>
            </td>
            <td style="font-size: 0.8rem; color: #64748b; line-height: 1.3;">
                ${(() => {
                    if (pendingObs) return pendingObs;
                    const obs = window.ConstrucaoApp.resolveVistoriaObservation(check);
                    return obs ? obs.replace(/\\n/g, '<br>').replace(/\n/g, '<br>') : '-';
                })()}
            </td>
            <td style="text-align: right; white-space: nowrap;">
                ${obsBtn}
                ${fileLink}
                ${editBtn}
                ${deleteBtn}
            </td>
        </tr>
        `;
    });

    html += `</tbody></table>`;
    container.innerHTML = html;
    window.construcaoClassifBloco(container);
    
    if (window.lucide) {
        lucide.createIcons();
    }
}

window.showVistoriaInfo = function(id) {
    const rawCheck = window.ConstrucaoApp.currentChecks.find(c => c.id === id);
    if (!rawCheck) return;
    const allDocs = window.ConstrucaoApp.allMatchedDocs || [];
    const linkedId = window.ConstrucaoApp.findLinkedVistoriaId(rawCheck, allDocs);
    const linked = linkedId ? allDocs.find(d => d.id === linkedId) : null;
    const check = {
        ...rawCheck,
        respostasFormulario: rawCheck.respostasFormulario || (linked && linked.respostasFormulario) || null
    };
    
    let text = check.detailsText || '';
    const savedObs = window.ConstrucaoApp.resolveVistoriaObservation(check);
    
    let hasCards = false;
    let cardsHtml = '';
    
    if (text.includes("Respostas do Cliente:") || text.includes("Possui Água:") || check.respostasFormulario) {
        const extract = (key) => {
            const regex = new RegExp(`- ${key}:\\s*(.*?)(?:\\n|$)`, 'i');
            const match = text.match(regex);
            return match ? match[1].trim().toLowerCase() : null;
        };
        
        const rf = check.respostasFormulario || {};
        const agua = extract("Possui Água") || (rf.possuiAgua ? String(rf.possuiAgua).toLowerCase() : null);
        const energia = extract("Possui Energia") || (rf.possuiEnergia ? String(rf.possuiEnergia).toLowerCase() : null);
        const entulho = extract("Possui Entulho") || (rf.possuiEntulho ? String(rf.possuiEntulho).toLowerCase() : null);
        const acesso = extract("Permite Acesso") || (rf.permiteAcesso ? String(rf.permiteAcesso).toLowerCase() : null);
        const estagio = extract("Estágio da Obra") || rf.estagioObra || null;
        
        if (agua || energia || entulho || acesso || estagio) {
            hasCards = true;
            const renderCard = (title, val, icon, color) => {
                if (!val) return '';
                const isSim = val === 'sim';
                return `
                <div style="flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px; min-width: 120px;">
                    <div style="color: #64748b; font-size: 0.8rem; font-weight: 600; margin-bottom: 8px; display:flex; align-items:center;"><i data-lucide="${icon}" style="width: 14px; margin-right: 4px; color: ${color};"></i> ${title}</div>
                    <div style="${isSim ? 'color: #16a34a;' : 'color: #dc2626;'} font-weight: bold; font-size: 1.1rem;">
                        ${isSim ? '✓ Sim' : '✗ Não'}
                    </div>
                </div>`;
            };
            
            cardsHtml = `
            <div style="margin-bottom: 20px;">
                <h4 style="margin: 0 0 15px 0; font-size: 1rem; color: #1e293b; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="clipboard-list" style="width: 18px; color: #f97316;"></i> Respostas do Questionário
                </h4>
                <div style="display: flex; gap: 15px; margin-bottom: 20px; flex-wrap: wrap;">
                    ${renderCard('ÁGUA', agua, 'droplet', '#3b82f6')}
                    ${renderCard('ENERGIA', energia, 'zap', '#eab308')}
                    ${renderCard('ENTULHO', entulho, 'trash-2', '#f97316')}
                    ${renderCard('ACESSO', acesso, 'door-open', '#8b5cf6')}
                </div>
                ${estagio ? `
                <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px; margin-bottom: 30px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="color: #64748b; font-size: 0.85rem; font-weight: 600; display:flex; align-items:center;"><i data-lucide="hammer" style="width: 16px; margin-right: 6px; color: #10b981;"></i> ESTÁGIO DA OBRA</div>
                    <div style="font-weight: bold; font-size: 1.1rem; color: #10b981; text-transform: uppercase;">${estagio.replace(/_/g, ' ')}</div>
                </div>` : ''}
            </div>`;
            
            text = text.replace(/Respostas do Cliente:\n/g, '')
                       .replace(/- Possui Água:.*?\n/g, '')
                       .replace(/- Possui Energia:.*?\n/g, '')
                       .replace(/- Possui Entulho:.*?\n/g, '')
                       .replace(/- Permite Acesso:.*?\n/g, '')
                       .replace(/- Estágio da Obra:.*?(?:\n|$)/g, '')
                       .replace(/-\s*Observa[cç][oõ]es(?:\s+Adicionais)?:.*?(?:\n|$)/gi, '');
        }
    }

    if (!hasCards && check.respostasFormulario) {
        const rf = check.respostasFormulario;
        const toVal = (v) => v ? String(v).trim().toLowerCase() : null;
        const agua = toVal(rf.possuiAgua);
        const energia = toVal(rf.possuiEnergia);
        const entulho = toVal(rf.possuiEntulho);
        const acesso = toVal(rf.permiteAcesso);
        const estagio = rf.estagioObra;
        if (agua || energia || entulho || acesso || estagio) {
            hasCards = true;
            const renderCard = (title, val, icon, color) => {
                if (!val) return '';
                const isSim = val === 'sim';
                return `
                <div style="flex: 1; border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px; min-width: 120px;">
                    <div style="color: #64748b; font-size: 0.8rem; font-weight: 600; margin-bottom: 8px; display:flex; align-items:center;"><i data-lucide="${icon}" style="width: 14px; margin-right: 4px; color: ${color};"></i> ${title}</div>
                    <div style="${isSim ? 'color: #16a34a;' : 'color: #dc2626;'} font-weight: bold; font-size: 1.1rem;">
                        ${isSim ? '✓ Sim' : '✗ Não'}
                    </div>
                </div>`;
            };
            cardsHtml = `
            <div style="margin-bottom: 20px;">
                <h4 style="margin: 0 0 15px 0; font-size: 1rem; color: #1e293b; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="clipboard-list" style="width: 18px; color: #f97316;"></i> Respostas do Questionário
                </h4>
                <div style="display: flex; gap: 15px; margin-bottom: 20px; flex-wrap: wrap;">
                    ${renderCard('ÁGUA', agua, 'droplet', '#3b82f6')}
                    ${renderCard('ENERGIA', energia, 'zap', '#eab308')}
                    ${renderCard('ENTULHO', entulho, 'trash-2', '#f97316')}
                    ${renderCard('ACESSO', acesso, 'door-open', '#8b5cf6')}
                </div>
                ${estagio ? `
                <div style="border: 1px solid #e2e8f0; border-radius: 8px; padding: 15px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="color: #64748b; font-size: 0.85rem; font-weight: 600; display:flex; align-items:center;"><i data-lucide="hammer" style="width: 16px; margin-right: 6px; color: #10b981;"></i> ESTÁGIO DA OBRA</div>
                    <div style="font-weight: bold; font-size: 1.1rem; color: #10b981; text-transform: uppercase;">${String(estagio).replace(/_/g, ' ')}</div>
                </div>` : ''}
            </div>`;
        }
    }
    
    text = text.trim();
    const obsText = savedObs || (text && text !== '-' ? text : '');
    let textHtml = '';
    if (obsText) {
        textHtml = `
        <div style="background: #f1f5f9; padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 20px;">
            <strong style="display:block; margin-bottom: 8px; color: #475569; font-size: 0.9rem; display:flex; align-items:center; gap:6px;">
                <i data-lucide="align-left" style="width:16px; height:16px; color:#64748b;"></i> Observações
            </strong>
            ${obsText.replace(/\n/g, '<br>')}
        </div>`;
    }
    
    let imgHtml = '';
    const photoUrls = (check.fileUrls && check.fileUrls.length)
        ? check.fileUrls
        : window.ConstrucaoApp.collectPhotoUrls(check, window.ConstrucaoApp.allMatchedDocs || []);
    if (photoUrls.length) {
        imgHtml = `
        <div style="margin-top: 20px;">
            <h4 style="margin: 0 0 15px 0; font-size: 1rem; color: #1e293b; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="camera" style="width: 18px; color: #64748b;"></i> Fotos Recebidas (${photoUrls.length})
            </h4>
            <div style="display: flex; gap: 15px; flex-wrap: wrap;">
                ${photoUrls.map((url, idx) => `
                <div style="position: relative; width: 200px; height: 200px; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; cursor: pointer; background: #000;" onclick="window.open('${url}', '_blank')" title="Clique para ampliar">
                    <img src="${url}" style="width: 100%; height: 100%; object-fit: cover; opacity: 0.9; transition: opacity 0.2s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.9'">
                    <div style="position: absolute; bottom: 0; left: 0; width: 100%; background: rgba(0,0,0,0.6); color: white; padding: 6px; text-align: center; font-size: 0.8rem; font-weight: bold;">Foto ${idx + 1}</div>
                </div>`).join('')}
            </div>
        </div>`;
    }

    const modalHtml = `
    <div id="modal-vistoria-info" style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.55); z-index: 100000; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
        <div style="background: white; border-radius: 12px; width: 800px; max-width: 95%; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1); max-height: 90vh; display: flex; flex-direction: column; animation: modalIn 0.2s ease-out;">
            <div style="padding: 20px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; background: #166534; color: white; border-radius: 12px 12px 0 0;">
                <h3 style="margin: 0; font-size: 1.15rem; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="check-circle" style="width: 20px;"></i> Detalhes da Vistoria
                </h3>
                <button type="button" class="btn btn-fechar" onclick="document.body.removeChild(document.getElementById('modal-vistoria-info'))">Fechar</button>
            </div>
            <div style="padding: 24px; overflow-y: auto; color: #334155; font-size: 0.95rem; line-height: 1.6;">
                ${cardsHtml}
                ${textHtml}
                ${imgHtml}
            </div>
        </div>
    </div>
    <style>@keyframes modalIn { from { opacity: 0; transform: translateY(-10px); } to { opacity: 1; transform: translateY(0); } }</style>
    `;
    const div = document.createElement('div');
    div.innerHTML = modalHtml;
    document.body.appendChild(div.firstElementChild);
    if(window.lucide) lucide.createIcons();
};

window.openNewConstrucaoModal = function(editId = null) {
    try {
        let customerId = typeof AppState !== 'undefined' ? AppState.selectedCustomerId : null;
        let saleId = typeof AppState !== 'undefined' ? AppState.selectedSaleId : null;

        if (!customerId && window.activeCustomerId) customerId = window.activeCustomerId;
        if (!customerId && window.AnexosState) customerId = window.AnexosState.idCliente;

        if (!saleId && window.AnexosState && window.AnexosState.activeContract) {
            saleId = window.AnexosState.activeContract.id;
        }
        if (!saleId && typeof AppState !== 'undefined' && AppState.sales && AppState.sales.length > 0) {
            saleId = AppState.sales[0].id;
        }
        
        if (!customerId || !saleId) {
            alert("Por favor, selecione um cliente e um contrato na aba Contrato de Venda primeiro.");
            return;
        }

        let contractObj = { customerName: "Cliente" };
        if (window.AnexosState && window.AnexosState.activeContract && (String(window.AnexosState.activeContract.id) === String(saleId) || String(window.AnexosState.activeContract.receivableBillId) === String(saleId))) {
            contractObj = window.AnexosState.activeContract;
        } else if (typeof AppState !== 'undefined' && AppState.sales) {
            const saleObj = AppState.sales.find(s => String(s.id) === String(saleId) || String(s.receivableBillId) === String(saleId));
            if (saleObj) contractObj = saleObj;
        }

        let editCheck = null;
        if (editId) {
            editCheck = window.ConstrucaoApp.currentChecks.find(c => c.id === editId);
            if (editCheck && window.ConstrucaoApp.isLinkVistoria(editCheck)) {
                alert('Vistorias feitas in loco não podem ser editadas nesta tela.');
                return;
            }
        }

        const responsible = window.ConstrucaoApp.getResponsibleOperator(contractObj);
        
        const defaultDate = editCheck ? editCheck.date : new Date().toISOString().split('T')[0];
        const defaultResp = editCheck ? (editCheck.responsible || responsible) : responsible;
        const defaultObs = editCheck ? (editCheck.observations || '') : '';
        const defaultStage = editCheck ? editCheck.stage : '';

        let stageOptions = window.ConstrucaoApp.stages.map(s => `<option value="${s}" ${s === defaultStage ? 'selected' : ''}>${s}</option>`).join('');

        const modalHtml = `
        <div id="modal-nova-vistoria" class="modal-overlay active" style="display: flex; position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); z-index: 99999; align-items: center; justify-content: center; opacity: 1 !important; visibility: visible !important; pointer-events: auto !important;">
            <div class="modal-box" style="background: white; padding: 25px; border-radius: 12px; width: 100%; max-width: 750px; max-height: 92vh; overflow: auto; box-shadow: 0 10px 25px rgba(0,0,0,0.2);">
                <h3 style="margin-top: 0; margin-bottom: 20px; color: #1e293b; font-size: 1.2rem; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="${editCheck ? 'edit' : 'plus-circle'}" style="width: 20px;"></i> ${editCheck ? 'Editar Vistoria Manual' : 'Inserir Vistoria Manual'}
                </h3>
                
                <input type="hidden" id="vistoria-edit-id" value="${editCheck ? editCheck.id : ''}">
                
                <div style="display: flex; gap: 15px; margin-bottom: 15px;">
                    <div style="flex: 1;">
                        <label style="display: block; font-weight: 600; font-size: 0.85rem; color: #475569; margin-bottom: 6px;">Data da Vistoria</label>
                        <input type="date" id="vistoria-data" value="${defaultDate}" max="${new Date().toISOString().split('T')[0]}" class="form-control" style="width: 100%;">
                    </div>
                    <div style="flex: 1;">
                        <label style="display: block; font-weight: 600; font-size: 0.85rem; color: #475569; margin-bottom: 6px;">Responsável</label>
                        <input type="text" id="vistoria-resp" value="${defaultResp}" class="form-control" style="width: 100%; background: #f1f5f9;">
                    </div>
                    <div style="flex: 1;">
                        <label style="display: block; font-weight: 600; font-size: 0.85rem; color: #475569; margin-bottom: 6px;">Estágio da Obra</label>
                        <select id="vistoria-stage" class="form-control" style="width: 100%;">
                            <option value="">Selecione...</option>
                            ${stageOptions}
                        </select>
                    </div>
                </div>

                <div style="margin-bottom: 15px;">
                    <label style="display: block; font-weight: 600; font-size: 0.85rem; color: #475569; margin-bottom: 6px;">Observações</label>
                    <textarea id="vistoria-obs" class="form-control" rows="3" style="width: 100%; padding: 8px;">${defaultObs}</textarea>
                </div>

                <div style="margin-bottom: 20px;">
                    <label style="display: block; font-weight: 600; font-size: 0.85rem; color: #475569; margin-bottom: 6px;">Arquivos (fotos ou PDF)</label>
                    <input type="file" id="vistoria-file" accept="image/*,.pdf" multiple style="display:none;">
                    <div id="vistoria-arquivos-zona" tabindex="0" style="border: 1px dashed #94a3b8; border-radius: 8px; background: #f8fafc; padding: 14px; text-align: center; cursor: pointer;">
                        <div style="font-weight: 600; color: #1e293b; font-size: 0.9rem;">Escolher arquivos</div>
                        <div id="vistoria-arquivos-vazio" style="color: #64748b; font-size: 0.8rem; margin-top: 4px;">Vários de uma vez. Cole as fotos com Ctrl+V.</div>
                        <div id="vistoria-arquivos-lista" style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; text-align: left;"></div>
                    </div>
                </div>

                <div style="margin-bottom: 20px; color: #64748b; font-size: 0.8rem;">Ao salvar, os arquivos são anexados à unidade no Sienge.</div>

                <div style="display: flex; justify-content: flex-end; gap: 10px;">
                    <button type="button" class="btn btn-cancel" onclick="window.fecharModalVistoria()">Cancelar</button>
                    <button type="button" class="btn btn-primary" onclick="window.saveNovaVistoria()" id="btn-salvar-vistoria">Salvar Vistoria</button>
                </div>
            </div>
        </div>
        `;

        document.body.insertAdjacentHTML('beforeend', modalHtml);
        window.ConstrucaoApp.limparPreviewsVistoria();
        const proprios = (editCheck && editCheck._ownFileUrls) || [];
        const nomesProprios = (editCheck && editCheck._ownFileNames) || [];
        window.ConstrucaoApp.vistoriaArquivos = proprios.map((url, idx) => ({
            id: "salvo-" + idx,
            file: null,
            url: url,
            name: nomesProprios[idx] || ("Arquivo " + (idx + 1)),
            preview: ""
        }));
        window.ConstrucaoApp.renderVistoriaArquivos();
        const zona = document.getElementById("vistoria-arquivos-zona");
        const inputArquivos = document.getElementById("vistoria-file");
        if (zona && inputArquivos) {
            zona.addEventListener("click", (ev) => {
                if (ev.target.closest("button")) return;
                inputArquivos.click();
            });
            zona.addEventListener("keydown", (ev) => {
                if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    inputArquivos.click();
                }
            });
            inputArquivos.addEventListener("change", () => {
                window.ConstrucaoApp.addVistoriaArquivos(inputArquivos.files);
                inputArquivos.value = "";
            });
            zona.addEventListener("dragover", (ev) => {
                ev.preventDefault();
                zona.style.borderColor = "#105436";
                zona.style.background = "#ecfdf3";
            });
            zona.addEventListener("dragleave", () => {
                zona.style.borderColor = "#94a3b8";
                zona.style.background = "#f8fafc";
            });
            zona.addEventListener("drop", (ev) => {
                ev.preventDefault();
                zona.style.borderColor = "#94a3b8";
                zona.style.background = "#f8fafc";
                window.ConstrucaoApp.addVistoriaArquivos(ev.dataTransfer && ev.dataTransfer.files);
            });
        }
        if (window._vistoriaPaste) document.removeEventListener("paste", window._vistoriaPaste);
        window._vistoriaPaste = function(ev) {
            if (!document.getElementById("modal-nova-vistoria")) {
                document.removeEventListener("paste", window._vistoriaPaste);
                return;
            }
            const arquivos = window.ConstrucaoApp.arquivosDoClipboard(ev);
            if (!arquivos.length) return;
            ev.preventDefault();
            window.ConstrucaoApp.addVistoriaArquivos(arquivos);
        };
        document.addEventListener("paste", window._vistoriaPaste);
        if (window.lucide) lucide.createIcons();
    } catch(err) {
        console.error("Erro ao abrir modal:", err);
        alert("ERRO AO ABRIR JANELA DE VISTORIA:\n\n" + err.message + "\n\nStack:\n" + err.stack);
    }
};

window.solicitarWhatsAppFromClient = async function() {
    const ctx = window.ConstrucaoApp.getActiveContractContext();
    const customerId = ctx.customerId;
    const saleId = ctx.saleId;
    const contractObj = ctx.contractObj;

    if (!contractObj || Object.keys(contractObj).length === 0) {
        alert("Nenhum contrato ativo encontrado para solicitar vistoria.");
        return;
    }

    let ccName = contractObj.costCenterName || '';
    const empIdStr = String(ctx.costCenterId || contractObj.enterpriseId || contractObj.costCenterId || (contractObj.property && contractObj.property.costCenterId) || '');
    if (!ccName && typeof AppState !== 'undefined' && AppState.cachedCostCenters && empIdStr) {
        const ccObj = AppState.cachedCostCenters.find(cc => String(cc.id) === empIdStr);
        if (ccObj) ccName = ccObj.name || '';
    }

    let extractedCity = 'Cidade N/D';
    let extractedEmp = contractObj.enterpriseName || empIdStr || 'Empreendimento N/D';
    
    if (ccName) {
        if (ccName.includes('-')) {
            extractedCity = ccName.split('-')[0].trim();
            extractedEmp = ccName.substring(ccName.indexOf('-') + 1).trim();
        } else {
            extractedCity = ccName;
            extractedEmp = ccName;
        }
    }

    let unitStr = ctx.unitName;
    if (window.ConstrucaoApp.isBlankUnit(unitStr) && contractObj.unitId && window.SiengeApiService && typeof SiengeApiService.getUnit === "function") {
        try {
            const u = await SiengeApiService.getUnit(contractObj.unitId);
            if (u && u.name && !window.ConstrucaoApp.isBlankUnit(u.name)) unitStr = String(u.name).trim();
            else if (u && u.block && u.lot && u.block !== "N/D") unitStr = String(u.block) + "-" + String(u.lot);
        } catch (e) {}
    }
    if (window.ConstrucaoApp.isBlankUnit(unitStr)) {
        alert("Não foi possível identificar a unidade deste título. Abra a ficha de novo e tente encaminhar a vistoria.");
        return;
    }

    const contractNumber = contractObj.saleCode || contractObj.contractCode || contractObj.contractNumber || contractObj.id || saleId;
    const companyId = contractObj.companyId || '';
    const empreendimento = extractedEmp;
    const unidade = unitStr;
    const clienteName = contractObj.customerName || (typeof AppState !== "undefined" && AppState.selectedCustomerName) || 'Cliente';
    const cidade = extractedCity;
    const tituloKey = String(ctx.titulo || contractObj.receivableBillId || saleId || '');
    const costCenterId = String(ctx.costCenterId || empIdStr || '');
    const requestedBy = (typeof AppState !== "undefined" && AppState.currentUser && AppState.currentUser.name) || "";

    try {
        const btn = document.getElementById('btn-solicitar-wpp-client');
        if (btn) btn.disabled = true;

        const tabVistorias = window.DadosEngenharia.tabela('vistorias');
        const lista = await tabVistorias.listar({ filtros: [["contract_id", "eq", String(contractNumber)]] });
        const abertos = lista.filter((d) => {
            const st = String((d || {}).status || "");
            return st === "solicitada" || st === "aguardando_fotos" || st === "aguardando_validacao";
        });
        if (abertos.length) {
            const atual = abertos[0] || {};
            const st = String(atual.status || "");
            if (btn) btn.disabled = false;
            if (st === "solicitada") {
                alert("Este pedido já está na Vistoria" + (atual.requestedBy ? ", feito por " + atual.requestedBy : "") + ". O back office dispara o link junto com os outros pedidos.");
            } else if (st === "aguardando_validacao") {
                alert("A vistoria deste título já voltou com fotos e está aguardando validação.");
            } else {
                alert("O link desta vistoria já foi disparado e está aguardando as fotos.");
            }
            return;
        }

        const allKeys = new Set([
            String(contractNumber),
            String(saleId)
        ].filter(k => k && k !== "undefined" && k !== "null"));
        if (contractObj) {
            if (contractObj.receivableBillId) allKeys.add(String(contractObj.receivableBillId));
            if (contractObj.id) allKeys.add(String(contractObj.id));
            if (contractObj.saleCode) allKeys.add(String(contractObj.saleCode));
            if (contractObj.contractNumber) allKeys.add(String(contractObj.contractNumber));
        }
        if (tituloKey) allKeys.add(tituloKey);
        if (costCenterId && unidade) {
            allKeys.add(`unit:${costCenterId}:${String(unidade).replace(/^Quadra-Lote:\s*/i, '').trim().toUpperCase()}`);
        }

        const newData = {
            customerId: String(customerId || ""),
            contractId: String(contractNumber),
            contractKeys: Array.from(allKeys),
            companyId: String(companyId),
            costCenterId: costCenterId,
            empreendimento: empreendimento,
            unidade: unidade,
            clienteName: clienteName,
            cidade: cidade,
            titulo: tituloKey,
            tituloKey: tituloKey,
            requestedBy: requestedBy,
            requestedByEmail: String((typeof AppState !== "undefined" && AppState.currentUser && AppState.currentUser.email) || "").trim().toLowerCase(),
            requestedByBackOffice: typeof window.userIsCobrancaBackOffice === "function" && window.userIsCobrancaBackOffice().ok === true,
            origem: "ficha",
            requestedAt: new Date().toISOString(),
            status: "solicitada",
            createdAt: new Date().toISOString()
        };

        // Regra do app de vistoria ligada: vai direto ao app do vistoriador da cidade, com prazo, sem o back office.
        const regraApp = window.VistoriaAppRegra ? await window.VistoriaAppRegra.ler(true) : null;
        const vistoriador = regraApp && regraApp.ligada ? await window.VistoriaAppRegra.vistoriadorDaCidade(cidade) : null;
        if (vistoriador) {
            newData.status = "aguardando_fotos";
            newData.app = window.VistoriaAppRegra.atribuicao(vistoriador, regraApp, requestedBy || "ficha");
        }

        const novoId = await tabVistorias.criar(newData);

        if (btn) btn.disabled = false;
        if (vistoriador) {
            window.VistoriaAppRegra.avisar([novoId]);
            const p = String(newData.app.prazo || "").split("-");
            alert("Enviado ao vistoriador " + vistoriador.nome + ", prazo " + (p.length === 3 ? p[2] + "/" + p[1] : "de " + regraApp.prazoDiasUteis + " dias úteis") + ". Você recebe um aviso quando a vistoria for feita.");
        } else {
            alert("Pedido registrado na Vistoria, em nome de " + (requestedBy || "você") + ". O back office dispara um único link com os pedidos pendentes.");
        }
        if (typeof window.loadConstrucoes === "function") window.loadConstrucoes();

    } catch (e) {
        console.error("Erro ao solicitar vistoria via Wpp:", e);
        alert("Erro ao solicitar vistoria: " + e.message);
        const btn = document.getElementById('btn-solicitar-wpp-client');
        if (btn) btn.disabled = false;
    }
};

window.fecharModalVistoria = function() {
    const modal = document.getElementById("modal-nova-vistoria");
    if (window._vistoriaPaste) document.removeEventListener("paste", window._vistoriaPaste);
    if (window.ConstrucaoApp && typeof window.ConstrucaoApp.limparPreviewsVistoria === "function") {
        window.ConstrucaoApp.limparPreviewsVistoria();
    }
    if (modal) modal.remove();
};

window.saveNovaVistoria = async function() {
    const btn = document.getElementById('btn-salvar-vistoria');
    const date = document.getElementById('vistoria-data').value;
    const responsible = document.getElementById('vistoria-resp').value;
    const stage = document.getElementById('vistoria-stage').value;
    const obs = document.getElementById('vistoria-obs').value;
    const editId = document.getElementById('vistoria-edit-id').value;

    if (!date || !stage) {
        alert("Preencha a data e o estágio.");
        return;
    }

    let customerId = typeof AppState !== 'undefined' ? AppState.selectedCustomerId : null;
    let saleId = typeof AppState !== 'undefined' ? AppState.selectedSaleId : null;

    if (!customerId && window.activeCustomerId) customerId = window.activeCustomerId;
    if (!customerId && window.AnexosState) customerId = window.AnexosState.idCliente;

    if (!saleId && window.AnexosState && window.AnexosState.activeContract) {
        saleId = window.AnexosState.activeContract.id;
    }
    if (!saleId && typeof AppState !== 'undefined' && AppState.sales && AppState.sales.length > 0) {
        saleId = AppState.sales[0].id;
    }

    if (!customerId || !saleId) {
        alert("Cliente ou Contrato não identificados.");
        return;
    }

    let saleObj = null;
    if (typeof AppState !== 'undefined' && AppState.sales) {
        saleObj = AppState.sales.find(s => String(s.id) === String(saleId) || String(s.receivableBillId) === String(saleId));
        if (!saleObj && window.AnexosState && window.AnexosState.activeContract) {
            saleObj = AppState.sales.find(s => String(s.saleId || s.contractId || s.id) === String(window.AnexosState.activeContract.id));
        }
        if (!saleObj && AppState.sales.length > 0) saleObj = AppState.sales[0];
    }
    
    let contractObj = window.ConstrucaoApp.juntarContrato(saleObj);
    
    let contractNumber = contractObj.saleCode || contractObj.contractCode || contractObj.contractNumber || contractObj.id || saleId;
    let companyId = contractObj.companyId || "N/D";
    
    btn.disabled = true;
    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; animation: vc-spin 1s linear infinite;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg><style>@keyframes vc-spin { 100% { transform: rotate(360deg); } }</style> Salvando...';

    try {
        const listaArquivos = (window.ConstrucaoApp.vistoriaArquivos || []).slice();
        const fileUrls = [];
        const fileNames = [];
        // Sempre anexa à unidade no Sienge. Na edição, só manda o que ainda não foi enviado
        // (arquivos novos ou que falharam antes), para não duplicar anexos no Sienge.
        const editIdSienge = (document.getElementById('vistoria-edit-id') || {}).value || "";
        const checkAnterior = editIdSienge ? (window.ConstrucaoApp.currentChecks || []).find(c => c.id === editIdSienge) : null;
        const urlsJaNoSienge = new Set(Array.isArray(checkAnterior && checkAnterior.siengeSentUrls)
            ? checkAnterior.siengeSentUrls
            : ((checkAnterior && checkAnterior.siengeSent) ? (checkAnterior.fileUrls || (checkAnterior.fileUrl ? [checkAnterior.fileUrl] : [])) : []));
        const paraSienge = listaArquivos.filter(item => item.file || !(item.url && urlsJaNoSienge.has(item.url)));
        const sendToSienge = paraSienge.length > 0;

        for (let i = 0; i < listaArquivos.length; i++) {
            const item = listaArquivos[i];
            if (item.file) {
                btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; animation: vc-spin 1s linear infinite;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg><style>@keyframes vc-spin { 100% { transform: rotate(360deg); } }</style> Enviando arquivo ' + (i + 1) + ' de ' + listaArquivos.length + '...';
                const uploadRes = await window.ConstrucaoApp.uploadFile(item.file, customerId);
                fileUrls.push(uploadRes.url);
                fileNames.push(item.name || uploadRes.name);
                item.url = uploadRes.url;
            } else if (item.url) {
                fileUrls.push(item.url);
                fileNames.push(item.name || ("Arquivo " + (i + 1)));
            }
        }
        const fileUrl = fileUrls[0] || "";
        const fileName = fileNames[0] || "";

        let siengeSent = false;
        let siengeErr = "";
        const siengeFalhas = [];
        const urlsEnviadasAgora = [];
        if (sendToSienge) {
            try {
                const siengeUnitId = await window.ConstrucaoApp.findSiengeUnitId(contractObj);
                const ccIdSienge = window.ConstrucaoApp.extractCostCenterId(contractObj);
                const unitNameNorm = window.ConstrucaoApp.extractUnitName(contractObj);
                const dateObj = new Date();
                const dateStrFileName = dateObj.toLocaleDateString("pt-BR").replace(/\//g, "-");
                const dateStrDesc = dateObj.toLocaleDateString("pt-BR").split("/").reverse().join(".");
                const unitFormatted = String(unitNameNorm || "").replace(/-/g, " ");
                const baseName = `${ccIdSienge} ${unitFormatted} - FOTO VISTORIA MANUAL - ${dateStrFileName}`.toUpperCase();
                const descricaoSienge = `${dateStrDesc} - FOTO DE VISTORIA MANUAL`;
                const clienteNome = contractObj.customerName || (typeof AppState !== "undefined" && AppState.selectedCustomerName) || "";
                let enviados = 0;
                const jaNoSienge = listaArquivos.length - paraSienge.length;
                for (let i = 0; i < paraSienge.length; i++) {
                    const item = paraSienge[i];
                    btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px; animation: vc-spin 1s linear infinite;"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg> Enviando ao Sienge ' + (i + 1) + ' de ' + paraSienge.length + '...';
                    const extMatch = String(item.name || "").match(/\.([a-z0-9]{1,5})$/i);
                    const ext = extMatch ? extMatch[1].toLowerCase() : "jpg";
                    const sufixo = listaArquivos.length > 1 ? " " + (jaNoSienge + i + 1) : "";
                    const nomeFinal = `${baseName}${sufixo}.${ext}`;
                    try {
                        let blob = item.file;
                        if (!blob && item.url) {
                            const imgRes = await fetch(item.url);
                            if (!imgRes.ok) throw new Error("Não foi possível ler o arquivo salvo para enviar ao Sienge.");
                            blob = await imgRes.blob();
                        }
                        if (!blob) throw new Error("Arquivo vazio.");
                        await window.ConstrucaoApp.postUnitAttachment(siengeUnitId, blob, nomeFinal, descricaoSienge);
                        enviados += 1;
                        if (item.url) urlsEnviadasAgora.push(item.url);
                        if (typeof window.logCrmAudit === "function") {
                            window.logCrmAudit({
                                action: "ANEXO_ENVIADO",
                                module: "Construção",
                                status: "ok",
                                customerId: String(customerId),
                                customerLabel: clienteNome,
                                enterpriseId: String(companyId || ""),
                                summary: "Foto de vistoria manual · " + nomeFinal + " → unidade " + (unitNameNorm || ""),
                                details: { fileName: nomeFinal, destino: "Unidade", context: "vistoria-manual" }
                            });
                        }
                    } catch (err) {
                        const msg = (item.name || nomeFinal) + ": " + ((err && err.message) || String(err));
                        siengeFalhas.push(msg);
                        console.error("[Vistoria] envio Sienge", err);
                        if (typeof window.logCrmAudit === "function") {
                            window.logCrmAudit({
                                action: "ANEXO_ERRO",
                                module: "Construção",
                                status: "erro",
                                customerId: String(customerId),
                                customerLabel: clienteNome,
                                enterpriseId: String(companyId || ""),
                                summary: "Falha na foto de vistoria manual · " + nomeFinal,
                                details: { fileName: nomeFinal, destino: "Unidade", context: "vistoria-manual", erro: (err && err.message) || String(err) }
                            });
                        }
                    }
                }
                siengeSent = enviados === paraSienge.length && enviados > 0;
                siengeErr = siengeFalhas.join("\n");
            } catch (err) {
                siengeErr = (err && err.message) || String(err);
                siengeFalhas.push(siengeErr);
                console.error("[Vistoria] envio Sienge", err);
            }
        }

        const DE = window.DadosEngenharia;
        const ccId =window.ConstrucaoApp.extractCostCenterId(contractObj);
        const unitName = window.ConstrucaoApp.extractUnitName(contractObj);
        const allKeys = new Set([
            String(contractNumber),
            String(saleId),
            String(customerId)
        ]);
        if (contractObj) {
            if (contractObj.receivableBillId) allKeys.add(String(contractObj.receivableBillId));
            if (contractObj.id) allKeys.add(String(contractObj.id));
            if (contractObj.saleCode) allKeys.add(String(contractObj.saleCode));
            if (contractObj.contractCode) allKeys.add(String(contractObj.contractCode));
            if (contractObj.contractNumber) allKeys.add(String(contractObj.contractNumber));
            if (contractObj.realSaleId) allKeys.add(String(contractObj.realSaleId));
            if (contractObj.titulo) allKeys.add(String(contractObj.titulo));
        }
        if (ccId && unitName) {
            allKeys.add(`unit:${ccId}:${String(unitName).replace(/^Quadra-Lote:\s*/i, '').trim().toUpperCase()}`);
        }

        const checkData = {
            customerId: String(customerId),
            contractId: String(contractNumber),
            contractKeys: Array.from(allKeys),
            tituloKey: String(contractNumber),
            costCenterId: ccId || '',
            unidade: unitName || '',
            companyId: String(companyId),
            date: date,
            responsible: responsible,
            stage: stage,
            observations: obs,
            fileUrl: fileUrl,
            fileName: fileName,
            fileUrls: fileUrls,
            fileNames: fileNames,
            sendToSienge: true,
            // Enviado = todos os arquivos desta vistoria já estão na unidade no Sienge.
            siengeSent: fileUrls.length > 0 && fileUrls.every(u => urlsJaNoSienge.has(u) || urlsEnviadasAgora.indexOf(u) >= 0),
            siengeSentUrls: fileUrls.filter(u => urlsJaNoSienge.has(u) || urlsEnviadasAgora.indexOf(u) >= 0),
            siengeError: siengeErr || "",
            updatedAt: new Date().toISOString()
        };

        if (editId) {
            const editCheck = window.ConstrucaoApp.currentChecks.find(c => c.id === editId); const collName = (editCheck && editCheck._source === 'vistoria') ? 'vistorias' : 'construction_checks';
            // updateDoc -> gravar com merge. Em "vistorias", os campos sem coluna (date, responsible, stage...) vão para extra.
            await DE.tabela(collName).gravar(editId, checkData, { merge: true });
        } else {
            checkData.createdAt = new Date().toISOString();
            await DE.tabela("construction_checks").criar(checkData);
        }

        if (typeof window.closePendingLinkVistorias === 'function') {
            await window.closePendingLinkVistorias(Array.from(allKeys), 'vistoria_interna');
        }
        
        window.fecharModalVistoria();
        window.loadConstrucoes();
        if (sendToSienge && !siengeSent) {
            alert("A vistoria foi salva no CRM, mas nem todos os arquivos foram enviados ao Sienge.\n\n" + (siengeErr || "") + "\n\nPara tentar de novo, abra Editar vistoria e clique em Salvar Vistoria: só os arquivos que faltam serão enviados.");
        }

    } catch(e) {
        console.error("Erro ao salvar vistoria:", e);
        alert("ERRO AO SALVAR VISTORIA:\n\n" + e.message + "\n\nStack:\n" + e.stack);
        btn.disabled = false;
        btn.innerHTML = 'Salvar Vistoria';
    }
};

window.editNovaVistoria = function(id) {
    const check = window.ConstrucaoApp.currentChecks.find(c => c.id === id);
    if (check && window.ConstrucaoApp.isLinkVistoria(check)) {
        alert('Vistorias feitas in loco não podem ser editadas nesta tela.');
        return;
    }
    window.openNewConstrucaoModal(id);
};

window.deleteNovaVistoria = async function(id) {
    const modalHtml = `
    <div id="modal-delete-vistoria" style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.5); z-index: 10000; display: flex; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
        <div style="background: white; border-radius: 12px; width: 380px; max-width: 90%; padding: 30px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04); text-align: center; animation: modalIn 0.2s ease-out;">
            <div style="width: 56px; height: 56px; border-radius: 50%; background: #fee2e2; color: #ef4444; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px;">
                <i data-lucide="alert-triangle" style="width: 32px; height: 32px;"></i>
            </div>
            <h3 style="margin: 0 0 12px; font-size: 1.25rem; font-weight: 700; color: #0f1e29;">Excluir Vistoria</h3>
            <p style="margin: 0 0 24px; font-size: 0.95rem; color: #64748b; line-height: 1.5;">Tem certeza que deseja excluir esta vistoria? Esta ação não poderá ser desfeita.</p>
            <div style="display: flex; gap: 12px; justify-content: center;">
                <button id="btn-cancel-del" class="btn btn-cancel" style="flex: 1; padding: 10px 16px; font-size: 0.95rem;">Cancelar</button>
                <button id="btn-confirm-del" style="flex: 1; padding: 10px 16px; border: none; background: #ef4444; color: #fff; border-radius: 8px; cursor: pointer; font-weight: 600; font-size: 0.95rem; transition: background 0.2s;">Sim, excluir</button>
            </div>
        </div>
    </div>
    <style>@keyframes modalIn { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }</style>
    `;
    const div = document.createElement('div');
    div.innerHTML = modalHtml;
    document.body.appendChild(div);
    if(window.lucide) lucide.createIcons();

    document.getElementById('btn-cancel-del').onclick = () => {
        document.body.removeChild(div);
    };

    document.getElementById('btn-confirm-del').onclick = async () => {
        document.body.removeChild(div);
        try {
            const check = window.ConstrucaoApp.currentChecks.find(c => c.id === id);
            if (check && window.ConstrucaoApp.isLinkVistoria(check)) {
                alert('Vistorias feitas pelo link não podem ser excluídas nesta tela.');
                return;
            }
            const tryDelete = async (coll) => {
                try { await window.DadosEngenharia.tabela(coll).excluir(id); return true; } catch (e) { return false; }
            };
            if (check && check._collection) {
                await tryDelete(check._collection);
                const other = check._collection === 'vistorias' ? 'construction_checks' : 'vistorias';
                await tryDelete(other);
            } else {
                const deleted = await tryDelete('construction_checks') || await tryDelete('vistorias');
                if (!deleted) {
                    alert('Não foi possível localizar este registro no banco de dados.');
                    window.loadConstrucoes();
                    return;
                }
            }
            window.loadConstrucoes();
        } catch(err) {
            console.error("Erro ao excluir vistoria:", err);
            alert("Erro ao excluir vistoria: " + err.message);
        }
    };
};

// Initialize after script load
setTimeout(() => {
    window.ConstrucaoApp.init();
}, 500);

window.debugConstrucaoData = async function() {
    let customerId = typeof AppState !== 'undefined' ? AppState.selectedCustomerId : null;
    let saleId = typeof AppState !== 'undefined' ? AppState.selectedSaleId : null;
    if (!customerId && window.activeCustomerId) customerId = window.activeCustomerId;
    if (!customerId && window.AnexosState) customerId = window.AnexosState.idCliente;
    if (!saleId && window.AnexosState && window.AnexosState.activeContract) saleId = window.AnexosState.activeContract.id;
    if (!saleId && typeof AppState !== 'undefined' && AppState.sales && AppState.sales.length > 0) saleId = AppState.sales[0].id;
    
    if (!customerId) return alert('Cliente não selecionado!');
    
    let contractNumber = saleId;
    if (window.AnexosState && window.AnexosState.activeContract) {
        contractNumber = window.AnexosState.activeContract.contractNumber || window.AnexosState.activeContract.id || saleId;
    }

    try {
        // customer_id é texto no Supabase: uma consulta só (antes, texto e número).
        const snapshot = await window.DadosEngenharia.tabela('construction_checks')
            .listar({ filtros: [['customer_id', 'eq', String(customerId)]] });
        
        let validIdsStr = Array.from(new Set([String(contractNumber), String(saleId)])).join(', ');
        if (window.AnexosState && window.AnexosState.activeContract) {
            validIdsStr += ' (billId: ' + window.AnexosState.activeContract.receivableBillId + ')';
        }

        const debugInfo = snapshot.map(s => `ID_VISTORIA: ${s.id} | CONTRACT_ID_DB: ${s.contractId}`).join('\n');
        alert(`DEBUG VISTORIAS:\n\nCustomerId: ${customerId}\nSaleId esperado: ${saleId}\nValidIds na Busca: ${validIdsStr}\n\nVistorias no Banco para este cliente:\n${debugInfo}`);
    } catch(e) {
        alert('Erro ao depurar: ' + e.message);
    }
};

/* 13/12/2026: bloco "Classificação do lote" na aba Construção da ficha: a mesma regra da fila de cobrança
   (vistoria de campo > marcação manual > satélite > verificação da cobrança), em js/engenharia/construcao-regra.js. */
window.construcaoClassifBloco = async function(container) {
    try {
        const billId = window._construcaoBillId;
        if (!container || !billId || !window.sb || !window.ConstrucaoRegra) return;
        const r = await window.sb.from("estoque_comercial").select("enterprise_id, name").eq("receivable_bill_id", billId).limit(1);
        const lote = r && r.data && r.data[0];
        if (!lote) return;
        let classif = window._filaSignals && window._filaSignals.classif;
        if (!classif || !Object.keys(classif).length) {
            const resp = await fetch("/api/financiamento-potencial", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "grupos" }) });
            classif = resp.ok ? (((await resp.json()) || {}).grupos || {}) : {};
        }
        if (String(window._construcaoBillId) !== String(billId)) return;
        const R = window.ConstrucaoRegra;
        const c = classif[R.chave(lote.enterprise_id, lote.name)] || null;
        const cores = { construcao: ["#ecfdf5", "#16a34a", "#166534"], sem_construcao: ["#f8fafc", "#94a3b8", "#334155"], quente: ["#fff7ed", "#fb923c", "#9a3412"], confirmar: ["#fefce8", "#facc15", "#854d0e"] };
        const g = c ? c[0] : "";
        const cor = cores[g] || cores.confirmar;
        const esc = (t) => String(t || "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
        const selo = c ? (R.NOME_GRUPO[g] || g) : "Sem classificação";
        const fonte = c ? R.textoFonte(c) : "O lote ainda não foi analisado em Financiamentos em potencial.";
        const antigo = document.getElementById("construcao-classif");
        if (antigo) antigo.remove();
        const div = document.createElement("div");
        div.id = "construcao-classif";
        div.style.cssText = "display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 12px;padding:10px 14px;border-radius:10px;border:1px solid " + cor[1] + ";background:" + cor[0] + ";";
        div.innerHTML = '<strong style="color:#105436;">Classificação do lote ' + esc(lote.name) + '</strong>'
            + '<span style="padding:2px 10px;border-radius:999px;background:#fff;border:1px solid ' + cor[1] + ';color:' + cor[2] + ';font-weight:700;font-size:.85rem;">' + esc(selo) + '</span>'
            + '<span style="color:#475569;font-size:.85rem;">' + esc(fonte) + '</span>'
            + '<a href="#" style="margin-left:auto;font-size:.85rem;" onclick="switchTab(\'financiamento-potencial\', \'Financiamentos em potencial\');return false;">Abrir em Financiamentos em potencial</a>';
        container.parentNode.insertBefore(div, container);
    } catch (e) {
        console.warn("[Construção] classificação do lote:", e);
    }
};
