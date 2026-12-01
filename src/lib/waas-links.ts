/** Client-safe URL helper. Keep server-only WAAS/database logic in waas.ts. */
const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\\/$/, '');

export const payLinkFor = (key: string) => `${siteUrl()}/pay/${key}`;
