const form = document.querySelector('.contact-form');
if (form) {
  const fields = form.querySelector('fieldset');
  const button = form.querySelector('button[type=submit]');
  const status = document.querySelector('#contact-status');
  async function send(options) {
    const response = await fetch(form.action, { ...options, cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Inquiry endpoint unavailable');
    return response.json();
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (fields.disabled || button.disabled) return;
    button.disabled = true;
    status.textContent = 'Sending your inquiry…';
    try {
      const data = await send({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (!data.ok) throw new Error('Inquiry not accepted');
      form.reset();
      status.textContent = 'Your inquiry was sent. Thank you!';
    } catch {
      status.textContent = 'I couldn’t confirm your inquiry was sent. Your message is still here if you want to try again.';
    } finally {
      button.disabled = false;
    }
  });
  send().then((data) => {
    if (data.enabled) {
      fields.disabled = false;
      status.textContent = 'All fields are required.';
    }
  }).catch(() => { /* Keep the form disabled when delivery is not configured. */ });
}
