const form = document.querySelector('.contact-form');
if (form) {
  const fields = form.querySelector('fieldset');
  const button = form.querySelector('button[type=submit]');
  const status = document.querySelector('#contact-status');
  let widget = null, token = '', sending = false;
  const update = () => { button.disabled = sending || !token; };
  const reset = () => {
    token = '';
    update();
    if (widget !== null && window.turnstile) window.turnstile.reset(widget);
  };
  async function request(options) {
    const response = await fetch(form.action, { ...options, cache: 'no-store', signal: AbortSignal.timeout(22000) });
    const data = await response.json();
    return { response, data };
  }
  function loadChallenge(siteKey) {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onload = () => {
      try {
        widget = window.turnstile.render('#contact-challenge', {
          sitekey: siteKey, action: 'contact', size: 'flexible', 'response-field': false,
          callback: value => { token = value; update(); },
          'expired-callback': () => { token = ''; update(); if (!sending) status.textContent = 'Verification expired. Please complete the new challenge.'; },
          'error-callback': () => { token = ''; update(); if (!sending) status.textContent = 'Verification could not load. Refresh the page to try again.'; }
        });
        fields.disabled = false;
        update();
      } catch { status.textContent = 'Verification could not load. Refresh the page to try again.'; }
    };
    script.onerror = () => { status.textContent = 'Verification could not load. Refresh the page to try again.'; };
    document.head.appendChild(script);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (fields.disabled || sending || !token) return;
    sending = true;
    update();
    status.textContent = 'Sending your inquiry…';
    try {
      const { response, data } = await request({
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...Object.fromEntries(new FormData(form)), challenge: token })
      });
      if (response.ok && data.ok) {
        form.reset();
        status.textContent = 'Your inquiry was sent. Thank you!';
      } else if (response.status === 429) {
        status.textContent = 'Too many inquiries. Please wait before trying again. Your message has been kept.';
      } else if (data.code === 'challenge') {
        status.textContent = 'Verification failed. Please complete the new challenge and try again.';
      } else {
        status.textContent = 'Your inquiry could not be confirmed. Your message is still here if you want to try again.';
      }
    } catch {
      status.textContent = 'Your inquiry could not be confirmed. Your message is still here if you want to try again.';
    } finally {
      sending = false;
      reset();
    }
  });
  request().then(({ response, data }) => {
    if (response.ok && data.enabled && data.siteKey) {
      status.textContent = 'Complete the form and security check to send your inquiry.';
      loadChallenge(data.siteKey);
    }
  }).catch(() => { /* Keep fields disabled if secure delivery is not configured. */ });
}
