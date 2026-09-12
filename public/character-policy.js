/* Shared by the static preview and the future server-side report worker. */
(function (root, factory) {
  const policy = factory();
  if (typeof module === 'object' && module.exports) module.exports = policy;
  else root.CharacterPolicy = policy;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RULES = Object.freeze({
    a: 'score >= 60 OR expectedAge <= 35',
    c: 'score < 20 AND expectedAge >= 50',
    b: 'otherwise',
  });
  const validInteger = (value, min, max) =>
    Number.isInteger(value) && value >= min && value <= max;

  function selectVariant(report) {
    if (!report || typeof report !== 'object' || Array.isArray(report)) return null;
    const { score, expectedAge } = report;
    if (!validInteger(score, 0, 100) || !validInteger(expectedAge, 19, 120)) return null;
    if (score >= 60 || expectedAge <= 35) return 'a';
    if (score < 20 && expectedAge >= 50) return 'c';
    return 'b';
  }

  function getCopy(variant, age) {
    if (!validInteger(age, 19, 120)) return null;
    const copy = {
      a: ['야 잠깐만. 이건 재추첨 없냐 ㅋㅋ', '잠깐만요. 이건 재추첨을 찾게 되네요.'],
      b: ['뭐 이 정도면 걱정할 필요 없네 ㅋ', '이 정도면 꽤 괜찮네요.'],
      c: ['오… 이 정도면 꽤 괜찮은데? ㅋㅋ', '오, 이 정도면 꽤 괜찮은데요?'],
    };
    return Object.hasOwn(copy, variant) ? copy[variant][age >= 35 ? 1 : 0] : null;
  }

  return Object.freeze({ selectVariant, getCopy, RULES });
});
