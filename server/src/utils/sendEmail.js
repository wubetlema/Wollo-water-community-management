const RESEND_API_URL = 'https://api.resend.com/emails';

// In-memory ring buffer of recent delivery attempts for admin monitoring.
// Never stores message bodies or credentials — only recipient/status/timestamp.
const recentDeliveries = [];
function recordDelivery(entry) {
  recentDeliveries.unshift({ at: new Date().toISOString(), ...entry });
  if (recentDeliveries.length > 50) recentDeliveries.length = 50;
}
function getRecentDeliveries() { return recentDeliveries.slice(); }

async function sendEmail({ to, subject, text }) {
  const apiKey = process.env.EMAIL_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    recordDelivery({ to, subject, status: 'not_configured' });
    return { sent: false, status: 'not_configured' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: controller.signal
    });
    if (!response.ok) {
      console.error(JSON.stringify({ event: 'email_delivery_failed', statusCode: response.status }));
      recordDelivery({ to, subject, status: 'failed', statusCode: response.status });
      return { sent: false, status: 'failed' };
    }
    recordDelivery({ to, subject, status: 'sent' });
    return { sent: true, status: 'sent' };
  } catch (error) {
    console.error(JSON.stringify({ event: 'email_delivery_failed', reason: error.name === 'AbortError' ? 'timeout' : 'provider_unavailable' }));
    recordDelivery({ to, subject, status: 'failed', reason: error.name === 'AbortError' ? 'timeout' : 'provider_unavailable' });
    return { sent: false, status: 'failed' };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = sendEmail;
module.exports.getRecentDeliveries = getRecentDeliveries;
