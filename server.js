/**
 * CONSPIRE CLUB — Backend E-Commerce & Hub de Integrações
 * Node.js nativo (zero dependências externas obrigatórias)
 * Suporte Híbrido: Supabase PostgreSQL (Cloud) + Espelho Local JSON (Offline/Dev)
 * Gateways: Mercado Pago (PIX + Checkout Pro), Stripe, Asaas e Mercado Livre API
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

// Carrega variáveis do .env se existir
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const k = trimmed.slice(0, eqIdx).trim();
      const v = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const PORT = Number(process.env.PORT || 5190);
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');
const LOCAL_DB_FILE = path.join(DATA_DIR, 'local_db.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// Regras financeiras e operacionais centrais
const BUSINESS_RULES = {
  pixDiscountRate: 0.05,          // 5% OFF no PIX
  freeShippingThreshold: 379.00,  // Frete grátis acima de R$ 379
  customizationFee: 35.00,        // Nome + Número personalizado (+R$ 35)
  customizationSupplierCost: 15.00,
  packagingCostPerOrder: 3.50,    // Embalagem zip fosca + tag Conspire
  minWholesaleBatchQty: 6,        // Mínimo de peças variadas p/ pegar preço de Atacado no fornecedor
  maxInterestFreeInstallments: 3, // Até 3x sem juros no cartão
  maxInstallments: 6,
  gatewayFees: {
    pix: 0.0099,                  // 0,99% Mercado Pago PIX
    credit_card_1x: 0.0498,       // 4,98% Cartão 1x
    credit_card_3x: 0.0699,       // ~6,99% absorvendo até 3x sem juros
    mercadolivre_classic: 0.13,   // 13% Anúncio Clássico ML
    mercadolivre_premium: 0.18,   // 18% Anúncio Premium ML
    mercadolivre_fixed_shipping: 23.90
  },
  coupons: {
    CONSPIRE10: { type: 'percent', value: 0.10, minSubtotal: 0, label: '10% OFF Irmandade Conspire' },
    PRIMEIRACOMPRA: { type: 'fixed', value: 20.00, minSubtotal: 180, label: 'R$ 20 OFF 1ª Compra' },
    FRETEGRATIS: { type: 'free_shipping', value: 0, minSubtotal: 150, label: 'Frete Grátis Liberado' }
  }
};

// Inicializa banco local espelho (caso Supabase ainda não esteja configurado)
function loadLocalDb() {
  if (!fs.existsSync(LOCAL_DB_FILE)) {
    const initial = {
      orders: [],
      customers: [],
      supplier_batches: [
        {
          id: 'batch-001',
          batch_code: 'LOTE-2026-01',
          status: 'open',
          min_wholesale_qty: BUSINESS_RULES.minWholesaleBatchQty,
          total_items: 0,
          pricing_applied: 'retail',
          total_supplier_cost: 0,
          savings_vs_retail: 0,
          created_at: new Date().toISOString()
        }
      ],
      product_overrides: {}, // sku -> { stock_by_size, fulfillment_mode, price_card, active, sales_30d, ml_item_id, ml_status }
      webhook_events: [],
      integration_runtime: {
        supabase_url: process.env.SUPABASE_URL || '',
        supabase_anon_key: process.env.SUPABASE_ANON_KEY || '',
        supabase_service_key: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
        mp_access_token: process.env.MP_ACCESS_TOKEN || '',
        mp_public_key: process.env.MP_PUBLIC_KEY || '',
        ml_access_token: process.env.ML_ACCESS_TOKEN || '',
        ml_seller_id: process.env.ML_SELLER_ID || '',
        stripe_secret_key: process.env.STRIPE_SECRET_KEY || '',
        asaas_api_key: process.env.ASAAS_API_KEY || '',
        whatsapp_number: process.env.WHATSAPP_STORE_NUMBER || '5541999999999'
      }
    };
    fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(LOCAL_DB_FILE, 'utf8'));
}

function saveLocalDb(db) {
  fs.writeFileSync(LOCAL_DB_FILE, JSON.stringify(db, null, 2));
}

function loadCatalogRaw() {
  if (!fs.existsSync(CATALOG_FILE)) return { categories: [], products: [] };
  return JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));
}

function getMergedCatalog() {
  const raw = loadCatalogRaw();
  const db = loadLocalDb();
  const overrides = db.product_overrides || {};
  const products = (raw.products || []).map((p) => {
    const ov = overrides[p.sku] || {};
    const merged = { ...p, ...ov };
    merged.price_pix = Number((merged.price_card * (1 - BUSINESS_RULES.pixDiscountRate)).toFixed(2));
    const stockValues = Object.values(merged.stock_by_size || {});
    const totalStock = stockValues.reduce((acc, n) => acc + Number(n || 0), 0);
    merged.total_stock = totalStock;
    if (totalStock > 0 && merged.fulfillment_mode === 'on_demand') {
      merged.fulfillment_mode = 'hybrid';
    }
    return merged;
  });
  return { categories: raw.categories || [], products };
}

// Cliente REST nativo para Supabase (PostgREST)
function getRuntimeConfig() {
  const db = loadLocalDb();
  const rt = db.integration_runtime || {};
  return {
    supabaseUrl: rt.supabase_url || process.env.SUPABASE_URL || '',
    supabaseAnonKey: rt.supabase_anon_key || process.env.SUPABASE_ANON_KEY || '',
    supabaseServiceKey: rt.supabase_service_key || process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    mpAccessToken: rt.mp_access_token || process.env.MP_ACCESS_TOKEN || '',
    mpPublicKey: rt.mp_public_key || process.env.MP_PUBLIC_KEY || '',
    mlAccessToken: rt.ml_access_token || process.env.ML_ACCESS_TOKEN || '',
    mlSellerId: rt.ml_seller_id || process.env.ML_SELLER_ID || '',
    stripeSecretKey: rt.stripe_secret_key || process.env.STRIPE_SECRET_KEY || '',
    asaasApiKey: rt.asaas_api_key || process.env.ASAAS_API_KEY || '',
    whatsappNumber: rt.whatsapp_number || process.env.WHATSAPP_STORE_NUMBER || '5541999999999'
  };
}

async function supabaseRequest(tableAndQuery, method = 'GET', body = null, prefer = 'return=representation') {
  const cfg = getRuntimeConfig();
  const key = cfg.supabaseServiceKey || cfg.supabaseAnonKey;
  if (!cfg.supabaseUrl || !key) return { synced: false, reason: 'not_configured' };

  const cleanBase = cfg.supabaseUrl.replace(/\/+$/, '');
  const url = `${cleanBase}/rest/v1/${tableAndQuery}`;
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: prefer
  };

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      return { synced: false, status: res.status, error: data };
    }
    return { synced: true, data };
  } catch (err) {
    return { synced: false, error: err.message };
  }
}

// Cálculo de frete realista por faixa de CEP
function calculateShippingByCep(cepRaw, subtotal, hasOnDemand) {
  const cep = String(cepRaw || '').replace(/\D/g, '');
  let region = 'Sudeste / Sul';
  let pacPrice = 19.90;
  let sedexPrice = 29.90;
  let transitDaysPac = 5;
  let transitDaysSedex = 2;

  if (cep.length >= 1) {
    const first = cep[0];
    if (first === '8' || first === '9') {
      region = 'Sul';
      pacPrice = 16.90;
      sedexPrice = 24.90;
      transitDaysPac = 4;
      transitDaysSedex = 2;
    } else if (['0', '1', '2', '3'].includes(first)) {
      region = 'Sudeste';
      pacPrice = 19.90;
      sedexPrice = 28.90;
      transitDaysPac = 5;
      transitDaysSedex = 2;
    } else if (first === '7') {
      region = 'Centro-Oeste';
      pacPrice = 24.90;
      sedexPrice = 36.90;
      transitDaysPac = 6;
      transitDaysSedex = 3;
    } else if (['4', '5'].includes(first)) {
      region = 'Nordeste';
      pacPrice = 28.90;
      sedexPrice = 44.90;
      transitDaysPac = 8;
      transitDaysSedex = 4;
    } else if (first === '6') {
      region = 'Norte / Nordeste';
      pacPrice = 32.90;
      sedexPrice = 49.90;
      transitDaysPac = 9;
      transitDaysSedex = 5;
    }
  }

  const prepDays = hasOnDemand ? 5 : 1; // 5 dias úteis sob demanda vs 1 dia útil pronta entrega
  const isFree = subtotal >= BUSINESS_RULES.freeShippingThreshold;

  return {
    region,
    prepDays,
    options: [
      {
        id: 'pac',
        name: isFree ? 'Envio Econômico (Frete Grátis Conspire)' : 'PAC / Loggi Econômico',
        price: isFree ? 0 : pacPrice,
        estimatedBusinessDays: prepDays + transitDaysPac,
        breakdown: hasOnDemand
          ? `${prepDays} dias preparação sob encomenda + ${transitDaysPac} dias transporte`
          : `Postagem em 24h + ${transitDaysPac} dias transporte`
      },
      {
        id: 'sedex',
        name: 'SEDEX Expresso c/ Seguro',
        price: isFree ? Number((sedexPrice - pacPrice).toFixed(2)) : sedexPrice,
        estimatedBusinessDays: prepDays + transitDaysSedex,
        breakdown: hasOnDemand
          ? `${prepDays} dias preparação sob encomenda + ${transitDaysSedex} dias expresso`
          : `Postagem em 24h + ${transitDaysSedex} dias expresso`
      }
    ]
  };
}

// Gera código PIX Copia e Cola padrão EMVCo demonstrativo/contingência
function generatePixPayload(orderNumber, amount) {
  const val = Number(amount).toFixed(2);
  const txid = orderNumber.replace(/[^A-Z0-9]/gi, '').slice(0, 20);
  return `00020126580014BR.GOV.BCB.PIX0136conspire-pagamentos@conspire.com.br52040000530398654${String(val.length).padStart(2, '0')}${val}5802BR5913CONSPIRE CLUB6008CURITIBA62${String(txid.length + 4).padStart(2, '0')}05${String(txid.length).padStart(2, '0')}${txid}6304ABCD`;
}

// Recalcula o lote aberto do fornecedor (Varejo vs Atacado)
function recalculateOpenSupplierBatch(db) {
  let openBatch = db.supplier_batches.find((b) => b.status === 'open');
  if (!openBatch) {
    const idx = db.supplier_batches.length + 1;
    openBatch = {
      id: `batch-${String(idx).padStart(3, '0')}`,
      batch_code: `LOTE-2026-${String(idx).padStart(2, '0')}`,
      status: 'open',
      min_wholesale_qty: BUSINESS_RULES.minWholesaleBatchQty,
      total_items: 0,
      pricing_applied: 'retail',
      total_supplier_cost: 0,
      savings_vs_retail: 0,
      created_at: new Date().toISOString()
    };
    db.supplier_batches.push(openBatch);
  }

  // Soma itens sob demanda de pedidos pagos vinculados a este lote (ou pendentes para projeção)
  const batchOrders = db.orders.filter(
    (o) => o.supplier_batch_id === openBatch.id && o.payment_status !== 'cancelled' && o.payment_status !== 'rejected'
  );

  let totalItems = 0;
  let retailSum = 0;
  let wholesaleSum = 0;

  for (const ord of batchOrders) {
    for (const item of ord.items || []) {
      if (item.fulfillment_mode === 'on_demand') {
        totalItems += item.quantity;
        const custCost = (item.custom_name || item.custom_number) ? BUSINESS_RULES.customizationSupplierCost * item.quantity : 0;
        retailSum += item.cost_retail * item.quantity + custCost;
        wholesaleSum += item.cost_wholesale * item.quantity + custCost;
      }
    }
  }

  const reachedWholesale = totalItems >= openBatch.min_wholesale_qty;
  openBatch.total_items = totalItems;
  openBatch.pricing_applied = reachedWholesale ? 'wholesale' : 'retail';
  openBatch.total_supplier_cost = Number((reachedWholesale ? wholesaleSum : retailSum).toFixed(2));
  openBatch.savings_vs_retail = Number((reachedWholesale ? retailSum - wholesaleSum : 0).toFixed(2));
  openBatch.potential_savings_when_wholesale = Number((retailSum - wholesaleSum).toFixed(2));
  openBatch.missing_for_wholesale = Math.max(0, openBatch.min_wholesale_qty - totalItems);

  return openBatch;
}

// Helpers HTTP
function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Pin'
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 5 * 1024 * 1024) {
        reject(new Error('Payload muito grande'));
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

// Aprova pedido (via pagamento confirmado ou webhook)
async function markOrderApproved(orderIdOrNumber, externalPaymentId = null) {
  const db = loadLocalDb();
  const order = db.orders.find((o) => o.id === orderIdOrNumber || o.order_number === orderIdOrNumber);
  if (!order) return null;

  if (order.payment_status !== 'approved') {
    order.payment_status = 'approved';
    if (externalPaymentId) order.external_payment_id = externalPaymentId;
    order.updated_at = new Date().toISOString();

    let anyOnDemand = false;
    for (const item of order.items || []) {
      const ov = db.product_overrides[item.sku] || {};
      ov.sales_30d = Number(ov.sales_30d || 0) + item.quantity;

      const stockMap = { ...(ov.stock_by_size || {}) };
      const avail = Number(stockMap[item.size] || 0);
      if (avail >= item.quantity) {
        stockMap[item.size] = avail - item.quantity;
        ov.stock_by_size = stockMap;
        item.fulfillment_mode = 'in_stock';
      } else {
        anyOnDemand = true;
        item.fulfillment_mode = 'on_demand';
      }
      db.product_overrides[item.sku] = ov;
    }

    order.fulfillment_status = anyOnDemand ? 'awaiting_batch' : 'in_separation';
    recalculateOpenSupplierBatch(db);
    saveLocalDb(db);

    // Sincroniza status no Supabase se ativo
    await supabaseRequest(
      `orders?order_number=eq.${encodeURIComponent(order.order_number)}`,
      'PATCH',
      {
        payment_status: 'approved',
        fulfillment_status: order.fulfillment_status,
        external_payment_id: order.external_payment_id,
        updated_at: order.updated_at
      }
    );
  }
  return order;
}

// Criação de cobrança real no Mercado Pago se MP_ACCESS_TOKEN estiver preenchido
async function createMercadoPagoPayment(order) {
  const cfg = getRuntimeConfig();
  if (!cfg.mpAccessToken) {
    return {
      live: false,
      mode: 'sandbox_emulated',
      pix_qr_code: generatePixPayload(order.order_number, order.total),
      checkout_url: null
    };
  }

  try {
    if (order.payment_method === 'pix') {
      const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.mpAccessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': order.id
        },
        body: JSON.stringify({
          transaction_amount: Number(order.total),
          description: `Pedido ${order.order_number} - Conspire Club`,
          payment_method_id: 'pix',
          external_reference: order.order_number,
          payer: {
            email: order.customer_snapshot.email || 'cliente@conspire.com.br',
            first_name: (order.customer_snapshot.name || 'Cliente').split(' ')[0],
            identification: order.customer_snapshot.cpf
              ? { type: 'CPF', number: String(order.customer_snapshot.cpf).replace(/\D/g, '') }
              : undefined
          }
        })
      });
      const mpData = await mpRes.json();
      if (mpRes.ok && mpData.point_of_interaction?.transaction_data) {
        return {
          live: true,
          mode: 'mercadopago_live',
          external_payment_id: String(mpData.id),
          pix_qr_code: mpData.point_of_interaction.transaction_data.qr_code,
          pix_qr_base64: mpData.point_of_interaction.transaction_data.qr_code_base64,
          checkout_url: mpData.point_of_interaction.transaction_data.ticket_url || null
        };
      }
    }

    // Checkout Pro Preference (Cartão / PIX / Saldo MP / Boleto)
    const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.mpAccessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        external_reference: order.order_number,
        items: order.items.map((it) => ({
          id: it.sku,
          title: `${it.product_name} (${it.size})`,
          quantity: it.quantity,
          currency_id: 'BRL',
          unit_price: Number((it.unit_price + (it.customization_fee || 0)).toFixed(2))
        })),
        shipments: {
          cost: Number(order.shipping_cost || 0),
          mode: 'not_specified'
        },
        payment_methods: {
          installments: BUSINESS_RULES.maxInstallments
        }
      })
    });
    const prefData = await prefRes.json();
    if (prefRes.ok && prefData.init_point) {
      return {
        live: true,
        mode: 'mercadopago_checkout_pro',
        external_preference_id: prefData.id,
        checkout_url: prefData.init_point,
        pix_qr_code: generatePixPayload(order.order_number, order.total)
      };
    }
    return {
      live: false,
      mode: 'fallback_after_api_warning',
      warning: prefData.message || 'Verifique o MP_ACCESS_TOKEN',
      pix_qr_code: generatePixPayload(order.order_number, order.total)
    };
  } catch (err) {
    return {
      live: false,
      mode: 'fallback_network',
      warning: err.message,
      pix_qr_code: generatePixPayload(order.order_number, order.total)
    };
  }
}

// Monta o Payload Oficial da API do Mercado Livre (/items)
function buildMercadoLivreItemPayload(product, listingType = 'gold_special', baseOrigin = 'http://localhost:5190') {
  const isClassic = listingType === 'gold_special';
  const price = isClassic ? product.price_ml_classic : product.price_ml_premium;
  const isOnDemand = product.fulfillment_mode === 'on_demand';

  const saleTerms = [
    { id: 'WARRANTY_TYPE', value_name: 'Garantia do vendedor' },
    { id: 'WARRANTY_TIME', value_name: '30 dias' }
  ];
  // Regra crítica p/ não perder Termômetro Verde no ML quando trabalhar sob demanda!
  if (isOnDemand) {
    saleTerms.push({
      id: 'MANUFACTURING_TIME',
      value_name: `${product.lead_time_days || 5} dias`
    });
  }

  return {
    title: `${product.name} ${product.edition || ''}`.trim().slice(0, 60),
    category_id: 'MLB1276', // Esportes e Fitness > Futebol > Roupa > Camisas
    price: Number(price),
    currency_id: 'BRL',
    available_quantity: isOnDemand ? 10 : Math.max(1, product.total_stock || 5),
    buying_mode: 'buy_it_now',
    condition: 'new',
    listing_type_id: listingType, // gold_special (Clássico ~13%) | gold_pro (Premium ~18% s/ juros)
    sale_terms: saleTerms,
    pictures: (product.images || []).map((img) => ({
      source: img.startsWith('http') ? img : `${baseOrigin}/${img.replace(/^\/+/, '')}`
    })),
    attributes: [
      { id: 'BRAND', value_name: product.brand || 'Conspire' },
      { id: 'TEAM', value_name: product.team },
      { id: 'GENDER', value_name: product.category_slug === 'conjunto-infantil' ? 'Sem gênero infantil' : 'Masculino' }
    ],
    variations: (product.sizes || []).map((sz) => ({
      price: Number(price),
      available_quantity: isOnDemand ? 3 : Number((product.stock_by_size || {})[sz] ?? 2),
      attribute_combinations: [{ id: 'SIZE', value_name: String(sz) }]
    }))
  };
}

// Servidor Principal
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Pin'
    });
    return res.end();
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  try {
    // 1. GET /api/catalog — Catálogo completo + regras comerciais + status de integrações
    if (pathname === '/api/catalog' && req.method === 'GET') {
      const { categories, products } = getMergedCatalog();
      const cfg = getRuntimeConfig();
      const activeProducts = parsedUrl.searchParams.get('all') === '1'
        ? products
        : products.filter((p) => p.active !== false);

      return sendJson(res, 200, {
        brand: {
          name: 'CONSPIRE',
          subtitle: 'CONSPIRE CLUB • FOOTBALL & STREET CULTURE',
          mascotName: 'Vex, a Pantera Camisa 10',
          whatsappNumber: cfg.whatsappNumber
        },
        rules: BUSINESS_RULES,
        integrations: {
          supabaseConnected: Boolean(cfg.supabaseUrl && (cfg.supabaseServiceKey || cfg.supabaseAnonKey)),
          mercadoPagoLive: Boolean(cfg.mpAccessToken),
          mercadoLivreLive: Boolean(cfg.mlAccessToken),
          stripeLive: Boolean(cfg.stripeSecretKey),
          asaasLive: Boolean(cfg.asaasApiKey)
        },
        categories,
        products: activeProducts
      });
    }

    // 2. GET /api/shipping — Cálculo de frete e prazo transparente (Pronta Entrega vs Sob Encomenda)
    if (pathname === '/api/shipping' && req.method === 'GET') {
      const cep = parsedUrl.searchParams.get('cep') || '';
      const subtotal = Number(parsedUrl.searchParams.get('subtotal') || 0);
      const hasOnDemand = parsedUrl.searchParams.get('on_demand') !== '0';
      return sendJson(res, 200, calculateShippingByCep(cep, subtotal, hasOnDemand));
    }

    // 3. POST /api/orders — Criação segura do pedido recalculando todos os valores no servidor
    if (pathname === '/api/orders' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const { customer, items, paymentMethod = 'pix', paymentGateway = 'mercadopago', installments = 1, couponCode = '', shippingOption = 'pac' } = body;

      if (!items || !Array.isArray(items) || items.length === 0) {
        return sendJson(res, 400, { error: 'Sacola vazia.' });
      }
      if (!customer || !customer.name || !customer.phone) {
        return sendJson(res, 400, { error: 'Informe nome e WhatsApp para acompanhamento do pedido.' });
      }

      const { products } = getMergedCatalog();
      const productBySku = new Map(products.map((p) => [p.sku, p]));

      let subtotalCard = 0;
      let customizationTotal = 0;
      let supplierRetailTotal = 0;
      let supplierWholesaleTotal = 0;
      let hasOnDemand = false;
      let adultJerseyCount = 0;
      let kidsKitCount = 0;

      const validatedItems = [];

      for (const rawItem of items) {
        const prod = productBySku.get(rawItem.sku);
        if (!prod) {
          return sendJson(res, 400, { error: `Produto não encontrado: ${rawItem.sku}` });
        }
        const qty = Math.max(1, Math.min(20, Number(rawItem.quantity || 1)));
        const size = String(rawItem.size || prod.sizes[0]);
        const hasCustom = Boolean((rawItem.customName && rawItem.customName.trim()) || (rawItem.customNumber && String(rawItem.customNumber).trim()));
        const customFeeUnit = hasCustom && prod.allow_customization !== false ? BUSINESS_RULES.customizationFee : 0;
        const customSupplierUnit = hasCustom ? BUSINESS_RULES.customizationSupplierCost : 0;

        const stockAvail = Number((prod.stock_by_size || {})[size] || 0);
        const itemMode = stockAvail >= qty ? 'in_stock' : 'on_demand';
        if (itemMode === 'on_demand') hasOnDemand = true;

        if (prod.category_slug === 'camisa-jogador' || prod.category_slug === 'regata') adultJerseyCount += qty;
        if (prod.category_slug === 'conjunto-infantil') kidsKitCount += qty;

        subtotalCard += prod.price_card * qty;
        customizationTotal += customFeeUnit * qty;
        supplierRetailTotal += (prod.cost_retail + customSupplierUnit) * qty;
        supplierWholesaleTotal += (prod.cost_wholesale + customSupplierUnit) * qty;

        validatedItems.push({
          product_id: prod.id,
          sku: prod.sku,
          product_name: prod.name,
          category_slug: prod.category_slug,
          size,
          quantity: qty,
          unit_price: prod.price_card,
          custom_name: hasCustom ? String(rawItem.customName || '').toUpperCase().slice(0, 16) : null,
          custom_number: hasCustom ? String(rawItem.customNumber || '').slice(0, 3) : null,
          customization_fee: customFeeUnit,
          fulfillment_mode: itemMode,
          cost_retail: prod.cost_retail,
          cost_wholesale: prod.cost_wholesale,
          image_url: (prod.images && prod.images[0]) || ''
        });
      }

      // Descontos automáticos de Combo + Cupom
      let comboDiscount = 0;
      let comboLabel = null;
      if (adultJerseyCount >= 1 && kidsKitCount >= 1) {
        comboDiscount = 39.90;
        comboLabel = 'Combo Pai & Filho (-R$ 39,90)';
      } else if (adultJerseyCount >= 2) {
        comboDiscount = 39.90;
        comboLabel = 'Combo 2+ Mantos (-R$ 39,90)';
      }

      let couponDiscount = 0;
      let forceFreeShipping = false;
      const upperCoupon = String(couponCode || '').trim().toUpperCase();
      const couponObj = BUSINESS_RULES.coupons[upperCoupon];
      if (couponObj && subtotalCard >= couponObj.minSubtotal) {
        if (couponObj.type === 'percent') couponDiscount = Number((subtotalCard * couponObj.value).toFixed(2));
        if (couponObj.type === 'fixed') couponDiscount = couponObj.value;
        if (couponObj.type === 'free_shipping') forceFreeShipping = true;
      }

      const merchandiseAfterPromos = Math.max(0, subtotalCard + customizationTotal - comboDiscount - couponDiscount);
      const pixDiscount = paymentMethod === 'pix'
        ? Number((merchandiseAfterPromos * BUSINESS_RULES.pixDiscountRate).toFixed(2))
        : 0;

      const shipCalc = calculateShippingByCep(customer.cep || '', merchandiseAfterPromos, hasOnDemand);
      const chosenShip = shipCalc.options.find((o) => o.id === shippingOption) || shipCalc.options[0];
      const shippingCost = forceFreeShipping ? 0 : chosenShip.price;

      const finalTotal = Number((merchandiseAfterPromos - pixDiscount + shippingCost).toFixed(2));
      const totalDiscount = Number((comboDiscount + couponDiscount + pixDiscount).toFixed(2));

      // Estimativa de taxas do gateway e lucro líquido real
      const feeRate = paymentMethod === 'pix'
        ? BUSINESS_RULES.gatewayFees.pix
        : (Number(installments) > 1 ? BUSINESS_RULES.gatewayFees.credit_card_3x : BUSINESS_RULES.gatewayFees.credit_card_1x);
      const gatewayFee = Number((finalTotal * feeRate).toFixed(2));
      const netRevenueAfterFees = finalTotal - shippingCost - gatewayFee - BUSINESS_RULES.packagingCostPerOrder;

      const netProfitRetail = Number((netRevenueAfterFees - supplierRetailTotal).toFixed(2));
      const netProfitWholesale = Number((netRevenueAfterFees - supplierWholesaleTotal).toFixed(2));

      const db = loadLocalDb();
      const openBatch = recalculateOpenSupplierBatch(db);
      const orderSeq = String(db.orders.length + 101).padStart(4, '0');
      const orderNumber = `CSP-${orderSeq}`;
      const orderId = crypto.randomUUID();

      const orderRecord = {
        id: orderId,
        order_number: orderNumber,
        customer_snapshot: {
          name: customer.name,
          email: customer.email || '',
          phone: customer.phone,
          cpf: customer.cpf || '',
          cep: customer.cep || '',
          address: customer.address || {}
        },
        channel: 'site',
        payment_gateway: paymentGateway,
        payment_method: paymentMethod,
        installments: Number(installments || 1),
        payment_status: paymentMethod === 'credit_card' ? 'approved' : 'pending',
        fulfillment_status: paymentMethod === 'credit_card'
          ? (hasOnDemand ? 'awaiting_batch' : 'in_separation')
          : 'awaiting_payment',
        subtotal: Number(subtotalCard.toFixed(2)),
        discount: totalDiscount,
        combo_label: comboLabel,
        customization_total: Number(customizationTotal.toFixed(2)),
        shipping_cost: shippingCost,
        shipping_label: chosenShip.name,
        shipping_eta_days: chosenShip.estimatedBusinessDays,
        shipping_breakdown: chosenShip.breakdown,
        total: finalTotal,
        gateway_fee: gatewayFee,
        packaging_cost: BUSINESS_RULES.packagingCostPerOrder,
        supplier_cost_retail: Number(supplierRetailTotal.toFixed(2)),
        supplier_cost_wholesale: Number(supplierWholesaleTotal.toFixed(2)),
        net_profit_retail: netProfitRetail,
        net_profit_wholesale: netProfitWholesale,
        coupon_code: upperCoupon || null,
        supplier_batch_id: hasOnDemand ? openBatch.id : null,
        items: validatedItems,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      // Integração com Gateway (Mercado Pago / PIX)
      const paymentResult = await createMercadoPagoPayment(orderRecord);
      orderRecord.pix_qr_code = paymentResult.pix_qr_code || null;
      orderRecord.pix_qr_base64 = paymentResult.pix_qr_base64 || null;
      orderRecord.payment_url = paymentResult.checkout_url || null;
      orderRecord.external_payment_id = paymentResult.external_payment_id || null;
      orderRecord.gateway_mode = paymentResult.mode;

      db.orders.unshift(orderRecord);

      if (orderRecord.payment_status === 'approved') {
        for (const it of validatedItems) {
          const ov = db.product_overrides[it.sku] || {};
          ov.sales_30d = Number(ov.sales_30d || 0) + it.quantity;
          if (it.fulfillment_mode === 'in_stock') {
            const st = { ...(ov.stock_by_size || {}) };
            st[it.size] = Math.max(0, Number(st[it.size] || 0) - it.quantity);
            ov.stock_by_size = st;
          }
          db.product_overrides[it.sku] = ov;
        }
      }

      recalculateOpenSupplierBatch(db);
      saveLocalDb(db);

      // Persiste também no Supabase quando configurado
      const supaOrderPayload = { ...orderRecord };
      delete supaOrderPayload.items;
      delete supaOrderPayload.combo_label;
      delete supaOrderPayload.shipping_label;
      delete supaOrderPayload.shipping_eta_days;
      delete supaOrderPayload.shipping_breakdown;
      delete supaOrderPayload.gateway_mode;
      const supaSync = await supabaseRequest('orders', 'POST', supaOrderPayload);

      return sendJson(res, 201, {
        order: orderRecord,
        payment: paymentResult,
        supabaseSynced: supaSync.synced
      });
    }

    // 4. POST /api/orders/:orderNumber/confirm-payment — Confirmação de PIX / Simulador de Webhook
    if (pathname.startsWith('/api/orders/') && pathname.endsWith('/confirm-payment') && req.method === 'POST') {
      const parts = pathname.split('/');
      const orderNumber = parts[3];
      const updated = await markOrderApproved(orderNumber, `SIM-PIX-${Date.now()}`);
      if (!updated) return sendJson(res, 404, { error: 'Pedido não encontrado.' });
      return sendJson(res, 200, { ok: true, order: updated });
    }

    // 5. GET /api/orders/:orderNumber — Consulta pública de rastreio do pedido
    if (pathname.startsWith('/api/orders/') && req.method === 'GET') {
      const orderNumber = pathname.split('/')[3];
      const db = loadLocalDb();
      const order = db.orders.find((o) => o.order_number.toUpperCase() === orderNumber.toUpperCase());
      if (!order) return sendJson(res, 404, { error: 'Pedido não encontrado.' });
      return sendJson(res, 200, {
        order_number: order.order_number,
        payment_status: order.payment_status,
        fulfillment_status: order.fulfillment_status,
        shipping_label: order.shipping_label,
        shipping_eta_days: order.shipping_eta_days,
        shipping_breakdown: order.shipping_breakdown,
        tracking_code: order.tracking_code || null,
        total: order.total,
        created_at: order.created_at,
        items: order.items.map((i) => ({
          product_name: i.product_name,
          size: i.size,
          quantity: i.quantity,
          custom_name: i.custom_name,
          custom_number: i.custom_number,
          fulfillment_mode: i.fulfillment_mode,
          image_url: i.image_url
        }))
      });
    }

    // 6. POST /api/webhooks/:provider — Receptor oficial de Webhooks (Mercado Pago, Mercado Livre, Stripe, Asaas)
    if (pathname.startsWith('/api/webhooks/') && req.method === 'POST') {
      const provider = pathname.split('/')[3];
      const payload = await readJsonBody(req);
      const db = loadLocalDb();
      db.webhook_events.unshift({
        id: crypto.randomUUID(),
        provider,
        event_type: payload.type || payload.topic || payload.event || 'notification',
        external_id: String(payload.data?.id || payload.resource || payload.id || ''),
        payload,
        created_at: new Date().toISOString()
      });
      if (db.webhook_events.length > 100) db.webhook_events.length = 100;
      saveLocalDb(db);

      // Se for notificação de pagamento aprovado no Mercado Pago com external_reference
      if (provider === 'mercadopago' && payload.external_reference) {
        await markOrderApproved(payload.external_reference, String(payload.data?.id || 'MP-WEBHOOK'));
      }
      // Se for pedido importado do Mercado Livre
      if (provider === 'mercadolivre' && payload.order) {
        const mlOrd = payload.order;
        const dbNow = loadLocalDb();
        dbNow.orders.unshift({
          id: crypto.randomUUID(),
          order_number: `ML-${mlOrd.id || Date.now().toString().slice(-5)}`,
          customer_snapshot: { name: mlOrd.buyer_name || 'Comprador Mercado Livre', phone: mlOrd.buyer_phone || '' },
          channel: 'mercadolivre',
          payment_gateway: 'mercadolivre',
          payment_method: 'checkout_pro',
          installments: 1,
          payment_status: 'approved',
          fulfillment_status: 'awaiting_batch',
          subtotal: Number(mlOrd.total || 259.90),
          discount: 0,
          customization_total: 0,
          shipping_cost: 0,
          total: Number(mlOrd.total || 259.90),
          gateway_fee: Number(((mlOrd.total || 259.90) * 0.13 + 23.90).toFixed(2)),
          packaging_cost: 3.50,
          supplier_cost_retail: 140,
          supplier_cost_wholesale: 100,
          net_profit_retail: Number(((mlOrd.total || 259.90) * 0.87 - 23.90 - 3.50 - 140).toFixed(2)),
          net_profit_wholesale: Number(((mlOrd.total || 259.90) * 0.87 - 23.90 - 3.50 - 100).toFixed(2)),
          supplier_batch_id: recalculateOpenSupplierBatch(dbNow).id,
          items: mlOrd.items || [],
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
        recalculateOpenSupplierBatch(dbNow);
        saveLocalDb(dbNow);
      }

      return sendJson(res, 200, { received: true, provider });
    }

    // ========================================================================
    // ROTAS ADMINISTRATIVAS (/api/admin/*)
    // ========================================================================
    if (pathname === '/api/admin/dashboard' && req.method === 'GET') {
      const db = loadLocalDb();
      const { categories, products } = getMergedCatalog();
      const openBatch = recalculateOpenSupplierBatch(db);
      saveLocalDb(db);

      const paidOrders = db.orders.filter((o) => o.payment_status === 'approved');
      const grossRevenue = paidOrders.reduce((s, o) => s + Number(o.total || 0), 0);
      const profitRetailBasis = paidOrders.reduce((s, o) => s + Number(o.net_profit_retail || 0), 0);
      const profitWholesaleBasis = paidOrders.reduce((s, o) => s + Number(o.net_profit_wholesale || 0), 0);

      // Gera texto formatado pronto para enviar no WhatsApp do fornecedor!
      const pendingItemsForSupplier = [];
      for (const ord of db.orders) {
        if (ord.supplier_batch_id === openBatch.id && ord.payment_status !== 'cancelled') {
          for (const it of ord.items || []) {
            if (it.fulfillment_mode === 'on_demand') {
              pendingItemsForSupplier.push({
                order_number: ord.order_number,
                payment_status: ord.payment_status,
                sku: it.sku,
                product_name: it.product_name,
                size: it.size,
                quantity: it.quantity,
                custom_name: it.custom_name,
                custom_number: it.custom_number,
                cost_retail: it.cost_retail,
                cost_wholesale: it.cost_wholesale
              });
            }
          }
        }
      }

      const whatsappSupplierLines = [
        `🔥 *PEDIDO CONSPIRE CLUB — ${openBatch.batch_code}*`,
        `📦 Modalidade: *${openBatch.pricing_applied === 'wholesale' ? 'ATACADO (≥6 peças)' : 'AVULSO / VAREJO'}* (${openBatch.total_items} peças)`,
        `-----------------------------------`
      ];
      pendingItemsForSupplier.forEach((it, idx) => {
        const pers = (it.custom_name || it.custom_number)
          ? ` | ✍️ Personalizar: ${it.custom_name || ''} #${it.custom_number || ''}`
          : ' | Lisa (sem nome/nº)';
        whatsappSupplierLines.push(
          `${idx + 1}. *${it.quantity}x ${it.product_name}* — Tam: *${it.size}*${pers} _(Ref: ${it.sku} / ${it.order_number})_`
        );
      });
      whatsappSupplierLines.push(`-----------------------------------`);
      whatsappSupplierLines.push(`💰 Custo estimado lote: *R$ ${openBatch.total_supplier_cost.toFixed(2)}*`);

      // Recomendações Curva ABC para transição Demanda -> Estoque Próprio
      const abcRecommendations = [...products]
        .sort((a, b) => (b.sales_30d || 0) - (a.sales_30d || 0))
        .slice(0, 12)
        .map((p) => ({
          sku: p.sku,
          name: p.name,
          team: p.team,
          category_slug: p.category_slug,
          fulfillment_mode: p.fulfillment_mode,
          total_stock: p.total_stock,
          sales_30d: p.sales_30d || 0,
          extra_margin_per_unit: Number((p.cost_retail - p.cost_wholesale).toFixed(2)),
          status_recommendation:
            (p.sales_30d || 0) >= 5
              ? 'ESTOCAR M e G (Gatilho Atingido!)'
              : 'Manter Sob Demanda (Lote)'
        }));

      const cfg = getRuntimeConfig();

      return sendJson(res, 200, {
        kpis: {
          totalCatalogProducts: products.length,
          inStockProducts: products.filter((p) => p.total_stock > 0).length,
          totalOrders: db.orders.length,
          paidOrdersCount: paidOrders.length,
          grossRevenue: Number(grossRevenue.toFixed(2)),
          netProfitCurrent: Number(
            (openBatch.pricing_applied === 'wholesale' ? profitWholesaleBasis : profitRetailBasis).toFixed(2)
          ),
          netProfitRetailBasis: Number(profitRetailBasis.toFixed(2)),
          netProfitWholesaleBasis: Number(profitWholesaleBasis.toFixed(2))
        },
        openBatch,
        pendingItemsForSupplier,
        supplierWhatsappText: whatsappSupplierLines.join('\n'),
        abcRecommendations,
        orders: db.orders.slice(0, 50),
        batches: db.supplier_batches,
        webhooks: db.webhook_events.slice(0, 20),
        categories,
        integrationsStatus: {
          supabaseUrl: cfg.supabaseUrl,
          supabaseConfigured: Boolean(cfg.supabaseUrl && (cfg.supabaseServiceKey || cfg.supabaseAnonKey)),
          mpConfigured: Boolean(cfg.mpAccessToken),
          mlConfigured: Boolean(cfg.mlAccessToken),
          stripeConfigured: Boolean(cfg.stripeSecretKey),
          asaasConfigured: Boolean(cfg.asaasApiKey),
          whatsappNumber: cfg.whatsappNumber
        }
      });
    }

    // Atualiza estoque / modo pronta entrega / preço de um produto
    if (pathname === '/api/admin/products/update' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const { sku, price_card, fulfillment_mode, stock_by_size, active } = body;
      if (!sku) return sendJson(res, 400, { error: 'SKU obrigatório.' });

      const db = loadLocalDb();
      const current = db.product_overrides[sku] || {};
      if (price_card !== undefined) current.price_card = Number(price_card);
      if (fulfillment_mode !== undefined) current.fulfillment_mode = fulfillment_mode;
      if (stock_by_size !== undefined) current.stock_by_size = stock_by_size;
      if (active !== undefined) current.active = Boolean(active);
      db.product_overrides[sku] = current;
      saveLocalDb(db);

      await supabaseRequest(`products?sku=eq.${encodeURIComponent(sku)}`, 'PATCH', current);
      return sendJson(res, 200, { ok: true, sku, updated: current });
    }

    // Atualiza status operacional / código de rastreio de um pedido
    if (pathname === '/api/admin/orders/update' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const { order_number, fulfillment_status, tracking_code, payment_status } = body;
      const db = loadLocalDb();
      const ord = db.orders.find((o) => o.order_number === order_number);
      if (!ord) return sendJson(res, 404, { error: 'Pedido não encontrado.' });

      if (payment_status === 'approved' && ord.payment_status !== 'approved') {
        await markOrderApproved(order_number);
      }
      const dbFresh = loadLocalDb();
      const ordFresh = dbFresh.orders.find((o) => o.order_number === order_number);
      if (fulfillment_status) ordFresh.fulfillment_status = fulfillment_status;
      if (tracking_code !== undefined) ordFresh.tracking_code = tracking_code;
      ordFresh.updated_at = new Date().toISOString();
      saveLocalDb(dbFresh);

      await supabaseRequest(`orders?order_number=eq.${encodeURIComponent(order_number)}`, 'PATCH', {
        fulfillment_status: ordFresh.fulfillment_status,
        tracking_code: ordFresh.tracking_code,
        updated_at: ordFresh.updated_at
      });
      return sendJson(res, 200, { ok: true, order: ordFresh });
    }

    // Fecha lote atual com o fornecedor e abre o próximo
    if (pathname === '/api/admin/batches/close' && req.method === 'POST') {
      const db = loadLocalDb();
      const openBatch = db.supplier_batches.find((b) => b.status === 'open');
      if (openBatch) {
        openBatch.status = 'ordered';
        openBatch.ordered_at = new Date().toISOString();
        for (const ord of db.orders) {
          if (ord.supplier_batch_id === openBatch.id && ord.payment_status === 'approved') {
            ord.fulfillment_status = 'ordered_supplier';
          }
        }
      }
      const nextBatch = recalculateOpenSupplierBatch(db);
      saveLocalDb(db);
      return sendJson(res, 200, { ok: true, closedBatch: openBatch, newOpenBatch: nextBatch });
    }

    // Salva credenciais de integração em tempo real (Supabase, Mercado Pago, Mercado Livre, Stripe, Asaas)
    if (pathname === '/api/admin/integrations' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const db = loadLocalDb();
      db.integration_runtime = {
        ...db.integration_runtime,
        ...body
      };
      saveLocalDb(db);
      return sendJson(res, 200, { ok: true, message: 'Integrações atualizadas com sucesso.' });
    }

    // Sincroniza todo o catálogo local direto para as tabelas do Supabase!
    if (pathname === '/api/admin/supabase/sync' && req.method === 'POST') {
      const { categories, products } = getMergedCatalog();
      const catPayload = categories.map((c) => ({
        slug: c.slug,
        name: c.name,
        description: c.description,
        cost_wholesale: c.cost_wholesale,
        cost_retail: c.cost_retail,
        suggested_price_card: c.suggested_price_card,
        suggested_price_ml_classic: c.suggested_price_ml_classic,
        suggested_price_ml_premium: c.suggested_price_ml_premium,
        default_sizes: c.default_sizes
      }));

      const catRes = await supabaseRequest(
        'categories?on_conflict=slug',
        'POST',
        catPayload,
        'resolution=merge-duplicates,return=representation'
      );
      if (!catRes.synced) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY válidos e execute a migration SQL primeiro.',
          details: catRes
        });
      }

      const prodPayload = products.map((p) => ({
        sku: p.sku,
        slug: p.slug,
        name: p.name,
        team: p.team,
        league: p.league,
        brand: p.brand,
        category_slug: p.category_slug,
        edition: p.edition,
        description: p.description,
        cost_wholesale: p.cost_wholesale,
        cost_retail: p.cost_retail,
        price_card: p.price_card,
        price_compare_at: p.price_compare_at,
        price_ml_classic: p.price_ml_classic,
        price_ml_premium: p.price_ml_premium,
        sizes: p.sizes,
        stock_by_size: p.stock_by_size || {},
        fulfillment_mode: p.fulfillment_mode,
        lead_time_days: p.lead_time_days || 5,
        allow_customization: p.allow_customization !== false,
        images: p.images,
        tags: p.tags || [],
        featured: Boolean(p.featured),
        active: p.active !== false
      }));

      const prodRes = await supabaseRequest(
        'products?on_conflict=sku',
        'POST',
        prodPayload,
        'resolution=merge-duplicates,return=representation'
      );

      return sendJson(res, 200, {
        ok: prodRes.synced,
        syncedCategories: categories.length,
        syncedProducts: products.length,
        details: prodRes.synced ? 'Catálogo completo enviado ao Supabase!' : prodRes
      });
    }

    // Publica ou gera Payload para o Mercado Livre
    if (pathname === '/api/admin/mercadolivre/publish' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const { sku, listingType = 'gold_special' } = body;
      const { products } = getMergedCatalog();
      const prod = products.find((p) => p.sku === sku);
      if (!prod) return sendJson(res, 404, { error: 'Produto não encontrado.' });

      const origin = `http://${req.headers.host || `localhost:${PORT}`}`;
      const mlPayload = buildMercadoLivreItemPayload(prod, listingType, origin);
      const cfg = getRuntimeConfig();

      if (cfg.mlAccessToken) {
        const mlRes = await fetch('https://api.mercadolibre.com/items', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfg.mlAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(mlPayload)
        });
        const mlData = await mlRes.json();
        if (mlRes.ok && mlData.id) {
          const db = loadLocalDb();
          db.product_overrides[sku] = {
            ...(db.product_overrides[sku] || {}),
            ml_item_id: mlData.id,
            ml_status: 'active',
            ml_permalink: mlData.permalink
          };
          saveLocalDb(db);
          return sendJson(res, 200, { ok: true, live: true, mlItem: mlData, payload: mlPayload });
        }
        return sendJson(res, 200, {
          ok: false,
          live: false,
          warning: mlData.message || 'Erro retornado pela API do Mercado Livre',
          mlResponse: mlData,
          payload: mlPayload
        });
      }

      // Modo Prévia / Sandbox pronto para publicar assim que conectar token OAuth do ML
      const db = loadLocalDb();
      const mockId = `MLB-SIM-${sku.replace(/[^0-9]/g, '')}`;
      db.product_overrides[sku] = {
        ...(db.product_overrides[sku] || {}),
        ml_item_id: mockId,
        ml_status: 'ready_preview'
      };
      saveLocalDb(db);

      return sendJson(res, 200, {
        ok: true,
        live: false,
        mode: 'preview_ready',
        simulated_id: mockId,
        payload: mlPayload
      });
    }

    // Exporta planilha CSV completa para Mercado Livre / Bling / Tiny ERP
    if (pathname === '/api/admin/mercadolivre/export.csv' && req.method === 'GET') {
      const { products } = getMergedCatalog();
      const header = [
        'SKU',
        'Titulo_Anuncio_ML_60chars',
        'Time',
        'Categoria',
        'Custo_Varejo',
        'Custo_Atacado',
        'Preco_Site_PIX',
        'Preco_Site_Cartao',
        'Preco_ML_Classico_13pct',
        'Preco_ML_Premium_18pct',
        'Disponibilidade_Envio',
        'Tamanhos',
        'Imagem_Principal'
      ].join(';');

      const rows = products.map((p) => [
        p.sku,
        `"${`${p.name} ${p.edition || ''}`.trim().slice(0, 60).replace(/"/g, '""')}"`,
        `"${p.team}"`,
        p.category_slug,
        p.cost_retail.toFixed(2).replace('.', ','),
        p.cost_wholesale.toFixed(2).replace('.', ','),
        p.price_pix.toFixed(2).replace('.', ','),
        p.price_card.toFixed(2).replace('.', ','),
        p.price_ml_classic.toFixed(2).replace('.', ','),
        p.price_ml_premium.toFixed(2).replace('.', ','),
        p.fulfillment_mode === 'on_demand' ? '5 dias (Sob Encomenda)' : 'Imediato (Pronta Entrega)',
        `"${(p.sizes || []).join(',')}"`,
        p.images[0] || ''
      ].join(';'));

      const csv = '\uFEFF' + [header, ...rows].join('\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="catalogo-conspire-mercadolivre.csv"'
      });
      return res.end(csv);
    }

    // ========================================================================
    // ARQUIVOS ESTÁTICOS (STOREFRONT & ASSETS)
    // ========================================================================
    let filePath = pathname === '/' || pathname === '/admin'
      ? path.join(PUBLIC_DIR, 'index.html')
      : path.join(PUBLIC_DIR, pathname);

    // Prevenção contra Path Traversal
    const resolvedPath = path.resolve(filePath);
    if (!resolvedPath.startsWith(path.resolve(PUBLIC_DIR))) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
      const ext = path.extname(resolvedPath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.jpg' || ext === '.jpeg' || ext === '.png' ? 'public, max-age=86400' : 'no-cache'
      });
      return fs.createReadStream(resolvedPath).pipe(res);
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Não encontrado');
  } catch (err) {
    console.error('[CONSPIRE ERROR]', err);
    sendJson(res, 500, { error: err.message || 'Erro interno no servidor' });
  }
});

server.listen(PORT, () => {
  console.log(`\n🐆 CONSPIRE CLUB E-Commerce rodando em: http://localhost:${PORT}`);
  console.log(`⚙️  Painel Admin & Hub Supabase/ML:     http://localhost:${PORT}/admin\n`);
});
