const apple = new URL('https://apps.apple.com/jp/app/id6744125011');
const provider = import.meta.env.PUBLIC_APPLE_PROVIDER_TOKEN;
if (provider) {
  if (!/^\d+$/.test(provider)) throw new Error('Invalid Apple provider token');
  apple.search = new URLSearchParams({ pt: provider, ct: 'juggler_web_v1', mt: '8' }).toString();
}
export const stores = [
  { id: 'apple', url: apple.href, label: 'App Storeからダウンロード', img: 'app-store-ja.svg', width: 109 },
  {
    id: 'google',
    url: 'https://play.google.com/store/apps/details?id=ch.overpatch.juggler',
    label: 'Google Playで手に入れよう',
    img: 'google-play-en.png',
    width: 134,
  },
];
