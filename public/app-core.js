(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HairAppCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const QUESTION_ORDER = Object.freeze([
    'change', 'symptoms', 'trigger', 'father', 'fatherAge',
    'maternal', 'relatives', 'care', 'careSince',
  ]);

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
  }

  function sanitizeAnswers(input) {
    const answers = { ...(input || {}) };
    if (answers.symptoms !== 'sudden') delete answers.trigger;
    if (answers.father !== 'yes') delete answers.fatherAge;
    if (!answers.care || answers.care === 'none') delete answers.careSince;
    return answers;
  }

  function visibleQuestions(input) {
    const answers = sanitizeAnswers(input);
    return QUESTION_ORDER.filter(key => {
      if (key === 'trigger') return answers.symptoms === 'sudden';
      if (key === 'fatherAge') return answers.father === 'yes';
      if (key === 'careSince') return Boolean(answers.care && answers.care !== 'none');
      return true;
    });
  }

  function questionnaireComplete(input) {
    const answers = sanitizeAnswers(input);
    return Number.isInteger(answers.age) && answers.age >= 19 && answers.age <= 79 &&
      visibleQuestions(answers).every(key => typeof answers[key] === 'string' && answers[key].length > 0);
  }

  function clearFrom(input, key) {
    const answers = { ...(input || {}) };
    const index = QUESTION_ORDER.indexOf(key);
    if (index >= 0) QUESTION_ORDER.slice(index).forEach(name => delete answers[name]);
    return sanitizeAnswers(answers);
  }

  function comparableRecords(records, current) {
    if (!current || !Number.isFinite(current.score)) return [];
    return (records || []).filter(record => record.id !== current.id &&
      record.scope === current.scope && record.ruleVersion === current.ruleVersion &&
      Number.isFinite(record.score));
  }

  function expiresFromMediaUrl(value) {
    try {
      const url = new URL(value, 'https://local.invalid');
      const expiresAt = Number(url.searchParams.get('expires'));
      return Number.isFinite(expiresAt) ? expiresAt : null;
    } catch {
      return null;
    }
  }

  function mediaRefreshDelay(urls, now = Date.now()) {
    const expiries = (urls || []).map(expiresFromMediaUrl).filter(Number.isFinite);
    if (!expiries.length) return null;
    return Math.max(0, Math.min(...expiries) - now - 5_000);
  }

  function routeFromPath(pathname) {
    const result = /^\/result\/([0-9a-f-]{36})$/i.exec(pathname || '');
    if (result) return { name: 'result', id: result[1] };
    if (pathname === '/records') return { name: 'records' };
    if (pathname === '/capture') return { name: 'capture' };
    if (pathname === '/questions') return { name: 'questions' };
    if (pathname === '/analyzing') return { name: 'analyzing' };
    return { name: 'landing' };
  }

  function apiErrorMessage(payload, fallback = '요청을 처리하지 못했어요. 잠시 뒤 다시 시도해주세요.') {
    return payload && typeof payload.error?.message === 'string' ? payload.error.message : fallback;
  }

  function authResultMessage(result) {
    if (result === 'cancelled') return '카카오 로그인을 취소했어요. 다시 시도할 수 있어요.';
    if (result === 'failed') return '카카오 로그인을 완료하지 못했어요. 잠시 뒤 다시 시도해주세요.';
    return null;
  }

  function telemetryEvent(action, context = {}) {
    if (action === 'share_click') return 'share_attempted';
    return null;
  }

  function safeAcquisition(search = '', referrer = '') {
    const properties = {};
    const params = new URLSearchParams(search);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
      const value = params.get(key);
      if (typeof value === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(value)) properties[key] = value;
    }
    try {
      const host = new URL(referrer).hostname.toLowerCase();
      if (host.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) properties.referrer_host = host;
    } catch {}
    return properties;
  }

  function safeShareUrl(snapshot) {
    try {
      if (typeof snapshot?.url !== 'string') return null;
      const url = new URL(snapshot.url);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function createCharacterPoller({
    fetchReport, onUpdate, schedule = setTimeout, cancelSchedule = clearTimeout,
    initialDelay = 1_000, delay = 1_200, retryDelay = 2_200,
  }) {
    let timer = null;
    let generation = 0;
    let activeId = null;

    const clear = () => {
      if (timer !== null) cancelSchedule(timer);
      timer = null;
    };

    const queue = (token, wait) => {
      clear();
      let handle;
      const run = async () => {
        if (timer === handle) timer = null;
        if (token !== generation || !activeId) return;
        const requestedId = activeId;
        try {
          const payload = await fetchReport(requestedId);
          if (token !== generation || requestedId !== activeId) return;
          const character = payload?.report?.character;
          if (!character) return;
          onUpdate(character, payload);
          if (character.status === 'pending') queue(token, delay);
          else activeId = null;
        } catch {
          if (token === generation && requestedId === activeId) queue(token, retryDelay);
        }
      };
      handle = schedule(run, wait);
      timer = handle;
    };

    return Object.freeze({
      start(id) {
        clear();
        generation += 1;
        activeId = id || null;
        if (activeId) queue(generation, initialDelay);
      },
      cancel() {
        clear();
        generation += 1;
        activeId = null;
      },
    });
  }

  function prefersNativeCamera(device = {}) {
    return /Android|iPhone|iPad|iPod/i.test(device.userAgent || '') ||
      (/Mac/i.test(device.platform || '') && device.maxTouchPoints > 1) ||
      device.userAgentData?.mobile === true;
  }

  return Object.freeze({
    prefersNativeCamera, QUESTION_ORDER, escapeHtml, sanitizeAnswers, visibleQuestions,
    questionnaireComplete, clearFrom, comparableRecords, expiresFromMediaUrl,
    mediaRefreshDelay, routeFromPath, apiErrorMessage, authResultMessage,
    telemetryEvent, safeAcquisition, safeShareUrl, createCharacterPoller,
  });
});
