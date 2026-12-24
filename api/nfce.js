// Vercel Serverless Function: GET /api/nfce?url=... ou POST /api/nfce { url }
// Faz o fetch seguro na SEFAZ (MS e outras UFs com padrão #tabResult) sem bloqueio de CORS.

const HTML_ENTITIES = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&aacute;': 'á',
  '&Aacute;': 'Á',
  '&agrave;': 'à',
  '&acirc;': 'â',
  '&atilde;': 'ã',
  '&Atilde;': 'Ã',
  '&eacute;': 'é',
  '&Eacute;': 'É',
  '&ecirc;': 'ê',
  '&iacute;': 'í',
  '&Iacute;': 'Í',
  '&oacute;': 'ó',
  '&Oacute;': 'Ó',
  '&ocirc;': 'ô',
  '&otilde;': 'õ',
  '&Otilde;': 'Õ',
  '&uacute;': 'ú',
  '&Uacute;': 'Ú',
  '&ccedil;': 'ç',
  '&Ccedil;': 'Ç',
  '&ordm;': 'º',
  '&ordf;': 'ª'
};

function decodeHtml(str = '') {
  return str
    .replace(/&[a-zA-Z0-9#]+;/g, (entity) => {
      if (HTML_ENTITIES[entity]) return HTML_ENTITIES[entity];
      const numMatch = entity.match(/^&#(\d+);$/);
      if (numMatch) return String.fromCharCode(Number(numMatch[1]));
      const hexMatch = entity.match(/^&#x([0-9a-fA-F]+);$/);
      if (hexMatch) return String.fromCharCode(parseInt(hexMatch[1], 16));
      return entity;
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBrNumber(raw = '') {
  const cleaned = String(raw)
    .replace(/[^\d,.-]/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function extractAccessKey(qrUrl, html) {
  const fromParam = qrUrl.match(/(\d{44})/);
  if (fromParam) return fromParam[1];
  const compactHtml = html.replace(/\s+/g, '');
  const fromHtml = compactHtml.match(/(\d{44})/);
  return fromHtml ? fromHtml[1] : '';
}

function parseIssuedDate(html) {
  const match = html.match(/Emiss(?:&atilde;|ã)o:?\s*<\/strong>\s*(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/i)
    || html.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})/);
  if (!match) {
    const today = new Date().toISOString().split('T')[0];
    return { issuedDate: today, issuedAtLabel: today };
  }
  const [, dd, mm, yyyy, time] = match;
  return {
    issuedDate: `${yyyy}-${mm}-${dd}`,
    issuedAtLabel: time ? `${dd}/${mm}/${yyyy} ${time}` : `${dd}/${mm}/${yyyy}`
  };
}

function parseSefazHtml(html, qrUrl) {
  const storeNameMatch = html.match(/<div[^>]*id="u20"[^>]*class="txtTopo"[^>]*>([\s\S]*?)<\/div>/i)
    || html.match(/<div[^>]*class="txtTopo"[^>]*>([\s\S]*?)<\/div>/i);
  const storeName = storeNameMatch ? decodeHtml(storeNameMatch[1]) : 'Estabelecimento';

  const cnpjMatch = html.match(/CNPJ:\s*([\d./-]+)/i);
  const storeCnpj = cnpjMatch ? cnpjMatch[1].trim() : '';

  // Extrai linhas de itens dentro da tabela #tabResult
  const items = [];
  const rowRegex = /<tr[^>]*id="Item[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const rowHtml = rowMatch[1];
    const titleMatch = rowHtml.match(/<span[^>]*class="txtTit"[^>]*>([\s\S]*?)<\/span>/i);
    const codeMatch = rowHtml.match(/C(?:&oacute;|ó)digo:\s*([\dA-Za-z-]+)/i);
    const qtyMatch = rowHtml.match(/class="Rqtd"[^>]*>[\s\S]*?<\/strong>\s*([\d.,]+)/i);
    const unitMatch = rowHtml.match(/class="RUN"[^>]*>[\s\S]*?<\/strong>\s*([A-Za-z0-9]+)/i);
    const unitPriceMatch = rowHtml.match(/class="RvlUnit"[^>]*>[\s\S]*?<\/strong>[\s\S]*?([\d.,]+)/i);
    const totalMatch = rowHtml.match(/<span[^>]*class="valor"[^>]*>([\s\S]*?)<\/span>/i);
    const ncmMatch = rowHtml.match(/NCM[:\s]*(\d{4,8})/i);

    const description = titleMatch ? decodeHtml(titleMatch[1]) : '';
    const totalPrice = totalMatch ? parseBrNumber(decodeHtml(totalMatch[1])) : 0;
    if (!description) continue;

    const quantity = qtyMatch ? parseBrNumber(qtyMatch[1]) : 1;
    const unitPrice = unitPriceMatch ? parseBrNumber(unitPriceMatch[1]) : totalPrice;

    items.push({
      code: codeMatch ? codeMatch[1].trim() : '',
      description,
      ncm: ncmMatch ? ncmMatch[1].trim() : null,
      quantity: quantity || 1,
      unit: unitMatch ? unitMatch[1].trim().toUpperCase() : 'UN',
      unitPrice,
      totalPrice
    });
  }

  // Totais
  const grossMatch = html.match(/Valor total R\$:<\/label>\s*<span[^>]*class="totalNumb[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const discountMatch = html.match(/Descontos R\$:<\/label>\s*<span[^>]*class="totalNumb[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const netMatch = html.match(/Valor a pagar R\$:<\/label>\s*<span[^>]*class="totalNumb[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const payMatch = html.match(/<label[^>]*class="tx"[^>]*>([\s\S]*?)<\/label>\s*<span[^>]*class="totalNumb[^"]*"[^>]*>([\s\S]*?)<\/span>/i);

  const itemsSum = Number(items.reduce((acc, item) => acc + item.totalPrice, 0).toFixed(2));
  const grossTotal = grossMatch ? parseBrNumber(decodeHtml(grossMatch[1])) : itemsSum;
  const discountTotal = discountMatch ? parseBrNumber(decodeHtml(discountMatch[1])) : 0;
  const netTotal = netMatch
    ? parseBrNumber(decodeHtml(netMatch[1]))
    : Number(Math.max(0, grossTotal - discountTotal).toFixed(2));

  const paymentLabel = payMatch ? decodeHtml(payMatch[1]) : '';
  const { issuedDate, issuedAtLabel } = parseIssuedDate(html);
  const accessKey = extractAccessKey(qrUrl, html);

  return {
    accessKey,
    storeName,
    storeCnpj,
    issuedDate,
    issuedAtLabel,
    grossTotal,
    discountTotal,
    netTotal,
    paymentLabel,
    itemCount: items.length,
    items
  };
}

function isAllowedSefazUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.gov.br') || host.includes('fazenda') || host.includes('sefaz') || host.includes('nfce');
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const qrUrl = req.method === 'POST'
      ? (typeof req.body === 'string' ? JSON.parse(req.body).url : req.body?.url)
      : req.query?.url;

    if (!qrUrl || typeof qrUrl !== 'string') {
      return res.status(400).json({ success: false, error: 'URL do QR Code da NFC-e é obrigatória.' });
    }

    const trimmedUrl = qrUrl.trim();
    if (!isAllowedSefazUrl(trimmedUrl)) {
      return res.status(400).json({
        success: false,
        error: 'URL inválida. Escaneie o QR Code oficial de um cupom fiscal (SEFAZ / .gov.br).'
      });
    }

    const response = await fetch(trimmedUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9'
      }
    });

    if (!response.ok) {
      return res.status(502).json({
        success: false,
        error: `A SEFAZ retornou erro HTTP ${response.status}. Tente novamente em alguns instantes.`
      });
    }

    const html = await response.text();
    const parsed = parseSefazHtml(html, trimmedUrl);

    if (parsed.items.length === 0) {
      return res.status(422).json({
        success: false,
        error: 'Não foi possível localizar os itens neste cupom. Verifique se a nota já foi autorizada na SEFAZ.'
      });
    }

    return res.status(200).json({
      success: true,
      receipt: parsed
    });
  } catch (error) {
    console.error('Erro ao consultar NFC-e:', error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Erro interno ao consultar cupom fiscal.'
    });
  }
}
