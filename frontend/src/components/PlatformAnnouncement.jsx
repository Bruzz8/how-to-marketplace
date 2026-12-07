import { useEffect, useState } from 'react';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export default function PlatformAnnouncement() {
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    let active = true;
    fetch(API_BASE_URL + '/api/platform/config')
      .then(async response => {
        if (!response.ok) throw new Error('Platform configuration unavailable');
        return response.json();
      })
      .then(result => {
        const value = result?.settings?.storefront_announcement;
        if (active && typeof value === 'string') setAnnouncement(value.trim().slice(0, 300));
      })
      .catch(() => { if (active) setAnnouncement(''); });
    return () => { active = false; };
  }, []);

  if (!announcement) return null;
  return <aside aria-label="Platform announcement" style={{ background: '#eef4ff', borderBottom: '1px solid #d7e4ff', color: '#17365f', padding: '12px 20px', textAlign: 'center', lineHeight: 1.55 }}>
    <strong style={{ marginRight: 8 }}>Announcement</strong>{announcement}
  </aside>;
}
