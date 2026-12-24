export const MARKET_ITEM_CATEGORIES = [
  'Açougue',
  'Hortifruti',
  'Laticínios',
  'Mercearia',
  'Padaria',
  'Bebidas',
  'Doces',
  'Higiene Pessoal',
  'Limpeza',
  'Pets',
  'Combustível',
  'Farmácia',
  'Outros'
] as const;

export type MarketItemCategory = (typeof MARKET_ITEM_CATEGORIES)[number];

export const STORE_ORIGINS = [
  { id: 'Supermercado', label: 'Mercado', defaultTag: 'Supermercado' },
  { id: 'Posto', label: 'Posto', defaultTag: 'Veículo' },
  { id: 'Farmácia', label: 'Farmácia', defaultTag: 'Saúde' },
  { id: 'Pet Shop', label: 'Pet Shop', defaultTag: 'Pets' },
  { id: 'Alimentação', label: 'Restaurante', defaultTag: 'Alimentação' },
  { id: 'Outros', label: 'Outro', defaultTag: 'Outros' }
] as const;

export const MARKET_CATEGORY_COLORS: Record<string, string> = {
  'Açougue': '#EF4444',
  'Hortifruti': '#10B981',
  'Laticínios': '#38BDF8',
  'Mercearia': '#F59E0B',
  'Padaria': '#D97706',
  'Bebidas': '#6366F1',
  'Doces': '#EC4899',
  'Higiene Pessoal': '#8B5CF6',
  'Limpeza': '#06B6D4',
  'Pets': '#84CC16',
  'Combustível': '#F97316',
  'Farmácia': '#14B8A6',
  'Outros': '#64748B'
};

export function normalizeProductKey(description: string): string {
  return description
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b\d+([.,]\d+)?\s*(kg|g|gr|mg|ml|l|lt|un|und|pct|cx|l50)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Classificação pela Tabela NCM (quando o cupom trouxer NCM de 4-8 dígitos).
 */
export function classifyByNcm(ncm?: string | null): MarketItemCategory | null {
  if (!ncm) return null;
  const digits = ncm.replace(/\D/g, '');
  if (digits.length < 2) return null;

  const p4 = digits.slice(0, 4);
  const p2 = digits.slice(0, 2);

  if (p4 === '2309') return 'Pets';
  if (p4 === '2710' || p4 === '2207') return 'Combustível';
  if (p4 === '4818') return 'Higiene Pessoal';
  if (p4 === '3808') return 'Limpeza';
  if (p4 === '1806' || p4 === '1704') return 'Doces';
  if (p4 === '1905') return 'Padaria';

  if (p2 === '02' || p2 === '03' || p2 === '16') return 'Açougue';
  if (p2 === '07' || p2 === '08') return 'Hortifruti';
  if (p2 === '04') return 'Laticínios';
  if (p2 === '22') return 'Bebidas';
  if (p2 === '09' || p2 === '10' || p2 === '11' || p2 === '15' || p2 === '17' || p2 === '19' || p2 === '20' || p2 === '21') {
    return 'Mercearia';
  }
  if (p2 === '30') return 'Farmácia';
  if (p2 === '33') return 'Higiene Pessoal';
  if (p2 === '34') return 'Limpeza';

  return null;
}

const KEYWORD_RULES: { category: MarketItemCategory; patterns: RegExp[] }[] = [
  {
    category: 'Combustível',
    patterns: [
      /\bgasolina\b/, /\betanol\b/, /\bdiesel\b/, /\balcool com/, /\bgnv\b/, /\baditivada\b/, /\barla\b/
    ]
  },
  {
    category: 'Pets',
    patterns: [
      /\bracao\b/, /\bpetisco\b/, /\bareia hig/, /\bgranulado\b/, /\bpedigree\b/, /\bwhiskas\b/,
      /\bgolden\b/, /\bpremier\b/, /\broyal canin\b/, /\bsache gato\b/, /\bsache cao\b/, /\btapete hig\b/
    ]
  },
  {
    category: 'Limpeza',
    patterns: [
      /\blava lou/, /\bdeterg/, /\blimp\b/, /\blimpador/, /\bype\b/, /\bsabao\b/, /\bamaciante/,
      /\bagua sanit/, /\bdesinfet/, /\balvejante/, /\besponja\b/, /\bmultiuso/, /\bveja\b/,
      /\bomo\b/, /\bvanish\b/, /\bcloro\b/, /\bsaco lixo/, /\bpinho\b/, /\blustra mov/, /\binsetic/
    ]
  },
  {
    category: 'Higiene Pessoal',
    patterns: [
      /\bpapel\s*(hig|duetto|neve|personal|mili|fof)/, /\bduetto\b/, /\bprot\s*dia/, /\babsorv/,
      /\bcarefree\b/, /\bcaref\b/, /\bhastes?\b/, /\bcotonete/, /\bgel\s*dent/, /\bcreme\s*dent/,
      /\bclose\s*up/, /\bcolgate\b/, /\bsorriso\b/, /\bsorri\b/, /\btoalha\s*um/, /\blenco\s*um/,
      /\bdes\s*(old|rexona|dove|nivea|aero|roll)/, /\bdesod/, /\bold\s*spice/, /\bshampoo/,
      /\bcondic/, /\bsabonete/, /\bescova\s*dent/, /\bfio\s*dent/, /\benxaguante/, /\bfralda\b/,
      /\bbarbear\b/, /\bprestobarba/, /\bprotetor\s*solar/, /\bhidratante/
    ]
  },
  {
    category: 'Açougue',
    patterns: [
      /\bbov\b/, /\bbovin/, /\balc\b/, /\balcatra/, /\bpicanha/, /\bpatinho/, /\bcoxao/,
      /\bcontra\s*file/, /\bfile\s*mignon/, /\bacem\b/, /\bmaminha/, /\bcostela/, /\bcarne\b/,
      /\bfrango\b/, /\bpeito\s*fr/, /\bcoxa\b/, /\bsobrecoxa/, /\bsuin[oa]/, /\blinguica/,
      /\bsalsicha/, /\bbacon\b/, /\bpresunto/, /\bmortadela/, /\bpeixe\b/, /\btilapia/, /\bsalmao/,
      /\bhamburguer/, /\bcalabresa/, /\bmo[ií]da\b/
    ]
  },
  {
    category: 'Hortifruti',
    patterns: [
      /\blaranja\b/, /\btomate\b/, /\bcebola\b/, /\bbatata\b/, /\balho\b/, /\bbanana\b/,
      /\bmaca\b/, /\buva\b/, /\bmamao\b/, /\bmelancia/, /\bmelao\b/, /\babacaxi/, /\blimao\b/,
      /\bmorango/, /\bpera\b/, /\babacate/, /\bmanga\b/, /\bcenoura/, /\balface\b/, /\bcouve\b/,
      /\bbrocolis/, /\bpepino/, /\bpimentao/, /\babobrinha/, /\bcheiro\s*verde/, /\bovos?\b/,
      /\bovo\s*(branco|verm|caip)/, /\bmandioca/, /\bbeterraba/, /\brepolho/, /\brucula/
    ]
  },
  {
    category: 'Laticínios',
    patterns: [
      /\bleite\b/, /\bcr\s*leite/, /\bcreme\s*de\s*leite/, /\bleite\s*cond/, /\biog\b/, /\biogurte/,
      /\bqueijo\b/, /\bmussarela/, /\bmucarela/, /\bprato\b/, /\brequeijao/, /\bmanteiga/,
      /\bmargarina/, /\bnata\b/, /\bchantilly/, /\bdanone/, /\byakult/, /\bcoalhada/
    ]
  },
  {
    category: 'Doces',
    patterns: [
      /\bchoc\b/, /\bchocolate/, /\bconf\s*oetker/, /\bconfeito/, /\bpastilha/, /\bgoma\b/,
      /\btrident/, /\bhalls\b/, /\bbala\b/, /\bbombom/, /\bbiscoito\s*rech/, /\bbolacha\s*rech/,
      /\bsorvete/, /\bpocole/, /\bpacoq/, /\bdoce\b/, /\bgaroto\b/, /\blacta\b/, /\bnutella/,
      /\bbrigadeiro/, /\bmarsh/, /\bchiclete/, /\bmentos/
    ]
  },
  {
    category: 'Padaria',
    patterns: [
      /\bpao\b/, /\bpaes\b/, /\bbaguete/, /\bbolo\b/, /\btorta\b/, /\btorrada/, /\bbisnaguinha/,
      /\bcroissant/, /\bsalgado\b/, /\bpao\s*de\s*queijo/, /\bbrioche/, /\brosca\b/
    ]
  },
  {
    category: 'Bebidas',
    patterns: [
      /\brefrigerante/, /\bcoca\b/, /\bguarana/, /\bfanta\b/, /\bsprite\b/, /\bpepsi\b/,
      /\bsuco\b/, /\bagua\s*min/, /\bagua\s*c\/?\s*gas/, /\bcerveja/, /\bheineken/, /\bbrahma/,
      /\bskol\b/, /\bvinho\b/, /\benergetico/, /\bred\s*bull/, /\bmonster\b/, /\bisotonico/,
      /\bgatorade/, /\bcha\s*(gelado|mate|verde)/, /\bachocolatado/, /\btoddy/, /\bnescau/
    ]
  },
  {
    category: 'Farmácia',
    patterns: [
      /\bdipirona/, /\bparacetamol/, /\bibuprofeno/, /\bomeprazol/, /\bvitamina/, /\bremedio/,
      /\bcomprimido/, /\bxarope/, /\bpomada/, /\bcurativo/, /\bband\s*aid/, /\balcool\s*70/
    ]
  },
  {
    category: 'Mercearia',
    patterns: [
      /\barroz\b/, /\bfeijao\b/, /\bmacarrao/, /\bmassa\b/, /\bfarinha/, /\bacucar\b/, /\bsal\b/,
      /\boleo\b/, /\bazeite\b/, /\bcafe\b/, /\bmolho\b/, /\bextrato\s*tom/, /\bmaionese/,
      /\bketchup/, /\bmostarda/, /\bvinagre/, /\bmilho\b/, /\bervilha/, /\bsardinha/, /\batum\b/,
      /\baveia\b/, /\bgranola/, /\bcereal/, /\bpipoca/, /\bbiscoito/, /\bbolacha/, /\bsalgadinho/,
      /\bbatata\s*palha/, /\btempero/, /\bcaldo\b/, /\bgelatina/, /\bfermento/
    ]
  }
];

export function classifyByKeyword(description: string): MarketItemCategory | null {
  const norm = description
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  for (const rule of KEYWORD_RULES) {
    if (rule.patterns.some((rx) => rx.test(norm))) {
      return rule.category;
    }
  }
  return null;
}

export function classifyMarketItem(params: {
  description: string;
  ncm?: string | null;
  storeOrigin?: string;
  memoryMap?: Record<string, string>;
}): { category: MarketItemCategory; source: 'memory' | 'ncm' | 'keyword' | 'store' | 'default' } {
  const { description, ncm, storeOrigin, memoryMap } = params;

  // 1. Memória aprendida pelo casal
  if (memoryMap) {
    const key = normalizeProductKey(description);
    const memorized = memoryMap[key];
    if (memorized && (MARKET_ITEM_CATEGORIES as readonly string[]).includes(memorized)) {
      return { category: memorized as MarketItemCategory, source: 'memory' };
    }
  }

  // 2. NCM oficial (quando vier no cupom)
  const fromNcm = classifyByNcm(ncm);
  if (fromNcm) {
    return { category: fromNcm, source: 'ncm' };
  }

  // 3. Dicionário de palavras-chave de cupom brasileiro
  const fromKeyword = classifyByKeyword(description);
  if (fromKeyword) {
    return { category: fromKeyword, source: 'keyword' };
  }

  // 4. Fallback pela origem escolhida antes de escanear
  if (storeOrigin === 'Posto') return { category: 'Combustível', source: 'store' };
  if (storeOrigin === 'Farmácia') return { category: 'Farmácia', source: 'store' };
  if (storeOrigin === 'Pet Shop') return { category: 'Pets', source: 'store' };

  return { category: 'Outros', source: 'default' };
}
