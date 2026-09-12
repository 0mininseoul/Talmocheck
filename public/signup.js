(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.HairSignup = api;
    if (root.document) api.mount(root.document, root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EDITABLE_FIELDS = Object.freeze(['name', 'gender', 'birthyear', 'phoneNumber']);
  const LOGIN_REQUIRED = '로그인 후 회원가입을 완료할 수 있어요.';
  const AUTOMATIC_REQUIRED = '카카오 계정 필수 정보를 확인할 수 없어요. 카카오 로그인 동의 항목을 확인한 뒤 다시 로그인해주세요.';
  const DEFAULT_ERROR = '요청을 처리하지 못했어요. 잠시 후 다시 시도해주세요.';

  function text(value) {
    return typeof value === 'string' ? value.normalize('NFC').trim() : '';
  }

  function boundedText(value, min, max) {
    const normalized = text(value);
    const length = [...normalized].length;
    return length >= min && length <= max && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>]/u.test(normalized) ? normalized : null;
  }

  function normalizeEmail(value) {
    const email = text(value).toLowerCase();
    const local = email.split('@')[0] || '';
    const pattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
    return email.length <= 254 && local.length <= 64 && pattern.test(email) ? email : null;
  }

  function normalizePhone(value) {
    const display = text(value);
    if (!/^(?:010\d{8}|010-\d{4}-\d{4}|010 \d{4} \d{4}|\+8210\d{8}|\+82 10-\d{4}-\d{4}|\+82 10 \d{4} \d{4}|\+82-10-\d{4}-\d{4})$/.test(display)) return null;
    const compact = display.replace(/[ -]/g, '');
    return /^010\d{8}$/.test(compact) ? `+82${compact.slice(1)}` : compact;
  }

  function normalizeAutomatic(automatic) {
    return {
      nickname:boundedText(automatic?.nickname, 2, 20),
      email:normalizeEmail(automatic?.email),
      photoReady:automatic?.photoReady === true,
    };
  }

  function validate(values, {automatic = {}, currentYear = new Date().getFullYear()} = {}) {
    const errors = {};
    const supplied = normalizeAutomatic(automatic);
    const name = boundedText(values?.name, 2, 50);
    const gender = text(values?.gender).toLowerCase();
    const birthyear = text(values?.birthyear);
    const year = /^\d{4}$/.test(birthyear) ? Number(birthyear) : NaN;
    const phoneNumber = normalizePhone(values?.phoneNumber);
    if (!supplied.nickname || !supplied.email || !supplied.photoReady) errors.automatic = AUTOMATIC_REQUIRED;
    if (!name) errors.name = '이름을 2~50자로 입력해주세요.';
    if (!['male', 'female'].includes(gender)) errors.gender = '성별을 선택해주세요.';
    if (!Number.isInteger(year) || year < 1900 || year > currentYear - 19) errors.birthyear = '만 19세 이상의 출생연도를 입력해주세요.';
    if (!phoneNumber) errors.phoneNumber = '한국 휴대전화 번호를 확인해주세요.';
    if (values?.termsAccepted !== true) errors.termsAccepted = '이용약관 동의가 필요해요.';
    if (values?.privacyAccepted !== true) errors.privacyAccepted = '개인정보 수집·이용 동의가 필요해요.';
    const valid = Object.keys(errors).length === 0;
    return {
      valid,
      errors,
      payload:valid ? {nickname:supplied.nickname,email:supplied.email,name,gender,birthyear,phoneNumber,profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true} : null,
    };
  }

  function canSubmit(values, options) {
    return validate(values, options).valid;
  }

  function createTouchedValidation({read, validateCurrent, showErrors}) {
    const touched = new Set();

    function render(field) {
      if (!field || !touched.has(field)) return;
      const checked = validateCurrent(read());
      showErrors(checked.errors, new Set([field]));
    }

    function blur(field) {
      if (!field) return;
      touched.add(field);
      render(field);
    }

    function change(field) {
      render(field);
    }

    return Object.freeze({blur,change,snapshot:() => [...touched]});
  }

  function safeLocalNext(value) {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value)) return '/';
    try {
      const parsed = new URL(value, 'https://local.invalid');
      if (parsed.origin !== 'https://local.invalid' || parsed.pathname.startsWith('//')) return '/';
      let probe = parsed.pathname;
      for (let depth = 0; depth < 3; depth += 1) {
        probe = decodeURIComponent(probe);
        if (probe.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(probe)) return '/';
        const normalized = new URL(probe, 'https://local.invalid');
        if (normalized.origin !== 'https://local.invalid' || normalized.pathname.startsWith('//')) return '/';
        probe = normalized.pathname;
      }
      return parsed.pathname + parsed.search + parsed.hash;
    } catch {
      return '/';
    }
  }

  function errorMessage(error) {
    return typeof error?.message === 'string' && error.message.trim() ? error.message : DEFAULT_ERROR;
  }

  function createController({request, view, navigate}) {
    const state = {authenticated:null, automatic:{nickname:null,email:null,photoReady:false}, next:'/', busy:false};
    let busyPromise = null;

    async function load(requestedNext = '/') {
      view.setFormDisabled(false);
      try {
        const payload = await request(`/api/profile/onboarding?next=${encodeURIComponent(requestedNext)}`);
        state.authenticated = true;
        state.next = safeLocalNext(payload?.next);
        state.automatic = normalizeAutomatic({
          nickname:payload?.draft?.nickname,
          email:payload?.draft?.email,
          photoReady:payload?.photoReady === true || payload?.photoAvailable === true,
        });
        const draft = {};
        for (const key of EDITABLE_FIELDS) if (typeof payload?.draft?.[key] === 'string') draft[key] = payload.draft[key];
        view.populate(draft);
        const ready = Boolean(state.automatic.nickname && state.automatic.email && state.automatic.photoReady);
        view.setAutomaticReady(ready);
        if (!ready) view.setStatus(AUTOMATIC_REQUIRED, true);
        else if (payload?.complete === true) view.setStatus('이미 회원 정보가 완성되었어요.');
        else view.setStatus('');
      } catch (error) {
        view.setAutomaticReady(false);
        if ([401, 403].includes(error?.status)) {
          state.authenticated = false;
          state.next = '/';
          view.setStatus(LOGIN_REQUIRED, true);
        } else {
          state.authenticated = null;
          view.setStatus(errorMessage(error), true);
        }
      }
      return snapshot();
    }

    function submit(values) {
      if (busyPromise) return busyPromise;
      if (state.authenticated !== true) {
        view.setStatus(LOGIN_REQUIRED, true);
        return Promise.resolve(false);
      }
      const checked = validate(values, {automatic:state.automatic});
      view.showErrors(checked.errors);
      if (!checked.valid) {
        view.setStatus(checked.errors.automatic || '필수 항목을 다시 확인해주세요.', true);
        return Promise.resolve(false);
      }
      state.busy = true;
      view.setBusy(true);
      busyPromise = (async () => {
        try {
          const path = `/api/profile/onboarding?next=${encodeURIComponent(state.next)}`;
          const payload = await request(path, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(checked.payload)});
          if (payload?.complete !== true) throw new Error(DEFAULT_ERROR);
          view.clearSensitive();
          state.automatic = {nickname:null,email:null,photoReady:false};
          navigate(safeLocalNext(payload.next));
          return true;
        } catch (error) {
          view.setStatus(errorMessage(error), true);
          return false;
        } finally {
          state.busy = false;
          view.setBusy(false);
          busyPromise = null;
        }
      })();
      return busyPromise;
    }

    function withdraw() {
      if (busyPromise) return busyPromise;
      if (state.authenticated !== true) {
        view.setStatus(LOGIN_REQUIRED, true);
        return Promise.resolve(false);
      }
      state.busy = true;
      view.setBusy(true);
      busyPromise = (async () => {
        try {
          await request('/api/profile/onboarding', {method:'DELETE'});
          view.clearSensitive();
          state.automatic = {nickname:null,email:null,photoReady:false};
          navigate('/');
          return true;
        } catch (error) {
          view.setStatus(errorMessage(error), true);
          return false;
        } finally {
          state.busy = false;
          view.setBusy(false);
          busyPromise = null;
        }
      })();
      return busyPromise;
    }

    function snapshot() {
      return {...state, automatic:{...state.automatic}};
    }

    return Object.freeze({load,submit,withdraw,snapshot});
  }

  function valuesFrom(form) {
    const selectedGender = form.querySelector('input[name="gender"]:checked');
    return {
      name:form.elements.name.value,
      gender:selectedGender?.value || '',
      birthyear:form.elements.birthyear.value,
      phoneNumber:form.elements.phoneNumber.value,
      termsAccepted:form.elements.termsAccepted.checked,
      privacyAccepted:form.elements.privacyAccepted.checked,
    };
  }

  function createDomView(document) {
    const form = document.getElementById('signup-form');
    const submit = document.getElementById('signup-submit');
    const status = document.getElementById('form-status');
    const automaticCard = document.querySelector('.automatic-card');
    const automaticStatus = document.getElementById('automatic-status');
    const errorIds = {
      name:'name-error',
      gender:'gender-error',
      birthyear:'birthyear-error',
      phoneNumber:'phone-error',
      termsAccepted:'terms-error',
      privacyAccepted:'privacy-error',
    };

    function controlsFor(field) {
      if (field === 'gender') return [document.getElementById('gender-group'), ...form.querySelectorAll('input[name="gender"]')];
      return form.elements[field] ? [form.elements[field]] : [];
    }

    return {
      populate(draft) {
        for (const key of EDITABLE_FIELDS) {
          if (key === 'gender') {
            const allowed = ['male','female'].includes(draft[key]) ? draft[key] : null;
            const radio = allowed ? form.querySelector(`input[name="gender"][value="${allowed}"]`) : null;
            if (radio) radio.checked = true;
          } else if (typeof draft[key] === 'string' && form.elements[key]) form.elements[key].value = draft[key];
        }
      },
      setAutomaticReady(ready) {
        automaticCard.setAttribute('data-ready', String(ready));
        automaticStatus.textContent = ready ? '카카오 계정 필수 정보가 확인되었어요.' : '로그인 후 카카오 계정 필수 정보를 확인해요.';
      },
      setStatus(message, isError = false) {
        status.textContent = message;
        status.setAttribute('data-error', isError ? 'true' : 'false');
      },
      showErrors(errors, fields = new Set(Object.keys(errorIds))) {
        for (const key of fields) {
          const id = errorIds[key];
          if (!id) continue;
          const message = errors[key] || '';
          document.getElementById(id).textContent = message;
          for (const control of controlsFor(key)) {
            if (message) control.setAttribute('aria-invalid', 'true');
            else control.removeAttribute('aria-invalid');
          }
        }
      },
      setBusy(busy) {
        form.setAttribute('aria-busy', String(busy));
        for (const button of form.querySelectorAll('button')) if (button !== submit || busy) button.disabled = busy;
        submit.textContent = busy ? '정보를 저장하고 있어요…' : '회원가입 완료';
      },
      setFormDisabled(disabled) {
        for (const field of form.elements) field.disabled = disabled;
      },
      clearSensitive() {
        form.reset();
        for (const input of form.querySelectorAll('input[type="text"],input[type="tel"]')) input.value = '';
      },
    };
  }

  async function browserRequest(path, options = {}) {
    const response = await fetch(path, {credentials:'same-origin',...options});
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(typeof payload?.error?.message === 'string' ? payload.error.message : DEFAULT_ERROR);
      error.status = response.status;
      error.code = payload?.error?.code;
      throw error;
    }
    return payload;
  }

  function mount(document, window) {
    const form = document.getElementById('signup-form');
    if (!form) return null;
    const view = createDomView(document);
    const controller = createController({request:browserRequest,view,navigate:path=>window.location.assign(path)});
    const touched = createTouchedValidation({
      read:() => valuesFrom(form),
      validateCurrent:values => validate(values, {automatic:controller.snapshot().automatic}),
      showErrors:(errors, fields) => view.showErrors(errors, fields),
    });
    const errorIdsForEvents = {name:true,gender:true,birthyear:true,phoneNumber:true,termsAccepted:true,privacyAccepted:true};
    const fieldFrom = target => target?.name && Object.hasOwn(errorIdsForEvents, target.name) ? target.name : null;
    const update = () => {
      const automatic = controller.snapshot().automatic;
      const valid = canSubmit(valuesFrom(form), {automatic});
      document.getElementById('signup-submit').disabled = controller.snapshot().busy || !valid;
    };
    const handleEdit = event => {touched.change(fieldFrom(event.target));update();};
    form.addEventListener('input', handleEdit);
    form.addEventListener('change', handleEdit);
    form.addEventListener('focusout', event => touched.blur(fieldFrom(event.target)));
    form.addEventListener('submit', async event => {event.preventDefault();await controller.submit(valuesFrom(form));update();});
    const dialog = document.getElementById('withdraw-dialog');
    document.querySelector('[data-action="withdraw"]').addEventListener('click', () => {
      if (controller.snapshot().authenticated === true) dialog.showModal();
      else controller.withdraw();
    });
    document.querySelector('[data-action="cancel-withdraw"]').addEventListener('click', () => dialog.close());
    document.querySelector('[data-action="confirm-withdraw"]').addEventListener('click', async () => {dialog.close();await controller.withdraw();update();});
    dialog.addEventListener('click', event => {if (event.target === dialog) dialog.close();});
    const requestedNext = new URL(window.location.href).searchParams.get('next') || '/';
    controller.load(requestedNext).then(update);
    return controller;
  }

  return Object.freeze({validate,canSubmit,safeLocalNext,createTouchedValidation,createController,createDomView,mount});
});
