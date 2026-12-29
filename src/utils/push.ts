import { supabase } from '../services/supabase';
import { VAPID_PUBLIC_KEY } from './vapid';

export type PushState = 'unsupported' | 'needs-install' | 'blocked' | 'off' | 'on';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

const currentSubscription = async () =>
  (await navigator.serviceWorker.getRegistration('/sw.js'))?.pushManager.getSubscription();

export async function getPushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    // No iPhone, os avisos só existem para apps adicionados à Tela de Início
    return isIos() ? 'needs-install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  return (await currentSubscription()) ? 'on' : 'off';
}

const toBytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return getPushState();
  await navigator.serviceWorker.register('/sw.js');
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: toBytes(VAPID_PUBLIC_KEY)
  });

  const { endpoint, keys } = subscription.toJSON();
  const { data } = await supabase.auth.getUser();
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint,
    p256dh: keys?.p256dh,
    auth: keys?.auth,
    user_email: data.user?.email?.toLowerCase()
  });
  if (error) {
    await subscription.unsubscribe();
    throw new Error(
      error.code === 'PGRST205'
        ? 'Falta criar a tabela de avisos: rode supabase/notificacoes.sql no Supabase.'
        : `Não foi possível ativar os avisos: ${error.message}`
    );
  }
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const subscription = await currentSubscription();
  if (subscription) {
    const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
    if (error) throw new Error(`Não foi possível desativar os avisos: ${error.message}`);
    await subscription.unsubscribe();
  }
  return 'off';
}

export async function sendTestPush(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const response = await fetch('/api/lembretes', {
    method: 'POST',
    headers: { Authorization: `Bearer ${data.session?.access_token}` }
  });
  const result = (await response.json().catch(() => null)) as { sent?: number; error?: string } | null;
  if (!response.ok || !result) throw new Error(result?.error || 'O servidor de avisos não respondeu.');
  if (!result.sent) throw new Error('Nenhum aparelho recebeu o teste. Desative e ative os avisos de novo.');
}
