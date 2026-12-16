// Talks to the server in /server. The login is kept in an HttpOnly cookie the browser sends by itself.

async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'sra', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && url !== '/api/login') window.dispatchEvent(new Event('sra-unauth'));
  if (!res.ok) {
    const err = new Error((await res.json().catch(() => ({}))).error || res.statusText);
    err.status = res.status; // a network failure has no status at all
    throw err;
  }
  return res.json();
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  patch: (url, body = {}) => request('PATCH', url, body),
};

// Sends a PDF / video / image to the server and returns { url, name, type }.
export async function uploadFile(file) {
  const res = await fetch('/api/files', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'sra',
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!res.ok) throw new Error('upload failed');
  return res.json();
}

// Device location as { lat, lng, acc } — rejects if denied or unavailable.
export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      reject,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  });
}
