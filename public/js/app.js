/**
 * CONSPIRE BRASIL — Flagship Sportswear Storefront + Backoffice
 * UX inspirada em Nike.com.br, Adidas.com.br e Centauro.com.br
 */

const fmtBRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Escudos minimalistas com cores oficiais de cada clube/seleção para a régua "ESCOLHA SEU TIME"
const CLUB_CRESTS = [
  { team: 'Flamengo', label: 'Flamengo', c1: '#C8102E', c2: '#111111', abbr: 'CRF' },
  { team: 'Corinthians', label: 'Corinthians', c1: '#111111', c2: '#FFFFFF', abbr: 'SCCP' },
  { team: 'Palmeiras', label: 'Palmeiras', c1: '#006437', c2: '#FFFFFF', abbr: 'SEP' },
  { team: 'São Paulo', label: 'São Paulo', c1: '#C8102E', c2: '#111111', abbr: 'SPFC' },
  { team: 'Real Madrid', label: 'Real Madrid', c1: '#FFFFFF', c2: '#D4AF37', abbr: 'RMA' },
  { team: 'Barcelona', label: 'Barcelona', c1: '#004D98', c2: '#A50044', abbr: 'FCB' },
  { team: 'Seleção Brasil', label: 'Brasil', c1: '#FFDF00', c2: '#009C3B', abbr: 'CBF' },
  { team: 'Milan', label: 'AC Milan', c1: '#FB090B', c2: '#111111', abbr: 'ACM' },
  { team: 'Arsenal', label: 'Arsenal', c1: '#EF0107', c2: '#063672', abbr: 'ARS' },
  { team: 'Chelsea', label: 'Chelsea', c1: '#034694', c2: '#DBA111', abbr: 'CFC' },
  { team: 'PSG', label: 'PSG', c1: '#004170', c2: '#DA291C', abbr: 'PSG' },
  { team: 'Seleção Argentina', label: 'Argentina', c1: '#74ACDF', c2: '#FFFFFF', abbr: 'AFA' },
  { team: 'Vasco da Gama', label: 'Vasco', c1: '#111111', c2: '#FFFFFF', abbr: 'CRVG' },
  { team: 'Cruzeiro', label: 'Cruzeiro', c1: '#003A94', c2: '#FFFFFF', abbr: 'CEC' }
];

const CATEGORY_LABELS = {
  'camisa-jogador': 'Futebol • Versão Jogador',
  'conjunto-treino': 'Futebol • Conjunto de Treino',
  'conjunto-infantil': 'Futebol • Infantil (Camisa + Calção)',
  regata: 'Futebol • Regata Masculina'
};

const app = {
  catalog: [],
  categories: [],
  rules: {},
  brand: {},
  isStaticHost: false,

  state: {
    view: (window.location.pathname.endsWith('/admin') || window.location.hash === '#admin' || window.location.search.includes('admin=1')) ? 'admin' : 'store',
    category: 'all',
    league: 'all',
    team: 'all',
    size: 'all',
    brandFilter: 'all',
    availability: 'all',
    onlyFavorites: false,
    sidebarOpen: true,
    search: '',
    sort: 'featured',
    favorites: JSON.parse(localStorage.getItem('conspire_favs_v1') || '[]'),
    cart: JSON.parse(localStorage.getItem('conspire_cart_v2') || '[]'),
    coupon: '',
    activeProduct: null,
    selectedSize: '',
    wantCustom: false,
    customName: '',
    customNumber: '',
    adminTab: 'batch',
    adminData: null,
    sim: {
      costRetail: 140,
      costWholesale: 100,
      priceCard: 229.90,
      priceMlClassic: 259.90,
      packaging: 3.50,
      mlShipping: 23.90
    }
  },

  async init() {
    await this.loadCatalog();
    this.renderCartBadge();
    this.renderFavBadge();
    this.updateWaLink();

    if (this.state.view === 'admin') {
      await this.openAdmin();
    } else {
      this.renderTeamsRail();
      this.renderFeaturedCarousel();
      this.renderCatalogAll();
    }
  },

  async loadCatalog() {
    try {
      const res = await fetch('api/catalog');
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        this.catalog = data.products || [];
        this.categories = data.categories || [];
        this.rules = data.rules || {};
        this.brand = data.brand || {};
        this.isStaticHost = false;
        return;
      }
    } catch {}

    // Fallback estático para GitHub Pages / Netlify Static
    this.isStaticHost = true;
    const staticRes = await fetch('data/catalog.json');
    const raw = await staticRes.json();
    const overrides = JSON.parse(localStorage.getItem('conspire_static_overrides_v1') || '{}');
    this.categories = raw.categories || [];
    this.brand = { name: 'CONSPIRE', whatsappNumber: '5541999999999' };
    this.catalog = (raw.products || []).map((p) => {
      const ov = overrides[p.sku] || {};
      const merged = { ...p, ...ov };
      merged.price_pix = Number((merged.price_card * 0.95).toFixed(2));
      merged.total_stock = Object.values(merged.stock_by_size || {}).reduce((a, b) => a + Number(b || 0), 0);
      return merged;
    });
  },

  computeShippingLocal(cepRaw, subtotal, hasOnDemand) {
    const cep = String(cepRaw || '').replace(/\D/g, '');
    let pacPrice = 19.90, sedexPrice = 28.90, tPac = 5, tSedex = 2;
    if (cep.length >= 1) {
      const f = cep[0];
      if (f === '8' || f === '9') { pacPrice = 16.90; sedexPrice = 24.90; tPac = 4; tSedex = 2; }
      else if (f === '7') { pacPrice = 24.90; sedexPrice = 36.90; tPac = 6; tSedex = 3; }
      else if (f === '4' || f === '5') { pacPrice = 28.90; sedexPrice = 44.90; tPac = 8; tSedex = 4; }
      else if (f === '6') { pacPrice = 32.90; sedexPrice = 49.90; tPac = 9; tSedex = 5; }
    }
    const prep = hasOnDemand ? 5 : 1;
    const isFree = subtotal >= 379;
    return {
      options: [
        {
          id: 'pac',
          name: isFree ? 'Envio Econômico (Frete Grátis Conspire)' : 'PAC / Loggi Econômico',
          price: isFree ? 0 : pacPrice,
          estimatedBusinessDays: prep + tPac,
          breakdown: hasOnDemand ? `${prep} dias preparo + ${tPac} dias transporte` : `Postagem 24h + ${tPac} dias transporte`
        },
        {
          id: 'sedex',
          name: 'SEDEX Expresso c/ Seguro',
          price: isFree ? Number((sedexPrice - pacPrice).toFixed(2)) : sedexPrice,
          estimatedBusinessDays: prep + tSedex,
          breakdown: hasOnDemand ? `${prep} dias preparo + ${tSedex} dias expresso` : `Postagem 24h + ${tSedex} dias expresso`
        }
      ]
    };
  },

  updateWaLink() {
    const num = this.brand.whatsappNumber || '5541999999999';
    const el = document.getElementById('waFloatLink');
    if (el) {
      el.href = `https://wa.me/${num}?text=${encodeURIComponent('Olá! Vim pelo site oficial da Conspire Brasil e gostaria de atendimento.')}`;
    }
  },

  toast(msg) {
    const wrap = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast-bar';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  },

  scrollRail(id, delta) {
    const el = document.getElementById(id);
    if (el) el.scrollBy({ left: delta, behavior: 'smooth' });
  },

  // ==========================================================================
  // VIEWS & NAVEGAÇÃO
  // ==========================================================================
  setView(v) {
    this.state.view = v;
    document.getElementById('storefrontMain').style.display = v === 'store' ? 'block' : 'none';
    document.getElementById('pdpView').classList.toggle('active', v === 'pdp');
    document.getElementById('adminView').classList.toggle('active', v === 'admin');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  goHome() {
    this.setView('store');
    this.renderTeamsRail();
    this.renderFeaturedCarousel();
    this.renderCatalogAll();
  },

  scrollToCatalog() {
    if (this.state.view !== 'store') this.setView('store');
    document.getElementById('catalogoCompleto')?.scrollIntoView({ behavior: 'smooth' });
  },

  applyQuickNav(category, league, doScroll = false) {
    this.state.category = category;
    this.state.league = league;
    this.state.team = 'all';
    this.state.onlyFavorites = false;
    if (this.state.view !== 'store') this.setView('store');

    document.querySelectorAll('[data-topnav]').forEach((b) => {
      const k = b.getAttribute('data-topnav');
      const active =
        (category === 'all' && league === 'all' && k === 'all') ||
        (category !== 'all' && k === category) ||
        (league === 'Seleções' && k === 'selecoes');
      b.classList.toggle('active', active);
    });

    this.renderTeamsRail();
    this.renderCatalogAll();
    if (doScroll) this.scrollToCatalog();
  },

  selectTeamFromNav(teamName) {
    this.state.team = this.state.team === teamName ? 'all' : teamName;
    this.state.category = 'all';
    this.state.league = 'all';
    this.state.onlyFavorites = false;
    if (this.state.view !== 'store') this.setView('store');
    this.renderTeamsRail();
    this.renderCatalogAll();
    this.scrollToCatalog();
  },

  resetAllFilters() {
    this.state.category = 'all';
    this.state.league = 'all';
    this.state.team = 'all';
    this.state.size = 'all';
    this.state.brandFilter = 'all';
    this.state.availability = 'all';
    this.state.onlyFavorites = false;
    this.state.search = '';
    const inp = document.getElementById('searchInput');
    if (inp) inp.value = '';
    this.renderTeamsRail();
    this.renderCatalogAll();
  },

  setSearch(val) {
    this.state.search = val.trim().toLowerCase();
    if (this.state.view !== 'store') this.setView('store');
    this.renderCatalogGridOnly();
  },

  setSort(val) {
    this.state.sort = val;
    this.renderCatalogGridOnly();
  },

  toggleSidebarVisibility() {
    this.state.sidebarOpen = !this.state.sidebarOpen;
    const wrap = document.getElementById('catalogBodyWrap');
    const lbl = document.getElementById('toggleFiltersLabel');
    wrap.classList.toggle('filters-hidden', !this.state.sidebarOpen);
    lbl.textContent = this.state.sidebarOpen ? 'Ocultar Filtros' : 'Mostrar Filtros';
  },

  // ==========================================================================
  // FAVORITOS (WISHLIST HEART)
  // ==========================================================================
  toggleFav(sku, ev) {
    if (ev) ev.stopPropagation();
    const idx = this.state.favorites.indexOf(sku);
    if (idx >= 0) {
      this.state.favorites.splice(idx, 1);
      this.toast('Removido dos favoritos');
    } else {
      this.state.favorites.push(sku);
      this.toast('Salvo nos seus favoritos');
    }
    localStorage.setItem('conspire_favs_v1', JSON.stringify(this.state.favorites));
    this.renderFavBadge();
    this.renderFeaturedCarousel();
    this.renderCatalogGridOnly();
  },

  renderFavBadge() {
    const badge = document.getElementById('favCountBadge');
    if (!badge) return;
    const n = this.state.favorites.length;
    badge.style.display = n > 0 ? 'flex' : 'none';
    badge.textContent = n;
  },

  toggleFavoritesFilter() {
    if (this.state.favorites.length === 0) {
      this.toast('Clique no coração de qualquer produto para salvar nos favoritos.');
      return;
    }
    this.state.onlyFavorites = !this.state.onlyFavorites;
    if (this.state.view !== 'store') this.setView('store');
    this.renderCatalogAll();
    this.scrollToCatalog();
  },

  // ==========================================================================
  // RÉGUA "ESCOLHA SEU TIME" + COMPONENTE CARD ADIDAS.COM.BR
  // ==========================================================================
  renderTeamsRail() {
    const el = document.getElementById('teamsRail');
    if (!el) return;
    el.innerHTML = CLUB_CRESTS.map((c) => {
      const textFill = c.c1 === '#FFFFFF' || c.c1 === '#FFDF00' ? '#111111' : '#FFFFFF';
      return `
        <button type="button" class="team-crest-btn ${this.state.team === c.team ? 'active' : ''}"
          onclick="app.selectTeamFromNav('${c.team.replace(/'/g, "\\'")}')">
          <div class="crest-circle">
            <svg width="44" height="48" viewBox="0 0 44 48" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M22 3L39 9V23C39 34 31.5 41.5 22 45C12.5 41.5 5 34 5 23V9L22 3Z" fill="${c.c1}" stroke="#111111" stroke-width="1.6"/>
              <path d="M22 3L39 9V23C39 27 37.8 30.6 35.8 33.8L8.2 14.5V9L22 3Z" fill="${c.c2}" fill-opacity="0.32"/>
              <text x="22" y="27" text-anchor="middle" fill="${textFill}" font-family="Barlow Condensed, sans-serif" font-weight="800" font-size="12.5">${c.abbr}</text>
            </svg>
          </div>
          <span>${c.label}</span>
        </button>`;
    }).join('');
  },

  buildAdidasCard(p, idPrefix = 'cat') {
    const isLiked = this.state.favorites.includes(p.sku);
    const oldPrice = p.price_compare_at || Number((p.price_card * 1.18).toFixed(2));
    const instVal = (p.price_card / 3).toFixed(2).replace('.', ',');
    const secondImg = p.images[1] || p.images[0];
    const imgDomId = `${idPrefix}-img-${p.sku}`;

    let topBadge = '';
    if (p.total_stock > 0) {
      topBadge = `<span class="top-left-badge stock">PRONTA ENTREGA</span>`;
    } else if (p.league === 'Retrô' || (p.tags || []).includes('retro')) {
      topBadge = `<span class="top-left-badge retro">CLÁSSICA RETRÔ</span>`;
    } else if (p.featured) {
      topBadge = `<span class="top-left-badge">CONSPIRE 26/27</span>`;
    }

    const thumbsHtml =
      p.images.length > 1
        ? `<div class="hover-thumbs-strip" onclick="event.stopPropagation()">
            ${p.images
              .map(
                (u) =>
                  `<img src="${u}" alt="${p.name}" loading="lazy"
                    onmouseenter="document.getElementById('${imgDomId}').src='${u}'"
                    onclick="app.openProductPage('${p.sku}')" />`
              )
              .join('')}
          </div>`
        : '';

    return `
      <article class="adidas-card" onclick="app.openProductPage('${p.sku}')">
        <div class="adidas-media"
          onmouseenter="if('${secondImg}' !== '${p.images[0]}') document.getElementById('${imgDomId}').src='${secondImg}'"
          onmouseleave="document.getElementById('${imgDomId}').src='${p.images[0]}'">
          <img id="${imgDomId}" class="primary-img" src="${p.images[0]}" alt="${p.name}" loading="lazy" />
          ${topBadge}
          <button type="button" class="wish-heart-btn ${isLiked ? 'liked' : ''}"
            onclick="app.toggleFav('${p.sku}', event)" aria-label="Favoritar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.9">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
            </svg>
          </button>
          <div class="floating-price-tag">
            <span class="old">${fmtBRL(oldPrice)}</span>
            <span class="now">${fmtBRL(p.price_pix)} no PIX</span>
          </div>
        </div>
        ${thumbsHtml}
        <div class="adidas-card-body">
          <h3 class="adidas-card-title">${p.name}</h3>
          <span class="adidas-card-cat">${CATEGORY_LABELS[p.category_slug] || p.league}</span>
          <div class="adidas-card-inst">
            ou ${fmtBRL(p.price_card)} em <strong>3x de R$ ${instVal}</strong> sem juros
          </div>
        </div>
      </article>
    `;
  },

  renderFeaturedCarousel() {
    const rail = document.getElementById('featuredRail');
    if (!rail) return;
    const featuredList = this.catalog.filter((p) => p.featured).slice(0, 12);
    rail.innerHTML = featuredList.map((p) => this.buildAdidasCard(p, 'feat')).join('');
  },

  // ==========================================================================
  // SIDEBAR + CATÁLOGO COMPLETO
  // ==========================================================================
  renderCatalogAll() {
    this.renderSidebar();
    this.renderCatalogGridOnly();
  },

  renderSidebar() {
    const countCat = (slug) =>
      slug === 'all'
        ? this.catalog.length
        : slug === 'retro'
          ? this.catalog.filter((p) => p.league === 'Retrô' || (p.tags || []).includes('retro')).length
          : this.catalog.filter((p) => p.category_slug === slug).length;

    const cats = [
      { slug: 'all', label: 'Todos' },
      { slug: 'camisa-jogador', label: 'Camisas Jogador' },
      { slug: 'conjunto-treino', label: 'Conjuntos de Treino' },
      { slug: 'conjunto-infantil', label: 'Infantil (4 ao 14)' },
      { slug: 'regata', label: 'Regatas' },
      { slug: 'retro', label: 'Clássicas Retrô' }
    ];

    document.getElementById('sbCategories').innerHTML = cats
      .map(
        (c) => `
        <li>
          <label class="sb-item">
            <span>
              <input type="radio" name="f_cat" ${this.state.category === c.slug ? 'checked' : ''}
                onchange="app.state.category='${c.slug}'; app.renderCatalogAll();" />
              ${c.label}
            </span>
            <small>${countCat(c.slug)}</small>
          </label>
        </li>`
      )
      .join('');

    const leagues = ['all', 'Europa', 'Brasileirão', 'Seleções', 'Retrô', 'Mundo'];
    document.getElementById('sbLeagues').innerHTML = leagues
      .map((lg) => {
        const cnt = lg === 'all' ? this.catalog.length : this.catalog.filter((p) => p.league === lg).length;
        return `
          <li>
            <label class="sb-item">
              <span>
                <input type="radio" name="f_lg" ${this.state.league === lg ? 'checked' : ''}
                  onchange="app.state.league='${lg}'; app.renderCatalogAll();" />
                ${lg === 'all' ? 'Todas' : lg}
              </span>
              <small>${cnt}</small>
            </label>
          </li>`;
      })
      .join('');

    const sizes = ['P', 'M', 'G', 'GG', 'G1', '4', '6', '8', '10', '12', '14'];
    document.getElementById('sbSizes').innerHTML = sizes
      .map(
        (sz) => `
        <button type="button" class="sb-sz ${this.state.size === sz ? 'active' : ''}"
          onclick="app.state.size = app.state.size === '${sz}' ? 'all' : '${sz}'; app.renderCatalogAll();">
          ${sz}
        </button>`
      )
      .join('');

    const brands = ['all', 'Adidas', 'Nike', 'Puma', 'New Balance', 'Jordan', 'Umbro'];
    document.getElementById('sbBrands').innerHTML = brands
      .map((b) => {
        const cnt = b === 'all' ? this.catalog.length : this.catalog.filter((p) => p.brand === b).length;
        return `
          <li>
            <label class="sb-item">
              <span>
                <input type="radio" name="f_br" ${this.state.brandFilter === b ? 'checked' : ''}
                  onchange="app.state.brandFilter='${b}'; app.renderCatalogAll();" />
                ${b === 'all' ? 'Todas' : b}
              </span>
              <small>${cnt}</small>
            </label>
          </li>`;
      })
      .join('');

    const inStockCnt = this.catalog.filter((p) => p.total_stock > 0).length;
    document.getElementById('sbAvailability').innerHTML = `
      <li>
        <label class="sb-item">
          <span>
            <input type="radio" name="f_av" ${this.state.availability === 'all' ? 'checked' : ''}
              onchange="app.state.availability='all'; app.renderCatalogAll();" />
            Todos os itens
          </span>
          <small>${this.catalog.length}</small>
        </label>
      </li>
      <li>
        <label class="sb-item">
          <span>
            <input type="radio" name="f_av" ${this.state.availability === 'stock' ? 'checked' : ''}
              onchange="app.state.availability='stock'; app.renderCatalogAll();" />
            Pronta Entrega 24h
          </span>
          <small>${inStockCnt}</small>
        </label>
      </li>
    `;
  },

  getFilteredProducts() {
    let list = [...this.catalog];

    if (this.state.onlyFavorites) {
      list = list.filter((p) => this.state.favorites.includes(p.sku));
    }
    if (this.state.category === 'retro') {
      list = list.filter((p) => p.league === 'Retrô' || (p.tags || []).includes('retro'));
    } else if (this.state.category !== 'all') {
      list = list.filter((p) => p.category_slug === this.state.category);
    }
    if (this.state.league !== 'all') {
      list = list.filter((p) => p.league === this.state.league);
    }
    if (this.state.team !== 'all') {
      list = list.filter((p) => p.team === this.state.team);
    }
    if (this.state.size !== 'all') {
      list = list.filter((p) => (p.sizes || []).includes(this.state.size));
    }
    if (this.state.brandFilter !== 'all') {
      list = list.filter((p) => p.brand === this.state.brandFilter);
    }
    if (this.state.availability === 'stock') {
      list = list.filter((p) => p.total_stock > 0);
    }
    if (this.state.search) {
      const q = this.state.search;
      list = list.filter((p) =>
        `${p.name} ${p.team} ${p.league} ${p.brand} ${p.edition} ${p.sku}`
          .toLowerCase()
          .includes(q)
      );
    }

    if (this.state.sort === 'price_asc') list.sort((a, b) => a.price_pix - b.price_pix);
    else if (this.state.sort === 'price_desc') list.sort((a, b) => b.price_pix - a.price_pix);
    else if (this.state.sort === 'team_asc') list.sort((a, b) => a.name.localeCompare(b.name));
    else list.sort((a, b) => Number(b.featured || 0) - Number(a.featured || 0) || b.images.length - a.images.length);

    return list;
  },

  renderCatalogGridOnly() {
    const list = this.getFilteredProducts();
    const headingEl = document.getElementById('catalogHeadingTitle');

    let titleLabel = 'TODOS OS PRODUTOS';
    if (this.state.onlyFavorites) titleLabel = 'MEUS FAVORITOS';
    else if (this.state.team !== 'all') titleLabel = this.state.team.toUpperCase();
    else if (this.state.category !== 'all') {
      const c = this.categories.find((x) => x.slug === this.state.category);
      titleLabel = (c ? c.name : 'COLEÇÃO RETRÔ').toUpperCase();
    } else if (this.state.league !== 'all') {
      titleLabel = this.state.league.toUpperCase();
    }

    if (headingEl) headingEl.textContent = `${titleLabel} (${list.length})`;

    const hasFilters =
      this.state.category !== 'all' ||
      this.state.league !== 'all' ||
      this.state.team !== 'all' ||
      this.state.size !== 'all' ||
      this.state.brandFilter !== 'all' ||
      this.state.availability !== 'all' ||
      this.state.onlyFavorites ||
      Boolean(this.state.search);

    const resetBtn = document.getElementById('resetFiltersBtn');
    if (resetBtn) resetBtn.style.display = hasFilters ? 'inline-block' : 'none';

    const grid = document.getElementById('mainCatalogGrid');
    if (list.length === 0) {
      grid.innerHTML = `
        <div style="grid-column:1/-1;padding:64px 20px;text-align:center;background:var(--gray-50);">
          <h3 style="font-family:var(--font-display);font-size:26px;text-transform:uppercase;margin-bottom:8px;">
            Nenhum produto encontrado para esta combinação
          </h3>
          <p style="font-size:14px;color:var(--gray-500);margin-bottom:20px;">
            Limpe os filtros ativos ou consulte nossa equipe no WhatsApp.
          </p>
          <button type="button" class="btn-sharp-black" onclick="app.resetAllFilters()">LIMPAR FILTROS &rarr;</button>
        </div>`;
      return;
    }

    grid.innerHTML = list.map((p) => this.buildAdidasCard(p, 'cat')).join('');
  },

  // ==========================================================================
  // PDP FULL-SCREEN ESTILO ADIDAS.COM.BR (GRADE DE FOTOS 2x2 + STICKY SIDEBAR)
  // ==========================================================================
  openProductPage(sku) {
    const p = this.catalog.find((x) => x.sku === sku);
    if (!p) return;
    this.state.activeProduct = p;
    this.state.selectedSize = p.sizes.includes('G') ? 'G' : (p.sizes.includes('10') ? '10' : p.sizes[0]);
    this.state.wantCustom = false;
    this.state.customName = '';
    this.state.customNumber = '';

    this.setView('pdp');
    this.renderPdp();
  },

  renderPdp() {
    const p = this.state.activeProduct;
    if (!p) return;
    const customFee = this.state.wantCustom ? 35 : 0;
    const unitCard = p.price_card + customFee;
    const unitPix = unitCard * 0.95;
    const oldPrice = (p.price_compare_at || p.price_card * 1.18) + customFee;
    const availInSize = Number((p.stock_by_size || {})[this.state.selectedSize] || 0);
    const isSingle = p.images.length === 1;

    const related = this.catalog
      .filter((x) => x.sku !== p.sku && (x.team === p.team || x.category_slug === p.category_slug))
      .slice(0, 4);

    document.getElementById('pdpShell').innerHTML = `
      <nav class="pdp-crumbs">
        <button type="button" onclick="app.goHome()">&larr; VOLTAR</button>
        <span>/</span>
        <button type="button" onclick="app.applyQuickNav('${p.category_slug}', 'all', true)">${CATEGORY_LABELS[p.category_slug] || p.category_slug}</button>
        <span>/</span>
        <button type="button" onclick="app.selectTeamFromNav('${p.team.replace(/'/g, "\\'")}')">${p.team}</button>
      </nav>

      <div class="pdp-layout">
        <!-- Grade Editorial de Fotos em Alta Escala (Assinatura Adidas / Nike) -->
        <div class="pdp-photos-grid ${isSingle ? 'single-photo' : ''}">
          ${p.images
            .map(
              (u, idx) => `
            <div class="pdp-photo-cell">
              <img src="${u}" alt="${p.name} ângulo ${idx + 1}" />
            </div>`
            )
            .join('')}
        </div>

        <!-- Coluna Direita Sticky -->
        <div class="pdp-sidebar">
          <div class="pdp-kicker-row">
            <span>${p.brand.toUpperCase()} • ${p.league.toUpperCase()}</span>
            <span>★★★★★ 4.9</span>
          </div>

          <h1 class="pdp-h1">${p.name}</h1>

          <div class="pdp-pricing-box">
            <div style="font-size:13px;color:var(--gray-500);text-decoration:line-through;">${fmtBRL(oldPrice)}</div>
            <div style="display:flex;align-items:baseline;gap:10px;margin:2px 0 4px;">
              <span class="pdp-pix-price">${fmtBRL(unitPix)}</span>
              <span style="font-size:13px;font-weight:700;color:var(--green-pix);">no PIX (-5%)</span>
            </div>
            <div style="font-size:13.5px;color:var(--gray-700);">
              ou <strong>${fmtBRL(unitCard)}</strong> em até <strong>3x de ${fmtBRL(unitCard / 3)}</strong> sem juros
            </div>
          </div>

          <!-- Tamanhos -->
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-size:13px;text-transform:uppercase;letter-spacing:0.04em;">Tamanhos disponíveis</strong>
            <button type="button" onclick="app.openSizeGuide()" style="background:none;border:none;font-size:12.5px;text-decoration:underline;cursor:pointer;">
              Guia de tamanhos
            </button>
          </div>

          <div class="pdp-size-boxes">
            ${p.sizes
              .map(
                (sz) => `
              <button type="button" class="pdp-sz-box ${this.state.selectedSize === sz ? 'active' : ''}"
                onclick="app.state.selectedSize='${sz}'; app.renderPdp();">
                ${sz}
              </button>`
              )
              .join('')}
          </div>

          <div style="font-size:12.5px;background:var(--gray-50);padding:11px 14px;margin-bottom:18px;border-left:3px solid ${availInSize > 0 ? 'var(--green-pix)' : 'var(--black)'};">
            ${
              availInSize > 0
                ? `<strong style="color:var(--green-pix);">Pronta entrega no tamanho ${this.state.selectedSize}:</strong> envio em até 24h úteis.`
                : `<strong>Sob encomenda garantida:</strong> preparo e inspeção em 4 a 6 dias úteis + prazo dos Correios/Jadlog.`
            }
          </div>

          ${
            p.allow_customization !== false
              ? `<div style="border:1px solid var(--gray-300);padding:14px;margin-bottom:18px;">
                  <label style="display:flex;align-items:center;gap:9px;cursor:pointer;font-size:13px;font-weight:700;text-transform:uppercase;">
                    <input type="checkbox" ${this.state.wantCustom ? 'checked' : ''}
                      onchange="app.state.wantCustom=this.checked; app.renderPdp();"
                      style="width:16px;height:16px;accent-color:var(--black);" />
                    <span>Personalizar Nome e Número (+R$ 35,00)</span>
                  </label>
                  ${
                    this.state.wantCustom
                      ? `<div style="display:grid;grid-template-columns:1fr 96px;gap:8px;margin-top:12px;">
                          <input class="inp" placeholder="NOME (ex: VINI JR)" maxlength="15"
                            value="${this.state.customName}"
                            oninput="app.state.customName=this.value.toUpperCase()" />
                          <input class="inp" placeholder="Nº (10)" maxlength="2"
                            value="${this.state.customNumber}"
                            oninput="app.state.customNumber=this.value.replace(/\\D/g,'')" />
                        </div>`
                      : ''
                  }
                </div>`
              : ''
          }

          <div class="conspire-authenticity-seal">
            <img src="assets/brand/crest.jpg" alt="Selo Conspire Club" />
            <div>
              <strong>Curadoria Oficial Conspire Club</strong>
              <span>Peça inspecionada individualmente • Garantia e envio segurado</span>
            </div>
          </div>

          <div style="display:grid;gap:10px;margin-bottom:22px;">
            <button type="button" class="btn-sharp-black" style="width:100%;justify-content:space-between;" onclick="app.buyCurrentPdp(false)">
              <span>ADICIONAR AO CARRINHO</span> <span>&rarr;</span>
            </button>
            <button type="button" class="btn-sharp-volt" style="width:100%;justify-content:space-between;" onclick="app.buyCurrentPdp(true)">
              <span>COMPRAR AGORA NO PIX (-5%)</span> <span>&rarr;</span>
            </button>
          </div>

          <!-- Cálculo de CEP -->
          <div style="padding-top:16px;border-top:1px solid var(--gray-200);">
            <strong style="font-size:12.5px;text-transform:uppercase;display:block;margin-bottom:8px;">Calcule o frete e o prazo</strong>
            <div style="display:flex;gap:8px;">
              <input class="inp" id="pdpCepInput" placeholder="Digite seu CEP" maxlength="9" style="height:40px;" />
              <button type="button" class="btn-sharp-gray" style="height:40px;padding:0 18px;" onclick="app.calcPdpCep()">OK</button>
            </div>
            <div id="pdpCepResult" style="margin-top:10px;font-size:13px;"></div>
          </div>

          <div class="pdp-accordion">
            <details open>
              <summary>Descrição e Detalhes <span>+</span></summary>
              <p>${p.description}</p>
              <ul style="padding-left:18px;">
                <li>Código do artigo: ${p.sku}</li>
                <li>Clube / Seleção: ${p.team} (${p.brand})</li>
                <li>Tecido 100% Poliéster de secagem rápida</li>
              </ul>
            </details>
            <details>
              <summary>Troca Grátis e Garantia <span>+</span></summary>
              <p>
                Primeira troca grátis em até 7 dias corridos após o recebimento (Art. 49 do CDC) para itens sem personalização e com etiqueta afixada. Garantia de 30 dias contra defeitos de fabricação.
              </p>
            </details>
          </div>
        </div>
      </div>

      ${
        related.length > 0
          ? `<div style="margin-top:64px;padding-top:36px;border-top:1px solid var(--gray-200);">
              <h2 class="section-title" style="margin-bottom:20px;">VOCÊ TAMBÉM PODE GOSTAR</h2>
              <div class="catalog-grid" style="grid-template-columns:repeat(4, 1fr);">
                ${related.map((r) => this.buildAdidasCard(r, 'rel')).join('')}
              </div>
            </div>`
          : ''
      }
    `;
  },

  async calcPdpCep() {
    const cep = document.getElementById('pdpCepInput')?.value || '';
    const p = this.state.activeProduct;
    if (!p) return;
    const avail = Number((p.stock_by_size || {})[this.state.selectedSize] || 0);
    let data;
    if (!this.isStaticHost) {
      const res = await fetch(`api/shipping?cep=${encodeURIComponent(cep)}&subtotal=${p.price_card}&on_demand=${avail > 0 ? '0' : '1'}`);
      data = await res.json();
    } else {
      data = this.computeShippingLocal(cep, p.price_card, avail <= 0);
    }
    document.getElementById('pdpCepResult').innerHTML = data.options
      .map(
        (o) => `
        <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--gray-200);">
          <div>
            <strong>${o.name}</strong> — até ${o.estimatedBusinessDays} dias úteis
            <div style="font-size:11.5px;color:var(--gray-500);">${o.breakdown}</div>
          </div>
          <strong style="color:var(--green-pix);">${o.price === 0 ? 'GRÁTIS' : fmtBRL(o.price)}</strong>
        </div>`
      )
      .join('');
  },

  buyCurrentPdp(checkoutNow) {
    const p = this.state.activeProduct;
    if (!p) return;
    const cName = this.state.wantCustom ? this.state.customName.trim() : '';
    const cNum = this.state.wantCustom ? this.state.customNumber.trim() : '';
    const hasCustom = Boolean(cName || cNum);
    const key = `${p.sku}|${this.state.selectedSize}|${cName}|${cNum}`;
    const found = this.state.cart.find((i) => i.key === key);
    if (found) found.quantity += 1;
    else {
      this.state.cart.push({
        key,
        sku: p.sku,
        name: p.name,
        category_slug: p.category_slug,
        size: this.state.selectedSize,
        price_card: p.price_card,
        customName: cName,
        customNumber: cNum,
        customizationFee: hasCustom ? 35 : 0,
        image: p.images[0],
        quantity: 1
      });
    }
    this.saveCart();
    if (checkoutNow) this.openCheckoutModal();
    else this.openCart();
  },

  // ==========================================================================
  // CARRINHO LATERAL & CHECKOUT
  // ==========================================================================
  saveCart() {
    localStorage.setItem('conspire_cart_v2', JSON.stringify(this.state.cart));
    this.renderCartBadge();
  },

  renderCartBadge() {
    const qty = this.state.cart.reduce((s, i) => s + i.quantity, 0);
    document.getElementById('cartCountBadge').textContent = qty;
  },

  openCart() {
    this.renderCartDrawer();
    document.getElementById('cartBackdrop').classList.add('open');
  },

  closeCart() {
    document.getElementById('cartBackdrop').classList.remove('open');
  },

  changeCartQty(key, delta) {
    const item = this.state.cart.find((i) => i.key === key);
    if (!item) return;
    item.quantity += delta;
    if (item.quantity <= 0) this.state.cart = this.state.cart.filter((i) => i.key !== key);
    this.saveCart();
    this.renderCartDrawer();
  },

  computeCartTotals() {
    let subtotal = 0;
    let customTotal = 0;
    let adultCount = 0;
    let kidsCount = 0;

    for (const it of this.state.cart) {
      subtotal += it.price_card * it.quantity;
      customTotal += (it.customizationFee || 0) * it.quantity;
      if (it.category_slug === 'camisa-jogador' || it.category_slug === 'regata') adultCount += it.quantity;
      if (it.category_slug === 'conjunto-infantil') kidsCount += it.quantity;
    }

    let comboDiscount = 0;
    let comboName = '';
    if (adultCount >= 1 && kidsCount >= 1) {
      comboDiscount = 39.90;
      comboName = 'Combo Pai & Filho';
    } else if (adultCount >= 2) {
      comboDiscount = 39.90;
      comboName = 'Combo 2+ Camisas';
    }

    let couponDiscount = 0;
    const code = (this.state.coupon || '').toUpperCase().trim();
    if (code === 'CONSPIRE10') couponDiscount = subtotal * 0.10;
    if (code === 'PRIMEIRACOMPRA' && subtotal >= 180) couponDiscount = 20;

    const afterPromos = Math.max(0, subtotal + customTotal - comboDiscount - couponDiscount);
    const pixTotal = afterPromos * 0.95;

    return { subtotal, customTotal, comboDiscount, comboName, couponDiscount, afterPromos, pixTotal };
  },

  renderCartDrawer() {
    const totals = this.computeCartTotals();
    const threshold = 379;
    const missing = Math.max(0, threshold - totals.afterPromos);
    const pct = Math.min(100, (totals.afterPromos / threshold) * 100);

    document.getElementById('freeShipBar').innerHTML = `
      <div>
        ${
          missing === 0
            ? `<strong style="color:var(--volt);">FRETE GRÁTIS CONSPIRE desbloqueado neste pedido.</strong>`
            : `Faltam <strong style="color:var(--volt);">${fmtBRL(missing)}</strong> para ganhar <strong>Frete Grátis</strong>.`
        }
      </div>
      <div class="ship-progress"><div class="ship-progress-fill" style="width:${pct}%"></div></div>
    `;

    const listEl = document.getElementById('cartItemsList');
    if (this.state.cart.length === 0) {
      listEl.innerHTML = `
        <div style="padding:56px 16px;text-align:center;">
          <strong style="font-family:var(--font-display);font-size:22px;text-transform:uppercase;display:block;margin-bottom:6px;">
            SEU CARRINHO ESTÁ VAZIO
          </strong>
          <p style="font-size:13.5px;color:var(--gray-500);">Quando você adicionar itens, eles aparecerão aqui.</p>
        </div>`;
      document.getElementById('cartFooter').innerHTML = '';
      return;
    }

    listEl.innerHTML = this.state.cart
      .map(
        (it) => `
      <div class="bag-row">
        <img src="${it.image}" alt="${it.name}" />
        <div>
          <strong style="font-size:13.5px;line-height:1.3;display:block;">${it.name}</strong>
          <span style="font-size:12px;color:var(--gray-500);">Tamanho: ${it.size}</span>
          ${it.customName || it.customNumber ? `<div style="font-size:11.5px;">Personalização: ${it.customName} #${it.customNumber}</div>` : ''}
          <div style="font-size:14px;font-weight:700;margin-top:4px;">${fmtBRL((it.price_card + (it.customizationFee || 0)) * it.quantity)}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;align-self:start;">
          <button type="button" class="sb-sz" style="width:28px;height:28px;" onclick="app.changeCartQty('${it.key}', -1)">−</button>
          <span style="font-size:13px;min-width:16px;text-align:center;">${it.quantity}</span>
          <button type="button" class="sb-sz" style="width:28px;height:28px;" onclick="app.changeCartQty('${it.key}', 1)">+</button>
        </div>
      </div>`
      )
      .join('');

    document.getElementById('cartFooter').innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:14px;">
        <input class="inp" placeholder="Código promocional" value="${this.state.coupon}"
          oninput="app.state.coupon=this.value" style="height:38px;font-size:13px;" />
        <button type="button" class="btn-sharp-gray" style="height:38px;padding:0 14px;font-size:12px;" onclick="app.renderCartDrawer(); app.toast('Cupom verificado');">APLICAR</button>
      </div>

      <div style="display:grid;gap:5px;font-size:13.5px;margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;"><span>Produtos</span><span>${fmtBRL(totals.subtotal + totals.customTotal)}</span></div>
        ${totals.comboDiscount > 0 ? `<div style="display:flex;justify-content:space-between;color:var(--green-pix);font-weight:700;"><span>${totals.comboName}</span><span>−${fmtBRL(totals.comboDiscount)}</span></div>` : ''}
        ${totals.couponDiscount > 0 ? `<div style="display:flex;justify-content:space-between;color:var(--green-pix);font-weight:700;"><span>Cupom (${this.state.coupon.toUpperCase()})</span><span>−${fmtBRL(totals.couponDiscount)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:800;padding-top:8px;border-top:1px solid var(--gray-300);">
          <span>TOTAL NO PIX (-5%)</span>
          <span>${fmtBRL(totals.pixTotal)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--gray-500);">
          <span>Ou em até 3x sem juros</span><span>${fmtBRL(totals.afterPromos)}</span>
        </div>
      </div>

      <button type="button" class="btn-sharp-black" style="width:100%;justify-content:space-between;" onclick="app.openCheckoutModal()">
        <span>FINALIZAR COMPRA</span> <span>&rarr;</span>
      </button>
    `;
  },

  openCheckoutModal() {
    this.closeCart();
    if (this.state.cart.length === 0) return;
    const totals = this.computeCartTotals();

    document.getElementById('checkoutModalBody').innerHTML = `
      <h2 style="font-family:var(--font-display);font-size:30px;text-transform:uppercase;margin-bottom:18px;">
        FINALIZAR COMPRA SEGURA
      </h2>

      <form onsubmit="app.submitCheckout(event)" style="display:grid;gap:18px;">
        <div>
          <strong style="font-size:12.5px;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:8px;">1. Seus Dados</strong>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <input class="inp" id="chkName" placeholder="Nome completo *" required />
            <input class="inp" id="chkPhone" placeholder="WhatsApp com DDD *" required />
            <input class="inp" id="chkEmail" type="email" placeholder="E-mail *" required />
            <input class="inp" id="chkCpf" placeholder="CPF *" required />
          </div>
        </div>

        <div>
          <strong style="font-size:12.5px;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:8px;">2. Endereço de Entrega</strong>
          <div style="display:grid;grid-template-columns:150px 1fr 100px;gap:10px;margin-bottom:10px;">
            <input class="inp" id="chkCep" placeholder="CEP *" required onblur="app.lookupCep(this.value)" />
            <input class="inp" id="chkStreet" placeholder="Rua / Avenida *" required />
            <input class="inp" id="chkNumber" placeholder="Número *" required />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 80px;gap:10px;">
            <input class="inp" id="chkNeigh" placeholder="Bairro *" required />
            <input class="inp" id="chkCity" placeholder="Cidade *" required />
            <input class="inp" id="chkUf" placeholder="UF *" maxlength="2" required />
          </div>
        </div>

        <div>
          <strong style="font-size:12.5px;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:8px;">3. Pagamento (Mercado Pago)</strong>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <label style="border:2px solid var(--black);padding:14px;cursor:pointer;display:flex;gap:10px;align-items:flex-start;">
              <input type="radio" name="paymentMethod" value="pix" checked onchange="document.getElementById('cardInstBox').style.display='none'" />
              <div>
                <strong style="display:block;font-size:13.5px;">PIX (5% OFF IMEDIATO)</strong>
                <span style="font-size:12px;color:var(--gray-500);">${fmtBRL(totals.pixTotal)} + frete</span>
              </div>
            </label>
            <label style="border:1px solid var(--gray-300);padding:14px;cursor:pointer;display:flex;gap:10px;align-items:flex-start;">
              <input type="radio" name="paymentMethod" value="credit_card" onchange="document.getElementById('cardInstBox').style.display='block'" />
              <div>
                <strong style="display:block;font-size:13.5px;">CARTÃO DE CRÉDITO</strong>
                <span style="font-size:12px;color:var(--gray-500);">Até 3x de ${fmtBRL(totals.afterPromos / 3)} s/ juros</span>
              </div>
            </label>
          </div>
        </div>

        <div id="cardInstBox" style="display:none;">
          <select class="inp" id="chkInstallments">
            <option value="1">1x de ${fmtBRL(totals.afterPromos)} sem juros</option>
            <option value="2">2x de ${fmtBRL(totals.afterPromos / 2)} sem juros</option>
            <option value="3">3x de ${fmtBRL(totals.afterPromos / 3)} sem juros</option>
          </select>
        </div>

        <button type="submit" class="btn-sharp-black" style="width:100%;justify-content:space-between;">
          <span>CONCLUIR PEDIDO</span> <span>&rarr;</span>
        </button>
      </form>
    `;
    document.getElementById('checkoutModal').classList.add('open');
  },

  closeCheckoutModal() {
    document.getElementById('checkoutModal').classList.remove('open');
  },

  async lookupCep(cepVal) {
    const clean = String(cepVal || '').replace(/\D/g, '');
    if (clean.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
      const d = await r.json();
      if (!d.erro) {
        if (d.logradouro) document.getElementById('chkStreet').value = d.logradouro;
        if (d.bairro) document.getElementById('chkNeigh').value = d.bairro;
        if (d.localidade) document.getElementById('chkCity').value = d.localidade;
        if (d.uf) document.getElementById('chkUf').value = d.uf;
      }
    } catch {}
  },

  async submitCheckout(ev) {
    ev.preventDefault();
    const form = ev.target;
    const paymentMethod = form.paymentMethod.value;
    const installments = Number(document.getElementById('chkInstallments')?.value || 1);

    const payload = {
      customer: {
        name: document.getElementById('chkName').value,
        phone: document.getElementById('chkPhone').value,
        email: document.getElementById('chkEmail').value,
        cpf: document.getElementById('chkCpf').value,
        cep: document.getElementById('chkCep').value,
        address: {
          street: document.getElementById('chkStreet').value,
          number: document.getElementById('chkNumber').value,
          neighborhood: document.getElementById('chkNeigh').value,
          city: document.getElementById('chkCity').value,
          uf: document.getElementById('chkUf').value
        }
      },
      items: this.state.cart.map((i) => ({
        sku: i.sku,
        size: i.size,
        quantity: i.quantity,
        customName: i.customName,
        customNumber: i.customNumber
      })),
      paymentMethod,
      paymentGateway: 'mercadopago',
      installments,
      couponCode: this.state.coupon
    };

    if (!this.isStaticHost) {
      const res = await fetch('api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        this.toast(data.error || 'Erro ao gerar pedido.');
        return;
      }
      this.state.cart = [];
      this.saveCart();
      this.renderOrderSuccess(data.order, data.payment);
      return;
    }

    // Modo GitHub Pages Estático
    const totals = this.computeCartTotals();
    const ship = this.computeShippingLocal(payload.customer.cep, totals.afterPromos, true).options[0];
    const finalTotal = Number(((paymentMethod === 'pix' ? totals.pixTotal : totals.afterPromos) + ship.price).toFixed(2));
    const orders = JSON.parse(localStorage.getItem('conspire_static_orders_v1') || '[]');
    const orderNumber = `CSP-${String(orders.length + 101).padStart(4, '0')}`;
    const valStr = finalTotal.toFixed(2);
    const pixCode = `00020126580014BR.GOV.BCB.PIX0136conspire-pagamentos@conspire.com.br52040000530398654${String(valStr.length).padStart(2, '0')}${valStr}5802BR5913CONSPIRE CLUB6008CURITIBA62120508${orderNumber.replace('-', '')}6304ABCD`;

    let retailCost = 0, wholesaleCost = 0;
    const mappedItems = this.state.cart.map((it) => {
      const prod = this.catalog.find((x) => x.sku === it.sku) || {};
      retailCost += (prod.cost_retail || 140) * it.quantity;
      wholesaleCost += (prod.cost_wholesale || 100) * it.quantity;
      return {
        sku: it.sku,
        product_name: it.name,
        size: it.size,
        quantity: it.quantity,
        custom_name: it.customName || null,
        custom_number: it.customNumber || null,
        cost_retail: prod.cost_retail || 140,
        cost_wholesale: prod.cost_wholesale || 100,
        fulfillment_mode: 'on_demand'
      };
    });

    const staticOrder = {
      order_number: orderNumber,
      customer_snapshot: payload.customer,
      payment_method: paymentMethod,
      payment_status: paymentMethod === 'credit_card' ? 'approved' : 'pending',
      fulfillment_status: paymentMethod === 'credit_card' ? 'awaiting_batch' : 'awaiting_payment',
      shipping_eta_days: ship.estimatedBusinessDays,
      shipping_breakdown: ship.breakdown,
      total: finalTotal,
      pix_qr_code: pixCode,
      net_profit_retail: Number((finalTotal - ship.price - 3.5 - retailCost).toFixed(2)),
      net_profit_wholesale: Number((finalTotal - ship.price - 3.5 - wholesaleCost).toFixed(2)),
      items: mappedItems,
      created_at: new Date().toISOString()
    };
    orders.unshift(staticOrder);
    localStorage.setItem('conspire_static_orders_v1', JSON.stringify(orders));

    this.state.cart = [];
    this.saveCart();
    this.renderOrderSuccess(staticOrder, {});
  },

  renderOrderSuccess(order, payment) {
    const waMsg = encodeURIComponent(
      `Olá! Realizei o pedido ${order.order_number} na Conspire Brasil no valor de ${fmtBRL(order.total)}.`
    );

    document.getElementById('checkoutModalBody').innerHTML = `
      <div style="border-bottom:1px solid var(--gray-200);padding-bottom:16px;margin-bottom:20px;">
        <small style="color:var(--green-pix);font-weight:800;text-transform:uppercase;">PEDIDO REGISTRADO</small>
        <h2 style="font-family:var(--font-display);font-size:32px;text-transform:uppercase;">PEDIDO Nº ${order.order_number}</h2>
        <p style="font-size:14px;color:var(--gray-700);">
          Prazo estimado: <strong>até ${order.shipping_eta_days} dias úteis</strong> (${order.shipping_breakdown}).
        </p>
      </div>

      ${
        order.payment_method === 'pix' && order.payment_status !== 'approved'
          ? `<div style="background:var(--gray-50);padding:18px;margin-bottom:20px;border:1px solid var(--gray-200);">
              <strong style="display:block;margin-bottom:8px;">PIX Copia e Cola (${fmtBRL(order.total)})</strong>
              <textarea class="inp" rows="3" readonly style="font-size:12px;margin-bottom:12px;">${order.pix_qr_code || ''}</textarea>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button type="button" class="btn-sharp-black" onclick="navigator.clipboard.writeText('${order.pix_qr_code || ''}'); app.toast('Código PIX copiado');">
                  COPIAR CÓDIGO PIX
                </button>
                <button type="button" class="btn-sharp-gray" onclick="app.confirmTestPix('${order.order_number}')">
                  SIMULAR APROVAÇÃO PIX
                </button>
              </div>
              ${payment?.checkout_url ? `<div style="margin-top:10px;"><a href="${payment.checkout_url}" target="_blank" style="text-decoration:underline;font-size:13px;">Abrir link Mercado Pago &rarr;</a></div>` : ''}
            </div>`
          : `<div style="background:var(--green-soft);padding:16px;margin-bottom:20px;color:var(--green-pix);font-weight:700;">
              Pagamento aprovado. Seu pedido já entrou em separação operacional.
            </div>`
      }

      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <a class="btn-sharp-green" href="https://wa.me/${this.brand.whatsappNumber || '5541999999999'}?text=${waMsg}" target="_blank">
          ACOMPANHAR NO WHATSAPP &rarr;
        </a>
        <button type="button" class="btn-sharp-gray" onclick="app.closeCheckoutModal()">CONTINUAR NAVEGANDO</button>
      </div>
    `;
  },

  async confirmTestPix(orderNumber) {
    if (!this.isStaticHost) {
      const res = await fetch(`api/orders/${orderNumber}/confirm-payment`, { method: 'POST' });
      const data = await res.json();
      if (data.ok) {
        this.toast(`Pagamento ${orderNumber} confirmado.`);
        this.renderOrderSuccess(data.order, {});
      }
      return;
    }
    const orders = JSON.parse(localStorage.getItem('conspire_static_orders_v1') || '[]');
    const ord = orders.find((o) => o.order_number === orderNumber);
    if (ord) {
      ord.payment_status = 'approved';
      ord.fulfillment_status = 'awaiting_batch';
      localStorage.setItem('conspire_static_orders_v1', JSON.stringify(orders));
      this.toast(`Pagamento ${orderNumber} confirmado.`);
      this.renderOrderSuccess(ord, {});
    }
  },

  // ==========================================================================
  // MODAIS DE TAMANHOS, RASTREIO E POLÍTICAS
  // ==========================================================================
  openSizeGuide() {
    document.getElementById('infoModalBody').innerHTML = `
      <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:8px;">GUIA DE TAMANHOS</h3>
      <p style="font-size:13.5px;color:var(--gray-700);margin-bottom:16px;">
        As camisas <strong>Versão Jogador</strong> possuem corte atlético justo ao corpo. Para caimento mais solto, escolha um tamanho acima do habitual.
      </p>
      <table class="tbl" style="margin-bottom:20px;">
        <thead><tr><th>Tamanho Adulto</th><th>Tórax (Largura)</th><th>Comprimento</th><th>Altura Indicada</th></tr></thead>
        <tbody>
          <tr><td><strong>P</strong></td><td>49 – 51 cm</td><td>69 – 71 cm</td><td>1,62m – 1,70m</td></tr>
          <tr><td><strong>M</strong></td><td>51 – 53 cm</td><td>71 – 73 cm</td><td>1,70m – 1,76m</td></tr>
          <tr><td><strong>G</strong></td><td>53 – 55 cm</td><td>73 – 75 cm</td><td>1,76m – 1,82m</td></tr>
          <tr><td><strong>GG</strong></td><td>55 – 58 cm</td><td>76 – 78 cm</td><td>1,82m – 1,88m</td></tr>
          <tr><td><strong>G1</strong></td><td>58 – 61 cm</td><td>79 – 81 cm</td><td>1,88m – 1,95m</td></tr>
        </tbody>
      </table>
      <table class="tbl">
        <thead><tr><th>Tamanho Infantil</th><th>Idade Sugerida</th><th>Altura da Criança</th></tr></thead>
        <tbody>
          <tr><td><strong>4</strong></td><td>3 a 4 anos</td><td>95 – 105 cm</td></tr>
          <tr><td><strong>6</strong></td><td>4 a 5 anos</td><td>105 – 115 cm</td></tr>
          <tr><td><strong>8</strong></td><td>6 a 7 anos</td><td>115 – 125 cm</td></tr>
          <tr><td><strong>10</strong></td><td>8 a 9 anos</td><td>125 – 135 cm</td></tr>
          <tr><td><strong>12</strong></td><td>10 a 11 anos</td><td>135 – 145 cm</td></tr>
          <tr><td><strong>14</strong></td><td>12 a 13 anos</td><td>145 – 155 cm</td></tr>
        </tbody>
      </table>
    `;
    document.getElementById('infoModal').classList.add('open');
  },

  openPolicyModal(topic) {
    const map = {
      trocas: `
        <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:10px;">TROCAS E DEVOLUÇÕES</h3>
        <div style="font-size:14px;color:var(--gray-700);display:grid;gap:10px;line-height:1.6;">
          <p>Seguimos integralmente o Art. 49 do Código de Defesa do Consumidor: você tem até <strong>7 dias corridos</strong> após o recebimento para solicitar a primeira troca grátis ou reembolso integral.</p>
          <p>Produtos personalizados com nome e número exclusivos são confeccionados sob demanda e só possuem troca em caso de defeito técnico.</p>
        </div>`,
      prazos: `
        <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:10px;">ENTREGAS E PRAZOS</h3>
        <div style="font-size:14px;color:var(--gray-700);display:grid;gap:10px;line-height:1.6;">
          <p><strong>Pronta Entrega:</strong> postagem em até 24 horas úteis após confirmação do pagamento.</p>
          <p><strong>Sob Encomenda:</strong> preparação e inspeção de qualidade em 4 a 6 dias úteis + prazo dos Correios/Jadlog exibido no simulador de CEP.</p>
        </div>`,
      atendimento: `
        <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:10px;">CENTRAL DE AJUDA</h3>
        <div style="font-size:14px;color:var(--gray-700);display:grid;gap:10px;line-height:1.6;">
          <p>Atendimento de Segunda a Sexta, das 09h às 18h.</p>
          <p><strong>E-mail:</strong> sac@conspire.com.br</p>
          <div><a class="btn-sharp-green" href="https://wa.me/${this.brand.whatsappNumber || '5541999999999'}" target="_blank">FALAR PELO WHATSAPP &rarr;</a></div>
        </div>`,
      privacidade: `
        <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:10px;">PRIVACIDADE E LGPD</h3>
        <p style="font-size:14px;color:var(--gray-700);line-height:1.6;">
          Seus dados pessoais são protegidos sob criptografia SSL 256-bit em conformidade com a Lei nº 13.709/2018 (LGPD). Pagamentos processados por ambiente certificado Mercado Pago.
        </p>`,
      combos: `
        <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:10px;">COMBOS PROGRESSIVOS (-R$ 39,90)</h3>
        <div style="font-size:14px;color:var(--gray-700);display:grid;gap:10px;line-height:1.6;">
          <p><strong>Combo 2+ Camisas Adultas:</strong> adicione 2 camisas ao carrinho e ganhe R$ 39,90 de desconto imediato.</p>
          <p><strong>Combo Pai &amp; Filho:</strong> 1 camisa adulta + 1 conjunto infantil garante R$ 39,90 OFF automático + 5% adicional no PIX.</p>
        </div>`
    };
    document.getElementById('infoModalBody').innerHTML = map[topic] || map.atendimento;
    document.getElementById('infoModal').classList.add('open');
  },

  openTrackModal() {
    document.getElementById('infoModalBody').innerHTML = `
      <h3 style="font-family:var(--font-display);font-size:28px;text-transform:uppercase;margin-bottom:8px;">ACOMPANHAR PEDIDO</h3>
      <p style="font-size:13.5px;color:var(--gray-700);margin-bottom:14px;">Informe o código recebido na confirmação (ex.: <code>CSP-0101</code>):</p>
      <div style="display:flex;gap:8px;margin-bottom:16px;">
        <input class="inp" id="trackOrderInput" placeholder="Ex: CSP-0101" />
        <button type="button" class="btn-sharp-black" onclick="app.lookupOrder()">CONSULTAR</button>
      </div>
      <div id="trackOrderResult"></div>
    `;
    document.getElementById('infoModal').classList.add('open');
  },

  async lookupOrder() {
    const code = document.getElementById('trackOrderInput')?.value.trim();
    if (!code) return;
    const box = document.getElementById('trackOrderResult');
    let ord = null;

    if (!this.isStaticHost) {
      const res = await fetch(`api/orders/${encodeURIComponent(code)}`);
      if (res.ok) ord = await res.json();
    } else {
      const orders = JSON.parse(localStorage.getItem('conspire_static_orders_v1') || '[]');
      ord = orders.find((o) => o.order_number.toUpperCase() === code.toUpperCase()) || null;
    }

    if (!ord) {
      box.innerHTML = `<p style="color:#dc2626;font-size:13.5px;">Pedido não localizado.</p>`;
      return;
    }
    box.innerHTML = `
      <div style="background:var(--gray-50);border:1px solid var(--gray-200);padding:16px;font-size:13.5px;">
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
          <strong>${ord.order_number}</strong><strong>${fmtBRL(ord.total)}</strong>
        </div>
        <p>Status: <strong>${ord.fulfillment_status}</strong> (${ord.payment_status})</p>
        ${ord.tracking_code ? `<p style="color:var(--green-pix);margin-top:4px;">Rastreio: <strong>${ord.tracking_code}</strong></p>` : ''}
      </div>`;
  },

  closeInfoModal() {
    document.getElementById('infoModal').classList.remove('open');
  },

  // ==========================================================================
  // BACKOFFICE LOJISTA (/admin)
  // ==========================================================================
  async openAdmin() {
    this.setView('admin');
    await this.refreshAdmin();
  },

  async refreshAdmin() {
    if (!this.isStaticHost) {
      const res = await fetch('api/admin/dashboard');
      this.state.adminData = await res.json();
    } else {
      const orders = JSON.parse(localStorage.getItem('conspire_static_orders_v1') || '[]');
      const paid = orders.filter((o) => o.payment_status === 'approved');
      const pendingItems = [];
      let totalItems = 0, retailSum = 0, wholesaleSum = 0;
      orders.forEach((o) => {
        (o.items || []).forEach((it) => {
          totalItems += it.quantity;
          retailSum += (it.cost_retail || 140) * it.quantity;
          wholesaleSum += (it.cost_wholesale || 100) * it.quantity;
          pendingItems.push({ ...it, order_number: o.order_number, payment_status: o.payment_status });
        });
      });
      const isWholesale = totalItems >= 6;
      const lines = [
        `PEDIDO CONSPIRE CLUB — LOTE-2026-01`,
        `Modalidade: ${isWholesale ? 'ATACADO' : 'VAREJO'} (${totalItems} peças)`,
        `-----------------------------------`,
        ...pendingItems.map((it, idx) => `${idx + 1}. ${it.quantity}x ${it.product_name} — Tam: ${it.size} (${it.order_number})`),
        `-----------------------------------`,
        `Custo estimado: R$ ${(isWholesale ? wholesaleSum : retailSum).toFixed(2)}`
      ];
      this.state.adminData = {
        kpis: {
          totalCatalogProducts: this.catalog.length,
          inStockProducts: this.catalog.filter((p) => p.total_stock > 0).length,
          totalOrders: orders.length,
          paidOrdersCount: paid.length,
          grossRevenue: paid.reduce((s, o) => s + Number(o.total || 0), 0),
          netProfitCurrent: paid.reduce((s, o) => s + Number(isWholesale ? o.net_profit_wholesale : o.net_profit_retail), 0),
          netProfitWholesaleBasis: paid.reduce((s, o) => s + Number(o.net_profit_wholesale || 0), 0)
        },
        openBatch: {
          batch_code: 'LOTE-2026-01',
          min_wholesale_qty: 6,
          total_items: totalItems,
          pricing_applied: isWholesale ? 'wholesale' : 'retail',
          savings_vs_retail: isWholesale ? retailSum - wholesaleSum : 0,
          missing_for_wholesale: Math.max(0, 6 - totalItems)
        },
        pendingItemsForSupplier: pendingItems,
        supplierWhatsappText: lines.join('\n'),
        orders,
        integrationsStatus: { supabaseUrl: '', whatsappNumber: '5541999999999' }
      };
    }
    this.renderAdminKpis();
    this.renderAdminTab();
  },

  setAdminTab(tab) {
    this.state.adminTab = tab;
    document.querySelectorAll('[data-admintab]').forEach((b) => {
      const active = b.getAttribute('data-admintab') === tab;
      b.className = active ? 'btn-sharp-black' : 'btn-sharp-gray';
    });
    this.renderAdminTab();
  },

  renderAdminKpis() {
    const d = this.state.adminData;
    if (!d) return;
    const k = d.kpis;
    const b = d.openBatch;
    document.getElementById('adminKpiGrid').innerHTML = `
      <div class="admin-kpi-box">
        <small>Catálogo Ativo</small>
        <strong>${k.totalCatalogProducts}</strong>
        <span style="font-size:12px;color:var(--gray-500);">${k.inStockProducts} em pronta entrega</span>
      </div>
      <div class="admin-kpi-box">
        <small>Faturamento Pago</small>
        <strong style="color:var(--green-pix);">${fmtBRL(k.grossRevenue)}</strong>
        <span style="font-size:12px;color:var(--gray-500);">${k.paidOrdersCount} aprovados de ${k.totalOrders}</span>
      </div>
      <div class="admin-kpi-box">
        <small>Lucro Líquido</small>
        <strong>${fmtBRL(k.netProfitCurrent)}</strong>
        <span style="font-size:12px;color:var(--gray-500);">No atacado: ${fmtBRL(k.netProfitWholesaleBasis)}</span>
      </div>
      <div class="admin-kpi-box">
        <small>Lote Fornecedor (${b.batch_code})</small>
        <strong>${b.total_items} / ${b.min_wholesale_qty} pçs</strong>
        <span style="font-size:12px;font-weight:700;color:${b.pricing_applied === 'wholesale' ? 'var(--green-pix)' : 'var(--red-sport)'};">
          ${b.pricing_applied === 'wholesale' ? `Atacado ativo (−${fmtBRL(b.savings_vs_retail)})` : `Faltam ${b.missing_for_wholesale} pçs p/ atacado`}
        </span>
      </div>
    `;
  },

  renderAdminTab() {
    const d = this.state.adminData;
    const box = document.getElementById('adminTabContent');
    if (!d || !box) return;

    if (this.state.adminTab === 'batch') {
      const b = d.openBatch;
      const pct = Math.min(100, (b.total_items / b.min_wholesale_qty) * 100);
      box.innerHTML = `
        <div class="admin-panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
            <div>
              <h3 style="font-size:18px;font-weight:700;">Otimizador de Lote Sob Demanda (${b.batch_code})</h3>
              <p style="font-size:13px;color:var(--gray-500);">Acumule ${b.min_wholesale_qty}+ peças para pagar preço de atacado no fornecedor sem ter estoque parado.</p>
            </div>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn-sharp-green" style="height:40px;padding:0 16px;font-size:12px;"
                onclick="navigator.clipboard.writeText(app.state.adminData.supplierWhatsappText); app.toast('Lista copiada para enviar ao fornecedor!');">
                COPIAR LISTA P/ WHATSAPP DO FORNECEDOR
              </button>
              <button type="button" class="btn-sharp-gray" style="height:40px;padding:0 16px;font-size:12px;" onclick="app.closeSupplierBatch()">
                FECHAR LOTE
              </button>
            </div>
          </div>
          <div class="ship-progress" style="height:8px;margin-bottom:16px;"><div class="ship-progress-fill" style="width:${pct}%"></div></div>
          <div style="display:grid;grid-template-columns:1.3fr 0.7fr;gap:20px;">
            <div>
              ${
                d.pendingItemsForSupplier.length === 0
                  ? `<p style="padding:18px;background:var(--gray-50);font-size:13px;">Nenhum pedido pendente neste lote.</p>`
                  : `<table class="tbl">
                      <thead><tr><th>Pedido</th><th>Produto</th><th>Tam</th><th>Qtd</th><th>Varejo</th><th>Atacado</th></tr></thead>
                      <tbody>
                        ${d.pendingItemsForSupplier
                          .map(
                            (it) => `<tr>
                              <td><strong>${it.order_number}</strong></td>
                              <td>${it.product_name}</td>
                              <td>${it.size}</td>
                              <td>${it.quantity}</td>
                              <td>${fmtBRL(it.cost_retail * it.quantity)}</td>
                              <td style="color:var(--green-pix);font-weight:700;">${fmtBRL(it.cost_wholesale * it.quantity)}</td>
                            </tr>`
                          )
                          .join('')}
                      </tbody>
                    </table>`
              }
            </div>
            <div>
              <textarea class="inp" rows="8" readonly style="font-size:12px;">${d.supplierWhatsappText}</textarea>
            </div>
          </div>
        </div>`;
      return;
    }

    if (this.state.adminTab === 'simulator') {
      const s = this.state.sim;
      const pixPrice = s.priceCard * 0.95;
      const netPixRetail = pixPrice - pixPrice * 0.0099 - s.packaging - s.costRetail;
      const netPixWholesale = pixPrice - pixPrice * 0.0099 - s.packaging - s.costWholesale;
      const netCardRetail = s.priceCard - s.priceCard * 0.0699 - s.packaging - s.costRetail;
      const netCardWholesale = s.priceCard - s.priceCard * 0.0699 - s.packaging - s.costWholesale;
      const netMlRetail = s.priceMlClassic * 0.87 - s.mlShipping - s.packaging - s.costRetail;
      const netMlWholesale = s.priceMlClassic * 0.87 - s.mlShipping - s.packaging - s.costWholesale;

      box.innerHTML = `
        <div class="admin-panel-card">
          <h3 style="font-size:18px;font-weight:700;margin-bottom:14px;">Calculadora de Preços e Lucro Real por Canal</h3>
          <div style="display:flex;gap:8px;margin-bottom:18px;">
            <button type="button" class="sb-sz" style="padding:0 12px;" onclick="app.loadSimPreset('camisa')">Camisa Jogador (100/140)</button>
            <button type="button" class="sb-sz" style="padding:0 12px;" onclick="app.loadSimPreset('treino')">Conjunto Treino (180/220)</button>
            <button type="button" class="sb-sz" style="padding:0 12px;" onclick="app.loadSimPreset('infantil')">Kit Infantil (80/100)</button>
          </div>
          <div style="display:grid;grid-template-columns:280px 1fr;gap:24px;">
            <div style="display:grid;gap:10px;background:var(--gray-50);padding:16px;">
              <label style="font-size:12px;font-weight:700;">Custo Varejo<input type="number" class="inp" value="${s.costRetail}" oninput="app.state.sim.costRetail=Number(this.value);app.renderAdminTab();"/></label>
              <label style="font-size:12px;font-weight:700;">Custo Atacado<input type="number" class="inp" value="${s.costWholesale}" oninput="app.state.sim.costWholesale=Number(this.value);app.renderAdminTab();"/></label>
              <label style="font-size:12px;font-weight:700;">Venda Site (Cartão)<input type="number" step="0.1" class="inp" value="${s.priceCard}" oninput="app.state.sim.priceCard=Number(this.value);app.renderAdminTab();"/></label>
              <label style="font-size:12px;font-weight:700;">Venda Mercado Livre<input type="number" step="0.1" class="inp" value="${s.priceMlClassic}" oninput="app.state.sim.priceMlClassic=Number(this.value);app.renderAdminTab();"/></label>
            </div>
            <table class="tbl">
              <thead><tr><th>Canal</th><th>Preço</th><th>Lucro Comprando Varejo</th><th>Lucro no Atacado / Estoque</th></tr></thead>
              <tbody>
                <tr><td><strong>Site — PIX (-5%)</strong></td><td>${fmtBRL(pixPrice)}</td><td>${fmtBRL(netPixRetail)}</td><td style="color:var(--green-pix);font-weight:700;">${fmtBRL(netPixWholesale)}</td></tr>
                <tr><td><strong>Site — Cartão 3x</strong></td><td>${fmtBRL(s.priceCard)}</td><td>${fmtBRL(netCardRetail)}</td><td style="color:var(--green-pix);font-weight:700;">${fmtBRL(netCardWholesale)}</td></tr>
                <tr><td><strong>Mercado Livre (13% + Frete)</strong></td><td>${fmtBRL(s.priceMlClassic)}</td><td>${fmtBRL(netMlRetail)}</td><td style="color:var(--green-pix);font-weight:700;">${fmtBRL(netMlWholesale)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>`;
      return;
    }

    if (this.state.adminTab === 'orders') {
      box.innerHTML = `
        <div class="admin-panel-card">
          <h3 style="font-size:18px;font-weight:700;margin-bottom:14px;">Pedidos Recebidos</h3>
          ${
            d.orders.length === 0
              ? `<p style="font-size:13.5px;color:var(--gray-500);">Nenhum pedido registrado.</p>`
              : `<table class="tbl">
                  <thead><tr><th>Pedido</th><th>Cliente</th><th>Total</th><th>Lucro (Var/Atac)</th><th>Status &amp; Rastreio</th><th>Ação</th></tr></thead>
                  <tbody>
                    ${d.orders
                      .map(
                        (o) => `<tr>
                          <td><strong>${o.order_number}</strong></td>
                          <td>${o.customer_snapshot?.name || '-'}</td>
                          <td>${fmtBRL(o.total)}</td>
                          <td>${fmtBRL(o.net_profit_retail)} / <strong>${fmtBRL(o.net_profit_wholesale)}</strong></td>
                          <td>
                            <select class="inp" style="height:32px;font-size:12px;margin-bottom:4px;" id="st-${o.order_number}">
                              ${['awaiting_payment', 'awaiting_batch', 'ordered_supplier', 'in_separation', 'shipped', 'delivered']
                                .map((st) => `<option value="${st}" ${o.fulfillment_status === st ? 'selected' : ''}>${st}</option>`)
                                .join('')}
                            </select>
                            <input class="inp" style="height:32px;font-size:12px;" id="trk-${o.order_number}" placeholder="Rastreio" value="${o.tracking_code || ''}" />
                          </td>
                          <td><button type="button" class="sb-sz" style="padding:0 12px;" onclick="app.adminSaveOrder('${o.order_number}')">Salvar</button></td>
                        </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
        </div>`;
      return;
    }

    if (this.state.adminTab === 'stock') {
      box.innerHTML = `
        <div class="admin-panel-card">
          <h3 style="font-size:18px;font-weight:700;margin-bottom:12px;">Estoque Pronta Entrega &amp; Curva ABC</h3>
          <table class="tbl">
            <thead><tr><th>Produto</th><th>Vendas 30d</th><th>Tam M / 8</th><th>Tam G / 10</th><th>Preço Cartão</th><th>Ações</th></tr></thead>
            <tbody>
              ${this.catalog
                .slice(0, 30)
                .map((p) => {
                  const k1 = p.category_slug === 'conjunto-infantil' ? '8' : 'M';
                  const k2 = p.category_slug === 'conjunto-infantil' ? '10' : 'G';
                  return `<tr>
                    <td><strong>${p.name}</strong><br/><small>${p.sku}</small></td>
                    <td>${p.sales_30d || 0}</td>
                    <td><input type="number" min="0" class="inp" style="width:70px;height:34px;" id="stk1-${p.sku}" value="${Number((p.stock_by_size || {})[k1] || 0)}" /></td>
                    <td><input type="number" min="0" class="inp" style="width:70px;height:34px;" id="stk2-${p.sku}" value="${Number((p.stock_by_size || {})[k2] || 0)}" /></td>
                    <td><input type="number" step="0.1" class="inp" style="width:95px;height:34px;" id="prc-${p.sku}" value="${p.price_card}" /></td>
                    <td style="display:flex;gap:6px;">
                      <button type="button" class="sb-sz" style="padding:0 10px;" onclick="app.adminUpdateProduct('${p.sku}', '${k1}', '${k2}')">Salvar</button>
                      <button type="button" class="sb-sz" style="padding:0 10px;" onclick="app.adminPublishML('${p.sku}')">JSON ML</button>
                    </td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>`;
      return;
    }

    if (this.state.adminTab === 'integrations') {
      const st = d.integrationsStatus;
      const origin = window.location.origin;
      box.innerHTML = `
        <div class="admin-panel-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h3 style="font-size:18px;font-weight:700;">Supabase, Mercado Pago, Mercado Livre e Gateways</h3>
            <button type="button" class="btn-sharp-green" style="height:38px;padding:0 16px;font-size:12px;" onclick="app.syncToSupabase()">
              SINCRONIZAR CATÁLOGO C/ SUPABASE
            </button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
            <div style="display:grid;gap:10px;">
              <input class="inp" id="cfgSupaUrl" placeholder="SUPABASE_URL" value="${st.supabaseUrl || ''}" />
              <input class="inp" id="cfgSupaService" type="password" placeholder="SUPABASE_SERVICE_ROLE_KEY" />
              <input class="inp" id="cfgMpToken" type="password" placeholder="MP_ACCESS_TOKEN (Mercado Pago)" />
              <input class="inp" id="cfgStripeKey" type="password" placeholder="STRIPE_SECRET_KEY (Stripe)" />
              <input class="inp" id="cfgAsaasKey" type="password" placeholder="ASAAS_API_KEY (Asaas)" />
            </div>
            <div style="display:grid;gap:10px;align-content:start;">
              <input class="inp" id="cfgMlToken" type="password" placeholder="ML_ACCESS_TOKEN (Mercado Livre)" />
              <input class="inp" id="cfgWaNumber" placeholder="WhatsApp Comercial" value="${st.whatsappNumber || ''}" />
              <div style="background:var(--gray-50);padding:12px;font-size:12px;">
                <strong>Webhooks:</strong><br/>
                <code>${origin}/api/webhooks/mercadopago</code><br/>
                <code>${origin}/api/webhooks/mercadolivre</code>
              </div>
              <button type="button" class="btn-sharp-black" onclick="app.saveIntegrationSettings()">SALVAR CREDENCIAIS</button>
            </div>
          </div>
        </div>`;
    }
  },

  loadSimPreset(kind) {
    if (kind === 'camisa') this.state.sim = { ...this.state.sim, costRetail: 140, costWholesale: 100, priceCard: 229.90, priceMlClassic: 259.90 };
    else if (kind === 'treino') this.state.sim = { ...this.state.sim, costRetail: 220, costWholesale: 180, priceCard: 349.90, priceMlClassic: 389.90 };
    else this.state.sim = { ...this.state.sim, costRetail: 100, costWholesale: 80, priceCard: 179.90, priceMlClassic: 209.90 };
    this.renderAdminTab();
  },

  exportMercadoLivreCsv() {
    if (!this.isStaticHost) {
      window.open('api/admin/mercadolivre/export.csv', '_blank');
      return;
    }
    const header = 'SKU;Titulo_Anuncio_ML_60chars;Time;Categoria;Custo_Varejo;Custo_Atacado;Preco_Site_PIX;Preco_Site_Cartao;Preco_ML_Classico_13pct;Disponibilidade;Tamanhos;Imagem_Principal';
    const rows = this.catalog.map((p) => [
      p.sku,
      `"${`${p.name}`.slice(0, 60).replace(/"/g, '""')}"`,
      `"${p.team}"`,
      p.category_slug,
      p.cost_retail.toFixed(2).replace('.', ','),
      p.cost_wholesale.toFixed(2).replace('.', ','),
      p.price_pix.toFixed(2).replace('.', ','),
      p.price_card.toFixed(2).replace('.', ','),
      p.price_ml_classic.toFixed(2).replace('.', ','),
      p.total_stock > 0 ? 'Imediato' : '5 dias (Sob Encomenda)',
      `"${(p.sizes || []).join(',')}"`,
      p.images[0] || ''
    ].join(';'));
    const blob = new Blob(['\uFEFF' + [header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'catalogo-conspire-mercadolivre.csv';
    a.click();
  },

  async closeSupplierBatch() {
    if (!this.isStaticHost) {
      await fetch('api/admin/batches/close', { method: 'POST' });
    } else {
      localStorage.setItem('conspire_static_orders_v1', '[]');
    }
    this.toast('Lote encerrado.');
    await this.refreshAdmin();
  },

  async adminSaveOrder(orderNumber) {
    const fulfillment_status = document.getElementById(`st-${orderNumber}`)?.value;
    const tracking_code = document.getElementById(`trk-${orderNumber}`)?.value;
    if (!this.isStaticHost) {
      await fetch('api/admin/orders/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_number: orderNumber, fulfillment_status, tracking_code, payment_status: 'approved' })
      });
    } else {
      const orders = JSON.parse(localStorage.getItem('conspire_static_orders_v1') || '[]');
      const ord = orders.find((o) => o.order_number === orderNumber);
      if (ord) {
        ord.fulfillment_status = fulfillment_status;
        ord.tracking_code = tracking_code;
        ord.payment_status = 'approved';
        localStorage.setItem('conspire_static_orders_v1', JSON.stringify(orders));
      }
    }
    this.toast(`Pedido ${orderNumber} atualizado.`);
    await this.refreshAdmin();
  },

  async adminUpdateProduct(sku, k1, k2) {
    const prod = this.catalog.find((p) => p.sku === sku);
    const stock_by_size = { ...(prod?.stock_by_size || {}) };
    stock_by_size[k1] = Number(document.getElementById(`stk1-${sku}`)?.value || 0);
    stock_by_size[k2] = Number(document.getElementById(`stk2-${sku}`)?.value || 0);
    const price_card = Number(document.getElementById(`prc-${sku}`)?.value || prod.price_card);
    const total = Object.values(stock_by_size).reduce((a, b) => a + Number(b || 0), 0);

    if (!this.isStaticHost) {
      await fetch('api/admin/products/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku, price_card, stock_by_size, fulfillment_mode: total > 0 ? 'in_stock' : 'on_demand' })
      });
    } else {
      const ov = JSON.parse(localStorage.getItem('conspire_static_overrides_v1') || '{}');
      ov[sku] = { price_card, stock_by_size, fulfillment_mode: total > 0 ? 'in_stock' : 'on_demand' };
      localStorage.setItem('conspire_static_overrides_v1', JSON.stringify(ov));
    }
    await this.loadCatalog();
    this.toast(`Produto ${sku} salvo.`);
    await this.refreshAdmin();
  },

  async adminPublishML(sku) {
    let payloadObj;
    if (!this.isStaticHost) {
      const res = await fetch('api/admin/mercadolivre/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku, listingType: 'gold_special' })
      });
      const data = await res.json();
      payloadObj = data.payload;
    } else {
      const prod = this.catalog.find((p) => p.sku === sku);
      payloadObj = {
        title: prod.name.slice(0, 60),
        category_id: 'MLB1276',
        price: prod.price_ml_classic,
        currency_id: 'BRL',
        buying_mode: 'buy_it_now',
        condition: 'new',
        listing_type_id: 'gold_special',
        sale_terms: [
          { id: 'WARRANTY_TYPE', value_name: 'Garantia do vendedor' },
          { id: 'WARRANTY_TIME', value_name: '30 dias' },
          ...(prod.total_stock > 0 ? [] : [{ id: 'MANUFACTURING_TIME', value_name: '5 dias' }])
        ],
        pictures: prod.images.map((u) => ({ source: new URL(u, window.location.href).href })),
        variations: prod.sizes.map((sz) => ({
          price: prod.price_ml_classic,
          available_quantity: 3,
          attribute_combinations: [{ id: 'SIZE', value_name: String(sz) }]
        }))
      };
    }
    document.getElementById('infoModalBody').innerHTML = `
      <h3 style="font-family:var(--font-display);font-size:26px;text-transform:uppercase;margin-bottom:8px;">PAYLOAD API MERCADO LIVRE — ${sku}</h3>
      <textarea class="inp" rows="14" readonly style="font-size:12px;">${JSON.stringify(payloadObj, null, 2)}</textarea>
    `;
    document.getElementById('infoModal').classList.add('open');
  },

  async saveIntegrationSettings() {
    const payload = {};
    const url = document.getElementById('cfgSupaUrl')?.value.trim();
    const svc = document.getElementById('cfgSupaService')?.value.trim();
    const mp = document.getElementById('cfgMpToken')?.value.trim();
    const st = document.getElementById('cfgStripeKey')?.value.trim();
    const as = document.getElementById('cfgAsaasKey')?.value.trim();
    const ml = document.getElementById('cfgMlToken')?.value.trim();
    const wa = document.getElementById('cfgWaNumber')?.value.trim();

    if (url !== undefined) payload.supabase_url = url;
    if (svc) payload.supabase_service_key = svc;
    if (mp) payload.mp_access_token = mp;
    if (st) payload.stripe_secret_key = st;
    if (as) payload.asaas_api_key = as;
    if (ml) payload.ml_access_token = ml;
    if (wa) payload.whatsapp_number = wa;

    await fetch('/api/admin/integrations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    this.toast('Credenciais salvas.');
    await this.refreshAdmin();
  },

  async syncToSupabase() {
    const res = await fetch('/api/admin/supabase/sync', { method: 'POST' });
    const data = await res.json();
    if (data.ok) this.toast(`${data.syncedProducts} produtos sincronizados no Supabase.`);
    else this.toast(data.error || 'Preencha SUPABASE_URL e SERVICE_ROLE_KEY primeiro.');
  }
};

window.addEventListener('DOMContentLoaded', () => app.init());
