import { getToken } from '../data/repositories/iamRepo';

export type ShareOutcome = 'shared' | 'copied' | 'cancelled';

export function whatsappUrl(phone: string | null | undefined, text: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  const to = digits.length === 10 ? `91${digits}` : digits.length > 10 ? digits : '';
  const body = encodeURIComponent(text);
  return to ? `https://wa.me/${to}?text=${body}` : `https://wa.me/?text=${body}`;
}

export function openWhatsApp(phone: string | null | undefined, text: string): void {
  window.open(whatsappUrl(phone, text), '_blank', 'noopener,noreferrer');
}

export async function shareOrCopy(title: string, text: string): Promise<ShareOutcome> {
  const shareNavigator = navigator as Navigator & {
    share?: (data: { title?: string; text?: string }) => Promise<void>;
  };
  if (shareNavigator.share) {
    try {
      await shareNavigator.share({ title, text });
      return 'shared';
    } catch (error) {
      if ((error as DOMException)?.name === 'AbortError') return 'cancelled';
    }
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return 'copied';
  }
  throw new Error('Sharing is unavailable on this device.');
}

interface AvatarNativeBridge { shareFile?: (base64: string, fileName: string, mime: string, text: string) => void; version?: () => string }
const nativeBridge = (): AvatarNativeBridge | undefined => (window as unknown as { AvatarNative?: AvatarNativeBridge }).AvatarNative;
export const inOldAndroidApp = () => /AvatarSalesApp\//.test(navigator.userAgent) && !nativeBridge()?.shareFile;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const onPhone = () => /Android|iPhone|iPad/i.test(navigator.userAgent);

async function shareAsLink(bytes: Uint8Array, fileName: string, mime: string, text: string): Promise<boolean> {
  const token = getToken();
  if (!token) return false;
  try {
    const res = await fetch('/api/shared-files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: fileName, mime, base64: toBase64(bytes) }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.ok || !body.path) return false;
    const url = whatsappUrl(null, `${text}\n\n${fileName.replace(/\.pdf$/i, '')} (PDF):\n${window.location.origin}${body.path}`);
    if (!window.open(url, '_blank', 'noopener,noreferrer')) window.location.assign(url);
    return true;
  } catch { return false; }
}

export async function shareFile(bytes: Uint8Array, fileName: string, mime: string, text: string): Promise<'shared' | 'cancelled' | 'downloaded' | 'linked' | 'unsupported'> {
  const bridge = nativeBridge();
  if (bridge?.shareFile) { bridge.shareFile(toBase64(bytes), fileName, mime, text); return 'shared'; }
  const file = new File([bytes as BlobPart], fileName, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean; share?: (d: { files?: File[]; title?: string; text?: string }) => Promise<void> };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try { await nav.share({ files: [file], title: fileName, text }); return 'shared'; }
    catch (error) { if ((error as DOMException)?.name === 'AbortError') return 'cancelled'; }
  }
  if ((onPhone() || inOldAndroidApp()) && await shareAsLink(bytes, fileName, mime, text)) return 'linked';
  if (inOldAndroidApp()) return 'unsupported';
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = fileName; document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

export async function shareProduct(title: string, text: string, photo?: string | null): Promise<ShareOutcome> {
  const bridge = nativeBridge();
  if (bridge?.shareFile && photo) {
    try {
      const res = await fetch(photo);
      const blob = await res.blob();
      if (res.ok && /^image\//.test(blob.type)) {
        const ext = blob.type.split('/')[1].replace('jpeg', 'jpg').replace(/\W.*$/, '');
        bridge.shareFile(toBase64(new Uint8Array(await blob.arrayBuffer())), `${title.replace(/[^\w -]+/g, ' ').trim().slice(0, 60) || 'Avatar'}.${ext}`, blob.type, text);
        return 'shared';
      }
    } catch {  }
  }
  if (bridge && !navigator.share) { openWhatsApp(null, text); return 'shared'; }
  return shareOrCopy(title, text);
}
