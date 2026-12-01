// Shared client-side validation and consistent error messaging.
// Server-side validation remains authoritative; these improve UX only.
(() => {
  const INVALID_MESSAGES = {
    valueMissing: 'This field is required.',
    typeMismatch: 'Enter a valid value.',
    patternMismatch: 'Check the format of this field.',
    rangeUnderflow: 'Value is below the allowed minimum.',
    rangeOverflow: 'Value exceeds the allowed maximum.',
    tooShort: 'Enter more characters.',
    tooLong: 'Shorten this value.',
    badInput: 'Enter a valid value.',
    stepMismatch: 'Enter a value in the allowed increments.',
  };

  document.addEventListener('invalid', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement)) return;
    const v = input.validity;
    let message = '';
    for (const key of Object.keys(INVALID_MESSAGES)) { if (v[key]) { message = INVALID_MESSAGES[key]; break; } }
    if (!message && v.customError) message = input.validationMessage || '';
    if (message) input.setCustomValidity(t(message));
  }, true);
  document.addEventListener('input', event => event.target?.setCustomValidity?.(''), true);
  document.addEventListener('change', event => event.target?.setCustomValidity?.(''), true);

  // Consistent, user-facing messages for common HTTP/network failures.
  function friendlyError(status) {
    switch (status) {
      case 401: return 'Your session has expired. Please sign in again.';
      case 403: return 'You are not allowed to perform this action.';
      case 404: return 'The requested record could not be found.';
      case 429: return 'Too many requests. Please wait a moment and try again.';
      default:
        if (typeof status === 'number' && status >= 500) return 'A server error occurred. Please try again shortly.';
        return null;
    }
  }

  // Reusable field validators (return an error string, or '' when valid).
  const validators = {
    gps(lat, lon) {
      const la = Number(lat), lo = Number(lon);
      if (lat === '' || lon === '' || lat == null || lon == null) return '';
      if (!Number.isFinite(la) || la < -90 || la > 90) return 'Latitude must be between -90 and 90.';
      if (!Number.isFinite(lo) || lo < -180 || lo > 180) return 'Longitude must be between -180 and 180.';
      return '';
    },
    positive(value) { return value === '' || value == null || Number(value) > 0 ? '' : 'Enter a value greater than zero.'; },
    householdCount(value) { const n = Number(value); return value === '' || value == null || (Number.isInteger(n) && n >= 1 && n <= 50) ? '' : 'Household count must be a whole number from 1 to 50.'; },
    phone(value) { return !value || /^\+?[0-9\s()-]{7,30}$/.test(value) ? '' : 'Enter a valid phone number.'; },
    notFutureDate(value) { if (!value) return ''; const d = new Date(value); return Number.isFinite(d.getTime()) && d.getTime() > Date.now() + 5 * 60 * 1000 ? 'Date cannot be in the future.' : ''; },
  };

  window.WelloValidation = { friendlyError, validators, INVALID_MESSAGES };
})();