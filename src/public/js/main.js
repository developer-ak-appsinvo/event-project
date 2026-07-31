/* Eventify — client-side progressive enhancements (no framework). */
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* 1) Reveal-on-scroll: add .in when an element enters the viewport. */
  function initReveal() {
    var els = document.querySelectorAll('.reveal, .seatbar');
    if (reduceMotion || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* 2) Count-up animation for [data-count] numbers (stats, gauge, bars). */
  function animateCount(el) {
    var target = parseFloat(el.getAttribute('data-count')) || 0;
    var isMoney = el.hasAttribute('data-money');
    var suffix = el.getAttribute('data-suffix') || '';
    if (reduceMotion) { el.textContent = format(target, isMoney) + suffix; return; }
    var start = performance.now();
    var dur = 1100;
    function frame(now) {
      var p = Math.min((now - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3); // easeOutCubic
      el.textContent = format(target * eased, isMoney) + suffix;
      if (p < 1) requestAnimationFrame(frame);
      else el.textContent = format(target, isMoney) + suffix;
    }
    requestAnimationFrame(frame);
  }
  function format(n, money) {
    if (money) return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
    return Math.round(n).toLocaleString('en-US');
  }
  function initCounts() {
    var nums = document.querySelectorAll('[data-count]');
    if (!('IntersectionObserver' in window)) { nums.forEach(animateCount); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { animateCount(e.target); io.unobserve(e.target); }
      });
    }, { threshold: 0.4 });
    nums.forEach(function (el) { io.observe(el); });
  }

  /* 3) Animate horizontal bar widths relative to the largest value. */
  function initBars() {
    var fills = Array.prototype.slice.call(document.querySelectorAll('.bar-fill'));
    if (!fills.length) return;
    var max = fills.reduce(function (m, f) { return Math.max(m, parseFloat(f.getAttribute('data-count')) || 0); }, 0) || 1;
    setTimeout(function () {
      fills.forEach(function (f) {
        var v = parseFloat(f.getAttribute('data-count')) || 0;
        f.style.width = Math.max((v / max) * 100, v > 0 ? 6 : 0) + '%';
      });
    }, 150);
  }

  /* 4) Live booking total = seats * price on the event detail page. */
  function initBookTotal() {
    var input = document.getElementById('seats');
    var out = document.getElementById('bookTotal');
    if (!input || !out) return;
    var price = parseFloat(input.getAttribute('data-price')) || 0;
    function update() {
      var seats = Math.max(parseInt(input.value, 10) || 0, 0);
      out.textContent = (seats * price).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    }
    input.addEventListener('input', update);
    update();
  }

  /* 5) Card spotlight follows the cursor. */
  function initSpotlight() {
    document.querySelectorAll('.card').forEach(function (card) {
      card.addEventListener('mousemove', function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initReveal();
    initCounts();
    initBars();
    initBookTotal();
    initSpotlight();
  });
})();
