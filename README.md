# 🐆 CONSPIRE CLUB — E-Commerce Oficial & Hub de Operações

Loja virtual completa da marca **CONSPIRE** (*Conspire Club • Football Culture*), com o mascote oficial **Vex (Pantera Negra Camisa 10)**, catálogo real de **93 produtos curados** (a partir das 123 fotos originais higienizadas, sem duplicatas e com múltiplos ângulos agrupados), backend preparado para **Supabase (PostgreSQL)** e integrações nativas com **Mercado Pago**, **Mercado Livre**, **Stripe** e **Asaas**.

---

## 🚀 Como iniciar a loja localmente

```bash
cd ~/Documents/17-Loja-Conspire
/opt/homebrew/bin/node server.js
```

Acesse no navegador:
- **Vitrine (Storefront)**: http://localhost:5190
- **Painel Gestor & Hub Supabase / Mercado Livre**: http://localhost:5190/admin

---

## 📦 Estrutura do Projeto

```text
17-Loja-Conspire/
├── server.js                                  # Servidor Node.js (API REST + Webhooks + Checkout Seguro)
├── .env.example                               # Modelo de chaves (Supabase, Mercado Pago, ML, Stripe, Asaas)
├── data/
│   ├── catalog.json                           # 93 produtos reais catalogados + custos e preços sugeridos
│   └── local_db.json                          # Banco espelho automático p/ uso imediato antes do Supabase
├── supabase/
│   ├── migrations/001_conspire_schema.sql     # Schema completo PostgreSQL + RLS + View Curva ABC
│   └── seed.sql                               # Seed SQL completo das categorias e 93 produtos
└── public/
    ├── index.html                             # Vitrine + Modais + Sacola + Painel Administrativo
    ├── css/styles.css                         # Tema Stadium Arena (Obsidian, Floodlight Volt & Gold)
    ├── js/app.js                              # Lógica completa de loja, checkout, lote atacado e simulador
    └── assets/
        ├── brand/                             # Mascote Vex (mascot.jpg) e Escudo Oficial (crest.jpg)
        └── products/                          # 112 fotos reais organizadas com nomes amigáveis p/ SEO
```

---

## 🔌 Como ativar o Supabase e os Gateways em Produção

1. **Banco de Dados Supabase**:
   - Crie um projeto em https://supabase.com
   - No **SQL Editor**, execute o arquivo `supabase/migrations/001_conspire_schema.sql`
   - Copie `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` para o arquivo `.env` (ou cole direto na aba **🔌 Supabase, Mercado Livre & Gateways** do Painel Gestor) e clique em **🚀 Sincronizar Todos os Produtos p/ Supabase** (ou rode `supabase/seed.sql`).
2. **Pagamentos (Mercado Pago / Stripe / Asaas)**:
   - Cole seu `MP_ACCESS_TOKEN` no `.env` ou no Painel Gestor para gerar **PIX Copia e Cola real** e links **Checkout Pro** automaticamente.
   - Aponte os Webhooks do painel de desenvolvedor para:
     - `https://seu-dominio.com.br/api/webhooks/mercadopago`
     - `https://seu-dominio.com.br/api/webhooks/mercadolivre`
     - `https://seu-dominio.com.br/api/webhooks/stripe`
     - `https://seu-dominio.com.br/api/webhooks/asaas`
3. **Mercado Livre**:
   - Exporte a planilha pronta em `http://localhost:5190/api/admin/mercadolivre/export.csv` ou conecte seu `ML_ACCESS_TOKEN` para publicar direto via API `/items` (com proteção automática de reputação `MANUFACTURING_TIME: 5 dias` para produtos sob encomenda).
