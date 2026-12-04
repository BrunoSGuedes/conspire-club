-- ============================================================================
-- CONSPIRE CLUB — Esquema Oficial Supabase (PostgreSQL)
-- Operação Híbrida: Sob Encomenda (On-Demand) -> Lote Atacado -> Estoque Próprio
-- Integrações: Mercado Pago, Mercado Livre, Stripe, Asaas
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. CATEGORIAS E REGRAS DE CUSTO DO FORNECEDOR
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text,
  cost_wholesale numeric(10,2) not null, -- Custo Atacado no fornecedor (ex: R$ 100)
  cost_retail numeric(10,2) not null,    -- Custo Varejo avulso no fornecedor (ex: R$ 140)
  suggested_price_card numeric(10,2) not null,
  suggested_price_ml_classic numeric(10,2) not null,
  suggested_price_ml_premium numeric(10,2) not null,
  default_sizes jsonb not null default '["P","M","G","GG","G1"]'::jsonb,
  created_at timestamptz not null default now()
);

-- 2. PRODUTOS (CATÁLOGO COMPLETO)
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  slug text unique not null,
  name text not null,
  team text not null,
  league text not null default 'Europa',
  brand text not null default 'Importada',
  category_slug text not null references public.categories(slug) on update cascade,
  edition text,
  description text,
  cost_wholesale numeric(10,2) not null,
  cost_retail numeric(10,2) not null,
  price_card numeric(10,2) not null,
  price_pix numeric(10,2) generated always as (round(price_card * 0.95, 2)) stored,
  price_compare_at numeric(10,2),
  price_ml_classic numeric(10,2) not null,
  price_ml_premium numeric(10,2) not null,
  sizes jsonb not null default '["P","M","G","GG","G1"]'::jsonb,
  stock_by_size jsonb not null default '{}'::jsonb, -- ex: {"P":0,"M":3,"G":2,"GG":0,"G1":0}
  fulfillment_mode text not null default 'on_demand' check (fulfillment_mode in ('on_demand', 'in_stock', 'hybrid')),
  lead_time_days integer not null default 5, -- Dias extras sob encomenda
  allow_customization boolean not null default true,
  images text[] not null default '{}',
  tags text[] not null default '{}',
  ml_item_id text, -- ex: MLB492819201
  ml_status text default 'not_listed' check (ml_status in ('not_listed', 'active', 'paused', 'error')),
  ml_permalink text,
  featured boolean not null default false,
  active boolean not null default true,
  sales_30d integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category on public.products(category_slug);
create index if not exists idx_products_team on public.products(team);
create index if not exists idx_products_league on public.products(league);
create index if not exists idx_products_fulfillment on public.products(fulfillment_mode);

-- 3. CLIENTES
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text not null,
  cpf text,
  cep text,
  address jsonb not null default '{}'::jsonb,
  total_orders integer not null default 0,
  total_spent numeric(10,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_customers_email on public.customers(email);
create index if not exists idx_customers_phone on public.customers(phone);

-- 4. LOTES DE COMPRA NO FORNECEDOR (OTIMIZADOR ATACADO VS VAREJO)
create table if not exists public.supplier_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text unique not null,
  status text not null default 'open' check (status in ('open', 'ordered', 'in_transit', 'received', 'closed')),
  min_wholesale_qty integer not null default 6, -- Mínimo de peças variadas p/ preço de atacado
  total_items integer not null default 0,
  pricing_applied text not null default 'retail' check (pricing_applied in ('retail', 'wholesale')),
  total_supplier_cost numeric(10,2) not null default 0,
  savings_vs_retail numeric(10,2) not null default 0,
  supplier_notes text,
  ordered_at timestamptz,
  received_at timestamptz,
  created_at timestamptz not null default now()
);

-- 5. PEDIDOS
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text unique not null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_snapshot jsonb not null,
  channel text not null default 'site' check (channel in ('site', 'mercadolivre', 'whatsapp', 'instagram')),
  payment_gateway text not null default 'mercadopago' check (payment_gateway in ('mercadopago', 'stripe', 'asaas', 'mercadolivre', 'manual_pix')),
  payment_method text not null default 'pix' check (payment_method in ('pix', 'credit_card', 'checkout_pro', 'boleto')),
  installments integer not null default 1,
  payment_status text not null default 'pending' check (payment_status in ('pending', 'approved', 'in_process', 'rejected', 'cancelled', 'refunded')),
  fulfillment_status text not null default 'awaiting_payment' check (
    fulfillment_status in ('awaiting_payment', 'awaiting_batch', 'ordered_supplier', 'in_separation', 'shipped', 'delivered', 'cancelled')
  ),
  subtotal numeric(10,2) not null,
  discount numeric(10,2) not null default 0,
  customization_total numeric(10,2) not null default 0,
  shipping_cost numeric(10,2) not null default 0,
  total numeric(10,2) not null,
  gateway_fee numeric(10,2) not null default 0,
  packaging_cost numeric(10,2) not null default 3.50,
  supplier_cost_retail numeric(10,2) not null default 0,
  supplier_cost_wholesale numeric(10,2) not null default 0,
  net_profit_retail numeric(10,2) not null default 0,
  net_profit_wholesale numeric(10,2) not null default 0,
  coupon_code text,
  tracking_code text,
  external_payment_id text,
  external_preference_id text,
  payment_url text,
  pix_qr_code text,
  pix_qr_base64 text,
  supplier_batch_id uuid references public.supplier_batches(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_status on public.orders(payment_status, fulfillment_status);
create index if not exists idx_orders_channel on public.orders(channel);
create index if not exists idx_orders_created on public.orders(created_at desc);

-- 6. ITENS DO PEDIDO
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  sku text not null,
  product_name text not null,
  category_slug text not null,
  size text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(10,2) not null,
  custom_name text,
  custom_number text,
  customization_fee numeric(10,2) not null default 0,
  fulfillment_mode text not null default 'on_demand',
  cost_retail numeric(10,2) not null default 0,
  cost_wholesale numeric(10,2) not null default 0,
  image_url text
);

create index if not exists idx_order_items_order on public.order_items(order_id);

-- 7. CONFIGURAÇÕES DE INTEGRAÇÃO E LOGS DE WEBHOOKS
create table if not exists public.integration_settings (
  provider text primary key, -- 'supabase', 'mercadopago', 'mercadolivre', 'stripe', 'asaas'
  enabled boolean not null default false,
  environment text not null default 'sandbox' check (environment in ('sandbox', 'production')),
  public_config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_type text not null,
  external_id text,
  payload jsonb not null,
  processed boolean not null default false,
  error_message text,
  created_at timestamptz not null default now()
);

-- 8. VIEW INTELIGENTE: GATILHO CURVA ABC (QUANDO MIGRAR DA DEMANDA PARA ESTOQUE)
create or replace view public.v_abc_stock_recommendations as
select
  p.id,
  p.sku,
  p.name,
  p.team,
  p.category_slug,
  p.fulfillment_mode,
  p.sales_30d,
  p.cost_retail,
  p.cost_wholesale,
  (p.cost_retail - p.cost_wholesale) as extra_profit_per_unit_in_stock,
  case
    when p.sales_30d >= 8 then 'ALTA PRIORIDADE: Estocar grade M (3 un) + G (3 un) + GG (1 un)'
    when p.sales_30d >= 5 then 'RECOMENDADO: Estocar M (2 un) + G (2 un) p/ Pronta Entrega e Mercado Livre'
    else 'MANTER SOB DEMANDA: Agrupar em lotes semanais de atacado'
  end as recommendation
from public.products p
where p.active = true
order by p.sales_30d desc, (p.cost_retail - p.cost_wholesale) desc;

-- 9. ROW LEVEL SECURITY (RLS)
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.supplier_batches enable row level security;
alter table public.integration_settings enable row level security;
alter table public.webhook_events enable row level security;

-- Leitura pública apenas do catálogo ativo (Storefront)
drop policy if exists "Catálogo público de categorias" on public.categories;
create policy "Catálogo público de categorias"
  on public.categories for select
  to anon, authenticated
  using (true);

drop policy if exists "Catálogo público de produtos ativos" on public.products;
create policy "Catálogo público de produtos ativos"
  on public.products for select
  to anon, authenticated
  using (active = true);

-- Escrita e leitura sensível restritas ao Backend (service_role)
-- (service_role ignora RLS por padrão no Supabase, garantindo segurança máxima de preços e CPF)
