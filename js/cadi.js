/*
 * Grupo CADI – motor ligero de las páginas (galerías, filtros y formulario).
 * Sin dependencias. Cada página define una clase `Component` y llama a DC.mount().
 */
(function () {
  'use strict';

  var EVENTS = { onclick: 'click', onchange: 'change', onsubmit: 'submit', oninput: 'input' };
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;

  function DCLogic(props) {
    this.props = props || {};
    this.state = null;
  }
  DCLogic.prototype.setState = function (patch, cb) {
    var prev = this.state || {};
    var next = typeof patch === 'function' ? patch(prev) : patch;
    this.state = Object.assign({}, prev, next);
    if (this.__rt) this.__rt.schedule(cb);
  };

  function lookup(expr, scopes) {
    expr = expr.trim();
    if (expr === 'true') return true;
    if (expr === 'false') return false;
    if (expr === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(expr)) return Number(expr);
    var parts = expr.split('.');
    for (var i = scopes.length - 1; i >= 0; i--) {
      var s = scopes[i];
      if (s && Object.prototype.hasOwnProperty.call(s, parts[0])) {
        var v = s[parts[0]];
        for (var j = 1; j < parts.length && v != null; j++) v = v[parts[j]];
        return v;
      }
    }
    return undefined;
  }

  function single(str) {
    var m = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/.exec(str);
    return m ? m[1] : null;
  }

  function interp(str, scopes) {
    if (str.indexOf('{{') < 0) return str;
    return str.replace(HOLE, function (_, e) {
      var v = lookup(e, scopes);
      return v == null ? '' : String(v);
    });
  }

  function dispatch(ev) {
    var h = this.__h && this.__h[ev.type];
    if (typeof h === 'function') h.call(this, ev);
  }
  function bind(el, type, fn) {
    el.__h = el.__h || {};
    el.__l = el.__l || {};
    el.__h[type] = fn;
    if (!el.__l[type]) { el.addEventListener(type, dispatch); el.__l[type] = true; }
  }

  // Template -> DOM (fresh nodes)
  function build(node, scopes, out) {
    if (node.nodeType === 3) { out.appendChild(document.createTextNode(interp(node.data, scopes))); return; }
    if (node.nodeType !== 1) return;
    var tag = node.localName;

    if (tag === 'sc-if') {
      var wrapIf = document.createElement('sc-if');
      var cond = single(node.getAttribute('value') || '');
      if (cond !== null && lookup(cond, scopes)) buildKids(node, scopes, wrapIf);
      out.appendChild(wrapIf);
      return;
    }
    if (tag === 'sc-for') {
      var wrapFor = document.createElement('sc-for');
      var list = lookup(single(node.getAttribute('list') || '') || '', scopes) || [];
      var as = node.getAttribute('as') || 'item';
      for (var i = 0; i < list.length; i++) {
        var sc = {}; sc[as] = list[i];
        buildKids(node, scopes.concat([sc]), wrapFor);
      }
      out.appendChild(wrapFor);
      return;
    }

    var el = node.namespaceURI && node.namespaceURI !== 'http://www.w3.org/1999/xhtml'
      ? document.createElementNS(node.namespaceURI, tag)
      : document.createElement(tag);
    for (var a = 0; a < node.attributes.length; a++) {
      var at = node.attributes[a], name = at.name;
      if (name.indexOf('hint-') === 0) continue;
      var evt = EVENTS[name.toLowerCase()];
      if (evt) {
        var key = single(at.value);
        var fn = key ? lookup(key, scopes) : null;
        if (typeof fn === 'function') bind(el, evt, fn);
        continue;
      }
      el.setAttribute(name, interp(at.value, scopes));
    }
    buildKids(node, scopes, el);
    out.appendChild(el);
  }
  function buildKids(node, scopes, out) {
    for (var c = node.firstChild; c; c = c.nextSibling) build(c, scopes, out);
  }

  // Patch existing DOM to match freshly built DOM (keeps animations and form input intact)
  function same(a, b) {
    return a.nodeType === b.nodeType && (a.nodeType !== 1 || (a.localName === b.localName && a.namespaceURI === b.namespaceURI));
  }
  function patch(o, n) {
    if (o.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
    if (o.nodeType !== 1) return;
    var i, at;
    for (i = o.attributes.length - 1; i >= 0; i--) {
      at = o.attributes[i];
      if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
    }
    for (i = 0; i < n.attributes.length; i++) {
      at = n.attributes[i];
      if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
    }
    var oh = o.__h || {}, nh = n.__h || {}, t;
    for (t in nh) bind(o, t, nh[t]);
    for (t in oh) if (!(t in nh)) o.__h[t] = null;
    morph(o, n);
  }
  function morph(oldP, newP) {
    var o = Array.prototype.slice.call(oldP.childNodes);
    var n = Array.prototype.slice.call(newP.childNodes);
    for (var i = 0; i < n.length; i++) {
      if (i < o.length) {
        if (same(o[i], n[i])) patch(o[i], n[i]);
        else oldP.replaceChild(n[i], o[i]);
      } else oldP.appendChild(n[i]);
    }
    for (var k = n.length; k < o.length; k++) oldP.removeChild(o[k]);
  }

  function mount(Ctor, root, tpl) {
    var comp = new Ctor({});
    var queued = false, cbs = [];
    function render() {
      var frag = document.createElement('div');
      buildKids(tpl.content, [comp.renderVals() || {}], frag);
      morph(root, frag);
    }
    comp.__rt = {
      schedule: function (cb) {
        if (cb) cbs.push(cb);
        if (queued) return;
        queued = true;
        Promise.resolve().then(function () {
          queued = false;
          render();
          var list = cbs; cbs = [];
          list.forEach(function (f) { f(); });
        });
      }
    };
    render();
    if (typeof comp.componentDidMount === 'function') comp.componentDidMount();
    window.addEventListener('pagehide', function () {
      if (typeof comp.componentWillUnmount === 'function') comp.componentWillUnmount();
    });
    return comp;
  }

  window.DCLogic = DCLogic;
  window.DC = { mount: mount };
})();
