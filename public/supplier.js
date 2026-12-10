// Supplier self-registration page. It is opened from a one-time link and can only send this one form.
'use strict';
(function () {
  const TOK = location.pathname.split('/')[2] || '';
  const L = {
    zh: { title: '供应商信息', sub: 'Mahmoud 医生（埃及）邀请您填写贵公司的资料。只需填写一次。', name: '公司 / 店铺名称', contact_name: '联系人姓名', phone: '手机号码', wechat: '微信号', email: '电子邮箱', address: '地址', link: '店铺链接（1688 / 淘宝 等）', products: '您卖给我们的产品（例如：闪光灯、电源）', bankTitle: '收款信息', bank_name: '银行名称', account_name: '账户名', bank_account: '银行账号', alipay: '支付宝账号', notes: '备注', req: '必填', send: '提交', sending: '正在提交…', done: '谢谢！您的资料已提交。此链接现在已失效。', invalid: '此链接无效、已过期或已使用。请向 Mahmoud 医生索取新链接。', slow: '尝试次数过多，请 15 分钟后再试。', bad: '请检查标红的栏目。', needPay: '请至少填写一种收款方式（银行账号、支付宝或微信）。', net: '网络错误，请重试。', expires: '链接有效期至', other: 'English', privacy: '🔒 此页面只能提交这份表格，无法查看任何其他信息。' },
    en: { title: 'Supplier details', sub: 'Dr. Mahmoud (Egypt) invites you to fill in your company details. You only need to do this once.', name: 'Company / shop name', contact_name: 'Contact person', phone: 'Mobile number', wechat: 'WeChat ID', email: 'Email', address: 'Address', link: 'Shop link (1688 / Taobao etc.)', products: 'Products you sell us (e.g. flash lamp, power supply)', bankTitle: 'Payment details', bank_name: 'Bank name', account_name: 'Account holder name', bank_account: 'Bank account number', alipay: 'Alipay account', notes: 'Notes', req: 'required', send: 'Submit', sending: 'Sending…', done: 'Thank you! Your details were sent. This link no longer works.', invalid: 'This link is not valid, has expired or was already used. Please ask Dr. Mahmoud for a new one.', slow: 'Too many tries. Please try again in 15 minutes.', bad: 'Please check the fields marked in red.', needPay: 'Please fill at least one payment method (bank account, Alipay or WeChat).', net: 'Network error, please try again.', expires: 'Link valid until', other: '中文', privacy: '🔒 This page can only send this one form. It cannot see anything else.' }
  };
  const MAX = { name: 100, contact_name: 60, phone: 30, wechat: 50, email: 100, address: 300, link: 500, products: 300, bank_name: 100, account_name: 100, bank_account: 40, alipay: 100, notes: 500 };
  const REQ = ['name', 'phone', 'products'];
  let lang = /^zh/i.test(navigator.language || 'zh') ? 'zh' : 'en';
  let state = { phase: 'loading', expires: null, err: '', bad: [] };
  const values = {};
  const $ = document.getElementById('app');
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
    return el;
  }
  function field(k, type, multi) {
    const T = L[lang];
    const attrs = { id: 'f-' + k, maxlength: MAX[k], value: values[k] || '', autocomplete: 'off', oninput: (e) => { values[k] = e.target.value; }, style: state.bad.includes(k) ? 'border-color:#9B1C1C;background:#FDECEC' : null };
    const input = multi ? h('textarea', { ...attrs, rows: 2 }) : h('input', { ...attrs, type: type || 'text', dir: ['phone', 'wechat', 'email', 'link', 'bank_account', 'alipay'].includes(k) ? 'ltr' : null, inputmode: k === 'phone' || k === 'bank_account' ? 'tel' : null });
    if (multi) input.value = values[k] || '';
    return h('label', {}, T[k] + (REQ.includes(k) ? ' *' : ''), input);
  }
  function draw() {
    const T = L[lang];
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.documentElement.dir = 'ltr';
    const top = h('header', { class: 'top' }, h('div', { class: 'grow' }, h('h1', {}, T.title)), h('button', { class: 'btn small', onclick: () => { lang = lang === 'zh' ? 'en' : 'zh'; draw(); } }, T.other));
    let body;
    if (state.phase === 'loading') body = h('div', { class: 'muted' }, '…');
    else if (state.phase === 'invalid') body = h('div', { class: 'alert' }, T.invalid);
    else if (state.phase === 'slow') body = h('div', { class: 'alert' }, T.slow);
    else if (state.phase === 'done') body = h('div', { class: 'good' }, '✅ ' + T.done);
    else {
      body = h('form', { class: 'card', onsubmit: submit, novalidate: true },
        h('div', {}, T.sub),
        state.expires ? h('div', { class: 'muted' }, T.expires + ': ' + new Date(state.expires).toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-GB')) : null,
        field('name'), field('products'), field('contact_name'), field('phone', 'tel'), field('wechat'), field('email', 'email'), field('address', null, true), field('link', 'url'),
        h('b', { style: 'margin-top:6px' }, T.bankTitle), field('bank_name'), field('account_name'), field('bank_account'), field('alipay'),
        field('notes', null, true),
        state.err ? h('div', { class: 'err' }, state.err) : null,
        h('button', { class: 'btn primary', type: 'submit', disabled: state.phase === 'sending' ? true : null }, state.phase === 'sending' ? T.sending : T.send),
        h('div', { class: 'muted' }, T.privacy));
    }
    $.replaceChildren(top, h('main', { style: 'padding-bottom:24px' }, body));
  }
  async function call(method, body) {
    const res = await fetch('/api/invite/' + encodeURIComponent(TOK), { method, credentials: 'omit', cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
  async function submit(e) {
    e.preventDefault();
    const T = L[lang];
    const bad = REQ.filter(k => !(values[k] || '').trim());
    if (bad.length) { state = { ...state, bad, err: T.bad }; return draw(); }
    if (!['bank_account', 'alipay', 'wechat'].some(k => (values[k] || '').trim())) { state = { ...state, bad: ['bank_account', 'alipay', 'wechat'], err: T.needPay }; return draw(); }
    state = { ...state, phase: 'sending', err: '', bad: [] }; draw();
    try {
      const r = await call('POST', values);
      if (r.status === 200) state = { ...state, phase: 'done' };
      else if (r.status === 404) state = { ...state, phase: 'invalid' };
      else if (r.status === 429) state = { ...state, phase: 'slow' };
      else state = { ...state, phase: 'form', bad: (r.data && r.data.fields) || [], err: (r.data && r.data.fields || []).includes('bank_account') && !(values.bank_account || '').trim() ? T.needPay : T.bad };
    } catch { state = { ...state, phase: 'form', err: T.net }; }
    draw();
  }
  draw();
  if (!/^[A-Za-z0-9_-]{43}$/.test(TOK)) { state.phase = 'invalid'; return draw(); }
  call('GET').then(r => {
    state.phase = r.status === 200 ? 'form' : r.status === 429 ? 'slow' : 'invalid';
    state.expires = r.data && r.data.expires_at;
    draw();
  }).catch(() => { state.phase = 'form'; draw(); });
})();
