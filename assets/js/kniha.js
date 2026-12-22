/*
 * Režim „Číst jako knížku“ pro pohádky krvinka.cz
 * Vezme text pohádky z .blog-content, rozdělí ho na stránky a zobrazí
 * jako listovací knihu (knihovna StPageFlip, MIT, assets/js/vendor).
 * Článek na stránce zůstává beze změny (SEO).
 *
 * Použití na stránce pohádky (před </body>):
 *   <link rel="stylesheet" href="assets/css/kniha.css">  (v <head>)
 *   <script src="assets/js/vendor/page-flip.browser.js" defer></script>
 *   <script src="assets/js/kniha.js" defer></script>
 * Tlačítko se vloží samo. Odkaz s #kniha otevře knihu rovnou.
 */
(function () {
  'use strict';

  var STOP_HEADINGS = /naučili|kvíz|zdroje|kolik by to bylo/i;
  var LOGO = 'assets/img/logo-black.png';

  var content = document.querySelector('.blog-content');
  if (!content || !window.St || !window.St.PageFlip) return;

  var titleEl = document.querySelector('h1.ws-item-title') || document.querySelector('h1');
  var title = titleEl ? titleEl.textContent.trim() : document.title;
  // autorů může být víc (odkazy v první položce pod nadpisem)
  var authorItem = document.querySelector('.blog-article-meta .meta-item');
  var authors = authorItem ? Array.prototype.map.call(authorItem.querySelectorAll('a'), function (a) {
    return a.textContent.trim();
  }) : [];
  var author = authors.join(' a ');
  var hasQuiz = !!document.querySelector('.quiz-section, #krvinka-quiz');
  var categoryEl = document.querySelector('.ws-item-category');
  var series = categoryEl ? categoryEl.textContent.trim() : 'Pohádky';
  var coverImgEl = document.querySelector('.blog-featured-image img');
  var coverSrc = coverImgEl ? coverImgEl.getAttribute('src') : '';

  // ---------- zdrojové bloky příběhu ----------
  function collectBlocks() {
    var blocks = [];
    var nodes = content.children;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var tag = n.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE') continue;
      if (n.classList.contains('quiz-section')) break;
      if (/^H[23]$/.test(tag) && STOP_HEADINGS.test(n.textContent)) break;
      if (tag === 'IMG') {
        blocks.push({ type: 'img', src: n.getAttribute('src'), alt: n.getAttribute('alt') || '' });
      } else if (n.querySelector && n.querySelector('img') && !n.textContent.trim()) {
        var im = n.querySelector('img');
        blocks.push({ type: 'img', src: im.getAttribute('src'), alt: im.getAttribute('alt') || '' });
      } else if (tag === 'H2' || tag === 'H3') {
        blocks.push({ type: 'h2', html: n.innerHTML });
      } else if (tag === 'P') {
        if (n.textContent.trim()) blocks.push({ type: 'p', html: n.innerHTML });
      } else {
        blocks.push({ type: 'raw', html: n.outerHTML });
      }
    }
    return blocks;
  }

  // Rozdělí obsah odstavce na tokeny (slova + celé inline prvky), aby šel zalomit mezi stránky.
  function tokenize(html) {
    var tmp = document.createElement('div');
    tmp.innerHTML = html;
    var tokens = [];
    Array.prototype.forEach.call(tmp.childNodes, function (node) {
      if (node.nodeType === 3) {
        nbsp(node.textContent).split(/([ \t\r\n]+)/).forEach(function (part) {
          if (part) tokens.push(escapeHtml(part));
        });
      } else if (node.nodeType === 1) {
        tokens.push(node.outerHTML);
      }
    });
    return tokens;
  }

  // pevné mezery: čísla (1 400) a jednopísmenné předložky a spojky nezůstanou na konci řádku
  function nbsp(s) {
    return s.replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0')
      .replace(/(^|[\s„(])([aikosuvz]) (?=\S)/gi, '$1$2\u00a0');
  }

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ---------- rozměry ----------
  function computeLayout() {
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var ratio = 0.7; // šířka / výška stránky
    var spread = vw >= 820 && vw / vh > 1.05;
    var availW = vw - (spread ? 150 : 16);
    var availH = vh - (vw < 640 ? 100 : 118);
    var h = Math.min(availH, 860);
    var w = h * ratio;
    var maxW = spread ? availW / 2 : Math.min(availW, 560);
    if (w > maxW) { w = maxW; h = w / ratio; }
    if (!spread && h > availH) h = availH;
    // na mobilu na výšku využij celou výšku
    if (!spread && vw < 640) h = availH;
    w = Math.floor(w); h = Math.floor(h);
    var fs = Math.max(13, Math.min(18, w / 27));
    return {
      spread: spread,
      w: w,
      h: h,
      fs: fs,
      padX: Math.round(w * 0.1),
      padY: Math.round(h * 0.07)
    };
  }

  // ---------- stránkování ----------
  function paginate(blocks, L, measureRoot) {
    var pages = []; // {kind, html}
    var pendingImgs = [];
    var page, body;
    var firstParagraphDone = false;

    function newTextPage() {
      measureRoot.innerHTML = '';
      page = document.createElement('div');
      page.className = 'kn-page';
      page.style.width = L.w + 'px';
      page.style.height = L.h + 'px';
      page.innerHTML = '<div class="kn-inner"><div class="kn-body"></div><div class="kn-folio">00</div></div>';
      measureRoot.appendChild(page);
      body = page.querySelector('.kn-body');
    }
    function overflows() { return body.scrollHeight > body.clientHeight + 1; }
    function isEmpty() { return !body.firstChild; }
    function closePage() {
      if (!isEmpty()) pages.push({ kind: 'text', html: body.innerHTML });
      pendingImgs.forEach(function (img) { pages.push({ kind: 'img', src: img.src, alt: img.alt }); });
      pendingImgs = [];
      newTextPage();
    }

    newTextPage();

    blocks.forEach(function (b) {
      if (b.type === 'img') {
        if (isEmpty()) pages.push({ kind: 'img', src: b.src, alt: b.alt });
        else pendingImgs.push(b);
        return;
      }

      if (b.type === 'h2') {
        var h = document.createElement('h2');
        h.innerHTML = b.html;
        body.appendChild(h);
        // nadpis nesmí zůstat osamocený dole: chceme za ním aspoň ~4 řádky
        var room = body.clientHeight - (h.offsetTop - body.offsetTop + h.offsetHeight);
        if (overflows() || room < L.fs * 1.62 * 4) {
          body.removeChild(h);
          closePage();
          body.appendChild(h);
        }
        return;
      }

      if (b.type === 'raw') {
        var wrap = document.createElement('div');
        wrap.innerHTML = b.html;
        var el = wrap.firstElementChild || wrap;
        body.appendChild(el);
        if (overflows() && body.firstChild !== el) {
          body.removeChild(el);
          closePage();
          body.appendChild(el);
        }
        return;
      }

      // odstavec
      var tokens = tokenize(b.html);
      var cont = false;
      while (tokens.length) {
        var p = document.createElement('p');
        if (cont) p.className = 'kn-cont';
        else if (!firstParagraphDone) { p.className = 'kn-first kn-dropcap'; }
        p.innerHTML = tokens.join('');
        body.appendChild(p);
        if (!overflows()) { firstParagraphDone = true; break; }

        // najdi nejvíc tokenů, které se ještě vejdou
        var lo = 0, hi = tokens.length;
        while (lo < hi) {
          var mid = Math.ceil((lo + hi) / 2);
          p.innerHTML = tokens.slice(0, mid).join('');
          if (overflows()) hi = mid - 1; else lo = mid;
        }
        // nezačínej odstavec posledním řádkem stránky ani nekonči mezerou
        while (lo > 0 && /^\s+$/.test(tokens[lo - 1])) lo--;
        var minWords = 6;
        var wordsFit = tokens.slice(0, lo).filter(function (t) { return !/^\s+$/.test(t); }).length;
        if (lo === 0 || (wordsFit < minWords && !isEmptyExcept(p))) {
          body.removeChild(p);
          closePage();
          continue; // zkus celý zbytek na nové stránce
        }
        p.innerHTML = tokens.slice(0, lo).join('');
        p.classList.add('kn-split');
        firstParagraphDone = true;
        tokens = tokens.slice(lo);
        while (tokens.length && /^\s+$/.test(tokens[0])) tokens.shift();
        closePage();
        cont = true;
      }
    });

    function isEmptyExcept(p) { return body.firstChild === p; }

    closePage();
    measureRoot.innerHTML = '';
    return pages;
  }

  // ---------- sestavení knihy ----------
  function buildPagesHtml(storyPages, L) {
    var html = [];
    // obálka
    html.push(
      '<div class="kn-page kn-page--cover" data-density="hard"><div class="kn-inner">' +
        (coverSrc ? '<div class="kn-cover-img"><img src="' + coverSrc + '" alt=""></div>' : '') +
        '<div class="kn-cover-text">' +
          '<div class="kn-cover-series">' + escapeHtml(series) + '</div>' +
          '<div class="kn-cover-title">' + escapeHtml(nbsp(title)) + '</div>' +
          (author ? '<div class="kn-cover-author">' + escapeHtml(author) + '</div>' : '') +
        '</div>' +
      '</div></div>'
    );
    // titulní list
    html.push(
      '<div class="kn-page kn-page--title"><div class="kn-inner">' +
        '<div class="kn-title-ornament">❦</div>' +
        '<h2 class="kn-title-name">' + escapeHtml(nbsp(title)) + '</h2>' +
        (author ? '<div class="kn-title-author">' + (authors.length > 1 ? 'napsaly ' : 'napsala ') + escapeHtml(author) + '</div>' : '') +
      '</div></div>'
    );

    var folio = 1;
    storyPages.forEach(function (pg) {
      folio++;
      if (pg.kind === 'img') {
        html.push(
          '<div class="kn-page kn-page--image"><div class="kn-inner">' +
            '<figure class="kn-figure"><div class="kn-figure-in">' +
              '<span class="kn-ext kn-ext--top" style="background-image:url(&quot;' + pg.src + '&quot;)"></span>' +
              '<span class="kn-ext kn-ext--bottom" style="background-image:url(&quot;' + pg.src + '&quot;)"></span>' +
              '<img class="kn-art" src="' + pg.src + '" alt="' + pg.alt.replace(/"/g, '&quot;') + '">' +
            '</div></figure>' +
            '<div class="kn-folio">' + folio + '</div>' +
          '</div></div>'
        );
      } else {
        html.push(
          '<div class="kn-page"><div class="kn-inner"><div class="kn-body">' + pg.html + '</div>' +
          '<div class="kn-folio">' + folio + '</div></div></div>'
        );
      }
    });

    // závěrečná strana
    var endPage =
      '<div class="kn-page kn-page--end"><div class="kn-inner">' +
        '<div class="kn-title-ornament">❦</div>' +
        '<p class="kn-end-text">Zazvonil zvonec<br>a pohádky je konec.</p>' +
        '<button type="button" class="kn-end-btn kn-end-btn--primary" data-kn="quiz">Co jsme se naučili' + (hasQuiz ? ' a kvíz' : '') + '</button>' +
        '<button type="button" class="kn-end-btn" data-kn="again">Číst znovu</button>' +
      '</div></div>';
    html.push(endPage);

    // ve dvoustraně musí počet stran sedět, aby zadní obálka byla vpravo sama
    var total = html.length + 1;
    if (L.spread && total % 2 !== 0) {
      html.splice(html.length - 1, 0, '<div class="kn-page"><div class="kn-inner"></div></div>');
    }

    // zadní obálka
    html.push(
      '<div class="kn-page kn-page--cover kn-page--back" data-density="hard"><div class="kn-inner">' +
        '<img src="' + LOGO + '" alt="">' +
        '<p>Další pohádky najdeš na<br>krvinka.cz/pohadky</p>' +
      '</div></div>'
    );
    return html.join('');
  }

  // ---------- overlay ----------
  var readTracked = false;
  var overlay, stage, flip, counter, prevBtn, nextBtn, lastFocus, resizeTimer, currentLayout;

  function track(action) {
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'kniha_' + action, { pohadka: title });
    }
  }

  function open() {
    if (overlay) return;
    lastFocus = document.activeElement;
    overlay = document.createElement('div');
    overlay.className = 'kn-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Pohádka ' + title + ' jako knížka');
    overlay.innerHTML =
      '<div class="kn-topbar">' +
        '<span class="kn-topbar-title">' + escapeHtml(title) + '</span>' +
        '<button type="button" class="kn-icon-btn kn-close" aria-label="Zavřít knížku">&times;</button>' +
      '</div>' +
      '<button type="button" class="kn-icon-btn kn-nav kn-nav--prev" aria-label="Předchozí strana">&#8249;</button>' +
      '<div class="kn-stage"></div>' +
      '<button type="button" class="kn-icon-btn kn-nav kn-nav--next" aria-label="Další strana">&#8250;</button>' +
      '<div class="kn-bottombar"><span class="kn-counter" aria-live="polite"></span>' +
        '<span class="kn-hint"></span></div>' +
      '<div class="kn-measure" aria-hidden="true"></div>';
    document.body.appendChild(overlay);
    document.documentElement.classList.add('kn-locked');

    stage = overlay.querySelector('.kn-stage');
    counter = overlay.querySelector('.kn-counter');
    prevBtn = overlay.querySelector('.kn-nav--prev');
    nextBtn = overlay.querySelector('.kn-nav--next');

    overlay.querySelector('.kn-close').addEventListener('click', close);
    prevBtn.addEventListener('click', function () { flip && flip.flipPrev(); });
    nextBtn.addEventListener('click', function () { flip && flip.flipNext(); });
    overlay.addEventListener('click', onOverlayClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);

    var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    ready.then(function () {
      build(0);
      requestAnimationFrame(function () { overlay.classList.add('kn-visible'); });
      overlay.querySelector('.kn-close').focus();
    });

    if (location.hash !== '#kniha') history.replaceState(null, '', '#kniha');
    track('otevreni');
  }

  function build(startPage) {
    var L = computeLayout();
    currentLayout = L;
    overlay.style.setProperty('--kn-fs', L.fs + 'px');
    overlay.style.setProperty('--kn-pad-x', L.padX + 'px');
    overlay.style.setProperty('--kn-pad-y', L.padY + 'px');

    var measure = overlay.querySelector('.kn-measure');
    measure.style.setProperty('--kn-fs', L.fs + 'px');
    var storyPages = paginate(collectBlocks(), L, measure);

    if (flip) { try { flip.destroy(); } catch (e) {} flip = null; }
    stage.innerHTML = '<div class="kn-book"></div>';
    var bookEl = stage.firstChild;
    bookEl.style.width = (L.spread ? L.w * 2 : L.w) + 'px';
    bookEl.style.height = L.h + 'px';
    bookEl.innerHTML = buildPagesHtml(storyPages, L);

    flip = new window.St.PageFlip(bookEl, {
      width: L.w,
      height: L.h,
      size: 'fixed',
      showCover: true,
      usePortrait: !L.spread,
      autoSize: false,
      drawShadow: true,
      maxShadowOpacity: 0.45,
      flippingTime: 750,
      mobileScrollSupport: false,
      startPage: Math.max(0, startPage || 0),
      startZIndex: 0
    });
    flip.loadFromHTML(bookEl.querySelectorAll('.kn-page'));
    flip.on('flip', updateUi);
    flip.on('changeOrientation', updateUi);

    overlay.querySelector('.kn-hint').textContent = L.spread
      ? 'Listuj kliknutím na okraj stránky, tažením nebo šipkami'
      : 'Listuj švihnutím prstu do strany';
    updateUi();
  }

  function updateUi() {
    if (!flip) return;
    var i = flip.getCurrentPageIndex();
    var n = flip.getPageCount();
    var label;
    if (i === 0) label = 'Obálka';
    else if (i >= n - 1) label = 'Konec';
    else if (currentLayout.spread && i + 1 < n - 1) label = 'Strana ' + i + '–' + (i + 1) + ' z ' + (n - 2);
    else label = 'Strana ' + i + ' z ' + (n - 2);
    counter.textContent = label;
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i >= n - 1;
    if (i >= n - 3 && !readTracked) { readTracked = true; track('docteno'); }
  }

  function onOverlayClick(e) {
    var btn = e.target.closest('[data-kn]');
    if (!btn) return;
    var action = btn.getAttribute('data-kn');
    if (action === 'again') { flip.flip(0); }
    if (action === 'quiz') {
      close();
      var target = Array.prototype.filter.call(content.querySelectorAll('h2'), function (h) {
        return STOP_HEADINGS.test(h.textContent);
      })[0] || document.getElementById('krvinka-quiz');
      if (target) setTimeout(function () { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
      track('na_kviz');
    }
  }

  function onKey(e) {
    if (!flip) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); flip.flipNext(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); flip.flipPrev(); }
  }

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (!overlay || !flip) return;
      var L = computeLayout();
      if (currentLayout && L.w === currentLayout.w && L.h === currentLayout.h && L.spread === currentLayout.spread) return;
      // zachovej přibližnou pozici ve čtení
      var frac = flip.getCurrentPageIndex() / Math.max(1, flip.getPageCount() - 1);
      build(0);
      var target = Math.round(frac * (flip.getPageCount() - 1));
      if (target > 0) flip.turnToPage(target);
      updateUi();
    }, 250);
  }

  function close() {
    if (!overlay) return;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (flip) { try { flip.destroy(); } catch (e) {} flip = null; }
    overlay.parentNode.removeChild(overlay);
    overlay = null;
    document.documentElement.classList.remove('kn-locked');
    if (location.hash === '#kniha') history.replaceState(null, '', location.pathname + location.search);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  // ---------- tlačítko na stránce ----------
  function insertButton() {
    if (document.querySelector('.kn-open-btn')) {
      document.querySelector('.kn-open-btn').addEventListener('click', open);
      return;
    }
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kn-open-btn';
    btn.innerHTML = '<i class="fa fa-book" aria-hidden="true"></i> Číst jako knížku';
    btn.addEventListener('click', open);
    var anchor = document.querySelector('.blog-featured-image');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(btn, anchor.nextSibling);
    else content.parentNode.insertBefore(btn, content);
  }

  insertButton();
  if (location.hash === '#kniha') open();
})();
