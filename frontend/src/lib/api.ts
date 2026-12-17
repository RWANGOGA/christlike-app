// frontend/src/lib/api.ts
export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8002';

// FastAPI sends validation errors as a list ([{loc, msg}]); turn any detail
// shape into readable text instead of "[object Object]".
export function errorMessage(detail: unknown): string {
  if (!detail) return '';
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d) => {
        const item = d as { loc?: unknown[]; msg?: string };
        const field = Array.isArray(item.loc) ? String(item.loc[item.loc.length - 1] ?? '') : '';
        const msg = (item.msg || '').replace(/^Value error, /, '');
        return field && field !== 'body' ? `${field.replace(/_/g, ' ')}: ${msg}` : msg;
      })
      .filter(Boolean)
      .join('; ');
  }
  return String(detail);
}

export const api = {
  login: async (email: string, password: string) => {
    const formData = new URLSearchParams();
    formData.append('username', email);
    formData.append('password', password);

    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formData,
    });
    
    if (!res.ok) throw new Error('Invalid credentials');
    const data = await res.json();
    localStorage.setItem('token', data.access_token);
    return data;
  },

  register: async (email: string, username: string, password: string) => {
    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Registration failed');
    }
    return res.json();
  },

  get: async (url: string) => {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Not authenticated');

    const res = await fetch(`${API_URL}${url}`, {
      headers: { 'Authorization': `Bearer ${token}` },
    });
    
    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      throw new Error('Session expired');
    }
    if (!res.ok) throw new Error('Failed to fetch data');
    return res.json();
  },

  post: async (url: string, body: any) => {
    const token = localStorage.getItem('token');
    if (!token) {
      window.location.href = '/';
      throw new Error('Not authenticated');
    }

    const res = await fetch(`${API_URL}${url}`, {
      method: 'POST',
      headers: { 
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
    });
    
    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      throw new Error('Session expired');
    }
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorMessage(errorData.detail) || 'Request failed');
    }
    return res.json();
  },

  patch: async (url: string, body: any) => {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Not authenticated');

    const res = await fetch(`${API_URL}${url}`, {
      method: 'PATCH',
      headers: { 
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
    });
    
    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      throw new Error('Session expired');
    }
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorMessage(errorData.detail) || 'Request failed');
    }
    return res.json();
  },

  logout: () => {
    localStorage.removeItem('token');
    window.location.href = '/';
  },

  // Public GET: works without a session; attaches the token when present so
  // the backend can annotate per-viewer state (you_prayed, is_favorite...).
  getPublic: async (url: string) => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
    const res = await fetch(`${API_URL}${url}`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorMessage(errorData.detail) || 'Failed to fetch data');
    }
    return res.json();
  },

  del: async (url: string) => {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Not authenticated');

    const res = await fetch(`${API_URL}${url}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` },
    });

    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      throw new Error('Session expired');
    }
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorMessage(errorData.detail) || 'Request failed');
    }
    return res.json();
  },

  // Multipart upload: let the browser set the Content-Type boundary.
  upload: async (url: string, file: File) => {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Not authenticated');

    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(`${API_URL}${url}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: formData,
    });

    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      throw new Error('Session expired');
    }
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorMessage(errorData.detail) || 'Upload failed');
    }
    return res.json();
  },

  // Multipart POST with extra form fields (e.g. a recording plus consent flags).
  postForm: async (url: string, form: FormData) => {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Not authenticated');
    const res = await fetch(`${API_URL}${url}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` },
      body: form,
    });
    if (res.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/';
      throw new Error('Session expired');
    }
    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorMessage(errorData.detail) || 'Request failed');
    }
    return res.json();
  },

  // XHR-based upload so large media (sermons/music) can show real progress.
  uploadWithProgress: (
    url: string,
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<any> =>
    new Promise((resolve, reject) => {
      const token = localStorage.getItem('token');
      if (!token) {
        reject(new Error('Not authenticated'));
        return;
      }
      const formData = new FormData();
      formData.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_URL}${url}`);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        let parsed: any = {};
        try { parsed = JSON.parse(xhr.responseText); } catch {}
        if (xhr.status === 401) {
          localStorage.removeItem('token');
          window.location.href = '/';
          reject(new Error('Session expired'));
        } else if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(errorMessage(parsed?.detail) || 'Upload failed'));
        }
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(formData);
    })
};

export type PaginatedResponse<T = any> = {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
};