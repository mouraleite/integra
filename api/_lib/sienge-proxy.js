const https = require('https');
const {
  CORS_ALLOW_HEADERS,
  stripCrmProfileHeader,
  takeSiengeSlot,
  sendSiengeQueueBusy
} = require('../../lib/api-request-queue');

// Recursos do Sienge em que as telas do Integra gravam (levantado no código em 18/11/2026):
// títulos e parcelas, anexos de unidade e cliente, contratos de venda, notas de compra,
// reparcelamento, boletos antecipados, contabilidade, lote e boleto de parcela vencida.
const ESCRITA_PERMITIDA = [
  'bills', 'units', 'customers', 'sales-contracts', 'purchase-invoices', 'remade-installments',
  'prepayment-slip-register', 'accountancy', 'batch', 'overdue-receivable-bill'
];

function encodeLatin1Query(str) {
  let out = '';
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const c = ch.charCodeAt(0);
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || ch === '.' || ch === '_' || ch === '-') {
      out += ch;
    } else if (c === 32) {
      out += '%20';
    } else if (c <= 255) {
      out += '%' + c.toString(16).toUpperCase().padStart(2, '0');
    } else {
      const a = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      out += encodeURIComponent(a || '_');
    }
  }
  return out;
}

function encodeSiengePath(rawPath) {
  const q = String(rawPath || '').indexOf('?');
  if (q < 0) return rawPath;
  const pathname = rawPath.slice(0, q);
  const search = rawPath.slice(q + 1);
  try {
    const params = new URLSearchParams(search);
    if (!params.has('description')) return rawPath;
    const parts = [];
    params.forEach((value, key) => {
      const encVal = key === 'description' ? encodeLatin1Query(value) : encodeURIComponent(value);
      parts.push(encodeURIComponent(key) + '=' + encVal);
    });
    return pathname + '?' + parts.join('&');
  } catch (e) {
    return rawPath;
  }
}

// Desabilitar o bodyParser da Vercel para podermos lidar com streams binários (multipart/form-data)
module.exports.config = {
  api: {
    bodyParser: false,
  },
};

function collectRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  // 24/12/2026: prazo total da chamada (fila + Sienge). Antes não havia prazo e a Vercel derrubava a função aos 60 s
  // (centenas de quedas por semana no extrato do cliente). Passado o prazo, devolve 504 em JSON para a tela tentar de novo.
  const inicioMs = Date.now();
  const PRAZO_TOTAL_MS = Number(process.env.SIENGE_PROXY_PRAZO_MS) || 52000;
  const SIENGE_HOST = 'api.sienge.com.br';
  const SIENGE_PATH_PREFIX = '/mouraleite/public/api/v1';

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', CORS_ALLOW_HEADERS);
    return res.status(204).end();
  }

  let targetPath = String(req.url || '').replace('/api/sienge-proxy', '');

  // Gravação no Sienge (POST, PUT, PATCH, DELETE) só nos recursos que o Integra usa.
  // PROXY_ESCRITA_MODE=bloquear barra o resto; sem a variável, só registra (para conferir antes de ligar).
  const metodoEscrita = String(req.method || 'GET').toUpperCase();
  if (metodoEscrita !== 'GET' && metodoEscrita !== 'HEAD') {
    const recurso = targetPath.split('?')[0].split('/').filter(Boolean)[0] || '';
    if (ESCRITA_PERMITIDA.indexOf(recurso) < 0) {
      const barrar = String(process.env.PROXY_ESCRITA_MODE || '').trim().toLowerCase() === 'bloquear';
      console.warn('[sienge-escrita] ' + JSON.stringify({ acao: barrar ? 'bloqueado' : 'so-registro', metodo: metodoEscrita, recurso, caminho: targetPath.split('?')[0].slice(0, 120) }));
      if (barrar) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(403).end(JSON.stringify({ error: 'Gravação no Sienge não permitida por este caminho.' }));
      }
    }
  }

  if (targetPath.startsWith('/bulk-data/')) {
    targetPath = '/mouraleite/public/api' + targetPath;
  } else {
    targetPath = SIENGE_PATH_PREFIX + targetPath;
  }
  targetPath = encodeSiengePath(targetPath);

  const proxyHeaders = { ...req.headers };
  delete proxyHeaders.origin;
  delete proxyHeaders.referer;
  delete proxyHeaders.host;
  delete proxyHeaders.connection;
  delete proxyHeaders['content-length'];
  delete proxyHeaders['Content-Length'];
  delete proxyHeaders['transfer-encoding'];
  delete proxyHeaders['Transfer-Encoding'];
  delete proxyHeaders['accept-encoding'];
  delete proxyHeaders['content-encoding'];
  stripCrmProfileHeader(proxyHeaders);

  // A autenticação do Sienge vem das variáveis da Vercel. O que o navegador mandar é descartado.
  const siengeUser = process.env.SIENGE_API_USER || '';
  const siengePass = process.env.SIENGE_API_PASSWORD || '';
  Object.keys(proxyHeaders).forEach((k) => { if (k.toLowerCase() === 'authorization') delete proxyHeaders[k]; });
  if (!siengeUser || !siengePass) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(500).end(JSON.stringify({ error: 'Credenciais do Sienge não configuradas no servidor (SIENGE_API_USER / SIENGE_API_PASSWORD).' }));
  }
  proxyHeaders.authorization = 'Basic ' + Buffer.from(siengeUser + ':' + siengePass).toString('base64');

  const method = (req.method || 'GET').toUpperCase();
  const body = (method === 'GET' || method === 'HEAD') ? Buffer.alloc(0) : await collectRawBody(req);
  if (body.length) {
    proxyHeaders['content-length'] = String(body.length);
  }

  let releaseSlot = function() {};
  try {
    releaseSlot = await takeSiengeSlot(req, res);
  } catch (e) {
    if (!e || e.status === 499) return;
    return sendSiengeQueueBusy(res);
  }

  const options = {
    hostname: SIENGE_HOST,
    port: 443,
    path: targetPath,
    method: req.method,
    headers: {
      ...proxyHeaders,
      host: SIENGE_HOST
    }
  };

  const proxyReq = https.request(options, (proxyRes) => {
    // Tratar redirecionamento (Sienge retorna 302 para links do S3 no download de anexos)
    if (proxyRes.statusCode >= 300 && proxyRes.statusCode < 400 && proxyRes.headers.location) {
      const redirectUrl = proxyRes.headers.location;
      https.get(redirectUrl, (s3Res) => {
        const headers = { ...s3Res.headers };
        headers['access-control-allow-origin'] = '*';
        delete headers['Access-Control-Allow-Origin']; // cleanup dupes
        res.writeHead(s3Res.statusCode, headers);
        s3Res.pipe(res);
      }).on('error', (err) => {
          res.status(500).json({ error: 'Erro ao baixar anexo redirecionado', details: err.message });
      });
      return;
    }

    const headers = { ...proxyRes.headers };
    headers['access-control-allow-origin'] = '*';
    headers['access-control-allow-methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['access-control-allow-headers'] = CORS_ALLOW_HEADERS;
    headers['access-control-expose-headers'] = 'Location, location, X-Pagination-Total-Count';
    
    // Cleanup uppercase duplicate headers that Node might combine awkwardly
    delete headers['Access-Control-Allow-Origin'];
    delete headers['Access-Control-Allow-Methods'];
    delete headers['Access-Control-Allow-Headers'];
    delete headers['Access-Control-Expose-Headers'];
    delete headers['www-authenticate']; // Evitar popup de senha do navegador

    res.writeHead(proxyRes.statusCode, headers);
    proxyRes.pipe(res);
  });

  proxyReq.on('error', (err) => {
    if (!err || err.message !== 'prazo esgotado') console.error('Erro no proxy de conexão Sienge Vercel:', err);
    releaseSlot();
    if (!res.headersSent) {
      res.status(500).json({ error: 'Falha ao conectar ao servidor Sienge', details: err.message });
    }
  });

  const restanteMs = Math.max(3000, PRAZO_TOTAL_MS - (Date.now() - inicioMs));
  const prazo = setTimeout(() => {
    console.warn('[sienge-proxy] prazo esgotado (' + Math.round((Date.now() - inicioMs) / 1000) + ' s): ' + String(targetPath).split('?')[0]);
    releaseSlot();
    if (!res.headersSent) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(504).end(JSON.stringify({ error: 'O Sienge demorou para responder. Tente de novo.', codigo: 'SIENGE_PRAZO' }));
    } else {
      try { res.end(); } catch (e) { /* já encerrado */ }
    }
    proxyReq.destroy(new Error('prazo esgotado'));
  }, restanteMs);
  res.on('close', () => clearTimeout(prazo));
  res.on('finish', () => clearTimeout(prazo));

  if (body.length) proxyReq.write(body);
  proxyReq.end();
};

// Usado pelo envio de anexos grandes (api/_lib/sienge-upload.js).
module.exports.encodeSiengePath = encodeSiengePath;
