const CentrosCustoState = {
  costCenters: [],
  companies: [],
  customFields: {},
  loading: false,
  selectedFilterIds: [],
  companyIds: [],
  empOpen: false,
  empQuery: "",
  ccOpen: false,
  ccQuery: "",
  somenteParceiros: false,
  contasPorEmpresa: {},
  tiposCc: [
    'Loteamento Aberto', 'Loteamento Fechado', 'Incorporação', 'Frota',
    'Corporativo', 'Diretoria', 'Sócios', 'Contrapartida'
  ]
};
window.CentrosCustoState = CentrosCustoState;

const CentrosCustoApp = {
  /** Centros 9xxxx são veículos (Frota). Os de sócios vêm da lista conferida pelo financeiro. */
  /** Texto do {{REGISTRO_IMOVEL}} na autorização de escritura, pela coluna da planilha. */
  REGISTRO_IMOVEL_SEMENTE: {
    "100": "registrado",
    "10100": "registrado sob o nº R2-8.515, em 08/09/1997, no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da firma Empreendimentos Imobiliários Chácara Moura Leite, inscrita no CGC/MF sob o nº 01.610.787/0001-76",
    "10200": "registrado sob o nº R4-8.809, em 29/12/1997, no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da firma Empreendimentos Imobiliários Chácara Moura Leite, inscrita no CNPJ sob o nº 01.610.787/0001-76",
    "10300": "registrado sob o nº R4-9.224, em 04/10/1999, no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da firma Empreendimentos Imobiliários Chácara Moura Leite, inscrita no CNPJ sob o nº 01.610.787/0001-76",
    "10400": "registrado sob o nº R0 3-6.229 em 27/11/2004 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "10500": "registrado sob o nº 10.309 em 03/01/2005 no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "10600": "registrado sob o nº 10.308 em 06/06/2007 no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "10700": "registrado sob o nº 10.745 em 03/01/2005 no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "10800": "registrado sob o nº R01 6.865 em 24/03/2008 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "10900": "registrado sob o nº R02/7.316 em 24/03/2008 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11000": "registrado sob o nº 10.300 em 09/05/2007 no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78 - Desmembramentos",
    "11100": "registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11300": "registrado sob o nº R15- 9.760 em 29/07/2009 no Cartório de Registro de Imóveis e Anexos Piraju/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11400": "registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11500": "registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11600": "registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11700": "registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11800": "registrado sob o nº R2- 6.912 em 28/03/2008 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "11900": "registrado sob o nº R2- 7.403 em 14/08/2010 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "12000": "registrado sob o nº R6- 7.107 em 16/11/2011 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "12100": "registrado sob o nº R-01/ 7.577 em 09/06/2011 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "12200": "registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "12300": "registrado sob o nº R6- 26.117 em 28/10/2011 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade de Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "12400": "registrado sob o nº R.2-9.233 em 20/03/2015 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "12500": "registrado sob o nº R6- 27.301 em 28/10/2011 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade de Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "12600": "registrado sob o nº R5- 30.202 em 09/12/2014 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "12700": "registrado sob o nº R2- 36.540 em 27/12/2017 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "12800": "registrado sob o nº R6- 9.586 em 27/08/2019 no Cartório de Registro de Imóveis da Comarca de Fartura/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "12900": "registrado sob o nº R3 12.491 em 03/01/2005 no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa T.L.M. Participações e Empreendimentos, inscrita no CNPJ sob o nº 02.983.678/0001-67",
    "12901": "registrado sob o nº R3 12.491 em 03/01/2005 no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa T.L.M. Participações e Empreendimentos, inscrita no CNPJ sob o nº 02.983.678/0001-67",
    "13000": "registrado sob o nº R1-303 em 24/05/2010 no 1º Cartório de Registro de Imóveis da Ipaussu/SP, de propriedade da empresa T.L.M. Participações e Empreendimentos, inscrita no CNPJ sob o nº 02.983.678/0001-67",
    "13001": "registrado sob o nº R1-303 em 24/05/2010 no 1º Cartório de Registro de Imóveis da Ipaussu/SP, de propriedade da empresa T.L.M. Participações e Empreendimentos, inscrita no CNPJ sob o nº 02.983.678/0001-67",
    "13100": "registrado sob o nº R.02-25.806 em 10/08/2015 no Cartório de Registro de Imóveis e Anexos Piraju/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Tadeu Lemos de Moura Leite, inscrito no CPF sob o nº 386.497.728-20; e Carolina Aparecida de Almeida Moura Leite, inscrita no CPF sob o nº 170.324.868-60",
    "13101": "registrado sob o nº R.02-25.806 em 10/08/2015 no Cartório de Registro de Imóveis e Anexos Piraju/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Tadeu Lemos de Moura Leite, inscrito no CPF sob o nº 386.497.728-20; e Carolina Aparecida de Almeida Moura Leite, inscrita no CPF sob o nº 170.324.868-60",
    "13200": "registrado sob o nº R.14-12.278 em 13/09/2016 no Cartório de Registro de Imóveis e Anexos da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Tadeu Lemos de Moura Leite, inscrito no CPF sob o nº 386.497.728-20",
    "13201": "registrado sob o nº R.14-12.278 em 13/09/2016 no Cartório de Registro de Imóveis e Anexos da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Tadeu Lemos de Moura Leite, inscrito no CPF sob o nº 386.497.728-20",
    "13299": "registrado sob o nº R.14-12.278 em 13/09/2016 no Cartório de Registro de Imóveis e Anexos da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Tadeu Lemos de Moura Leite, inscrito no CPF sob o nº 386.497.728-20",
    "13300": "registrado sob o nº R6- 27.301 em 28/10/2011 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade de Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13301": "registrado sob o nº R6- 27.301 em 28/10/2011 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade de Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13400": "registrado sob o nº R6- 26.117 em 28/10/2011 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade de Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13401": "registrado sob o nº R6- 26.117 em 28/10/2011 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade de Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13500": "registrado sob o nº R5- 30.202 em 09/12/2014 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13501": "registrado sob o nº R5- 30.202 em 09/12/2014 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13600": "registrado sob o nº R2- 36.540 em 27/12/2017 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "13601": "registrado sob o nº R2- 36.540 em 27/12/2017 no C.R.I. 1º Oficial de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78; Livia Tavares Padovan Ghelardi, inscrita no CPF sob o nº 198.215.568-09; e Alexandre Ghelardi, inscrito no CPF sob o nº 850.924.368-91",
    "14100": "Registrado sob o nº R3 - 39.547 em 06/12/2021 no 1º Cartório de Registro de Imóveis da Comarca de Botucatu/SP, de propriedade da empresa Moura Leite Desenvolvimento & Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78",
    "14201": "registrado sob o nº R.5- 37.722 em 25/08/2020 do Oficial de Registro de Imóveis de São Roque/SP de propriedade de GAP EMPREENDIMENTOS IMOBILIÁRIOS SPE LTDA, inscrita no CNPJ/ME sob o nº 22.800.509/0001-51 e NIRE 35229255671, com sede e foro na cidade e comarca de Barueri, Estado de São Paulo, na Rua Caldas Novas, 50, conjunto 125, bairro Bethaville I",
    "14202": "registrado sob o nº R.5- 37.722 em 25/08/2020 do Oficial de Registro de Imóveis de São Roque/SP de propriedade de GAP EMPREENDIMENTOS IMOBILIÁRIOS SPE LTDA, inscrita no CNPJ/ME sob o nº 22.800.509/0001-51 e NIRE 35229255671, com sede e foro na cidade e comarca de Barueri, Estado de São Paulo, na Rua Caldas Novas, 50, conjunto 125, bairro Bethaville I"
  },

  RECLASSIFICAR: [
    { tipo: 'Frota', marca: 'frota_9', casa: (id) => id.startsWith('9') },
    {
      tipo: 'Sócios',
      marca: 'socios_7',
      casa: (id) => [
        '70101', '70102', '70103',
        '70301', '70302', '70303', '70304',
        '70401', '70402', '70403',
        '70601', '70602', '70603',
        '71201', '71202', '71203', '71204',
        '71301', '71302', '71303', '71304', '71305', '71306', '71307',
        '71308', '71309', '71310', '71311', '71312', '71313', '71314'
      ].includes(id)
    }
  ],

  async loadData(forceRefresh = false) {
    CentrosCustoState.loading = true;
    this.render();

    try {
      const host = (window.location.hostname === "" || window.location.hostname === "127.0.0.1") ? "localhost" : window.location.hostname;
      const port = 3000;
      
      const localCustom = localStorage.getItem('crm_centros_custo_custom');
      if (localCustom) {
        try {
          CentrosCustoState.customFields = (typeof window.parseCentrosCustoCustomMap === "function")
            ? window.parseCentrosCustoCustomMap(localCustom)
            : (JSON.parse(localCustom) || {});
        } catch(e) { console.error("Erro ao ler customFields", e); }
      }

      const localTipos = localStorage.getItem('crm_centros_custo_tipos');
      if (localTipos) {
        try {
          CentrosCustoState.tiposCc = JSON.parse(localTipos);
        } catch(e) {}
      }
      if (!CentrosCustoState.tiposCc.includes('Incorporação')) {
        CentrosCustoState.tiposCc.push('Incorporação');
      }
      this.ordenarTipos();

      // Fetch Cost Centers
      let ccList = await SiengeApiService.getCostCenters(forceRefresh);
      ccList.sort((a, b) => a.id - b.id);
      CentrosCustoState.costCenters = ccList;
      
      let customFieldsChanged = false;
      let reclassificou = false;
      let semeouRegistro = false;
      let semeouIndexador = false;
      ccList.forEach(cc => {
          const idStr = String(cc.id);
          if (!CentrosCustoState.customFields[cc.id]) {
              CentrosCustoState.customFields[cc.id] = { cc_id: cc.id };
          }
          
          const custom = CentrosCustoState.customFields[cc.id];
          
          if (idStr === "14304" && String(custom.tipo_cc || "") === "Loteamento Fechado" && !custom.morada_ipes_aberto) {
              custom.tipo_cc = "Loteamento Aberto";
              custom.associacao_nome = "";
              custom.morada_ipes_aberto = 1;
              custom.updatedAt = Date.now();
              customFieldsChanged = true;
              reclassificou = true;
          }
          if (!custom.tipo_cc) {
              if (idStr.startsWith('1')) {
                  custom.tipo_cc = 'Loteamento Aberto';
                  custom.imposto_pago_empresa = true;
                  custom.perc_ml = 100;
                  custom.perc_terrenista = 0;
                  customFieldsChanged = true;
              } else if (idStr.startsWith('6') || idStr.startsWith('7')) {
                  custom.tipo_cc = 'Corporativo';
                  custom.perc_ml = 100;
                  customFieldsChanged = true;
              } else if (idStr.startsWith('9')) {
                  custom.tipo_cc = 'Frota';
                  custom.perc_ml = 100;
                  customFieldsChanged = true;
              }
          }
          // Reclassificação feita uma vez por centro; depois vale o que o usuário salvar.
          this.RECLASSIFICAR.forEach((r) => {
              if (custom[r.marca] || !r.casa(idStr)) return;
              custom.tipo_cc = r.tipo;
              custom[r.marca] = 1;
              custom.updatedAt = Date.now();
              customFieldsChanged = true;
              reclassificou = true;
          });
          if (this.isParceiro(cc) && custom.imposto_pago_empresa) {
              custom.imposto_pago_empresa = false;
              customFieldsChanged = true;
          }
          const semente = this.REGISTRO_IMOVEL_SEMENTE[idStr] || this.REGISTRO_IMOVEL_SEMENTE[String(parseInt(idStr, 10))];
          const registroAtual = String(custom.registro_imovel || "").trim();
          const registroVazio = !registroAtual || /^registrado$/i.test(registroAtual);
          if (semente && registroVazio && registroAtual !== semente) {
              custom.registro_imovel = semente;
              custom.updatedAt = Date.now();
              customFieldsChanged = true;
              semeouRegistro = true;
          }
          const padraoObra = this.indexadorPadraoDe(idStr);
          if (padraoObra && !Object.prototype.hasOwnProperty.call(custom, "indexador_padrao")) {
              custom.indexador_padrao = padraoObra;
              custom.updatedAt = Date.now();
              customFieldsChanged = true;
              semeouIndexador = true;
          }
      });
      
      if (customFieldsChanged) {
          this.gravarLocal(JSON.stringify(CentrosCustoState.customFields));
      }
      if ((reclassificou || semeouRegistro || semeouIndexador) && typeof window.persistCentrosCustoCustomToFirebase === "function") {
          window.persistCentrosCustoCustomToFirebase().catch((e) => console.warn("[CentrosCusto] parametrização na nuvem:", e));
      }
      
      // Load companies
      CentrosCustoState.companies = await SiengeApiService.getCompanies();
      await this.carregarContasParceria({ enviarLocais: true });

    } catch (e) {
      console.error(e);
      alert("Erro ao carregar centros de custo: " + e.message);
    } finally {
      CentrosCustoState.loading = false;
      this.render();
    }
  },

  addFilter(id) {
    if (!CentrosCustoState.selectedFilterIds.includes(id)) {
        CentrosCustoState.selectedFilterIds.push(id);
        this.render();
    }
  },

  removeFilter(id) {
    CentrosCustoState.selectedFilterIds = CentrosCustoState.selectedFilterIds.filter(fid => fid !== id);
    this.render();
  },

  /** Rateio Moura Leite + Terrenista fecha em 100%: o campo digitado completa o outro. */
  completarRateio(id, origem) {
    const el = document.getElementById(`edit-perc-${origem}-${id}`);
    const outro = document.getElementById(`edit-perc-${origem === 'ml' ? 'terrenista' : 'ml'}-${id}`);
    if (!el || !outro) return;
    const txt = String(el.value || '').trim();
    if (txt === '') return;
    let v = parseFloat(txt);
    if (!Number.isFinite(v)) return;
    if (v > 100) { v = 100; el.value = '100'; }
    if (v < 0) { v = 0; el.value = '0'; }
    outro.value = String(Number((100 - v).toFixed(2)));
  },

  async saveCustom(id) {
    const key = String(id);
    const percMl = parseFloat(document.getElementById(`edit-perc-ml-${id}`).value) || 0;
    const percTerr = parseFloat(document.getElementById(`edit-perc-terrenista-${id}`).value) || 0;
    const par = this.parDoRateio(CentrosCustoState.costCenters.find(c => String(c.id) === key));
    if (par) {
      const v = par.papel === 'ml' ? percMl : percTerr;
      if (v < 0 || v > 100) {
        alert(`O percentual ${par.papel === 'ml' ? 'da Moura Leite' : 'do terrenista'} precisa ficar entre 0% e 100%.`);
        return;
      }
    } else if ((percMl || percTerr) && Math.abs(percMl + percTerr - 100) > 0.009) {
      alert(`O rateio precisa totalizar 100%. Hoje está em ${Number((percMl + percTerr).toFixed(2)).toLocaleString('pt-BR')}% (Moura Leite ${percMl.toLocaleString('pt-BR')}% + Terrenista ${percTerr.toLocaleString('pt-BR')}%).`);
      return;
    }
    const custom = Object.assign(
      {},
      CentrosCustoState.customFields[id] || CentrosCustoState.customFields[key] || { cc_id: key }
    );
    
    custom.valor_vgv = parseFloat(document.getElementById(`edit-vgv-${id}`).value) || 0;
    // 13/12/2026: % de marketing e % comercial do budget (VGV × %). Vazio = sem verba configurada aqui.
    const pctCampo = (el) => {
      const t = String(el ? el.value : '').trim().replace(',', '.');
      if (t === '') return null;
      const n = Number(t);
      return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 1000) / 1000)) : null;
    };
    const pMkt = pctCampo(document.getElementById(`edit-perc-mkt-${id}`));
    const pCom = pctCampo(document.getElementById(`edit-perc-comercial-${id}`));
    if (pMkt == null) delete custom.perc_mkt; else custom.perc_mkt = pMkt;
    if (pCom == null) delete custom.perc_comercial; else custom.perc_comercial = pCom;
    custom.perc_ml = percMl;
    custom.perc_terrenista = percTerr;
    if (par) {
      const parKey = String(par.outro.id);
      const outro = Object.assign({}, this.customOf(parKey), { cc_id: parKey, updatedAt: Date.now() });
      const v = par.papel === 'ml' ? percMl : percTerr;
      if (par.papel === 'ml') {
        custom.perc_terrenista = 0;
        outro.perc_ml = 0;
        if (v > 0) outro.perc_terrenista = Number((100 - v).toFixed(2));
      } else {
        custom.perc_ml = 0;
        outro.perc_terrenista = 0;
        if (v > 0) outro.perc_ml = Number((100 - v).toFixed(2));
      }
      CentrosCustoState.customFields[parKey] = outro;
      CentrosCustoState.customFields[par.outro.id] = outro;
    }
    const tipoCcEl = document.getElementById(`edit-tipo-cc-${id}`);
    if (tipoCcEl) custom.tipo_cc = tipoCcEl.value;
    const assocEl = document.getElementById(`edit-assoc-nome-${id}`);
    if (String(custom.tipo_cc || "") === "Loteamento Fechado") {
      custom.associacao_nome = assocEl ? String(assocEl.value || "").trim() : "";
      if (custom.associacao_nome) this.propagarLoteamentoFechado(id, custom);
    } else {
      custom.associacao_nome = "";
    }

    const cc = CentrosCustoState.costCenters.find(c => String(c.id) === key);
    const impostoPagoEl = document.getElementById(`edit-imposto-pago-${id}`);
    if (impostoPagoEl) custom.imposto_pago_empresa = this.isParceiro(cc) ? false : impostoPagoEl.checked;

    const suspensivaAtivaEl = document.getElementById(`edit-suspensiva-ativa-${id}`);
    if (suspensivaAtivaEl) custom.clausula_suspensiva_ativa = suspensivaAtivaEl.checked;

    const suspensivaDiasEl = document.getElementById(`edit-suspensiva-dias-${id}`);
    if (suspensivaDiasEl) {
      const wasDisabled = !!suspensivaDiasEl.disabled;
      if (wasDisabled) suspensivaDiasEl.disabled = false;
      const n = parseInt(String(suspensivaDiasEl.value || "").trim(), 10);
      custom.clausula_suspensiva_dias = (Number.isFinite(n) && n > 0) ? n : 30;
      if (wasDisabled) suspensivaDiasEl.disabled = true;
    }
    const registroEl = document.getElementById(`edit-registro-imovel-${id}`);
    if (registroEl) custom.registro_imovel = String(registroEl.value || "").trim();
    const idxEl = document.getElementById(`edit-indexador-${id}`);
    if (idxEl) {
      custom.indexador_padrao = this.normalizarIndexador(idxEl.value);
      this.propagarIndexador(id, custom.indexador_padrao);
    }
    const contaEl = document.getElementById(`edit-conta-parceria-${id}`);
    let contaNova;
    // Só mexe na conta quando o usuário trocou a seleção; salvar outros campos não apaga a conta.
    if (contaEl && contaEl.dataset.loaded === "1" && contaEl.value !== (contaEl.dataset.inicial || "")) {
      const contas = CentrosCustoState.contasPorEmpresa[String(cc && (cc.idCompany || cc.companyId))] || [];
      const picked = contas.find(a => a.key === contaEl.value);
      contaNova = picked ? { id: picked.id, numero: picked.numero, nome: picked.nome, banco: picked.banco, agencia: picked.agencia } : null;
      custom.conta_parceria = contaNova;
      custom.conta_parceria_at = Date.now();
    }
    custom.updatedAt = Date.now();
    custom.cc_id = key;

    const isIncorp = String(custom.tipo_cc || '') === 'Incorporação';
    const lotesPropriosEl = document.getElementById(`edit-incorp-lotes-proprios-${id}`);
    custom.incorporacao_lotes_proprios = isIncorp && !!(lotesPropriosEl && lotesPropriosEl.checked);
    const lotesTipoEl = document.querySelector(`input[name="edit-incorp-lotes-tipo-${id}"]:checked`);
    custom.incorporacao_lotes_tipo = (isIncorp && custom.incorporacao_lotes_proprios && lotesTipoEl)
      ? lotesTipoEl.value
      : '';
    if (isIncorp && custom.incorporacao_lotes_proprios) {
      const checks = document.querySelectorAll(`.edit-incorp-excecao-${id}:checked`);
      custom.incorporacao_lotes_excecao = Array.from(checks).map((chk) => ({
        id: chk.getAttribute('data-unit-id') || '',
        name: chk.getAttribute('data-unit-name') || chk.value || ''
      })).filter((x) => x.name);
    } else {
      custom.incorporacao_lotes_excecao = [];
    }

    CentrosCustoState.customFields[key] = custom;
    CentrosCustoState.customFields[id] = custom;
    this.gravarLocal(JSON.stringify(CentrosCustoState.customFields));

    if (contaNova !== undefined) {
      let gravouNuvem = false;
      try {
        custom.conta_parceria_at = await this.gravarContaParceria(key, contaNova);
        gravouNuvem = true;
      } catch (e) {
        console.error("[CentrosCusto] gravar conta de parceria", e);
        alert("Não consegui gravar a conta de parceria na nuvem (" + (e.message || e) + "). Tente salvar de novo.");
      }
      if (gravouNuvem) {
        CentrosCustoState.customFields[key] = custom;
        this.gravarLocal(JSON.stringify(CentrosCustoState.customFields));
      }
    }
    this.closeModal();
    this._ultimoSalvo = key;
    this.render();
    this.refreshCobrancaViews();
    if (typeof window.persistCentrosCustoCustomToFirebase === "function") {
      window.persistCentrosCustoCustomToFirebase().catch((e) => {
        console.warn("[CentrosCusto] persist nuvem:", e);
      });
    } else if (window.forceUploadLocalConfig) {
      window.forceUploadLocalConfig(true).catch(() => {});
    }
  },

  refreshCobrancaViews() {
    try {
      if (window.AppState) window.AppState.dashboardRendered = false;
      const zeroPane = document.getElementById("tab-zeropaid");
      const zeroVisible = zeroPane && (zeroPane.classList.contains("active") || (zeroPane.style && String(zeroPane.style.display).indexOf("block") >= 0));
      if (zeroVisible && typeof loadZeroPaidTab === "function") loadZeroPaidTab();
      if (typeof loadDashboardData === "function" && document.getElementById("tab-dashboard")) {
        const dash = document.getElementById("tab-dashboard");
        const dashVisible = dash && (dash.classList.contains("active") || (dash.style && String(dash.style.display).indexOf("block") >= 0));
        if (dashVisible) loadDashboardData();
      }
    } catch (e) {}
  },

  customOf(id) {
    const map = CentrosCustoState.customFields || {};
    return map[id] || map[String(id)] || {};
  },

  registroImovelDe(id) {
    const key = String(id == null ? "" : id).trim();
    const num = String(parseInt(key, 10));
    const custom = this.customOf(key);
    const salvo = String((custom && custom.registro_imovel) || "").trim();
    const semente = this.REGISTRO_IMOVEL_SEMENTE[key] || this.REGISTRO_IMOVEL_SEMENTE[num] || "";
    if (salvo && !/^registrado$/i.test(salvo)) return salvo;
    return semente || salvo;
  },

  /** CC Corporativo não segue a regra de parceria, mesmo com "parceiro/parceria" no nome. */
  isCorporativo(cc) {
    return !!cc && String(this.customOf(cc.id).tipo_cc || "") === "Corporativo";
  },

  isParceiro(cc) {
    return /parce(ir|ri)/i.test(String((cc && cc.name) || "")) && !this.isCorporativo(cc);
  },

  escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  /**
   * Obra com CC exclusivo da Moura Leite (14000) e CC exclusivo do parceiro (14001):
   * o % Moura Leite fica no CC da obra, o % Terrenista no de parceria, e os dois somam 100%.
   * Só forma par dentro da mesma empresa: obra que virou SPE mantém o CC antigo (ex.: 14200 na empresa 1) fora do par.
   */
  parDoRateio(cc) {
    if (!cc) return null;
    const id = String(cc.id);
    const obra = id.slice(0, -2);
    if (!obra) return null;
    const empresa = (c) => String((c && (c.idCompany || c.companyId)) || "");
    const mesmos = (CentrosCustoState.costCenters || []).filter(c => String(c.id).slice(0, -2) === obra && String(c.id) !== id && empresa(c) === empresa(cc));
    const baseDe = (lista) => lista.find(c => String(c.id) === obra + "00" && !this.isParceiro(c)) || lista.find(c => !this.isParceiro(c));
    if (this.isParceiro(cc)) {
      const base = baseDe(mesmos);
      return base ? { papel: "parceiro", outro: base } : null;
    }
    const parc = mesmos.find(c => this.isParceiro(c));
    const base = baseDe(mesmos.concat([cc]).sort((a, b) => Number(a.id) - Number(b.id)));
    return parc && base && String(base.id) === id ? { papel: "ml", outro: parc } : null;
  },

  contaLabel(c) {
    if (!c) return "";
    return [c.banco ? "Banco " + c.banco : "", c.agencia ? "Ag. " + c.agencia : "", c.numero ? "C/C " + c.numero : "", c.nome || ""]
      .filter(Boolean).join(" · ");
  },

  /* Caches que o próprio Integra refaz; a fila do dia (crm_daily_queue_cache_v5) não entra. */
  CACHES_DESCARTAVEIS: [
    "crm_geocache", "crm_estoque_posicao_v1", "crm_obra_vgv_cache", "crm_plano_reembolsaveis_cache", "crm_broker_names_v1",
    "crm_daily_queue_cache_v4", "crm_daily_queue_cache_v3", "crm_daily_queue_cache_v2"
  ],

  /* Cópia local dos campos do CC. Com o armazenamento do navegador cheio, apaga caches refazíveis e tenta de novo. */
  gravarLocal(json) {
    const gravar = () => {
      const orig = window._originalSetItem;
      if (typeof orig === "function") orig.call(localStorage, "crm_centros_custo_custom", json);
      else localStorage.setItem("crm_centros_custo_custom", json);
    };
    try {
      gravar();
      return true;
    } catch (e) {
      if (!/quota|exceeded/i.test(String((e && (e.name + " " + e.message)) || e))) {
        console.warn("[CentrosCusto] cópia local", e);
        return false;
      }
    }
    for (const k of this.CACHES_DESCARTAVEIS) {
      try { localStorage.removeItem(k); } catch (e) {}
      try {
        gravar();
        return true;
      } catch (e) {}
    }
    console.warn("[CentrosCusto] armazenamento do navegador cheio; os campos do CC ficam só na nuvem");
    return false;
  },

  /* Conta de parceria: um documento por centro de custo em cc_conta_parceria (fonte da verdade). */
  CONTA_COLLECTION: "cc_conta_parceria",

  usuarioAtual() {
    try {
      const u = window.MouraAuth && MouraAuth.getCurrentUser && MouraAuth.getCurrentUser();
      return (u && (u.name || u.email)) || "";
    } catch (e) {
      return "";
    }
  },

  async gravarContaParceria(ccId, conta) {
    if (!window.DadosFinanceiro) throw new Error("Supabase indisponível.");
    const limpa = conta ? JSON.parse(JSON.stringify({
      id: conta.id || "", numero: conta.numero || "", nome: conta.nome || "", banco: conta.banco || "", agencia: conta.agencia || ""
    })) : null;
    // cc_conta_parceria no Supabase: devolve o updatedAt gravado (ms; o gatilho usa o horário do servidor).
    return window.DadosFinanceiro.gravarContaParceria(ccId, limpa, this.usuarioAtual());
  },

  /** Lê as contas do Supabase (cc_conta_parceria) e aplica no mapa local; envia as que só existem neste navegador. */
  async carregarContasParceria(opts) {
    if (!window.DadosFinanceiro) return {};
    let remoto = {};
    try {
      const lista = await window.DadosFinanceiro.tabela(this.CONTA_COLLECTION).listar();
      lista.forEach((d) => { const id = String(d.id); const o = Object.assign({}, d); delete o.id; remoto[id] = o; });
    } catch (e) {
      console.warn("[CentrosCusto] contas de parceria no Supabase:", e);
      return {};
    }
    const parse = window.parseCentrosCustoCustomMap || ((r) => { try { return JSON.parse(r || "{}") || {}; } catch (e) { return {}; } });
    const map = parse(localStorage.getItem("crm_centros_custo_custom") || "{}");
    const mem = CentrosCustoState.customFields || {};
    let mudou = false;
    const aplicar = (alvo, id, r) => {
      const rec = alvo[id] || (alvo[id] = { cc_id: id });
      if (Number(r.updatedAt || 0) < Number(rec.conta_parceria_at || 0)) return false;
      const antes = JSON.stringify(rec.conta_parceria || null);
      rec.conta_parceria = r.conta || null;
      rec.conta_parceria_at = Number(r.updatedAt) || Date.now();
      return antes !== JSON.stringify(rec.conta_parceria);
    };
    Object.keys(remoto).forEach((id) => {
      if (aplicar(map, id, remoto[id])) mudou = true;
      if (mem !== map) aplicar(mem, id, remoto[id]);
    });
    if (mudou) this.gravarLocal(JSON.stringify(map));
    if (opts && opts.enviarLocais) {
      const pendentes = Object.keys(map).filter((id) => {
        const c = map[id] && map[id].conta_parceria;
        return c && (c.id || c.numero) && !remoto[id];
      });
      for (const id of pendentes) {
        try {
          const at = await this.gravarContaParceria(id, map[id].conta_parceria);
          remoto[id] = { conta: map[id].conta_parceria, updatedAt: at };
        } catch (e) {
          console.warn("[CentrosCusto] envio da conta de parceria", id, e);
          break;
        }
      }
    }
    window._contasParceriaRemotas = remoto;
    return remoto;
  },

  async contasDaEmpresa(companyId) {
    const cid = String(companyId || "");
    if (!cid) return [];
    if (CentrosCustoState.contasPorEmpresa[cid]) return CentrosCustoState.contasPorEmpresa[cid];
    let list = [];
    try {
      const res = await SiengeApiService.getCheckingAccounts(cid);
      list = (res && res.results) || [];
    } catch (e) {
      console.warn("[CentrosCusto] contas correntes:", e);
    }
    const out = list.map(a => {
      const numero = String(a.accountNumber || a.number || a.checkingAccountNumber || "").trim();
      const id = a.id != null ? String(a.id) : (a.checkingAccountId != null ? String(a.checkingAccountId) : "");
      const bank = a.bank && typeof a.bank === "object" ? a.bank : {};
      return {
        key: id || numero,
        id,
        numero,
        nome: String(a.accountName || a.name || a.description || "").trim(),
        banco: String(a.bankNumber || a.bankCode || bank.id || bank.code || bank.number || a.bankId || "").trim(),
        agencia: String(a.agencyNumber || a.agency || a.bankBranch || bank.agency || "").trim()
      };
    }).filter(a => a.key);
    out.sort((a, b) => a.numero.localeCompare(b.numero, "pt-BR", { numeric: true }));
    CentrosCustoState.contasPorEmpresa[cid] = out;
    return out;
  },

  async loadContaParceriaSelect(id) {
    const sel = document.getElementById(`edit-conta-parceria-${id}`);
    if (!sel) return;
    const cc = CentrosCustoState.costCenters.find(c => String(c.id) === String(id));
    const companyId = cc && (cc.idCompany || cc.companyId);
    if (window.DadosFinanceiro) {
      try {
        const r = await window.DadosFinanceiro.tabela(this.CONTA_COLLECTION).obter(String(id));
        if (r) {
          const rec = CentrosCustoState.customFields[String(id)] || (CentrosCustoState.customFields[String(id)] = { cc_id: String(id) });
          if (Number(r.updatedAt || 0) >= Number(rec.conta_parceria_at || 0)) {
            rec.conta_parceria = r.conta || null;
            rec.conta_parceria_at = Number(r.updatedAt) || 0;
          }
        }
      } catch (e) {
        console.warn("[CentrosCusto] conta de parceria", id, e);
      }
    }
    const atual = (this.customOf(id).conta_parceria) || null;
    const contas = await this.contasDaEmpresa(companyId);
    const atualKey = atual ? (atual.id || atual.numero) : "";
    sel.dataset.inicial = atualKey;
    const extra = atual && !contas.some(a => a.key === atualKey)
      ? `<option value="${atualKey}" selected>${this.contaLabel(atual)} (não encontrada no Sienge)</option>`
      : "";
    sel.innerHTML = `<option value="">Nenhuma (paga pela conta padrão da empresa)</option>${extra}` +
      contas.map(a => `<option value="${a.key}" ${a.key === atualKey ? "selected" : ""}>${this.contaLabel(a)}</option>`).join("");
    if (!contas.length) {
      sel.insertAdjacentHTML("beforeend", `<option value="" disabled>Nenhuma conta corrente ativa encontrada na empresa ${companyId || "?"}</option>`);
    }
    sel.disabled = false;
    sel.dataset.loaded = "1";
  },

  /**
   * Indexador padrão da obra, informado pelo financeiro.
   * 17701 vale para 17702 e 17703: a obra é o código sem os dois últimos dígitos.
   */
  obrasDoIndexador() {
    if (this._obrasIdx) return this._obrasIdx;
    const map = {};
    const por = (nome, codigos) => codigos.forEach((n) => { map[String(n)] = nome; });
    const ipc = [];
    for (let n = 101; n <= 122; n++) ipc.push(n);
    por("IPC-DI", ipc.concat([124, 129, 130, 131, 132]));
    por("IGP-M", [123, 125, 126, 127, 128, 133, 134, 135, 136, 142]);
    por("IPCA", [137, 138, 139, 140, 141, 143, 145, 147, 148, 149, 153, 161, 177]);
    this._obrasIdx = map;
    return map;
  },

  padraoDaObra(obra) {
    return this.obrasDoIndexador()[String(obra || "")] || "";
  },

  normalizarIndexador(nome) {
    const u = String(nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!u) return "";
    if (u === "REAL") return "REAL";
    if (u.includes("IPCDI")) return "IPC-DI";
    if (u.includes("IGPM")) return "IGP-M";
    if (u.includes("IPCA")) return "IPCA";
    return "";
  },

  mapaCustom() {
    const mem = CentrosCustoState.customFields;
    if (mem && Object.keys(mem).length) return mem;
    try {
      const raw = localStorage.getItem("crm_centros_custo_custom");
      if (!raw) return mem || {};
      const parsed = (typeof window.parseCentrosCustoCustomMap === "function")
        ? window.parseCentrosCustoCustomMap(raw)
        : (JSON.parse(raw) || {});
      if (parsed && typeof parsed === "object") {
        CentrosCustoState.customFields = parsed;
        return parsed;
      }
    } catch (e) {}
    return mem || {};
  },

  /** Padrão gravado no centro, no irmão da mesma obra, ou na relação informada. Vazio se a obra foi limpa de propósito. */
  indexadorPadraoDe(id) {
    const key = String(id || "").replace(/\D/g, "");
    if (!key) return "";
    const map = this.mapaCustom();
    const direto = map[key] || map[String(Number(key))];
    if (direto && Object.prototype.hasOwnProperty.call(direto, "indexador_padrao")) {
      return this.normalizarIndexador(direto.indexador_padrao);
    }
    const obra = this.obraDe(key);
    const chaves = Object.keys(map);
    let viuFamilia = false;
    for (let i = 0; i < chaves.length; i++) {
      const rec = map[chaves[i]];
      if (!rec || this.obraDe(chaves[i]) !== obra || !Object.prototype.hasOwnProperty.call(rec, "indexador_padrao")) continue;
      viuFamilia = true;
      const n = this.normalizarIndexador(rec.indexador_padrao);
      if (n && n !== "REAL") return n;
    }
    if (viuFamilia) return "";
    return this.padraoDaObra(obra);
  },

  propagarIndexador(id, nome) {
    const valor = this.normalizarIndexador(nome);
    this.irmaosObra(id).forEach((c) => {
      const key = String(c.id);
      if (key === String(id)) return;
      const outro = Object.assign({}, this.customOf(key), {
        cc_id: key,
        indexador_padrao: valor,
        updatedAt: Date.now()
      });
      CentrosCustoState.customFields[key] = outro;
      CentrosCustoState.customFields[c.id] = outro;
    });
  },

  /** 17701, 17702 e 17703 são a mesma obra: o número é o código sem os dois últimos dígitos. */
  obraDe(id) {
    const s = String(id == null ? "" : id);
    return s.length > 2 ? s.slice(0, -2) : s;
  },

  irmaosObra(id) {
    const obra = this.obraDe(id);
    if (!obra) return [];
    const vistos = new Set();
    const lista = [];
    const add = (cc) => {
      if (!cc || cc.id == null) return;
      const key = String(cc.id);
      if (this.obraDe(key) !== obra || vistos.has(key)) return;
      vistos.add(key);
      lista.push(cc);
    };
    (CentrosCustoState.costCenters || []).forEach(add);
    Object.keys(CentrosCustoState.customFields || {}).forEach((key) => add({ id: key }));
    return lista.sort((a, b) => String(a.id).localeCompare(String(b.id), "pt-BR", { numeric: true }));
  },

  associacaoHerdada(id) {
    const propria = String(this.customOf(id).associacao_nome || "").trim();
    if (propria) return propria;
    const irmao = this.irmaosObra(id).find((c) => String(this.customOf(c.id).associacao_nome || "").trim());
    return irmao ? String(this.customOf(irmao.id).associacao_nome || "").trim() : "";
  },

  propagarLoteamentoFechado(id, custom) {
    const soltos = { "14304": 1, "14305": 1, "14703": 1, "14704": 1 };
    const origem = String(id || "").replace(/\D/g, "");
    this.irmaosObra(id).forEach((c) => {
      const dest = String(c.id || "").replace(/\D/g, "");
      if (dest === origem) return;
      if (soltos[origem] || soltos[dest]) return;
      const key = String(c.id);
      const outro = Object.assign({}, this.customOf(key), {
        cc_id: key,
        tipo_cc: "Loteamento Fechado",
        associacao_nome: custom.associacao_nome || "",
        updatedAt: Date.now()
      });
      CentrosCustoState.customFields[key] = outro;
      CentrosCustoState.customFields[c.id] = outro;
    });
  },

  syncIncorporacaoUi(id) {
    const tipoEl = document.getElementById(`edit-tipo-cc-${id}`);
    const panel = document.getElementById(`edit-incorp-panel-${id}`);
    const assoc = document.getElementById(`edit-assoc-panel-${id}`);
    const tipo = tipoEl ? String(tipoEl.value) : "";
    if (panel) {
      const isIncorp = tipo === "Incorporação";
      panel.style.display = isIncorp ? "block" : "none";
      if (isIncorp) this.syncIncorporacaoLotesSub(id);
    }
    if (assoc) assoc.style.display = tipo === "Loteamento Fechado" ? "block" : "none";
  },

  syncIncorporacaoLotesSub(id) {
    const onEl = document.getElementById(`edit-incorp-lotes-proprios-${id}`);
    const sub = document.getElementById(`edit-incorp-lotes-sub-${id}`);
    if (!sub) return;
    const on = !!(onEl && onEl.checked);
    sub.style.display = on ? 'block' : 'none';
    if (on) this.loadIncorporacaoUnitsList(id);
  },

  normalizeUnitKey(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  },

  async loadIncorporacaoUnitsList(id) {
    const listEl = document.getElementById(`edit-incorp-lotes-list-${id}`);
    const statusEl = document.getElementById(`edit-incorp-lotes-status-${id}`);
    if (!listEl) return;
    const custom = CentrosCustoState.customFields[id] || {};
    const selected = new Set(
      (Array.isArray(custom.incorporacao_lotes_excecao) ? custom.incorporacao_lotes_excecao : [])
        .map((x) => this.normalizeUnitKey(typeof x === 'string' ? x : (x && x.name)))
        .filter(Boolean)
    );
    if (listEl.dataset.loaded === String(id) && listEl.querySelectorAll('label').length) {
      return;
    }
    if (statusEl) statusEl.textContent = 'Carregando lotes do empreendimento...';
    listEl.innerHTML = `<div style="padding:12px;color:#64748b;font-size:0.8rem;">Buscando unidades no Sienge...</div>`;
    try {
      let units = [];
      if (window.EstoqueComercialApp && Array.isArray(EstoqueComercialApp.state && EstoqueComercialApp.state.units)) {
        units = EstoqueComercialApp.state.units
          .filter((u) => String(u.enterpriseId) === String(id))
          .map((u) => ({ id: u.id || u.unitId || '', name: u.name || u.unitName || '' }));
      }
      if (!units.length && typeof siengeFetchWithRetry === 'function') {
        const collected = [];
        let offset = 0;
        let hasMore = true;
        while (hasMore) {
          const path = `/units?limit=200&offset=${offset}&enterpriseId=${encodeURIComponent(id)}&additionalData=NONE`;
          const data = await siengeFetchWithRetry(path);
          const results = (data && data.results) || [];
          results.forEach((u) => collected.push({
            id: u.id != null ? String(u.id) : '',
            name: u.name || u.commercialName || `Unidade ${u.id || ''}`
          }));
          if (results.length < 200) hasMore = false;
          else offset += results.length;
          if (offset > 5000) break;
        }
        units = collected;
      }
      units = units
        .filter((u) => u && u.name)
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
      if (!units.length) {
        listEl.innerHTML = `<div style="padding:12px;color:#9a3412;font-size:0.8rem;">Nenhum lote encontrado para este empreendimento.</div>`;
        if (statusEl) statusEl.textContent = 'Sem lotes';
        return;
      }
      listEl.dataset.loaded = String(id);
      listEl.innerHTML = units.map((u) => {
        const key = this.normalizeUnitKey(u.name);
        const checked = selected.has(key) ? 'checked' : '';
        const safeName = String(u.name).replace(/"/g, '&quot;');
        return `
          <label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-bottom:1px solid #f1f5f9;font-size:0.8rem;cursor:pointer;">
            <input type="checkbox" class="edit-incorp-excecao-${id}" data-unit-id="${u.id}" data-unit-name="${safeName}" value="${safeName}" ${checked} style="width:15px;height:15px;accent-color:#105436;">
            <span>${u.name}</span>
          </label>`;
      }).join('');
      if (statusEl) statusEl.textContent = `${units.length} lote(s) · marque os que estão fora da incorporação (ainda notificam)`;
    } catch (e) {
      console.error('Erro ao carregar lotes Incorporação:', e);
      listEl.innerHTML = `<div style="padding:12px;color:#b91c1c;font-size:0.8rem;">Falha ao carregar lotes. Tente novamente.</div>`;
      if (statusEl) statusEl.textContent = 'Erro ao carregar';
    }
  },

  filterIncorporacaoLotes(id, q) {
    const listEl = document.getElementById(`edit-incorp-lotes-list-${id}`);
    if (!listEl) return;
    const needle = this.normalizeUnitKey(q);
    listEl.querySelectorAll('label').forEach((lab) => {
      const txt = this.normalizeUnitKey(lab.textContent);
      lab.style.display = (!needle || txt.includes(needle)) ? 'flex' : 'none';
    });
  },

  openEditModal(id) {
    const cc = CentrosCustoState.costCenters.find(c => c.id === id);
    if (!cc) return;
    
    const custom = CentrosCustoState.customFields[id]
      || CentrosCustoState.customFields[String(id)]
      || {};
    const vgv = custom.valor_vgv || 0;
    const perc_ml = custom.perc_ml || 0;
    const perc_terrenista = custom.perc_terrenista || 0;
    const tipo_cc = custom.tipo_cc || '';
    const imposto_pago = custom.imposto_pago_empresa === true;
    const suspensiva_ativa = custom.clausula_suspensiva_ativa === true;
    const storedDias = Number(custom.clausula_suspensiva_dias);
    const suspensiva_dias = (Number.isFinite(storedDias) && storedDias > 0)
      ? storedDias
      : ((typeof window.clausulaSuspensivaDias === "function") ? window.clausulaSuspensivaDias(custom) : 30);
    const incorpLotesProprios = custom.incorporacao_lotes_proprios === true;
    const incorpLotesTipo = custom.incorporacao_lotes_tipo || 'abertos';
    const showIncorp = tipo_cc === 'Incorporação';
    const showAssoc = tipo_cc === 'Loteamento Fechado';
    const assocNome = String(custom.associacao_nome || "").trim();
    const irmaos = this.irmaosObra(id).map((c) => String(c.id)).filter((x) => x !== String(id));
    const parceiro = this.isParceiro(cc);
    const registroImovel = String(custom.registro_imovel || this.registroImovelDe(id) || "");
    const par = this.parDoRateio(cc);
    const parCustom = par ? this.customOf(par.outro.id) : {};
    const fmtPct = (n) => String(Number((Number(n) || 0).toFixed(2)));
    let valorMl = perc_ml || '';
    let valorTerr = perc_terrenista || '';
    if (par && par.papel === 'ml') {
      const terrPar = Number(parCustom.perc_terrenista) || 0;
      valorTerr = perc_ml > 0 ? fmtPct(100 - perc_ml) : (terrPar ? fmtPct(terrPar) : '');
      if (!perc_ml && terrPar > 0 && terrPar < 100) valorMl = fmtPct(100 - terrPar);
    } else if (par && par.papel === 'parceiro') {
      const mlPar = Number(parCustom.perc_ml) || 0;
      valorMl = perc_terrenista > 0 ? fmtPct(100 - perc_terrenista) : (mlPar ? fmtPct(mlPar) : '');
      if (!perc_terrenista && mlPar > 0 && mlPar < 100) valorTerr = fmtPct(100 - mlPar);
    }
    const parRotulo = par ? `${par.outro.id} – ${par.outro.name || ''}` : '';
    const indexadorPadrao = this.normalizarIndexador(custom.indexador_padrao) || this.indexadorPadraoDe(id);
    const opcoesIndexador = ["IPC-DI", "IGP-M", "IPCA"].map((n) =>
      `<option value="${n}" ${indexadorPadrao === n ? "selected" : ""}>${n}</option>`
    ).join("");

    const modalHtml = `
      <div id="cc-modal-overlay" class="cce-overlay">
        <div class="cce-dialog">
          <div class="cce-head">
            <h3>Editar Centro de Custo: ${cc.id} - ${cc.name}</h3>
            <button type="button" class="btn btn-fechar" onclick="CentrosCustoApp.closeModal()">Fechar</button>
          </div>
          <div class="cce-body">
            <div class="cce-grid">
              <div>
                <label class="cce-label">Valor VGV (R$)</label>
                <input type="number" id="edit-vgv-${id}" class="form-control" step="0.01" value="${vgv}">
                ${(() => {
                  const obra = window.SiengeApiService && SiengeApiService.obraVgvCache ? SiengeApiService.obraVgvCache(id) : null;
                  const sienge = obra && obra.vgv > 0 ? ` VGV na obra (Sienge): ${obra.vgv.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.` : '';
                  return `<small class="cce-hint${vgv > 0 ? ' is-ok' : ''}">Vale o valor digitado aqui; vazio, usa o do Sienge.${sienge}</small>`;
                })()}
              </div>
              <div>
                <label class="cce-label">Budget: % de marketing e % comercial do VGV</label>
                <div style="display:flex;gap:8px;">
                  <input type="text" inputmode="decimal" id="edit-perc-mkt-${id}" class="form-control" placeholder="% MKT" value="${custom.perc_mkt != null && custom.perc_mkt !== '' ? String(custom.perc_mkt).replace('.', ',') : ''}" oninput="CentrosCustoApp.verbaBudget('${id}')" title="% de marketing">
                  <input type="text" inputmode="decimal" id="edit-perc-comercial-${id}" class="form-control" placeholder="% Comercial" value="${custom.perc_comercial != null && custom.perc_comercial !== '' ? String(custom.perc_comercial).replace('.', ',') : ''}" oninput="CentrosCustoApp.verbaBudget('${id}')" title="% comercial">
                </div>
                <small class="cce-hint" id="edit-verba-${id}">${this.verbaBudgetTxt(id, vgv, custom.perc_mkt, custom.perc_comercial)}</small>
              </div>
              <div>
                <label class="cce-label">Tipo de Centro de Custo</label>
                <div class="cce-tipo">
                  <select id="edit-tipo-cc-${id}" class="form-control" onchange="CentrosCustoApp.syncIncorporacaoUi(${id})">
                    <option value="">Selecione...</option>
                    ${CentrosCustoState.tiposCc.map(t => `<option value="${t}" ${tipo_cc === t ? 'selected' : ''}>${t}</option>`).join('')}
                  </select>
                  <button class="btn btn-outline" style="padding: 0 10px; height: 38px;" onclick="CentrosCustoApp.openManageTiposModal(${id})" title="Gerenciar Tipos">
                    <i data-lucide="settings" style="width: 16px;"></i>
                  </button>
                </div>
              </div>
              <div>
                <label class="cce-label" for="edit-indexador-${id}">Indexador padrão</label>
                <select id="edit-indexador-${id}" class="form-control">
                  <option value="">Selecione...</option>
                  ${opcoesIndexador}
                </select>
                <p class="cce-hint">Vale para esta obra${irmaos.length ? ` e para ${this.escHtml(irmaos.join(", "))}` : ""}. Na repactuação, o contrato pode usar este indexador ou REAL.</p>
              </div>
              <div>
                <label class="cce-label">Percentual Moura Leite (%)</label>
                <input type="number" id="edit-perc-ml-${id}" class="form-control" step="0.01" min="0" max="100" value="${valorMl}" ${par && par.papel === 'parceiro' ? 'disabled' : ''} oninput="CentrosCustoApp.completarRateio(${id}, 'ml')">
                ${par && par.papel === 'parceiro' ? `<small class="cce-hint">Fica no CC ${this.escHtml(parRotulo)}.</small>` : ''}
              </div>
              <div>
                <label class="cce-label">Percentual Terrenista (%)</label>
                <input type="number" id="edit-perc-terrenista-${id}" class="form-control" step="0.01" min="0" max="100" value="${valorTerr}" ${par && par.papel === 'ml' ? 'disabled' : ''} oninput="CentrosCustoApp.completarRateio(${id}, 'terrenista')">
                ${par && par.papel === 'ml' ? `<small class="cce-hint">Fica no CC ${this.escHtml(parRotulo)}.</small>` : ''}
              </div>
              <div>
                <label class="cce-label">Imposto</label>
                <div class="cce-check">
                  <input type="checkbox" id="edit-imposto-pago-${id}" ${parceiro ? "" : (imposto_pago ? "checked" : "")} ${parceiro ? "disabled" : ""} style="width: 16px; height: 16px;">
                  <label for="edit-imposto-pago-${id}">Imposto pago pela empresa?</label>
                </div>
                ${parceiro ? `<small class="cce-hint">Centro de custo de parceiro: o imposto fica por conta dele e não entra no recolhimento da empresa.</small>` : ""}
              </div>
            </div>
            <div id="edit-assoc-panel-${id}" style="display:${showAssoc ? 'block' : 'none'}; padding:14px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px;">
              <h4 style="margin:0 0 6px 0; color:#14532d; font-size:0.9rem;">Loteamento fechado</h4>
              <label for="edit-assoc-nome-${id}" style="display:block; font-weight:bold; margin-bottom:5px; font-size:0.85rem;">Nome da associação</label>
              <input type="text" id="edit-assoc-nome-${id}" class="form-control" value="${this.escHtml(assocNome)}" placeholder="" style="width:100%;box-sizing:border-box;min-height:48px;font-size:1rem;padding:12px 14px;">
              <p style="margin:8px 0 0; font-size:0.75rem; color:#166534; line-height:1.4;">
                Usado na adesão gerada junto com a cessão de direitos.
                ${irmaos.length ? `O mesmo tipo e o mesmo nome valem para os centros da obra ${this.escHtml(this.obraDe(id))}: ${this.escHtml(irmaos.join(", "))}.` : ""}
              </p>
            </div>
            ${par ? `<p class="cce-note">
              Centro de custo exclusivo ${par.papel === 'ml' ? 'da Moura Leite' : 'do parceiro'}: ele é 100% ${par.papel === 'ml' ? 'da Moura Leite' : 'do terrenista'}.
              O percentual aqui é a participação ${par.papel === 'ml' ? 'da Moura Leite' : 'do terrenista'} na obra. A outra parte fica no CC ${this.escHtml(parRotulo)} e é atualizada junto ao salvar, para a obra fechar 100%.
            </p>` : ''}

            <div id="edit-incorp-panel-${id}" style="display:${showIncorp ? 'block' : 'none'}; padding:14px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px;">
              <h4 style="margin:0 0 6px 0; color:#14532d; font-size:0.9rem;">Incorporação</h4>
              <p style="margin:0 0 12px 0; font-size:0.75rem; color:#166534; line-height:1.4;">
                Empreendimentos de incorporação não notificam prefeitura/associação sobre troca de compromissário,
                exceto vendas, distratos e cessões dos lotes marcados abaixo como fora da incorporação.
              </p>
              <div style="display:flex; align-items:center; gap:8px; margin-bottom:10px;">
                <input type="checkbox" id="edit-incorp-lotes-proprios-${id}" ${incorpLotesProprios ? 'checked' : ''} style="width:16px;height:16px;accent-color:#105436;" onchange="CentrosCustoApp.syncIncorporacaoLotesSub(${id})">
                <label for="edit-incorp-lotes-proprios-${id}" style="font-weight:700; font-size:0.85rem; cursor:pointer; color:#14532d;">Há lotes próprios neste empreendimento?</label>
              </div>
              <div id="edit-incorp-lotes-sub-${id}" style="display:${incorpLotesProprios ? 'block' : 'none'};">
                <div style="margin-bottom:12px;">
                  <div style="font-size:0.8rem; font-weight:700; color:#334155; margin-bottom:6px;">Esses lotes próprios são:</div>
                  <div style="display:flex; gap:16px; flex-wrap:wrap;">
                    <label style="display:flex; align-items:center; gap:6px; font-size:0.85rem; cursor:pointer;">
                      <input type="radio" name="edit-incorp-lotes-tipo-${id}" value="abertos" ${incorpLotesTipo !== 'fechados' ? 'checked' : ''} style="accent-color:#105436;"> Abertos
                    </label>
                    <label style="display:flex; align-items:center; gap:6px; font-size:0.85rem; cursor:pointer;">
                      <input type="radio" name="edit-incorp-lotes-tipo-${id}" value="fechados" ${incorpLotesTipo === 'fechados' ? 'checked' : ''} style="accent-color:#105436;"> Fechados
                    </label>
                  </div>
                </div>
                <div>
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
                    <label style="font-size:0.8rem; font-weight:700; color:#334155;">Lotes fora da incorporação (exceções que notificam)</label>
                    <span id="edit-incorp-lotes-status-${id}" style="font-size:0.72rem; color:#64748b;"></span>
                  </div>
                  <input type="text" class="form-control" placeholder="Filtrar lote..." style="margin-bottom:8px; font-size:0.85rem;" oninput="CentrosCustoApp.filterIncorporacaoLotes(${id}, this.value)">
                  <div id="edit-incorp-lotes-list-${id}" style="max-height:220px; overflow:auto; background:#fff; border:1px solid #bbf7d0; border-radius:6px;">
                    <div style="padding:12px;color:#64748b;font-size:0.8rem;">Ative “lotes próprios” para carregar a lista.</div>
                  </div>
                </div>
              </div>
            </div>
            
            <div class="cce-split">
              <div class="cce-card${parceiro ? " is-parceiro" : ""}">
                <h4>Conta de parceria (pagamento)</h4>
                <p>
                  ${parceiro
                    ? 'Este centro de custo é de <strong>parceiro</strong>. Os títulos a pagar dele saem por esta conta em Contas a Pagar, em Gerar Pagamento.'
                    : 'Se informada, os títulos a pagar deste centro de custo saem por esta conta em Contas a Pagar, em Gerar Pagamento.'}
                </p>
                <select id="edit-conta-parceria-${id}" class="form-control" disabled>
                  <option value="">Carregando contas correntes da empresa ${cc.idCompany || cc.companyId || ''}...</option>
                </select>
              </div>
              <div class="cce-card">
                <h4>Automações de cobrança</h4>
                <div class="cce-auto">
                  <div class="cce-check">
                    <input type="checkbox" id="edit-suspensiva-ativa-${id}" ${suspensiva_ativa ? 'checked' : ''} style="width: 16px; height: 16px;" onchange="document.getElementById('edit-suspensiva-dias-${id}').disabled = !this.checked">
                    <label for="edit-suspensiva-ativa-${id}" style="color:#b91c1c;">Habilitar termo de cláusula suspensiva (sinal)</label>
                  </div>
                  <div class="cce-check">
                    <label for="edit-suspensiva-dias-${id}" style="font-weight:600; color:#64748b;">Dias pós-vencimento</label>
                    <input type="number" id="edit-suspensiva-dias-${id}" class="form-control" style="width: 72px;" value="${suspensiva_dias}" ${!suspensiva_ativa ? 'disabled' : ''}>
                  </div>
                </div>
                <p style="margin-top:10px;">Vale somente para parcela <strong>SI (sinal)</strong> em atraso. Mensalidades e demais tipos seguem a régua normal, inclusive NEX 0%.</p>
              </div>
            </div>

            <div class="cce-reg">
              <label class="cce-label" for="edit-registro-imovel-${id}">Registro do imóvel na autorização de escritura</label>
              <textarea id="edit-registro-imovel-${id}" class="form-control" rows="5">${this.escHtml(registroImovel)}</textarea>
              <p class="cce-hint">Entra no termo como {{REGISTRO_IMOVEL}}, no trecho do cartório, da empresa e do CNPJ. Exemplo: registrado no 1º Cartório de Registro de Imóveis da Comarca de Cerqueira César/SP, de propriedade da empresa Moura Leite Desenvolvimento &amp; Urbanização Ltda, inscrita no CNPJ sob o nº 01.066.134/0001-78.</p>
            </div>
          </div>
          <div class="cce-foot">
            <button class="btn btn-cancel" onclick="CentrosCustoApp.closeModal()">Cancelar</button>
            <button class="btn btn-primary" onclick="CentrosCustoApp.saveCustom(${id})"><i data-lucide="save" style="width: 14px;"></i> Salvar</button>
          </div>
        </div>
      </div>
    `;
    
    let container = document.getElementById('cc-modal-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'cc-modal-container';
        document.body.appendChild(container);
    }
    container.innerHTML = modalHtml;
    if (window.lucide) window.lucide.createIcons();
    this.syncIncorporacaoUi(id);
    this.loadContaParceriaSelect(id);
  },

  closeModal() {
    const container = document.getElementById('cc-modal-container');
    if (container) container.innerHTML = '';
  },

  openManageTiposModal(currentCcId) {
    const modalHtml = `
      <div id="tipos-cc-modal-overlay" style="position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.6); z-index: 10000; display: flex; justify-content: center; align-items: center;">
        <div style="background: white; border-radius: 8px; width: 400px; max-width: 95%; box-shadow: 0 4px 15px rgba(0,0,0,0.2); display: flex; flex-direction: column;">
          <div style="padding: 16px 20px; border-bottom: 1px solid #eee; display: flex; justify-content: space-between; align-items: center;">
            <h3 style="margin: 0; font-size: 1.1rem; color: var(--color-primary);">Tipos de Centro de Custo</h3>
            <button type="button" class="btn btn-fechar" onclick="CentrosCustoApp.closeManageTiposModal(${currentCcId})">Fechar</button>
          </div>
          <div style="padding: 20px; display: flex; flex-direction: column; gap: 15px;">
            <div style="display: flex; gap: 8px;">
               <input type="text" id="novo-tipo-cc" class="form-control" placeholder="Novo tipo..." style="flex: 1;">
               <button class="btn btn-primary" onclick="CentrosCustoApp.addTipoCc(${currentCcId})"><i data-lucide="plus" style="width: 16px;"></i></button>
            </div>
            <div id="lista-tipos-cc" style="max-height: 250px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;">
               ${CentrosCustoState.tiposCc.map((t, idx) => `
                 <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px;">
                    <span style="font-size: 0.9rem;">${t}</span>
                    <button class="btn btn-sm btn-outline" style="color: #ef4444; border-color: #fca5a5; padding: 2px 6px;" onclick="CentrosCustoApp.removeTipoCc(${idx}, ${currentCcId})"><i data-lucide="trash-2" style="width: 14px;"></i></button>
                 </div>
               `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
    let container = document.getElementById('tipos-cc-modal-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'tipos-cc-modal-container';
        document.body.appendChild(container);
    }
    container.innerHTML = modalHtml;
    if (window.lucide) window.lucide.createIcons();
  },

  closeManageTiposModal(currentCcId) {
    const container = document.getElementById('tipos-cc-modal-container');
    if (container) container.innerHTML = '';
    if (currentCcId) {
       const select = document.getElementById(`edit-tipo-cc-${currentCcId}`);
       if (select) {
          const val = select.value;
          select.innerHTML = '<option value="">Selecione...</option>' + 
             CentrosCustoState.tiposCc.map(t => `<option value="${t}" ${val === t ? 'selected' : ''}>${t}</option>`).join('');
          CentrosCustoApp.syncIncorporacaoUi(currentCcId);
       }
    }
  },

  addTipoCc(currentCcId) {
     const input = document.getElementById('novo-tipo-cc');
     if(!input) return;
     const val = input.value.trim();
     if (val && !CentrosCustoState.tiposCc.includes(val)) {
        CentrosCustoState.tiposCc.push(val);
        CentrosCustoApp.ordenarTipos();
        CentrosCustoApp.openManageTiposModal(currentCcId);
     }
  },

  ordenarTipos() {
    const atual = JSON.stringify(CentrosCustoState.tiposCc);
    CentrosCustoState.tiposCc.sort((a, b) => String(a).localeCompare(String(b), 'pt', { sensitivity: 'base' }));
    const novo = JSON.stringify(CentrosCustoState.tiposCc);
    if (novo !== atual || !localStorage.getItem('crm_centros_custo_tipos')) {
      localStorage.setItem('crm_centros_custo_tipos', novo);
    }
  },

  removeTipoCc(idx, currentCcId) {
     if (confirm('Tem certeza que deseja remover este tipo?')) {
        CentrosCustoState.tiposCc.splice(idx, 1);
        localStorage.setItem('crm_centros_custo_tipos', JSON.stringify(CentrosCustoState.tiposCc));
        CentrosCustoApp.openManageTiposModal(currentCcId);
     }
  },

  empresaItens() {
    const map = new Map();
    (CentrosCustoState.companies || []).forEach((c) => {
      const id = String(c.id == null ? "" : c.id);
      if (!id) return;
      const nome = String(c.name || c.tradeName || c.corporateName || "").trim().toUpperCase();
      map.set(id, { id: id, name: nome, label: id + " - " + nome });
    });
    (CentrosCustoState.costCenters || []).forEach((cc) => {
      const id = String(cc.idCompany || cc.companyId || "");
      if (id && !map.has(id)) map.set(id, { id: id, name: "", label: id });
    });
    return Array.from(map.values());
  },

  ccItens() {
    const emp = (CentrosCustoState.companyIds || []).map(String);
    return (CentrosCustoState.costCenters || []).filter((cc) => {
      if (!emp.length) return true;
      return emp.includes(String(cc.idCompany || cc.companyId || ""));
    }).map((cc) => {
      const id = String(cc.id);
      const nome = String(cc.name || "").trim().toUpperCase();
      return { id: id, name: nome, label: id + " - " + nome };
    });
  },

  listaFiltrada() {
    let lista = (CentrosCustoState.costCenters || []).slice();
    const emp = (CentrosCustoState.companyIds || []).map(String);
    const ccs = (CentrosCustoState.selectedFilterIds || []).map(String);
    if (emp.length) lista = lista.filter((c) => emp.includes(String(c.idCompany || c.companyId || "")));
    if (ccs.length) lista = lista.filter((c) => ccs.includes(String(c.id)));
    if (CentrosCustoState.somenteParceiros) {
      lista = lista.filter((c) => this.isParceiro(c) || this.customOf(c.id).conta_parceria);
    }
    lista.sort((a, b) => Number(a.id) - Number(b.id));
    return lista;
  },

  bindFiltros() {
    if (!window.MlEmpresaFilter) return;
    const app = this;
    MlEmpresaFilter.bind("cc-emp", {
      toggleOpen() {
        CentrosCustoState.empOpen = !CentrosCustoState.empOpen;
        if (CentrosCustoState.empOpen) CentrosCustoState.ccOpen = false;
        app.render();
      },
      setQuery(q) {
        CentrosCustoState.empQuery = q || "";
        app.atualizarListaFiltro("cc-emp");
      },
      toggleId(id, on) { app.alternarFiltro("companyIds", id, on, app.empresaItens()); },
      selectAll() {
        CentrosCustoState.companyIds = app.empresaItens().map((x) => x.id);
        app.render();
      },
      selectNone() {
        CentrosCustoState.companyIds = [];
        app.render();
      }
    });
    MlEmpresaFilter.bind("cc-cc", {
      toggleOpen() {
        CentrosCustoState.ccOpen = !CentrosCustoState.ccOpen;
        if (CentrosCustoState.ccOpen) CentrosCustoState.empOpen = false;
        app.render();
      },
      setQuery(q) {
        CentrosCustoState.ccQuery = q || "";
        app.atualizarListaFiltro("cc-cc");
      },
      toggleId(id, on) { app.alternarFiltro("selectedFilterIds", id, on, app.ccItens()); },
      selectAll() {
        CentrosCustoState.selectedFilterIds = app.ccItens().map((x) => x.id);
        app.render();
      },
      selectNone() {
        CentrosCustoState.selectedFilterIds = [];
        app.render();
      }
    });
  },

  atualizarListaFiltro(id) {
    const box = document.getElementById(id + "-list");
    if (!box || !window.MlEmpresaFilter) return;
    const emp = id === "cc-emp";
    box.innerHTML = MlEmpresaFilter.listHtml({
      id: id,
      items: emp ? this.empresaItens() : this.ccItens(),
      selectedIds: emp ? CentrosCustoState.companyIds : CentrosCustoState.selectedFilterIds,
      query: emp ? CentrosCustoState.empQuery : CentrosCustoState.ccQuery,
      nouns: emp ? null : { singular: "centro de custo", plural: "centros de custo", none: "Nenhum centro de custo", noMatch: "Nenhum centro de custo com esse nome." }
    });
  },

  alternarFiltro(campo, id, on, itens) {
    const sid = String(id);
    let sel = (CentrosCustoState[campo] || []).map(String);
    if (on) {
      if (!sel.includes(sid)) sel.push(sid);
    } else {
      sel = sel.filter((x) => x !== sid);
    }
    const todos = (itens || []).map((x) => String(x.id));
    if (sel.length && sel.length === todos.length) sel = [];
    CentrosCustoState[campo] = sel;
    this.render();
  },

  filtroHtml(id, label, itens, selected, open, query, nouns) {
    if (!window.MlEmpresaFilter) return "";
    return MlEmpresaFilter.html({
      id: id,
      label: label,
      items: itens,
      selectedIds: selected,
      open: open,
      query: query,
      emptyMeansAll: true,
      nouns: nouns || null
    });
  },

  exportExcel() {
    const rows = this.listaFiltrada();
    if (!rows.length) {
      alert("Não há centros de custo no filtro atual para exportar.");
      return;
    }
    if (!window.XLSX) {
      alert("A exportação para Excel não está disponível.");
      return;
    }
    const preamblesList = (AppState && AppState.preamblesList) ? AppState.preamblesList : [];
    const aoa = [["ID Empresa", "ID CC", "Centro de Custo", "Tipo", "Valor VGV", "ID Preâmbulo", "% Moura Leite", "% Terrenista", "Indexador padrão", "Conta parceria"]];
    rows.forEach((cc) => {
      const custom = this.customOf(cc.id);
      const v = this.vgvDe(cc.id);
      const found = preamblesList.find((p) => p.centrosCustoIds && p.centrosCustoIds.includes(cc.id));
      aoa.push([
        cc.idCompany || cc.companyId || "",
        cc.id,
        cc.name || "",
        custom.tipo_cc || "",
        v.valor > 0 ? v.valor : "",
        found ? found.id : "",
        custom.perc_ml ? custom.perc_ml : "",
        custom.perc_terrenista ? custom.perc_terrenista : "",
        this.indexadorPadraoDe(cc.id),
        custom.conta_parceria ? this.contaLabel(custom.conta_parceria) : (this.isParceiro(cc) ? "Parceiro sem conta" : "")
      ]);
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Centros de Custo");
    XLSX.writeFile(wb, "centros-de-custo.xlsx");
  },

  render() {
    const contentDiv = document.getElementById('centros-custo-content');
    if (!contentDiv) return;
    const rolagemAnterior = contentDiv.querySelector('.cc-scroll');
    if (rolagemAnterior) this._topoLista = rolagemAnterior.scrollTop;

    if (CentrosCustoState.loading) {
      contentDiv.innerHTML = `
        <div style="text-align: center; padding: 40px; color: var(--color-text-muted);">
          <div class="spinner" style="margin-bottom: 15px;"></div>
          <p>Carregando centros de custo...</p>
        </div>
      `;
      return;
    }

    const filteredCCs = this.listaFiltrada();
    this.bindFiltros();
    const nounsCc = { singular: "centro de custo", plural: "centros de custo", none: "Nenhum centro de custo", noMatch: "Nenhum centro de custo com esse nome." };

    let html = `
      <div class="cc-toolbar">
        <div class="cc-filters">
          ${this.filtroHtml("cc-emp", "Empresas", this.empresaItens(), CentrosCustoState.companyIds, CentrosCustoState.empOpen, CentrosCustoState.empQuery)}
          ${this.filtroHtml("cc-cc", "Centros de custo", this.ccItens(), CentrosCustoState.selectedFilterIds, CentrosCustoState.ccOpen, CentrosCustoState.ccQuery, nounsCc)}
        </div>
        <div class="cc-toolbar-actions">
          <label class="cc-parceiros">
            <input type="checkbox" ${CentrosCustoState.somenteParceiros ? "checked" : ""} onchange="CentrosCustoState.somenteParceiros=this.checked;CentrosCustoApp.render()">
            Somente parceiros
          </label>
          <button type="button" class="btn btn-excel" onclick="CentrosCustoApp.exportExcel()" title="Exportar tabela atual para Excel">
            <i data-lucide="download" style="width:14px;height:14px;"></i> Exportar em Excel
          </button>
          <button type="button" class="btn btn-primary cc-atualizar" onclick="CentrosCustoApp.loadData(true)">
            <i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Atualizar
          </button>
        </div>
      </div>

      <div class="cc-scroll">
        <table class="cc-table">
          <colgroup>
            <col class="cc-c-emp"><col class="cc-c-id"><col class="cc-c-nome"><col class="cc-c-tipo"><col class="cc-c-vgv">
            <col class="cc-c-pre"><col class="cc-c-pct"><col class="cc-c-pct"><col class="cc-c-idx"><col class="cc-c-conta"><col class="cc-c-acao">
          </colgroup>
          <thead>
            <tr>
              <th>Emp.</th>
              <th>ID</th>
              <th>Centro de custo</th>
              <th>Tipo</th>
              <th class="is-right">VGV</th>
              <th class="is-center">Preâmb.</th>
              <th class="is-center">% ML</th>
              <th class="is-center">% Terr.</th>
              <th class="is-center">Indexador</th>
              <th>Conta</th>
              <th class="is-center"></th>
            </tr>
          </thead>
          <tbody>
    `;

    if (filteredCCs.length === 0) {
      html += `<tr><td colspan="11" style="text-align: center; padding: 30px;">Nenhum centro de custo para exibir.</td></tr>`;
    }

    const preamblesList = (AppState && AppState.preamblesList) ? AppState.preamblesList : [];
    
    // Sort by CC ID ascending
    filteredCCs.sort((a, b) => a.id - b.id);

    filteredCCs.forEach(cc => {
      const custom = this.customOf(cc.id);
      const vgv = this.vgvCellHtml(cc.id);
      
      const foundPreamble = preamblesList.find(p => p.centrosCustoIds && p.centrosCustoIds.includes(cc.id));
      const preambulo = foundPreamble ? foundPreamble.id : '-';
      
      const percMl = custom.perc_ml ? custom.perc_ml + '%' : '-';
      const percTerr = custom.perc_terrenista ? custom.perc_terrenista + '%' : '-';
      const tipoCc = custom.tipo_cc || '-';
      const exCount = (tipoCc === 'Incorporação' && Array.isArray(custom.incorporacao_lotes_excecao))
        ? custom.incorporacao_lotes_excecao.length
        : 0;
      const tipoTxt = this.escHtml(tipoCc) + (exCount ? " · " + exCount + " exc." : "");

      html += `
        <tr id="cc-row-${cc.id}">
          <td>${this.escHtml(cc.idCompany || cc.companyId || "-")}</td>
          <td><strong>${this.escHtml(cc.id)}</strong></td>
          <td class="cc-nome" title="${this.escHtml(cc.name || "")}">${this.escHtml(cc.name || "")}</td>
          <td>${tipoTxt}</td>
          <td id="cc-vgv-${cc.id}" class="is-right cc-vgv">${vgv}</td>
          <td class="is-center">${this.escHtml(preambulo)}</td>
          <td class="is-center">${this.escHtml(percMl)}</td>
          <td class="is-center">${this.escHtml(percTerr)}</td>
          <td class="is-center">${this.escHtml(this.indexadorPadraoDe(cc.id) || "—")}</td>
          <td class="${custom.conta_parceria ? "cc-conta" : (this.isParceiro(cc) ? "cc-sem-conta" : "")}">${custom.conta_parceria
            ? this.escHtml(this.contaLabel(custom.conta_parceria))
            : (this.isParceiro(cc) ? "Parceiro sem conta" : "-")}</td>
          <td class="is-center">
             <button type="button" class="tvig-ico" title="Editar" onclick="CentrosCustoApp.openEditModal(${cc.id})">
                <i data-lucide="pencil" style="width:15px;height:15px;"></i>
             </button>
          </td>
        </tr>
      `;
    });

    html += `
            </tbody>
          </table>
      </div>
    `;

    contentDiv.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
    const rolagem = contentDiv.querySelector('.cc-scroll');
    if (rolagem && this._topoLista) rolagem.scrollTop = this._topoLista;
    if (this._ultimoSalvo != null) {
      const linha = document.getElementById(`cc-row-${this._ultimoSalvo}`);
      if (linha) linha.classList.add('cc-row-salvo');
      this._ultimoSalvo = null;
    }
    this.preencherVgvObra(filteredCCs);
  },

  /* 13/12/2026: o VGV digitado no centro de custo manda; vazio, vale o do cadastro da obra no Sienge. */
  vgvDe(id) {
    const manual = parseFloat(this.customOf(id).valor_vgv) || 0;
    if (manual > 0) return { valor: manual, fonte: 'manual' };
    const obra = window.SiengeApiService && SiengeApiService.obraVgvCache ? SiengeApiService.obraVgvCache(id) : null;
    if (obra && obra.vgv > 0) return { valor: obra.vgv, fonte: 'obra' };
    return { valor: 0, fonte: obra ? 'sem' : 'pendente' };
  },

  /* 13/12/2026: verbas do budget (VGV × % MKT e VGV × % comercial) mostradas no modal enquanto digita. */
  verbaBudgetTxt(id, vgvDigitado, pMkt, pCom) {
    const vgv = Number(vgvDigitado) > 0 ? Number(vgvDigitado) : this.vgvDe(id).valor;
    const n = (v) => { const x = Number(String(v == null ? '' : v).replace(',', '.')); return String(v == null ? '' : v).trim() !== '' && Number.isFinite(x) ? x : null; };
    const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
    const a = n(pMkt), b = n(pCom);
    if (!(vgv > 0)) return 'Sem VGV: as verbas aparecem quando houver VGV.';
    const partes = [];
    if (a != null) partes.push(`Verba MKT ${brl(vgv * a / 100)}`);
    if (b != null) partes.push(`Verba comercial ${brl(vgv * b / 100)}`);
    return partes.length ? partes.join(' · ') : 'Vazio = sem verba deste budget neste centro de custo.';
  },
  verbaBudget(id) {
    const el = document.getElementById(`edit-verba-${id}`);
    if (!el) return;
    const v = (x) => (document.getElementById(x) || {}).value;
    el.textContent = this.verbaBudgetTxt(id, parseFloat(v(`edit-vgv-${id}`)) || 0, v(`edit-perc-mkt-${id}`), v(`edit-perc-comercial-${id}`));
  },

  vgvCellHtml(id) {
    const v = this.vgvDe(id);
    if (!(v.valor > 0)) return '-';
    const txt = v.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    return v.fonte === 'obra'
      ? `<span title="VGV do cadastro da obra no Sienge (o centro de custo está sem VGV)" style="color:#64748b;">${txt}</span>`
      : `<span title="VGV digitado no centro de custo">${txt}</span>`;
  },

  async preencherVgvObra(list) {
    if (!window.SiengeApiService || typeof SiengeApiService.getEnterpriseVgv !== 'function') return;
    if (typeof SiengeApiService.vgvPausado === 'function' && SiengeApiService.vgvPausado()) return;
    const fila = (list || []).map(cc => String(cc.id)).filter(id => !SiengeApiService.obraVgvCache(id));
    if (!fila.length) return;
    const gen = (this._vgvGen = (this._vgvGen || 0) + 1);
    const worker = async () => {
      while (fila.length && gen === this._vgvGen) {
        const id = fila.shift();
        try {
          await SiengeApiService.getEnterpriseVgv(id);
        } catch (e) {
          if (e && e.pausado) return;
          continue;
        }
        const cell = document.getElementById(`cc-vgv-${id}`);
        if (cell) cell.innerHTML = this.vgvCellHtml(id);
      }
    };
    await Promise.all([worker(), worker()]);
  }
};

function initCentrosCustoModule() {
  const root = document.getElementById('centros-custo-root');
  if (!root) return;

  root.innerHTML = `
    <div class="cc-page">
      <div id="centros-custo-content">
        <div style="text-align: center; padding: 40px; color: var(--color-text-muted);">
          <div class="spinner" style="margin-bottom: 15px;"></div>
          <p>Carregando dados dos centros de custo...</p>
        </div>
      </div>
    </div>
  `;
  
  if (window.lucide) window.lucide.createIcons();
  
  if (CentrosCustoState.costCenters.length > 0) {
    CentrosCustoApp.render();
  } else {
    CentrosCustoApp.loadData();
  }
}

document.addEventListener('tabChanged', (e) => {
  if (e.detail === 'centros-custo') {
    initCentrosCustoModule();
  }
});

window.CentrosCustoApp = CentrosCustoApp;
window.registroImovelDoCentro = function(id) {
  const direto = CentrosCustoApp.registroImovelDe(id);
  if (direto) return direto;
  const n = parseInt(id, 10);
  if (!n) return "";
  const raiz = String(Math.floor(n / 100) * 100);
  if (raiz === String(n)) return "";
  return CentrosCustoApp.registroImovelDe(raiz);
};
window.carregarContasParceriaFirebase = (opts) => CentrosCustoApp.carregarContasParceria(opts);
