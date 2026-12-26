export const SITE_BASE_URL = 'https://beihaili.github.io/Stories-about-Bitcoin';
export const GITHUB_REPO_URL = 'https://github.com/beihaili/Stories-about-Bitcoin';
export const EBOOK_RELEASE_URL = 'https://github.com/beihaili/Stories-about-Bitcoin/releases/latest';

export function getBookUrl(lang = 'zh') {
  return `${SITE_BASE_URL}/${lang}/`;
}

export function getChapterUrl(chapter, lang = 'zh') {
  const link = chapter?.link?.[lang];
  if (typeof link !== 'string' || !link.startsWith('/') || link.startsWith('//')) return null;
  if (/[\s\p{Cc}\p{Cf}\\]/u.test(link)) return null;
  if (link.split('/').includes('..')) return null;
  return `${SITE_BASE_URL}${link}`;
}

export function getChapterImageSources(chapter) {
  const image = chapter?.image;
  if (typeof image !== 'string' || !image || /[\s\p{Cc}\p{Cf}\\]/u.test(image)) return null;
  const parts = image.split('/');
  if (parts.includes('..') || parts.includes('.')) return null;
  const filename = parts[parts.length - 1];
  if (!filename || filename.startsWith('.')) return null;
  const stem = filename.replace(/\.[^.]+$/, '');
  if (!stem || stem.startsWith('.')) return null;
  const encodedStem = encodeURIComponent(stem);
  const rawBase =
    (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) ||
    '/Stories-about-Bitcoin/';
  const base = rawBase.replace(/\/?$/, '/');
  return {
    webp: `${base}img_webp/${encodedStem}.webp`,
    png: `${base}img_800px/${encodedStem}.png`,
  };
}

export function getChapterLabel(chapter, lang = 'zh') {
  if (!chapter) return '';
  if (chapter.id === 0) {
    return lang === 'zh' ? '序言' : 'Prologue';
  }
  if (chapter.period === 'special') {
    return lang === 'zh' ? '特别篇' : 'Special';
  }
  return lang === 'zh' ? `第 ${chapter.id} 章` : `Ch. ${chapter.id}`;
}

export async function copyToClipboard(text) {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
